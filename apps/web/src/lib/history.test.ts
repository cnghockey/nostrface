import { describe, expect, it } from "vitest";
import {
  applySnapshotToNodes,
  bucketForSeeders,
  buildSnapshot,
  createHistoryRecorder,
  createIdbSnapshotStore,
  createMemorySnapshotStore,
  createTimelineHudController,
  diffSnapshots,
  enforceRetention,
  findSnapshotAt,
  HISTORY_CAPTURE_INTERVAL_MS,
  HISTORY_MAX_BYTES,
  HISTORY_SNAPSHOT_KEY,
  type HistorySnapshot,
  type NodeVisualView,
} from "./history";

/* ------------------------- helpers ------------------------- */

function controllableClock(startMs = 1_765_000_000_000) {
  let t = startMs;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

const ROWS_A = [
  { infoHash: "aa11", seeders: 12, leechers: 3, size: 40e9 },
  { infoHash: "bb22", seeders: 1, leechers: 0, size: 5e9 },
  { infoHash: "cc33", seeders: 0, leechers: 4, size: 2e9 },
];

const ROWS_B = [
  { infoHash: "aa11", seeders: 2, leechers: 9, size: 40e9 },
  { infoHash: "bb22", seeders: 20, leechers: 0, size: 5e9 },
  { infoHash: "cc33", seeders: 0, leechers: 4, size: 2e9 },
];

/* ---------------- driver-aware replay sizing ---------------- */

describe("applySnapshotToNodes honors the active nodeSizeDriver", () => {
  const hex = { immortal: 0, vulnerable: 0, endangered: 0, webseed: 0 };

  function mkView(hash: string, node?: { radius: number }): NodeVisualView {
    return {
      infoHash: hash,
      bucket: "webseed",
      radius: 0,
      mesh: { scale: { setScalar() {} } },
      material: {},
      halo: { scale: { setScalar() {} } },
      node,
    };
  }

  it("params driver sizes by parsed param count and syncs node.radius", () => {
    const node = { radius: 0 };
    const view = mkView("aa11", node);
    const snap = buildSnapshot(
      [{ infoHash: "aa11", seeders: 12, leechers: 0, size: 8e9 }],
      3000,
    );
    const updated = applySnapshotToNodes([view], snap, hex, {
      sizeDriver: "params",
      paramsByHash: new Map([["aa11", "8B"]]),
    });
    expect(updated).toBe(1);
    // params factor: log10(8+1)/2.2 (parseParamCount("8B") → 8)
    const factor = Math.min(1, Math.max(0, Math.log10(9) / 2.2));
    const expected =
      0.28 + factor * 0.62 + Math.min(0.28, Math.log10(12 + 1) * 0.14);
    expect(view.radius).toBeCloseTo(expected, 10);
    expect(node.radius).toBeCloseTo(expected, 10);
    // the params radius must differ from the totalSize baseline ()
    const gbFactor = Math.min(1, Math.max(0, Math.log10(Math.max(0.05, 8) + 1) / 3.0));
    expect(expected).not.toBeCloseTo(
      0.28 + gbFactor * 0.62 + Math.min(0.28, Math.log10(13) * 0.14),
      6,
    );
  });

  it("no options keeps the totalSize baseline (formula unchanged)", () => {
    const view = mkView("aa11");
    const snap = buildSnapshot(
      [{ infoHash: "aa11", seeders: 2, leechers: 9, size: 40e9 }],
      3000,
    );
    applySnapshotToNodes([view], snap, hex);
    const gb = Math.max(0.05, 40e9 / 1e9);
    const sizeFactor = Math.min(1, Math.max(0, Math.log10(gb + 1) / 3.0));
    const expected = 0.28 + sizeFactor * 0.62 + Math.min(0.28, Math.log10(3) * 0.14);
    expect(view.radius).toBeCloseTo(expected, 10);
  });
});

describe("§3.11 acceptance 1 — ≥2 snapshots within 30 minutes, refresh-safe", () => {
  it("captures on data refresh and on the 15-min tick, survives store reload", async () => {
    const store = createMemorySnapshotStore();
    const clock = controllableClock();
    const rec = createHistoryRecorder({ store, now: clock.now });

    // browsing: two different health-table refreshes within 30 minutes
    await rec.onDataUpdate(ROWS_A);
    clock.advance(10 * 60_000);
    await rec.onDataUpdate(ROWS_B);
    // unchanged refresh: no duplicate capture
    expect(await rec.onDataUpdate(ROWS_B)).toBeNull();

    let all = await store.loadAll();
    expect(all.length).toBeGreaterThanOrEqual(2);
    const span = all[all.length - 1]!.t - all[0]!.t;
    expect(span).toBeLessThanOrEqual(30 * 60_000);

    // "refresh" of the page = fresh recorder over the same persisted store
    const rec2 = createHistoryRecorder({ store, now: clock.now });
    const allAfterRefresh = await store.loadAll();
    expect(allAfterRefresh.map((s) => s.t)).toEqual(all.map((s) => s.t));
    expect(rec2.count()).toBe(0);
    // snapshots replayable after refresh
    const frame = findSnapshotAt(allAfterRefresh, allAfterRefresh[1]!.t);
    expect(frame?.snapshot.t).toBe(allAfterRefresh[1]!.t);
    expect(rec.onDataUpdate).toBeTypeOf("function");
  });

  it("the 15-minute branch re-captures the last known rows even when unchanged", async () => {
    const store = createMemorySnapshotStore();
    const clock = controllableClock();
    const rec = createHistoryRecorder({ store, now: clock.now });
    await rec.onDataUpdate(ROWS_A);

    expect(await rec.tick()).toBeNull(); // < 15 min
    clock.advance(HISTORY_CAPTURE_INTERVAL_MS);
    const snap = await rec.tick();
    expect(snap).not.toBeNull();
    expect(snap!.entries.map((e) => e.infoHash)).toEqual(["aa11", "bb22", "cc33"]);
    expect((await store.loadAll()).length).toBe(2);
  });
});

describe("§3.11 acceptance 4 — 5 MB budget + retention auto-eviction", () => {
  it("evicts oldest snapshots once the store exceeds 5 MB", async () => {
    const store = createMemorySnapshotStore();
    // 140 models per snapshot (plan's per-snapshot cap), fat payload to blow
    // the budget quickly while keeping timestamps distinct.
    const fatRows = Array.from({ length: 140 }, (_, i) => ({
      infoHash: `hash-${String(i).padStart(4, "0")}-${"x".repeat(240)}`,
      seeders: 5,
      leechers: 1,
      size: 1e10 + i,
    }));
    const clock = controllableClock();
    const rec = createHistoryRecorder({ store, now: clock.now });
    for (let i = 0; i < 80; i++) {
      clock.advance(60_000); // keep timestamps distinct
           // vary one field so every capture passes the dedup check
      await rec.onDataUpdate(fatRows.map((r, j) => (j === 0 ? { ...r, seeders: 5 + (i % 7) } : r)));
    }
    const all = await store.loadAll();
    const bytes = await store.estimateBytes();
    expect(bytes).toBeLessThanOrEqual(HISTORY_MAX_BYTES);
    expect(all.length).toBeGreaterThan(0);
    expect(all.length).toBeLessThan(80); // oldest were evicted
    expect(all[all.length - 1]!.t).toBeGreaterThan(all[0]!.t);
    expect(clock.now()).toBeGreaterThan(0);
  });

  it("drops snapshots older than 30 days and caps 96 per day", async () => {
    const store = createMemorySnapshotStore();
    const dayMs = 86_400_000;
    const now = 1_765_000_000_000;
    const snaps: HistorySnapshot[] = [
      buildSnapshot(ROWS_A, now - 31 * dayMs), // too old → dropped
      ...Array.from({ length: 100 }, (_, i) => buildSnapshot(ROWS_A, now - 2 * dayMs + i * 1000)), // >96/day → 96 kept
      buildSnapshot(ROWS_A, now),
    ];
    store.snapshots.push(...snaps);
    await enforceRetention(store, now);
    const kept = await store.loadAll();
    expect(kept.some((s) => s.t === now - 31 * dayMs)).toBe(false);
    const dayTwo = kept.filter((s) => new Date(s.t).toISOString().slice(0, 10) === new Date(now - 2 * dayMs).toISOString().slice(0, 10));
    expect(dayTwo.length).toBeLessThanOrEqual(96);
    expect(kept.some((s) => s.t === now)).toBe(true);
  });
});

describe("§3.11 acceptance 2+3 — replay ≤200 ms, mutation highlight, no scene rebuild", () => {
  it("findSnapshotAt stays far below 200 ms on the max ~2,880-snapshot store", () => {
    const snaps: HistorySnapshot[] = [];
    const t0 = 1_765_000_000_000;
    for (let i = 0; i < 2880; i++) snaps.push(buildSnapshot(ROWS_A, t0 + i * 900_000));
    const t0Ms = process.hrtime.bigint();
    for (let i = 0; i < 200; i++) {
      const f = findSnapshotAt(snaps, t0 + (i * 2880 * 900_000) / 200);
      expect(f).not.toBeNull();
    }
    const elapsedMs = Number(process.hrtime.bigint() - t0Ms) / 1e6 / 200;
    expect(elapsedMs).toBeLessThan(200); // per-scrub lookup budget
  });

  it("diffSnapshots flags the hand-built seeders surge as top mutation", () => {
    const prev = buildSnapshot(ROWS_A, 1000);
    const next = buildSnapshot(ROWS_B, 2000);
    const diffs = diffSnapshots(prev, next);
    expect(diffs[0]!.infoHash).toBe("bb22"); // 1 → 20 seeders: ▲ 突然变大
    expect(diffs[0]!.label).toBe("▲ Sudden growth");
    expect(diffs[0]!.seedersDelta).toBe(19);
    const died = buildSnapshot(
      [{ infoHash: "dd44", seeders: 4, leechers: 0, size: 1e9 }],
      1000,
    );
    const gone = buildSnapshot([], 2000);
    const d2 = diffSnapshots(died, gone);
    expect(d2[0]!.infoHash).toBe("dd44");
    expect(d2[0]!.label).toBe("✖ swarm death");
  });

  it("applySnapshotToNodes updates existing meshes in place (no rebuild, no dispose)", () => {
    const mkView = (hash: string): NodeVisualView => {
      const scale = { last: 0, setScalar(s: number) { this.last = s; } };
      const mesh = { scale };
      const material = { color: { setHex(hex: number) { (this as unknown as { hex: number }).hex = hex; } } };
      return { infoHash: hash, bucket: "webseed", radius: 0, mesh, material, halo: null };
    };
    const views = [mkView("aa11"), mkView("bb22"), mkView("zz99")];
    const meshesBefore = views.map((v) => v.mesh);
    const disposeSpy = { calls: 0 };
    (views[0]!.mesh as unknown as { dispose?: () => void }).dispose = () => disposeSpy.calls++;

    const snap = buildSnapshot(ROWS_B, 3000);
    const hex = { immortal: 0x22c55e, vulnerable: 0xf59e0b, endangered: 0xef4444, webseed: 0x38bdf8 };
    const updated = applySnapshotToNodes(views, snap, hex);

    expect(updated).toBe(2); // zz99 absent from the snapshot → untouched
    expect(views.map((v) => v.mesh)).toEqual(meshesBefore); // same objects, no rebuild
    expect(disposeSpy.calls).toBe(0); // nothing disposed/recreated
    // bucket + radius re-derived from snapshot seeders with Swarm3D's formula
    expect(views[0]!.bucket).toBe("endangered"); // aa11: 2 seeders → endangered
    expect(views[1]!.bucket).toBe("immortal"); // bb22: 20 seeders
    // Swarm3D.tsx node-builder formula (): gb in GiB, log10(gb+1)/3
    const gb = Math.max(0.05, 40e9 / 1e9);
    const sizeFactor = Math.min(1, Math.max(0, Math.log10(gb + 1) / 3.0));
    const expected = 0.28 + sizeFactor * 0.62 + Math.min(0.28, Math.log10(2 + 1) * 0.14);
    expect(views[0]!.radius).toBeCloseTo(expected, 6);
    expect((views[0]!.mesh as unknown as { scale: { last: number } }).scale.last).toBe(views[0]!.radius);
  });

  it("timeline controller requires ≥2 snapshots and scrubs to the right frame", () => {
    const single = createTimelineHudController({ snapshots: [buildSnapshot(ROWS_A, 1000)] });
    expect(single.enabled).toBe(false);
    expect(single.scrub(0.5)).toBeNull();

    const s1 = buildSnapshot(ROWS_A, 1000);
    const s2 = buildSnapshot(ROWS_B, 2000);
    const frames: unknown[] = [];
    const ctl = createTimelineHudController({ snapshots: [s2, s1], onFrame: (f) => frames.push(f) });
    expect(ctl.enabled).toBe(true);
    const r = ctl.range();
    expect(r.start).toBe(1000);
    expect(r.end).toBe(2000);
    const f0 = ctl.scrub(0);
    expect(f0?.snapshot.t).toBe(1000);
    const f1 = ctl.scrub(1);
    expect(f1?.snapshot.t).toBe(2000);
    expect(frames.length).toBe(2);
  });

  it("snapshot entries carry the bucket vocabulary and store key is openweights:*", () => {
    expect(bucketForSeeders(12)).toBe("immortal");
    expect(bucketForSeeders(3)).toBe("vulnerable");
    expect(bucketForSeeders(1)).toBe("endangered");
    expect(bucketForSeeders(0)).toBe("webseed");
    expect(HISTORY_SNAPSHOT_KEY).toBe("openweights:snapshots");
    const snap = buildSnapshot(ROWS_A, 1);
    expect(snap.entries.map((e) => e.bucket)).toEqual(["immortal", "endangered", "webseed"]);
    expect(Object.keys(snap)).toEqual(["t", "entries"]);
  });
});
/* ------------------------------------------------------------------ */
/* Regression suite for review findings – (history.ts)       */
/* ------------------------------------------------------------------ */

/** Minimal fake IndexedDB: enforces the real spec rule that
 *  createObjectStore is only legal inside the onupgradeneeded phase and
 *  throws InvalidStateError otherwise (the  trigger). getAll returns
 *  records in ascending primary-key order, as the spec requires. */
function makeFakeIndexedDB(initial: HistorySnapshot[] = []) {
  const records = new Map<number, HistorySnapshot>();
  let nextKey = 1;
  for (const s of initial) records.set(nextKey++, s);
  const state = { upgradeCalls: 0, outsideUpgradeCalls: 0 };
  let inUpgrade = false;
  let created = false;

  function fakeRequest(result: unknown) {
    const r: {
      result: unknown;
      onsuccess: ((ev: unknown) => void) | null;
      onerror: ((ev: unknown) => void) | null;
      error?: unknown;
    } = { result, onsuccess: null, onerror: null };
    queueMicrotask(() => r.onsuccess?.({}));
    return r;
  }

  const objectStore = () => ({
    add(v: unknown) {
      const key = nextKey++;
      records.set(key, v as HistorySnapshot);
      return fakeRequest(key);
    },
    getAll() {
      const vals = [...records.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => v);
      return fakeRequest(vals);
    },
    getAllKeys() {
      return fakeRequest([...records.keys()].sort((a, b) => a - b));
    },
    delete(k: unknown) {
      records.delete(Number(k));
      return fakeRequest(undefined);
    },
    clear() {
      records.clear();
      return fakeRequest(undefined);
    },
  });

  const db = {
    objectStoreNames: { contains: (n: string) => n === HISTORY_SNAPSHOT_KEY && created },
    createObjectStore(n: string) {
      if (!inUpgrade) {
        state.outsideUpgradeCalls++;
        const err = new Error("InvalidStateError");
        err.name = "InvalidStateError";
        throw err;
      }
      state.upgradeCalls++;
      created = true;
      return {};
    },
    transaction() {
      return { objectStore: () => objectStore(), oncomplete: null, onerror: null };
    },
    close() {},
  };

  const indexedDB = {
    open() {
      const req: Record<string, unknown> = {
        result: db,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      queueMicrotask(() => {
        if (!created) {
          inUpgrade = true;
          (req.onupgradeneeded as (() => void) | null)?.();
          inUpgrade = false;
        }
        (req.onsuccess as (() => void) | null)?.();
      });
      return req;
    },
  };

  return { indexedDB, state, records };
}

function withFakeIdb<T>(fake: { indexedDB: unknown }, fn: () => Promise<T>): Promise<T> {
  const g = globalThis as unknown as { indexedDB?: unknown };
  const prev = g.indexedDB;
  g.indexedDB = fake.indexedDB;
  return fn().finally(() => {
    if (prev === undefined) delete g.indexedDB;
    else g.indexedDB = prev;
  });
}

describe("regression: IndexedDB store creation, eviction and retention (apps/web/src/lib/history.ts)", () => {
  it("first-time init creates the store in onupgradeneeded; open/append/loadAll succeed", async () => {
    const fake = makeFakeIndexedDB();
    await withFakeIdb(fake, async () => {
      const store = createIdbSnapshotStore("openweights-test-8618");
      await store.append(buildSnapshot(ROWS_A, 1000));
      const all = await store.loadAll();
      expect(all).toHaveLength(1);
      expect(all[0]!.t).toBe(1000);
           // the store was created inside the upgrade transaction, never after open
      expect(fake.state.upgradeCalls).toBe(1);
      expect(fake.state.outsideUpgradeCalls).toBe(0);
    });
  });

  it("evictToBudget removes the OLDEST record by primary key, not getAll index", async () => {
    const fake = makeFakeIndexedDB([
      buildSnapshot(ROWS_A, 1000),
      buildSnapshot(ROWS_B, 2000),
      buildSnapshot(ROWS_A, 3000),
    ]);
    await withFakeIdb(fake, async () => {
      const store = createIdbSnapshotStore("openweights-test-8619");
      const all0 = await store.loadAll();
      expect(all0.map((s) => s.t)).toEqual([1000, 2000, 3000]);
      const bytes0 = await store.estimateBytes();
      const oldestSize = JSON.stringify(all0[0]!).length * 2;
      // evict exactly the oldest record
      await store.evictToBudget(bytes0 - oldestSize);
      const left = await store.loadAll();
      expect(left.map((s) => s.t)).toEqual([2000, 3000]);
      // evict everything
      await store.evictToBudget(1);
      expect(await store.loadAll()).toHaveLength(0);
    });
  });

  it("enforceRetention prunes expired + per-day overflow in a persistent store", async () => {
    const now = 1_765_000_000_000;
    const dayMs = 86_400_000;
    const dayTwo = new Date(now - 2 * dayMs).toISOString().slice(0, 10);
    const snaps: HistorySnapshot[] = [
      buildSnapshot(ROWS_A, now - 31 * dayMs), // expired → must be dropped
      ...Array.from({ length: 100 }, (_, i) => buildSnapshot(ROWS_A, now - 2 * dayMs + i * 1000)), // >96/day
      buildSnapshot(ROWS_A, now),
    ];
    const fake = makeFakeIndexedDB(snaps);
    await withFakeIdb(fake, async () => {
      const store = createIdbSnapshotStore("openweights-test-8620");
      await enforceRetention(store, now);
      const kept = await store.loadAll();
      expect(kept.some((s) => s.t === now - 31 * dayMs)).toBe(false);
      const perDay = kept.filter(
        (s) => new Date(s.t).toISOString().slice(0, 10) === dayTwo,
      );
      expect(perDay.length).toBeLessThanOrEqual(96);
      expect(kept.some((s) => s.t === now)).toBe(true);
      expect(kept.length).toBeLessThan(snaps.length); // persistent store really pruned
    });
  });

  it("replay radius formula is byte-for-byte identical to Swarm3D's node builder", () => {
    const swarm3dRadius = (sizeBytes: number, seeders: number): number => {
           // verbatim Swarm3D.tsx node-builder computation
      const gb = Math.max(0.05, sizeBytes / 1e9);
      const sizeFactor = Math.min(1, Math.max(0, Math.log10(gb + 1) / 3.0));
      const seederBoost = Math.min(0.28, Math.log10(seeders + 1) * 0.14);
      return 0.28 + sizeFactor * 0.62 + seederBoost;
    };
    const mkView = (hash: string): NodeVisualView => ({
      infoHash: hash,
      bucket: "webseed",
      radius: 0,
      mesh: { scale: { setScalar() {} } },
      material: {},
      halo: null,
    });
    const cases: Array<[string, number, number]> = [
      ["aa11", 40e9, 2],
      ["bb22", 5e9, 20],
      ["cc33", 2e9, 0],
      ["dd44", 0.01e9, 12], // sub-gib floor (gb clamped to 0.05)
      ["ee55", 500e9, 7],
    ];
    const views = cases.map(([h]) => mkView(h));
    const snap = buildSnapshot(
      cases.map(([h, size, seeders]) => ({ infoHash: h, seeders, leechers: 0, size })),
      1,
    );
    const hex = { immortal: 0, vulnerable: 0, endangered: 0, webseed: 0 };
    applySnapshotToNodes(views, snap, hex);
    for (let i = 0; i < cases.length; i++) {
      const [, size, seeders] = cases[i]!;
      expect(views[i]!.radius).toBeCloseTo(swarm3dRadius(size, seeders), 10);
    }
  });

  it("a shrinking-but-alive node is NOT flagged as swarm death", () => {
    const prev = buildSnapshot(
      [{ infoHash: "ee55", seeders: 20, leechers: 0, size: 1e9 }],
      1000,
    );
    const next = buildSnapshot(
      [{ infoHash: "ee55", seeders: 11, leechers: 0, size: 1e9 }],
      2000,
    );
    const diffs = diffSnapshots(prev, next);
    expect(diffs.find((d) => d.infoHash === "ee55" && d.kind === "died")).toBeUndefined();
       // a real collapse to zero seeders still flags death
    const alive = buildSnapshot(
      [{ infoHash: "ff66", seeders: 5, leechers: 0, size: 1e9 }],
      1000,
    );
    const empty = buildSnapshot([], 2000);
    const d2 = diffSnapshots(alive, empty);
    expect(d2[0]!.infoHash).toBe("ff66");
    expect(d2[0]!.kind).toBe("died");
    expect(d2[0]!.label).toBe("✖ swarm death");
  });
});

/* ------------------------------------------------------------------ */
/* Regression suite for review findings (history.ts):              */
/* a pre-existing "empty v1" database left by the pre--fix code   */
/* ------------------------------------------------------------------ */

/**
 * Version-aware fake IndexedDB. Models the spec rules the  defect
 * hinges on:
 *  - onupgradeneeded fires ONLY when the requested version > the DB's
 *    current version (an already-existing v1 DB re-opened at v1 does NOT
 *    upgrade), and
 *  - db.transaction() on a store that does not exist throws NotFoundError.
 *  - db.close() is tracked so the connection-closing fix can be asserted.
 */
function makeVersionedFakeIdb(opts: {
  existingVersion: number; // 0 ⇒ the DB does not exist yet
  hasStore: boolean;
  initial?: HistorySnapshot[];
}) {
  const records = new Map<number, HistorySnapshot>();
  let nextKey = 1;
  for (const s of opts.initial ?? []) records.set(nextKey++, s);
  let version = opts.existingVersion;
  let storeCreated = opts.hasStore;
  let inUpgrade = false;
  const state = {
    openCalls: 0,
    upgradeCalls: 0,
    requestedVersions: [] as Array<number | undefined>,
    closedConnections: 0,
  };

  function fakeRequest(result: unknown) {
    const r: {
      result: unknown;
      onsuccess: ((ev: unknown) => void) | null;
      onerror: ((ev: unknown) => void) | null;
      error?: unknown;
    } = { result, onsuccess: null, onerror: null };
    queueMicrotask(() => r.onsuccess?.({}));
    return r;
  }

  function domError(name: string) {
    const err = new Error(name);
    err.name = name;
    return err;
  }

  const objectStore = () => ({
    add(v: unknown) {
      const key = nextKey++;
      records.set(key, v as HistorySnapshot);
      return fakeRequest(key);
    },
    getAll() {
      const vals = [...records.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => v);
      return fakeRequest(vals);
    },
    getAllKeys() {
      return fakeRequest([...records.keys()].sort((a, b) => a - b));
    },
    delete(k: unknown) {
      records.delete(Number(k));
      return fakeRequest(undefined);
    },
    clear() {
      records.clear();
      return fakeRequest(undefined);
    },
  });

  function makeDb() {
    return {
      objectStoreNames: { contains: (n: string) => n === HISTORY_SNAPSHOT_KEY && storeCreated },
      createObjectStore(n: string) {
        if (!inUpgrade) {
          throw domError("InvalidStateError");
        }
        state.upgradeCalls++;
        storeCreated = true;
        return {};
      },
      transaction(names: string[]) {
        // spec: transaction() on a missing store throws NotFoundError
        for (const n of names) {
          if (!(n === HISTORY_SNAPSHOT_KEY && storeCreated)) {
            throw domError("NotFoundError");
          }
        }
        return { objectStore: () => objectStore(), oncomplete: null, onerror: null };
      },
      close() {
        state.closedConnections++;
      },
    };
  }

  const indexedDB = {
    open(name: string, requestedVersion?: number) {
      state.openCalls++;
      state.requestedVersions.push(requestedVersion);
      const req: Record<string, unknown> = {
        result: makeDb(),
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      queueMicrotask(() => {
        if ((requestedVersion ?? 1) > version) {
          version = requestedVersion as number;
          inUpgrade = true;
          (req.onupgradeneeded as ((ev: unknown) => void) | null)?.({});
          inUpgrade = false;
        }
        (req.onsuccess as ((ev: unknown) => void) | null)?.({});
      });
      return req;
    },
  };

  return { indexedDB, state, records };
}

describe("regression: pre-existing empty v1 DB must be upgraded", () => {
  it("an existing empty v1 DB (no snapshots store) upgrades to v2 so append/loadAll succeed", async () => {
    // Simulates a browser that ran the pre-fix code: it opened
    // "openweights" at version 1 but crashed before creating the store,
    // leaving a version-1 database with zero object stores.
    const fake = makeVersionedFakeIdb({ existingVersion: 1, hasStore: false });
    await withFakeIdb(fake, async () => {
      const store = createIdbSnapshotStore("openweights");
      // Before the fix this throws NotFoundError forever; after the fix
      // the DB version is bumped so onupgradeneeded fires and creates
      // the store.
      await expect(store.append(buildSnapshot(ROWS_A, 1000))).resolves.toBeUndefined();
      const all = await store.loadAll();
      expect(all).toHaveLength(1);
      expect(all[0]!.t).toBe(1000);
      // the upgrade actually ran, at a version above the legacy 1
      expect(fake.state.upgradeCalls).toBe(1);
      expect(fake.state.requestedVersions.every((v) => (v ?? 1) > 1)).toBe(true);
      // connections are closed after each operation (: stale
      // connections block future version upgrades)
      expect(fake.state.closedConnections).toBeGreaterThanOrEqual(2);
    });
  });

  it("a v1 DB that already has the store keeps its data through the v2 migration", async () => {
    const initial = [buildSnapshot(ROWS_A, 1000), buildSnapshot(ROWS_B, 2000)];
    const fake = makeVersionedFakeIdb({ existingVersion: 1, hasStore: true, initial });
    await withFakeIdb(fake, async () => {
      const store = createIdbSnapshotStore("openweights");
           // migration must NOT recreate (and must not wipe) the existing store
      expect(fake.state.upgradeCalls).toBe(0);
      await store.append(buildSnapshot(ROWS_A, 3000));
      const all = await store.loadAll();
      expect(all.map((s) => s.t)).toEqual([1000, 2000, 3000]);
    });
  });
});
