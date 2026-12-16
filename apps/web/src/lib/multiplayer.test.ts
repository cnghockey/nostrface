/**
 * Offline acceptance tests for the multiplayer co-explore module
 * (technical plan v1.1 §3.13). Pure TS: fake in-memory relay transport +
 * manual interval pump + controllable clock — no network, no DOM.
 *
 * Covers the plan's acceptance criteria:
 * 1. two sessions on the same relay see each other's light points, position
 * latency ≤ 3 s;
 * 2. after the opt-in switch is turned off the light points vanish and no
 * further broadcast happens (zero publish after disable);
 * 3. mark badge counts are correct; squad rally works with ≥ 2 members;
 * 4. presence payloads never leak the long-term pubkey (privacy scan);
 * + expired-peer cleanup (5 s TTL) and zero-broadcast-while-disabled.
 */
import { describe, expect, it, vi } from "vitest";
import type { Event } from "nostr-tools";
import {
  COOP_MARK_KIND,
  COOP_PRESENCE_KIND,
  COOP_STORAGE_KEY,
  PRESENCE_TTL_MS,
  buildPresencePayload,
  createCoop,
  defaultRelays,
  hashSid,
  peerColor,
  peerPointData,
  type CoopClient,
  type CoopTransport,
} from "./multiplayer";

// Review fix regression: the co-op default relay fallback must
// be the app-configured relay pool (store.ts DEFAULT_RELAYS), which on a
// production build is the wss production relay set — not an inline
// ws://127.0.0.1:7777. We simulate the production pool by mocking store.
vi.mock("./store", () => ({
  DEFAULT_RELAYS: ["wss://relay.nostrface.co", "wss://relay2.nostrface.co"],
}));

// ---------------------------------------------------------------------------
// Fake relay + manual clock/timers
// ---------------------------------------------------------------------------

interface FakeSubscription {
  filter: Record<string, unknown>;
  handlers: { onEvent: (event: Event) => void };
  closed: boolean;
}

class FakeRelay {
  readonly published: Event[] = [];
  readonly subscriptions: FakeSubscription[] = [];
  connectCalls = 0;
  closeCalls = 0;

  private matches(sub: FakeSubscription, event: Event): boolean {
    const kinds = sub.filter.kinds as number[] | undefined;
    if (kinds && !kinds.includes(event.kind)) return false;
    const gFilter = sub.filter["#g"] as string[] | undefined;
    if (gFilter) {
      const gTag = (event.tags ?? []).find((t) => t[0] === "g");
      if (!gTag || !gFilter.includes(gTag[1])) return false;
    }
    return true;
  }

  makeTransport(): CoopTransport {
    return {
      connect: () => {
        this.connectCalls++;
        return Promise.resolve();
      },
      publish: (event) => {
        this.published.push(event);
        for (const sub of this.subscriptions) {
          if (!sub.closed && this.matches(sub, event)) sub.handlers.onEvent(event);
        }
      },
      subscribe: (filter, handlers) => {
        const sub: FakeSubscription = { filter, handlers, closed: false };
        this.subscriptions.push(sub);
        return {
          close: () => {
            sub.closed = true;
          },
        };
      },
      close: () => {
        this.closeCalls++;
      },
    };
  }
}

class ManualClock {
  t = 1_700_000_000_000;
  private nextId = 1;
  private intervals = new Map<number, { cb: () => void }>();

  now = (): number => this.t;

  setTimer = (cb: () => void): ReturnType<typeof setInterval> => {
    const id = this.nextId++;
    this.intervals.set(id, { cb });
    return id as unknown as ReturnType<typeof setInterval>;
  };

  clearTimer = (handle: ReturnType<typeof setInterval>): void => {
    this.intervals.delete(handle as unknown as number);
  };

  /** Advance the clock in `step` ms increments, running due intervals.
   *  Publish is async (awaits connect), so flush microtasks after each step. */
  async advance(totalMs: number, step = 500): Promise<void> {
    for (let elapsed = 0; elapsed < totalMs; elapsed += step) {
      this.t += step;
      for (const { cb } of [...this.intervals.values()]) cb();
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  get activeIntervals(): number {
    return this.intervals.size;
  }
}

/** Flush pending microtasks (async startSession/publish paths). */
function flush(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: () => null,
    get length() {
      return map.size;
    },
  } as Storage;
}

interface Harness {
  relay: FakeRelay;
  clock: ManualClock;
  makeClient: (extra?: Partial<Parameters<typeof createCoop>[0]>) => CoopClient;
  clients: CoopClient[];
}

function makeHarness(): Harness {
  const relay = new FakeRelay();
  const clock = new ManualClock();
  const clients: CoopClient[] = [];
  const makeClient: Harness["makeClient"] = (extra = {}) => {
    const client = createCoop({
      storage: memoryStorage(),
      now: clock.now,
      setTimer: clock.setTimer as never,
      clearTimer: clock.clearTimer as never,
      makeTransport: () => relay.makeTransport(),
      ...extra,
    });
    clients.push(client);
    return client;
  };
  return { relay, clock, makeClient, clients };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("multiplayer co-explore (§3.13)", () => {
  it("default state: disabled, opt-in persisted under openweights:coop, zero transport while off", async () => {
    const storage = memoryStorage();
    const relay = new FakeRelay();
    const clock = new ManualClock();
    const a = createCoop({
      storage,
      now: clock.now,
      setTimer: clock.setTimer as never,
      clearTimer: clock.clearTimer as never,
      makeTransport: () => relay.makeTransport(),
    });
    expect(a.isEnabled()).toBe(false);
    clock.advance(10_000);
       // zero broadcast & zero transport activity while disabled (验收 2)
    expect(relay.published).toHaveLength(0);
    expect(relay.connectCalls).toBe(0);
    expect(relay.subscriptions).toHaveLength(0);

    a.setEnabled(true);
    await flush();
    expect(a.isEnabled()).toBe(true);
    expect(relay.connectCalls).toBe(1);
    expect(relay.subscriptions.length).toBeGreaterThan(0);
       // persisted preference under openweights:coop
    expect(JSON.parse(storage.getItem(COOP_STORAGE_KEY) ?? "{}")).toEqual({ v: 1, enabled: true });

    a.setEnabled(false);
    clock.advance(20_000);
    expect(JSON.parse(storage.getItem(COOP_STORAGE_KEY) ?? "{}")).toEqual({ v: 1, enabled: false });
    expect(relay.closeCalls).toBe(1);
    a.dispose();
  });

  it("two sessions on the same relay see each other, position latency ≤ 3s (验收 1)", async () => {
    const h = makeHarness();
    const a = h.makeClient();
    const b = h.makeClient();
    a.setEnabled(true);
    b.setEnabled(true);
    await flush();
    a.updatePosition([10, 20, 30], "forest");
    b.updatePosition([-5, 1, 2], "galaxy");

       // 2s broadcast cadence → each sees the other well within 3s
    await h.clock.advance(2_500);
    const peersA = a.peers();
    const peersB = b.peers();
    expect(peersA).toHaveLength(1);
    expect(peersB).toHaveLength(1);
    expect(peersA[0].sid).toBe(b.sid);
    expect(peersA[0].pos).toEqual([-5, 1, 2]);
    expect(peersA[0].scene).toBe("galaxy");
    expect(peersB[0].sid).toBe(a.sid);
    expect(peersB[0].pos).toEqual([10, 20, 30]);
    a.dispose();
    b.dispose();
  });

  it("position updates propagate on the 2s cadence and stay fresh (latency ≤ 3s)", async () => {
    const h = makeHarness();
    const a = h.makeClient();
    const b = h.makeClient();
    a.setEnabled(true);
    b.setEnabled(true);
    await flush();
    a.updatePosition([0, 0, 0], "forest");
    b.updatePosition([1, 1, 1], "forest");
    await h.clock.advance(2_500);
    b.updatePosition([9, 8, 7], "forest");
    await h.clock.advance(2_500); // ≤ 3s after the move
    const peers = a.peers();
    expect(peers).toHaveLength(1);
    expect(peers[0].pos).toEqual([9, 8, 7]);
    a.dispose();
    b.dispose();
  });

  it("expired cleanup: 5s without updates removes the light point", async () => {
    const h = makeHarness();
    const a = h.makeClient();
    const b = h.makeClient();
    a.setEnabled(true);
    b.setEnabled(true);
    await flush();
    a.updatePosition([0, 0, 0], "forest");
    b.updatePosition([1, 1, 1], "forest");
    await h.clock.advance(2_500);
    expect(a.peers()).toHaveLength(1);

    b.setEnabled(false); // stops broadcasting
    await h.clock.advance(PRESENCE_TTL_MS + 500);
    expect(a.peers()).toHaveLength(0); // faded out after TTL
    expect(b.peers()).toHaveLength(0); // b itself stopped → no peers, points vanish (验收 2)
    a.dispose();
    b.dispose();
  });

  it("turning co-explore off drops local light points immediately and stops broadcasting", async () => {
    const h = makeHarness();
    const a = h.makeClient();
    const b = h.makeClient();
    a.setEnabled(true);
    b.setEnabled(true);
    await flush();
    a.updatePosition([0, 0, 0], "forest");
    b.updatePosition([1, 1, 1], "forest");
    await h.clock.advance(2_500);
    expect(a.peers()).toHaveLength(1);

    const publishedBefore = h.relay.published.length;
    a.setEnabled(false);
    expect(a.peers()).toHaveLength(0); // light points vanish on disable
    const aBroadcastsAtDisable = h.relay.published.filter((e) => {
      try {
        return JSON.parse(e.content).sid === a.sid;
      } catch {
        return false;
      }
    }).length;
    await h.clock.advance(10_000);
    const aBroadcastsAfter = h.relay.published.filter((e) => {
      try {
        return JSON.parse(e.content).sid === a.sid;
      } catch {
        return false;
      }
    }).length;
    expect(aBroadcastsAfter).toBe(aBroadcastsAtDisable); // zero broadcast after disable
    expect(publishedBefore).toBeGreaterThan(0);
    a.dispose();
    b.dispose();
  });

  it("mark badges: counts are correct across sessions (验收 3)", async () => {
    const h = makeHarness();
    const a = h.makeClient();
    const b = h.makeClient();
    a.setEnabled(true);
    b.setEnabled(true);
    await flush();
    await h.clock.advance(2_500);
    const ih = "aa11bb22";

    const countA = a.markInteresting(ih);
    expect(countA).toBe(1);
    await flush(); // publish awaits connectPromise before hitting the fake relay
    expect(b.marksFor(ih)).toBe(1);
    const countB = b.markInteresting(ih);
    await flush();
    expect(countB).toBe(2);
    expect(a.marksFor(ih)).toBe(2);
    expect(a.marksFor(ih)).toBe(b.marksFor(ih));
    a.dispose();
    b.dispose();
  });

  it("squad: members subscribe with #g tag, ≥2 members makes rally centroid work (验收 3)", async () => {
    const h = makeHarness();
    const a = h.makeClient();
    const b = h.makeClient();
    const c = h.makeClient();
    for (const x of [a, b, c]) {
      x.setEnabled(true);
      x.updatePosition([0, 0, 0], "forest");
    }
    await flush();
    const gid = a.createSquad();
    expect(gid).toMatch(/^[0-9a-f]{16}$/); // 64-bit random group id
    b.joinSquad(gid);
    c.joinSquad(gid);
    a.updatePosition([0, 0, 0], "forest");
    b.updatePosition([3, 0, 0], "forest");
    c.updatePosition([0, 6, 0], "forest");
    await h.clock.advance(4_500);

    const squadA = a.squad();
    expect(squadA?.groupId).toBe(gid);
    expect(squadA?.members).toHaveLength(2);
    const centroid = a.rallyCentroid();
    expect(centroid).toEqual([1.5, 3, 0]); // mean of b(3,0,0) and c(0,6,0)
    a.dispose();
    b.dispose();
    c.dispose();
  });

  it("privacy: presence/mark payloads never leak a long-term pubkey (验收 4)", async () => {
    const h = makeHarness();
    const LONGTERM_PUBKEY =
      "abab7fb1838a7aa61cedb1398107651aba219b79c5835eb0c70b58a676d46742";
    const a = h.makeClient();
    const b = h.makeClient();
    a.setEnabled(true);
    b.setEnabled(true);
    await flush();
    a.updatePosition([1, 2, 3], "forest");
    await h.clock.advance(2_500);
    a.markInteresting("ff00ff00");
    await flush();
    await h.clock.advance(2_500);

    expect(h.relay.published.length).toBeGreaterThan(0);
    for (const event of h.relay.published) {
      // the NIP-01 envelope carries the EPHEMERAL signing pubkey only;
      // content + tags must not mention any long-term pubkey.
      expect(event.content).not.toContain(LONGTERM_PUBKEY);
      expect(event.content).not.toContain("pubkey");
      for (const tag of event.tags ?? []) {
        expect(JSON.stringify(tag)).not.toContain(LONGTERM_PUBKEY);
      }
      const payload = JSON.parse(event.content);
      if (event.kind === COOP_PRESENCE_KIND) {
        expect(payload.t).toBe("presence");
        expect(typeof payload.sid).toBe("string");
        expect(payload.sid).toMatch(/^[0-9a-f]+$/);
        expect(Object.keys(payload).sort()).toEqual(["pos", "scene", "sid", "t", "ts"]);
      } else if (event.kind === COOP_MARK_KIND) {
        expect(payload.t).toBe("mark");
        expect(Object.keys(payload).sort()).toEqual(["infoHash", "sid", "t", "ts"]);
      }
           // envelope pubkey must be the ephemeral session key, not shared with the other client
      expect(event.pubkey).toMatch(/^[0-9a-f]{64}$/);
    }
    a.dispose();
    b.dispose();
  });

  it("presence payload schema matches the plan draft and hash(sid) color is stable", () => {
    const payload = buildPresencePayload("abc123", [1, 2, 3], "galaxy", 42);
    expect(payload).toEqual({
      t: "presence",
      sid: "abc123",
      pos: [1, 2, 3],
      scene: "galaxy",
      ts: 42,
    });
    const c1 = peerColor("sid-one");
    const c2 = peerColor("sid-one");
    const c3 = peerColor("sid-two");
    expect(c1).toEqual(c2); // stable per sid
    expect(hashSid("sid-one")).toBe(hashSid("sid-one"));
    const peers = [
      { sid: "sid-one", pos: [1, 2, 3] as [number, number, number], scene: "forest" as const, lastUpdateMs: 0, groupId: null },
    ];
    const { positions, colors } = peerPointData(peers);
    expect(positions).toEqual(Float32Array.from([1, 2, 3]));
    expect(colors).toEqual(Float32Array.from(c1));
    expect(c3).not.toEqual(c1);
  });

  it("dispose stops timers and closes the transport; disabled client ignores marks locally", async () => {
    const h = makeHarness();
    const a = h.makeClient();
    a.setEnabled(true);
    await flush();
    expect(h.clock.activeIntervals).toBe(1);
    a.dispose();
    expect(h.clock.activeIntervals).toBe(0);
    expect(h.relay.closeCalls).toBe(1);

    const off = h.makeClient();
    expect(off.markInteresting("deadbeef")).toBe(0); // disabled: local-only count, no publish
    const before = h.relay.published.length;
    off.markInteresting("deadbeef");
    expect(h.relay.published).toHaveLength(before);
    off.dispose();
    void COOP_STORAGE_KEY;
  });
  it("regression: a client restored with enabled=true starts its session (refresh-safe)", async () => {
    const storage = memoryStorage();
    storage.setItem(COOP_STORAGE_KEY, JSON.stringify({ v: 1, enabled: true }));
    const relay = new FakeRelay();
    const clock = new ManualClock();
    const a = createCoop({
      storage,
      now: clock.now,
      setTimer: clock.setTimer as never,
      clearTimer: clock.clearTimer as never,
      makeTransport: () => relay.makeTransport(),
    });
    expect(a.isEnabled()).toBe(true);
    await flush();
       // refresh restore: session (transport + subscriptions + presence) resumes
    expect(relay.connectCalls).toBe(1);
    expect(relay.subscriptions.length).toBeGreaterThan(0);
    await clock.advance(2_500);
    expect(relay.published.length).toBeGreaterThan(0); // presence broadcasting resumed
    a.dispose();
  });

  it("regression: setEnabled(true) on an enabled-but-inactive client resumes the session", async () => {
    const storage = memoryStorage();
    storage.setItem(COOP_STORAGE_KEY, JSON.stringify({ v: 1, enabled: true }));
    const relay = new FakeRelay();
    const clock = new ManualClock();
    const a = createCoop({
      storage,
      now: clock.now,
      setTimer: clock.setTimer as never,
      clearTimer: clock.clearTimer as never,
      makeTransport: () => relay.makeTransport(),
    });
    await flush();
    a.dispose(); // stops the session; the preference stays enabled
    const connectsBefore = relay.connectCalls;
    const subsBefore = relay.subscriptions.length;
    a.setEnabled(true); // already enabled → must resume, never early-return
    await flush();
    expect(relay.connectCalls).toBe(connectsBefore + 1);
    expect(relay.subscriptions.length).toBeGreaterThan(subsBefore);
    await clock.advance(2_500);
    expect(relay.published.length).toBeGreaterThan(0);
    a.dispose();
  });
});

// ---------------------------------------------------------------------------
// default relay fallback must be the app-configured
// pool (the wss production relays on prod builds), never the dev-only local
// relay.
// ---------------------------------------------------------------------------

describe("defaultRelays production fallback", () => {
  const PROD_POOL = ["wss://relay.nostrface.co", "wss://relay2.nostrface.co"];

 /** Run `fn` against a fake in-memory localStorage (node test env has none). */
  async function withLocalStorage(fn: (store: Storage) => void | Promise<void>): Promise<void> {
    let map = new Map<string, string>();
    const store = {
      getItem: (k: string) => (map.has(k) ? map.get(k) : null),
      setItem: (k: string, v: string) => void map.set(k, String(v)),
      removeItem: (k: string) => void map.delete(k),
      clear: () => void map.clear(),
      key: (i: number) => [...map.keys()][i] ?? null,
      get length() {
        return map.size;
      },
    } as Storage;
    const prev = globalThis.localStorage;
    (globalThis as { localStorage?: Storage }).localStorage = store;
    try {
      await fn(store);
    } finally {
      (globalThis as { localStorage?: Storage }).localStorage = prev;
    }
  }

  it("falls back to the app-configured production relay pool when unset", async () => {
    await withLocalStorage(() => {
      const relays = defaultRelays();
      expect(relays).toEqual(PROD_POOL);
      expect(relays).not.toContain("ws://127.0.0.1:7777");
    });
  });

  it("configured relays take precedence over the production fallback", async () => {
    await withLocalStorage((store) => {
      store.setItem("openweights:relays", JSON.stringify(["wss://relay.example.com"]));
      expect(defaultRelays()).toEqual(["wss://relay.example.com"]);
    });
  });

  it("createCoop without an injected transport uses the production pool in prod builds", async () => {
    await withLocalStorage(async (storage) => {
      const connects: string[][] = [];
      const client = createCoop({
        storage,
        makeTransport: (relays) => {
          connects.push([...relays]);
          return {
            connect: () => Promise.resolve(),
            publish: () => undefined,
            subscribe: () => ({ close: () => undefined }),
            close: () => undefined,
          };
        },
      });
      expect(connects.length).toBe(0); // disabled → no transport yet
      await client.setEnabled(true);
      expect(connects[0]).toEqual(PROD_POOL);
      client.dispose();
    });
  });
});
