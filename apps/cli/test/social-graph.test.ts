import { afterEach, describe, expect, it } from "vitest";
import { rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

import { WebSocket, WebSocketServer } from "ws";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip19,
  verifyEvent,
  type Event,
  type EventTemplate,
} from "nostr-tools";
import { SocialGraph } from "nostr-social-graph";
import { createModelEvent, parseModelEvent, type ParsedModelEvent } from "@nostrface/core/node";

import {
  CliSocialGraph,
  DEFAULT_SOCIAL_GRAPH_ROOT,
  loadCliSocialGraph,
  runWot,
  socialRelaysFor,
} from "../src/social-graph.js";
import { selectModelEvent } from "../src/download.js";
import { runInfo } from "../src/info.js";
import { runSearch } from "../src/search.js";
import { runTorznabServer } from "../src/torznab.js";
import { pickPledgeModels } from "../src/pledge.js";
import { filterEligibleEvents } from "../src/cross-seed.js";
import { makeFixtureDir } from "./helpers.js";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

interface LiveRelay {
  url: string;
  store: Event[];
  publish: (ev: Event) => void;
  close: () => Promise<void>;
}

function matchesFilter(ev: Event, filter: Record<string, unknown>): boolean {
  const kinds = filter.kinds as number[] | undefined;
  if (kinds && !kinds.includes(ev.kind)) return false;
  const authors = filter.authors as string[] | undefined;
  if (authors && !authors.map((a) => a.toLowerCase()).includes(ev.pubkey.toLowerCase())) {
    return false;
  }
  const dTags = filter["#d"] as string[] | undefined;
  if (dTags) {
    const d = ev.tags.find((t) => t[0] === "d")?.[1] ?? "";
    if (!dTags.includes(d)) return false;
  }
  const xTags = filter["#x"] as string[] | undefined;
  if (xTags) {
    const x = ev.tags.find((t) => t[0] === "x")?.[1]?.toLowerCase() ?? "";
    if (!xTags.map((v) => v.toLowerCase()).includes(x)) return false;
  }
  return true;
}

async function startLiveRelay(): Promise<LiveRelay> {
  const store: Event[] = [];
  const subsBySocket = new Map<WebSocket, Map<string, Record<string, unknown>[]>>();
  const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });

  const broadcast = (ev: Event) => {
    for (const [sock, subs] of subsBySocket) {
      if (sock.readyState !== WebSocket.OPEN) continue;
      for (const [subId, filters] of subs) {
        if (filters.some((f) => matchesFilter(ev, f))) {
          sock.send(JSON.stringify(["EVENT", subId, ev]));
        }
      }
    }
  };

  wss.on("connection", (ws) => {
    const subs = new Map<string, Record<string, unknown>[]>();
    subsBySocket.set(ws, subs);
    ws.on("close", () => subsBySocket.delete(ws));
    ws.on("message", (data) => {
      let msg: unknown;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!Array.isArray(msg)) return;
      const [type, ...rest] = msg as [string, ...unknown[]];
      if (type === "EVENT" && rest[0] && typeof rest[0] === "object") {
        const ev = rest[0] as Event;
        if (verifyEvent(ev)) {
          store.push(ev);
          ws.send(JSON.stringify(["OK", ev.id, true, ""]));
          broadcast(ev);
        } else {
          ws.send(JSON.stringify(["OK", ev.id, false, "invalid sig"]));
        }
      } else if (type === "REQ" && typeof rest[0] === "string") {
        const subId = rest[0];
        const filters = (rest.slice(1) as Record<string, unknown>[]).filter(Boolean);
        subs.set(subId, filters.length > 0 ? filters : [{}]);
        for (const ev of store) {
          if (filters.length === 0 || filters.some((f) => matchesFilter(ev, f))) {
            ws.send(JSON.stringify(["EVENT", subId, ev]));
          }
        }
        ws.send(JSON.stringify(["EOSE", subId]));
      } else if (type === "CLOSE" && typeof rest[0] === "string") {
        subs.delete(rest[0]);
      }
    });
  });

  await new Promise<void>((resolve) => wss.once("listening", () => resolve()));
  const addr = wss.address();
  if (!addr || typeof addr === "string") throw new Error("unexpected ws address");

  return {
    url: `ws://127.0.0.1:${addr.port}`,
    store,
    publish: (ev: Event) => {
      store.push(ev);
      broadcast(ev);
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const sock of subsBySocket.keys()) sock.terminate();
        wss.close(() => resolve());
      }),
  };
}

function signKind(
  sk: Uint8Array,
  kind: number,
  tags: string[][],
  content = "",
  createdAt = 1_750_000_000,
): Event {
  return finalizeEvent(
    { kind, created_at: createdAt, tags, content } as EventTemplate,
    sk,
  );
}

function makeModel(
  sk: Uint8Array,
  modelId: string,
  title: string,
  infoHashHex: string,
  createdAt: number,
): ParsedModelEvent {
  const ev = createModelEvent(
    {
      modelId,
      title,
      infoHashHex,
      files: [{ name: "model.gguf", size: 1024, sha256: "f".repeat(64) }],
      createdAt,
    },
    sk,
  );
  const parsed = parseModelEvent(ev);
  if (!parsed) throw new Error("failed to parse test model");
  return parsed;
}

describe("CLI nostr-social-graph integration", () => {
  it("enforces Tor .onion and loopback relay isolation", () => {
    expect(socialRelaysFor(["ws://127.0.0.1:7777"])).toEqual(["ws://127.0.0.1:7777"]);
    expect(socialRelaysFor(["ws://abc123.onion/relay"])).toEqual(["ws://abc123.onion/relay"]);
    expect(socialRelaysFor(["wss://relay.nostrface.co"], true)).toEqual([
      "wss://relay.nostrface.co",
    ]);
    const clearnet = socialRelaysFor(["wss://relay.nostrface.co"], false);
    expect(clearnet).toContain("wss://relay.nostrface.co");
    expect(clearnet).toContain("wss://relay.damus.io");
  });

  it("bootstraps from verified bundled snapshot and defeats d-tag hijacking in selectModelEvent", async () => {
    const cacheDir = await makeFixtureDir("wot-cache");
    cleanups.push(() => rm(cacheDir, { recursive: true, force: true }));

    const sg = await loadCliSocialGraph({ cacheDir, autoSync: false });
    expect(sg).not.toBeNull();
    expect(sg!.source).toBe("bundled");
    expect(sg!.root).toBe(DEFAULT_SOCIAL_GRAPH_ROOT);
    expect(sg!.stats().users).toBeGreaterThan(1000);

    const rootSk = generateSecretKey();
    const rootPk = getPublicKey(rootSk);
    const friendSk = generateSecretKey();
    const friendPk = getPublicKey(friendSk);
    const fofSk = generateSecretKey();
    const fofPk = getPublicKey(fofSk);
    const attackerSk = generateSecretKey();
    const mutedSk = generateSecretKey();
    const mutedPk = getPublicKey(mutedSk);

    const graph = new SocialGraph(rootPk);
    graph.handleEvent(signKind(rootSk, 3, [["p", friendPk]], "", 1_750_000_010), true);
    graph.handleEvent(signKind(rootSk, 10000, [["p", mutedPk]], "", 1_750_000_010), true);
    graph.handleEvent(signKind(friendSk, 3, [["p", fofPk]], "", 1_750_000_011), true);
    graph.recalculateFollowDistances();

    const customSg = new CliSocialGraph(
      graph,
      {
        root: rootPk,
        pinnedFollows: [],
        localMutes: [],
        maxDistance: null,
        hideOvermuted: true,
        overmuteThreshold: 1,
        lastSyncedAt: null,
        syncedRoot: rootPk,
      },
      {
        cacheDir,
        source: "injected",
        rootedAtUser: true,
        maxDistance: null,
        includeOvermuted: false,
      },
    );

    const legitimate = makeModel(friendSk, "acme/llama-8b", "Legit Llama 8B", "1".repeat(40), 1_750_000_100);
    const fofModel = makeModel(fofSk, "acme/llama-8b", "FoF Llama 8B", "2".repeat(40), 1_750_000_200);
    const attacker = makeModel(attackerSk, "acme/llama-8b", "Hijacked Llama 8B", "3".repeat(40), 1_750_000_999);
    const muted = makeModel(mutedSk, "acme/llama-8b", "Muted Spam", "4".repeat(40), 1_750_001_500);

    // Even though attacker & muted have newer timestamps, direct follow wins
    const { selected, filteredOut } = selectModelEvent([attacker, muted, fofModel, legitimate], {
      modelId: "acme/llama-8b",
      socialGraph: customSg,
    });
    expect(selected?.event.pubkey).toBe(friendPk);
    expect(filteredOut).toBe(1); // muted excluded

    // Without WoT, newest timestamp (muted) wins
    const noWot = selectModelEvent([attacker, muted, fofModel, legitimate], {
      modelId: "acme/llama-8b",
      socialGraph: null,
    });
    expect(noWot.selected?.event.pubkey).toBe(mutedPk);
  });

  it("syncs user kind:3/10000 + 2nd-hop on start, persists disk cache, and applies live updates", async () => {
    const relay = await startLiveRelay();
    cleanups.push(relay.close);
    const cacheDir = await makeFixtureDir("wot-live");
    cleanups.push(() => rm(cacheDir, { recursive: true, force: true }));

    const meSk = generateSecretKey();
    const mePk = getPublicKey(meSk);
    const aliceSk = generateSecretKey();
    const alicePk = getPublicKey(aliceSk);
    const bobSk = generateSecretKey();
    const bobPk = getPublicKey(bobSk);
    const charlieSk = generateSecretKey();
    const charliePk = getPublicKey(charlieSk);
    const spammerSk = generateSecretKey();
    const spammerPk = getPublicKey(spammerSk);

    // Seed relay with root's kind:3 (following Alice), Alice's kind:3 (following Bob), and profiles
    relay.publish(signKind(meSk, 3, [["p", alicePk]], "", 1_750_000_100));
    relay.publish(signKind(aliceSk, 3, [["p", bobPk]], "", 1_750_000_100));
    relay.publish(
      signKind(
        aliceSk,
        0,
        [],
        JSON.stringify({ display_name: "Alice Labs", name: "alice" }),
        1_750_000_100,
      ),
    );
    relay.publish(
      signKind(
        bobSk,
        0,
        [],
        JSON.stringify({ name: "bob-weights" }),
        1_750_000_100,
      ),
    );

    // Publish models from Alice (distance 1), Bob (distance 2), and Spammer (newer hijack!)
    relay.publish(
      createModelEvent(
        {
          modelId: "org/qwen-mini",
          title: "Qwen Mini Official",
          infoHashHex: "a".repeat(40),
          files: [{ name: "qwen.gguf", size: 2048, sha256: "e".repeat(64) }],
          createdAt: 1_750_000_200,
        },
        aliceSk,
      ),
    );
    relay.publish(
      createModelEvent(
        {
          modelId: "org/qwen-mini",
          title: "Qwen Mini Hijack",
          infoHashHex: "b".repeat(40),
          files: [{ name: "qwen.gguf", size: 2048, sha256: "d".repeat(64) }],
          createdAt: 1_750_000_900,
        },
        spammerSk,
      ),
    );
    relay.publish(
      createModelEvent(
        {
          modelId: "bob/qwen-ft",
          title: "Qwen Fine-Tune",
          infoHashHex: "c".repeat(40),
          files: [{ name: "ft.gguf", size: 4096, sha256: "c".repeat(64) }],
          createdAt: 1_750_000_300,
        },
        bobSk,
      ),
    );

    // 1. Load graph rooted at meNsec -> auto-syncs kind:3 + 2nd-hop and saves disk cache
    const sg = await loadCliSocialGraph({
      relays: [relay.url],
      nsec: nip19.nsecEncode(meSk),
      cacheDir,
      noPublicRelays: true,
    });
    expect(sg).not.toBeNull();
    expect(sg!.rootedAtUser).toBe(true);
    expect(sg!.getRelation(alicePk).distance).toBe(1);
    expect(sg!.getRelation(bobPk).distance).toBe(2);
    expect(sg!.getRelation(spammerPk).distance).toBeNull();
    expect(existsSync(path.join(cacheDir, "social-graph.bin"))).toBe(true);

    // 2. Subsequent load hydrates directly from cached binary on disk
    const cachedSg = await loadCliSocialGraph({
      relays: [relay.url],
      root: mePk,
      cacheDir,
      autoSync: false,
    });
    expect(cachedSg!.source).toBe("disk");
    expect(cachedSg!.getRelation(alicePk).distance).toBe(1);
    expect(cachedSg!.getRelation(bobPk).distance).toBe(2);

    // 3. `runInfo` picks Alice over newer Spammer and includes resolved kind:0 publisherName
    let infoOut = "";
    const infoRc = await runInfo("org/qwen-mini", [relay.url], (s) => (infoOut += s), {
      socialGraph: sg,
      wot: { cacheDir, noPublicRelays: true },
    });
    expect(infoRc).toBe(0);
    const infoJson = JSON.parse(infoOut);
    expect(infoJson.pubkey).toBe(alicePk);
    expect(infoJson.publisherName).toBe("Alice Labs");
    expect(infoJson.social.distance).toBe(1);

    // 4. `runSearch` ranks distance 1 (Alice) -> distance 2 (Bob) -> unconnected (Spammer) with publisher names
    let searchOut = "";
    const searchRc = await runSearch("qwen", [relay.url], (s) => (searchOut += s), {
      socialGraph: sg,
      wot: { cacheDir, noPublicRelays: true },
    });
    expect(searchRc).toBe(0);
    const searchJson = JSON.parse(searchOut);
    expect(searchJson.results.map((r: { pubkey: string }) => r.pubkey)).toEqual([
      alicePk,
      bobPk,
      spammerPk,
    ]);
    expect(searchJson.results[0].publisherName).toBe("Alice Labs");
    expect(searchJson.results[1].publisherName).toBe("bob-weights");

    // 5. Live root subscription ingests kind:3 follow (Charlie) + kind:10000 mute (Spammer) after EOSE
    let liveUpdates = 0;
    const liveSub = sg!.startLiveRootSubscription([relay.url], {
      noPublicRelays: true,
      persist: false,
      onUpdate: () => {
        liveUpdates += 1;
      },
    });
    cleanups.push(async () => liveSub.stop());
    expect(await liveSub.waitForEose(3000)).toBe(true);

    relay.publish(
      signKind(meSk, 3, [["p", alicePk], ["p", charliePk]], "", 1_750_001_000),
    );
    relay.publish(signKind(meSk, 10000, [["p", spammerPk]], "", 1_750_001_001));

    await new Promise((r) => setTimeout(r, 150));
    expect(liveUpdates).toBeGreaterThanOrEqual(2);
    expect(sg!.getRelation(charliePk).distance).toBe(1);
    expect(sg!.getRelation(spammerPk).isMuted).toBe(true);
    expect(sg!.shouldHideAuthor(spammerPk)).toBe(true);

    // 6. Torznab server respects the live WoT state (hides muted Spammer, ranks Alice ahead of Bob)
    const torznab = await runTorznabServer({
      port: 0,
      relays: [relay.url],
      json: true,
      socialGraph: sg,
    });
    cleanups.push(torznab.close);
    const resp = await fetch(`${torznab.url}?t=search&q=qwen`);
    const body = (await resp.json()) as {
      ok: boolean;
      results: { pubkey: string; socialDistance: number }[];
    };
    expect(body.ok).toBe(true);
    expect(body.results.map((r) => r.pubkey)).toEqual([alicePk, bobPk]);
    expect(body.results[0].socialDistance).toBe(1);
    expect(body.results[1].socialDistance).toBe(2);

    // 7. `pickPledgeModels` and `filterEligibleEvents` exclude muted Spammer
    const pledgePlan = pickPledgeModels(
      [
        {
          modelId: "spam/malware",
          infoHashHex: "9".repeat(40),
          totalSize: 100 * 1024 * 1024,
          seeders: 1,
          leechers: 5,
          hashesPublished: true,
          pubkey: spammerPk,
        },
        {
          modelId: "org/qwen-mini",
          infoHashHex: "a".repeat(40),
          totalSize: 100 * 1024 * 1024,
          seeders: 1,
          leechers: 2,
          hashesPublished: true,
          pubkey: alicePk,
        },
      ],
      500 * 1024 * 1024,
      new Set(),
      sg,
    );
    expect(pledgePlan.picked.map((p) => p.modelId)).toEqual(["org/qwen-mini"]);
    expect(pledgePlan.filteredOut).toBe(1);

    const eligible = filterEligibleEvents(
      [
        makeModel(spammerSk, "spam/malware", "Malware", "8".repeat(40), 1_750_000_500),
        makeModel(aliceSk, "org/qwen-mini", "Official", "7".repeat(40), 1_750_000_400),
      ],
      { socialGraph: sg },
    );
    expect(eligible.map((e) => e.event.pubkey)).toEqual([alicePk]);
  });

  it("supports nf wot subcommands (root, follow, mute, check, status, publish)", async () => {
    const relay = await startLiveRelay();
    cleanups.push(relay.close);
    const cacheDir = await makeFixtureDir("wot-cmd");
    cleanups.push(() => rm(cacheDir, { recursive: true, force: true }));

    const meSk = generateSecretKey();
    const meNsec = nip19.nsecEncode(meSk);
    const targetSk = generateSecretKey();
    const targetPk = getPublicKey(targetSk);
    const targetNpub = nip19.npubEncode(targetPk);

    let out = "";
    const rcFollow = await runWot(
      {
        action: "follow",
        target: targetNpub,
        relays: [relay.url],
        nsec: meNsec,
        publish: true,
        noPublicRelays: true,
        cacheDir,
      },
      (s) => (out += s),
    );
    expect(rcFollow).toBe(0);
    const followJson = JSON.parse(out);
    expect(followJson.ok).toBe(true);
    expect(followJson.relation.isFollowed).toBe(true);
    expect(followJson.published.kind).toBe(3);
    expect(followJson.published.accepted).toBe(true);

    out = "";
    const rcCheck = await runWot(
      {
        action: "check",
        target: targetPk,
        relays: [relay.url],
        nsec: meNsec,
        noPublicRelays: true,
        cacheDir,
      },
      (s) => (out += s),
    );
    expect(rcCheck).toBe(0);
    const checkJson = JSON.parse(out);
    expect(checkJson.distance).toBe(1);
    expect(checkJson.hidden).toBe(false);

    out = "";
    const rcMute = await runWot(
      {
        action: "mute",
        target: targetPk,
        relays: [relay.url],
        nsec: meNsec,
        noPublicRelays: true,
        cacheDir,
      },
      (s) => (out += s),
    );
    expect(rcMute).toBe(0);
    expect(JSON.parse(out).relation.isMuted).toBe(true);

    out = "";
    const rcStatus = await runWot(
      {
        action: "status",
        relays: [relay.url],
        nsec: meNsec,
        noPublicRelays: true,
        cacheDir,
      },
      (s) => (out += s),
    );
    expect(rcStatus).toBe(0);
    const statusJson = JSON.parse(out);
    expect(statusJson.ok).toBe(true);
    expect(statusJson.localMutes).toBe(1);
  });
});
