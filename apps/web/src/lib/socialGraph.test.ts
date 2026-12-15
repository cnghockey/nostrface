import { describe, it, expect, beforeEach } from "vitest";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type Event,
  type EventTemplate,
} from "nostr-tools";
import { SocialGraph, type NostrEvent as SocialGraphEvent } from "nostr-social-graph";
import {
  verifyMobileGraphSnapshot,
  type MobileGraphReceipt,
} from "nostr-social-graph/mobileGraphSnapshot";
import type { ParsedModelEvent, RelaySocket } from "@nostrface/core";
import {
  SNAPSHOT_ROOT,
  __setSocialGraphForTest,
  getSocialGraphSnapshot,
  getSocialRelation,
  getTrustedAuthoritySet,
  observeSocialGraphEvent,
  resolveSocialBadgeState,
  shouldHideAuthor,
  startLiveRootSubscription,
} from "./socialGraph";
import { saveFollows, saveMutes, saveSocialGraphSettings } from "./store";
import {
  applyFacets,
  readFacetState,
  wotCounts,
  writeFacetState,
  type Row,
} from "./facets";
import { NO_HEALTH } from "./health";

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function sign(sk: Uint8Array, kind: number, tags: string[][], createdAt = 1_750_000_000): Event {
  return finalizeEvent(
    { kind, created_at: createdAt, tags, content: "" } as EventTemplate,
    sk,
  );
}

function fakeModel(pubkey: string, id: string, title: string, createdAt = 1_750_000_000): ParsedModelEvent {
  return {
    event: {
      id: id.padEnd(64, "0"),
      pubkey,
      created_at: createdAt,
      kind: 2003,
      tags: [],
      content: "",
      sig: "",
    },
    title,
    modelId: `org/${title.toLowerCase().replace(/\s+/g, "-")}`,
    infoHashHex: id.padEnd(40, "a"),
    type: "model",
    formats: ["gguf"],
    totalSize: 1024 ** 3,
    trackers: [],
    files: [{ name: "model.gguf", size: 1024 ** 3, sha256: "f".repeat(64) }],
    webSeeds: [],
    webSeedEntries: [],
    ipfsCids: [],
    categories: [],
    description: "",
  };
}

beforeEach(() => {
  Object.defineProperty(globalThis, "localStorage", {
    value: makeMemoryStorage(),
    configurable: true,
    writable: true,
  });
  saveFollows([]);
  saveMutes([]);
  saveSocialGraphSettings({
    customRoot: null,
    publicGraphSnapshot: false,
    relayGraphSync: false,
    hideOvermuted: true,
  });
  __setSocialGraphForTest(null);
});

describe("bundled nostr-social-graph bootstrap snapshot", () => {
  it("verifies offline checksum, counts, and root with verifyMobileGraphSnapshot", async () => {
    const require = createRequire(import.meta.url);
    const binPath = require.resolve("nostr-social-graph/data/socialGraph.bin");
    const jsonPath = require.resolve("nostr-social-graph/data/socialGraph.json");
    const [binBytes, receiptRaw] = await Promise.all([
      readFile(binPath),
      readFile(jsonPath, "utf8"),
    ]);
    const receipt = JSON.parse(receiptRaw) as MobileGraphReceipt;
    const graph = await verifyMobileGraphSnapshot(new Uint8Array(binBytes), receipt);
    expect(graph.getRoot()).toBe(SNAPSHOT_ROOT);
    const size = graph.size();
    expect(size.users).toBe(receipt.users);
    expect(size.follows).toBe(receipt.follows);
    expect(size.mutes).toBe(receipt.mutes);
    expect(size.users).toBeGreaterThan(20_000);
  });
});

describe("socialGraph relations, nondelegated authority, and overmute filtering", () => {
  it("ignores bundled follow paths and network mutes without a selected root", () => {
    const root = generateSecretKey();
    const friend = generateSecretKey();
    const target = getPublicKey(generateSecretKey());
    const graph = new SocialGraph(getPublicKey(root));
    graph.handleEvent([
      sign(root, 3, [["p", getPublicKey(friend)]]),
      sign(friend, 10000, [["p", target]]),
    ] as unknown as SocialGraphEvent[], true);
    __setSocialGraphForTest(graph);
    expect(graph.isOvermuted(target)).toBe(true);
    expect(getSocialGraphSnapshot().stats.root).toBeNull();
    expect(getSocialGraphSnapshot().stats.distances).toEqual([]);
    expect(getSocialRelation(getPublicKey(root)).distance).toBeNull();
    expect(getSocialRelation(getPublicKey(friend)).distance).toBeNull();
    expect(shouldHideAuthor(target)).toBe(false);
    expect(getTrustedAuthoritySet().size).toBe(0);
    saveFollows([getPublicKey(friend)]);
    saveMutes([target]);
    expect(getSocialRelation(getPublicKey(friend)).distance).toBe(1);
    expect(shouldHideAuthor(target)).toBe(true);
    __setSocialGraphForTest(graph, { nip07Pubkey: getPublicKey(friend), rootMode: "none" });
    expect(getSocialRelation(getPublicKey(friend)).description).toBe("You");
    __setSocialGraphForTest(graph, { rootMode: "custom" });
    expect(getSocialRelation(getPublicKey(root)).description).toBe("Selected graph root");
    expect(getSocialRelation(getPublicKey(friend)).isGraphFollow).toBe(true);
  });

  it("computes distances 0/1/2/3, followedByFriends, and Iris badge states", async () => {
    const skRoot = generateSecretKey();
    const skAlice = generateSecretKey();
    const skBob = generateSecretKey();
    const skCarol = generateSecretKey();
    const skSpammer = generateSecretKey();
    const skStranger = generateSecretKey();

    const pkRoot = getPublicKey(skRoot);
    const pkAlice = getPublicKey(skAlice);
    const pkBob = getPublicKey(skBob);
    const pkCarol = getPublicKey(skCarol);
    const pkSpammer = getPublicKey(skSpammer);
    const pkStranger = getPublicKey(skStranger);

    const graph = new SocialGraph(pkRoot);
    const events: Event[] = [
      sign(skRoot, 3, [["p", pkAlice]]),
      sign(skAlice, 3, [["p", pkBob]]),
      sign(skBob, 3, [["p", pkCarol]]),
      // Alice mutes Spammer (distance-1 mute > 0 follows => overmuted)
      sign(skAlice, 10000, [["p", pkSpammer]]),
    ];
    graph.handleEvent(events as unknown as SocialGraphEvent[], true);
    await graph.recalculateFollowDistances();

    __setSocialGraphForTest(graph, { nip07Pubkey: pkRoot, rootMode: "nip07" });

    const rRoot = getSocialRelation(pkRoot);
    expect(rRoot.distance).toBe(0);
    expect(rRoot.badgeState).toBe("self");
    expect(rRoot.isTrustedAuthority).toBe(true);

    const rAlice = getSocialRelation(pkAlice);
    expect(rAlice.distance).toBe(1);
    expect(rAlice.isGraphFollow).toBe(true);
    expect(rAlice.isFollowed).toBe(true);
    expect(rAlice.badgeState).toBe("following");
    expect(rAlice.isTrustedAuthority).toBe(true);

    const rBob = getSocialRelation(pkBob);
    expect(rBob.distance).toBe(2);
    expect(rBob.followedByFriends).toEqual([pkAlice]);
    expect(rBob.followedByFriendsCount).toBe(1);
    expect(rBob.badgeState).toBe("friend");
    // Nondelegated authority: 2nd-hop friend does NOT get trusted health-reporter authority
    expect(rBob.isTrustedAuthority).toBe(false);

    const rCarol = getSocialRelation(pkCarol);
    expect(rCarol.distance).toBe(3);
    expect(rCarol.badgeState).toBeNull();
    expect(rCarol.isTrustedAuthority).toBe(false);

    const rSpammer = getSocialRelation(pkSpammer);
    expect(rSpammer.isOvermuted).toBe(true);
    expect(rSpammer.badgeState).toBe("warning");
    expect(shouldHideAuthor(pkSpammer)).toBe(true);

    const rStranger = getSocialRelation(pkStranger);
    expect(rStranger.distance).toBeNull();
    expect(rStranger.badgeState).toBeNull();
    expect(shouldHideAuthor(pkStranger)).toBe(false);

    // Nondelegated trusted authority set includes root + Alice, never Bob or Spammer
    const trusted = getTrustedAuthoritySet();
    expect(trusted.has(pkRoot)).toBe(true);
    expect(trusted.has(pkAlice)).toBe(true);
    expect(trusted.has(pkBob)).toBe(false);
    expect(trusted.has(pkSpammer)).toBe(false);

    // Local follow overrides overmute and grants direct follow + authority
    saveFollows([pkSpammer]);
    const rSpammerFollowed = getSocialRelation(pkSpammer);
    expect(rSpammerFollowed.isLocalFollow).toBe(true);
    expect(rSpammerFollowed.distance).toBe(1);
    expect(rSpammerFollowed.isOvermuted).toBe(false);
    expect(shouldHideAuthor(pkSpammer)).toBe(false);

    // Local mute hides author and revokes trusted authority
    saveMutes([pkAlice]);
    const rAliceMuted = getSocialRelation(pkAlice);
    expect(rAliceMuted.isMuted).toBe(true);
    expect(rAliceMuted.badgeState).toBe("muted");
    expect(rAliceMuted.isTrustedAuthority).toBe(false);
    expect(shouldHideAuthor(pkAlice)).toBe(true);
    expect(getTrustedAuthoritySet().has(pkAlice)).toBe(false);
  });

  it("ingests verified kind-1984 NIP-56 reports and kind-5 deletions live", async () => {
    const skRoot = generateSecretKey();
    const skTarget = generateSecretKey();
    const pkRoot = getPublicKey(skRoot);
    const pkTarget = getPublicKey(skTarget);

    const graph = new SocialGraph(pkRoot);
    __setSocialGraphForTest(graph, { nip07Pubkey: pkRoot, rootMode: "nip07" });

    const beforeVersion = getSocialGraphSnapshot().version;
    const report = sign(skRoot, 1984, [["p", pkTarget, "spam"]], 1_750_000_100);
    expect(observeSocialGraphEvent(report)).toBe(true);
    expect(getSocialGraphSnapshot().version).toBeGreaterThan(beforeVersion);
    expect(getSocialRelation(pkTarget).isOvermuted).toBe(true);

    // NIP-09 deletion of the report clears the negative edge
    const deletion = sign(skRoot, 5, [["e", report.id], ["k", "1984"]], 1_750_000_200);
    expect(observeSocialGraphEvent(deletion)).toBe(true);
    expect(getSocialRelation(pkTarget).isOvermuted).toBe(false);
  });

  it("matches exact Iris SocialDistanceBadge thresholds (>10 friends -> trusted)", () => {
    expect(
      resolveSocialBadgeState({ distance: 2, followedByFriendsCount: 10, muted: false, overmuted: false }),
    ).toBe("friend");
    expect(
      resolveSocialBadgeState({ distance: 2, followedByFriendsCount: 11, muted: false, overmuted: false }),
    ).toBe("trusted");
    expect(
      resolveSocialBadgeState({ distance: 1, followedByFriendsCount: 0, muted: true, overmuted: false }),
    ).toBe("muted");
    expect(
      resolveSocialBadgeState({ distance: 3, followedByFriendsCount: 0, muted: false, overmuted: true }),
    ).toBe("warning");
  });
});

describe("facets WoT filtering and social graph sorting", () => {
  it("filters by wot scope, round-trips URL params, and ranks closer hops higher", async () => {
    const skRoot = generateSecretKey();
    const skHop1 = generateSecretKey();
    const skHop2 = generateSecretKey();
    const skUnknown = generateSecretKey();

    const pkRoot = getPublicKey(skRoot);
    const pkHop1 = getPublicKey(skHop1);
    const pkHop2 = getPublicKey(skHop2);
    const pkUnknown = getPublicKey(skUnknown);

    const graph = new SocialGraph(pkRoot);
    graph.handleEvent(
      [
        sign(skRoot, 3, [["p", pkHop1]]),
        sign(skHop1, 3, [["p", pkHop2]]),
      ] as unknown as SocialGraphEvent[],
      true,
    );
    await graph.recalculateFollowDistances();
    __setSocialGraphForTest(graph, { nip07Pubkey: pkRoot, rootMode: "nip07" });

    const rows: Row[] = [
      { m: fakeModel(pkUnknown, "1", "Llama Model", 1_750_000_300), health: NO_HEALTH, social: getSocialRelation(pkUnknown) },
      { m: fakeModel(pkHop2, "2", "Llama Model", 1_750_000_200), health: NO_HEALTH, social: getSocialRelation(pkHop2) },
      { m: fakeModel(pkHop1, "3", "Llama Model", 1_750_000_100), health: NO_HEALTH, social: getSocialRelation(pkHop1) },
    ];

    const baseState = readFacetState(new URLSearchParams("q=llama&wot=network&sort=trust"));
    expect(baseState.wot).toBe("network");
    expect(baseState.sort).toBe("trust");
    expect(writeFacetState(baseState).toString()).toBe("q=llama&wot=network&sort=trust");

    const counts = wotCounts(rows, baseState);
    expect(counts).toEqual({ all: 3, follows: 1, network: 2, extended: 2 });

    const filtered = applyFacets(rows, baseState);
    expect(filtered.map((r) => r.m.event.pubkey)).toEqual([pkHop1, pkHop2]);

    // Relevance tie-breaker puts closer social distance ahead of newer unknown publisher
    const allRel = applyFacets(rows, readFacetState(new URLSearchParams("q=llama")));
    expect(allRel.map((r) => r.m.event.pubkey)).toEqual([pkHop1, pkHop2, pkUnknown]);
  });
});

describe("live root kind:3 / kind:10000 subscription", () => {
  it("loads own follow list on start, re-roots graph, backfills 2nd hop, and applies live updates after EOSE", async () => {
    const skViewer = generateSecretKey();
    const skAlice = generateSecretKey();
    const skBob = generateSecretKey();
    const skCarol = generateSecretKey();
    const skSpammer = generateSecretKey();

    const pkViewer = getPublicKey(skViewer);
    const pkAlice = getPublicKey(skAlice);
    const pkBob = getPublicKey(skBob);
    const pkCarol = getPublicKey(skCarol);
    const pkSpammer = getPublicKey(skSpammer);

    // Simulate a connected viewer while the bundled graph is still loading.
    const graph = new SocialGraph(SNAPSHOT_ROOT);
    __setSocialGraphForTest(graph, { nip07Pubkey: pkViewer, rootMode: "none" });

    const initialFollows = sign(skViewer, 3, [["p", pkAlice]], 1_750_000_100);
    const aliceFollows = sign(skAlice, 3, [["p", pkBob]], 1_750_000_100);
    const liveFollowUpdate = sign(skViewer, 3, [["p", pkCarol]], 1_750_000_200);
    const liveMuteUpdate = sign(skViewer, 10000, [["p", pkSpammer]], 1_750_000_250);

    let liveSocket: RelaySocket | null = null;
    let liveSubId = "";

    const socketFactory = () => {
      const ws: RelaySocket = {
        send(raw: string) {
          const msg = JSON.parse(raw);
          if (msg[0] !== "REQ") return;
          const [subId, filter] = [msg[1] as string, msg[2] as { kinds?: number[]; authors?: string[] }];
          if (filter.authors?.includes(pkViewer)) {
            liveSocket = ws;
            liveSubId = subId;
            queueMicrotask(() => {
              ws.onmessage?.({ data: JSON.stringify(["EVENT", subId, initialFollows]) });
              ws.onmessage?.({ data: JSON.stringify(["EOSE", subId]) });
            });
          } else if (filter.authors?.includes(pkAlice)) {
            queueMicrotask(() => {
              ws.onmessage?.({ data: JSON.stringify(["EVENT", subId, aliceFollows]) });
              ws.onmessage?.({ data: JSON.stringify(["EOSE", subId]) });
            });
          } else {
            queueMicrotask(() => {
              ws.onmessage?.({ data: JSON.stringify(["EOSE", subId]) });
            });
          }
        },
        close() {},
      };
      queueMicrotask(() => ws.onopen?.({}));
      return ws;
    };

    const handle = await startLiveRootSubscription(pkViewer, {
      relays: ["wss://mock.social.relay"],
      socketFactory,
    });
    expect(handle.connectedRelays).toEqual(["wss://mock.social.relay"]);

    // Wait for initial kind:3 delivery + re-root + 2nd-hop backfill timer (400ms)
    await new Promise((r) => setTimeout(r, 550));

    const snap1 = getSocialGraphSnapshot();
    expect(snap1.stats.liveSubscribed).toBe(true);
    expect(snap1.stats.root).toBe(pkViewer);
    expect(snap1.stats.rootMode).toBe("nip07");
    expect(getSocialRelation(pkAlice).distance).toBe(1);
    expect(getSocialRelation(pkAlice).badgeState).toBe("following");
    expect(getSocialRelation(pkBob).distance).toBe(2);
    expect(getSocialRelation(pkBob).followedByFriends).toEqual([pkAlice]);

    // Now push a LIVE kind:3 replacement + LIVE kind:10000 mute AFTER EOSE
    expect(liveSocket).not.toBeNull();
    liveSocket!.onmessage?.({ data: JSON.stringify(["EVENT", liveSubId, liveFollowUpdate]) });
    liveSocket!.onmessage?.({ data: JSON.stringify(["EVENT", liveSubId, liveMuteUpdate]) });
    await new Promise((r) => setTimeout(r, 50));

    expect(getSocialRelation(pkCarol).distance).toBe(1);
    expect(getSocialRelation(pkCarol).isGraphFollow).toBe(true);
    expect(getSocialRelation(pkAlice).distance).toBeNull();
    expect(getSocialRelation(pkSpammer).isMuted).toBe(true);
    expect(shouldHideAuthor(pkSpammer)).toBe(true);

    handle.close();
    expect(getSocialGraphSnapshot().stats.liveSubscribed).toBe(false);
  });
});
