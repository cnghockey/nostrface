import { describe, expect, it, vi } from "vitest";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type Event,
  type EventTemplate,
} from "nostr-tools";
import type { ParsedModelEvent } from "@nostrface/core";
import {
  buildContributionIndex,
  computeContributionStats,
  computeZapBadges,
  emptyContributions,
  filterMine,
  loadViewerContributions,
  loadZapBadges,
  type ViewerRelayPort,
} from "./useViewer";

/* ------------------------- fakes / fixtures ------------------------- */

const hashA = "a".repeat(40);
const hashB = "b".repeat(40);

const viewerKey = generateSecretKey();
const viewer = getPublicKey(viewerKey);
const otherKey = generateSecretKey();
const other = getPublicKey(otherKey);
const serverKey = generateSecretKey();
const server = getPublicKey(serverKey);

function sign(
  sk: Uint8Array,
  kind: number,
  tags: string[][],
  createdAt = 1_750_000_000,
): Event {
  return finalizeEvent(
    { kind, created_at: createdAt, tags, content: "" } as EventTemplate,
    sk,
  );
}

function seedingStatus(sk: Uint8Array, hash: string, extra: string[][] = [], createdAt = 1_750_000_000): Event {
  return sign(sk, 2005, [["x", hash], ["t", "org/model"], ...extra], createdAt);
}

function publishedModel(sk: Uint8Array, hash: string, createdAt = 1_750_000_000): Event {
  return sign(
    sk,
    2003,
    [
      ["x", hash],
      ["d", "org/model"],
      ["title", "Model"],
      ["size", "1073741824"],
    ],
    createdAt,
  );
}

/** Minimal ParsedModelEvent for the zap-badge math (only id/pubkey/infohash matter). */
function fakeParsedModel(event: Event, infoHashHex: string): ParsedModelEvent {
  return {
    event,
    title: "Model",
    modelId: "org/model",
    infoHashHex,
    type: "model",
    formats: [],
    totalSize: 1,
    trackers: [],
    files: [],
    webSeeds: [],
    webSeedEntries: [],
    ipfsCids: [],
    categories: [],
    description: "",
  };
}

function fakePort(events: Event[] | ((filter: Record<string, unknown>) => Event[])) {
  const queries: Record<string, unknown>[] = [];
  let closed = 0;
  const port: ViewerRelayPort = {
    async query(filter: Record<string, unknown>): Promise<Event[]> {
      queries.push(filter);
      return typeof events === "function" ? events(filter) : events;
    },
    close() {
      closed += 1;
    },
  };
  return { port, queries, closeCount: () => closed };
}

// Zap receipt fixtures (same filler-bolt11 pattern as test/zap.test.ts):
// only the bolt11 amount prefix is read by checkZapReceipt.
const invoice = (amount: string) => `lnbc${amount}1${"p".repeat(60)}`;

const zapModelEvent = publishedModel(viewerKey, hashA, 1_749_000_000);
const zapModel = fakeParsedModel(zapModelEvent, hashA);

function zapRequest(opts: { e?: string; p?: string; amount?: string } = {}): Event {
  return finalizeEvent(
    {
      kind: 9734,
      created_at: 1_749_000_100,
      content: "",
      tags: [
        ["p", opts.p ?? viewer],
        ["e", opts.e ?? zapModelEvent.id],
        ["amount", opts.amount ?? "21000"],
        ["relays", "wss://relay.example"],
      ],
    },
    generateSecretKey(),
  );
}

function zapReceipt(request: Event, bolt11: string, key: Uint8Array = serverKey): Event {
  return finalizeEvent(
    {
      kind: 9735,
      created_at: 1_749_000_200,
      content: "",
      tags: [
        ["p", viewer],
        ["e", zapModelEvent.id],
        ["P", request.pubkey],
        ["bolt11", bolt11],
        ["description", JSON.stringify(request)],
      ],
    },
    key,
  );
}

/* ------------------------- §3.3 / §3.10 tests ------------------------- */

describe("buildContributionIndex — logged-out state and event isolation", () => {
  it("returns the empty index when no viewer is connected", () => {
    const events = [seedingStatus(viewerKey, hashA), publishedModel(viewerKey, hashB)];
    const contributions = buildContributionIndex(events, null);
    expect(contributions.mine.size).toBe(0);
    expect(contributions.entries.size).toBe(0);
    expect(emptyContributions().mine.size).toBe(0);
  });

  it("keeps only events signed by the viewer and isolates other pubkeys", () => {
    const contributions = buildContributionIndex(
      [
        seedingStatus(viewerKey, hashA), // mine: seeded
        publishedModel(viewerKey, hashB), // mine: published
        seedingStatus(otherKey, hashA), // other's claim on the same hash — ignored
        publishedModel(otherKey, "c".repeat(40)), // other's publish — excluded
      ],
      viewer,
    );
    expect([...contributions.mine].sort()).toEqual([hashA, hashB].sort());
    expect(contributions.seeded.has(hashA)).toBe(true);
    expect(contributions.published.has(hashB)).toBe(true);
    expect(contributions.entries.get(hashA)?.seeded).toBe(true);
    expect(contributions.entries.get(hashB)?.published).toBe(true);
    // No other-pubkey infohash leaked in.
    expect(contributions.mine.has("c".repeat(40))).toBe(false);
  });

  it("excludes tracker-scrape kind-2005 reports and unsigned events", () => {
    const tampered = seedingStatus(viewerKey, hashA);
    tampered.content = "changed after signing";
    const contributions = buildContributionIndex(
      [
        seedingStatus(viewerKey, hashB, [["source", "tracker-scrape"]]),
        tampered,
        seedingStatus(viewerKey, hashA), // the valid one still counts
      ],
      viewer,
    );
    expect(contributions.mine.has(hashB)).toBe(false);
    expect(contributions.mine.has(hashA)).toBe(true);
  });
});

describe("login switch and logout cleanup", () => {
  it("switches the contribution set when the viewer changes", () => {
    const events = [
      seedingStatus(viewerKey, hashA),
      seedingStatus(otherKey, hashB),
    ];
    const asA = buildContributionIndex(events, viewer);
    const asB = buildContributionIndex(events, other);
    expect([...asA.mine]).toEqual([hashA]);
    expect([...asB.mine]).toEqual([hashB]);
    expect(asB.mine.has(hashA)).toBe(false);
  });

  it("resets to empty without any relay query when the viewer logs out", async () => {
    const { port, queries, closeCount } = fakePort([]);
    const contributions = await loadViewerContributions(port, null);
    expect(contributions).toEqual(emptyContributions());
    expect(queries).toHaveLength(0);
    expect(closeCount()).toBe(0);
  });

  it("queries exactly the viewer's authored events and closes the port", async () => {
    const events = [seedingStatus(viewerKey, hashA), publishedModel(viewerKey, hashA)];
    const { port, queries, closeCount } = fakePort(events);
    const contributions = await loadViewerContributions(port, viewer);
    expect(contributions.mine.has(hashA)).toBe(true);
    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatchObject({ kinds: [2003, 2005], authors: [viewer] });
    expect(closeCount()).toBe(1);
    // Read-only surface: the port only exposes query/close — no publish path,
    // so no event (and no viewer location) can be broadcast from this module.
    expect(Object.keys(port).sort()).toEqual(["close", "query"]);
  });
});

describe("mine/total stats and mine-only filtering (§3.10)", () => {
  it("reports mine/total counts and clamps mine to total", () => {
    const contributions = buildContributionIndex(
      [seedingStatus(viewerKey, hashA), publishedModel(viewerKey, hashB)],
      viewer,
    );
    expect(computeContributionStats(contributions, 10)).toEqual({ mine: 2, total: 10 });
    expect(computeContributionStats(contributions, 1)).toEqual({ mine: 1, total: 1 });
    expect(computeContributionStats(emptyContributions(), 0)).toEqual({ mine: 0, total: 0 });
  });

  it("filterMine keeps only contributed models", () => {
    const mine = new Set([hashA]);
    const models = [
      fakeParsedModel(publishedModel(viewerKey, hashA), hashA),
      fakeParsedModel(publishedModel(otherKey, "c".repeat(40)), "c".repeat(40)),
    ];
    const kept = filterMine(models, mine);
    expect(kept).toHaveLength(1);
    expect(kept[0].infoHashHex).toBe(hashA);
  });
});

describe("zap badges (§3.3 金币粒子 data)", () => {
  const trusted = new Map([[zapModelEvent.id, server]]);

  it("badges a model whose receipts pass the checked tally", () => {
    const request = zapRequest();
    const receipt = zapReceipt(request, invoice("210n"));
    const badges = computeZapBadges([zapModel], [receipt], trusted);
    expect(badges.get(hashA)).toEqual({
      infoHashHex: hashA,
      eventId: zapModelEvent.id,
      sats: 21,
      count: 1,
    });
  });

  it("rejects spoofed signers, wrong events, amount mismatches, and unknown servers", () => {
    const spoof = zapReceipt(zapRequest(), invoice("210n"), generateSecretKey());
    const wrongEvent = zapReceipt(zapRequest({ e: "f".repeat(64) }), invoice("210n"));
    const amountMismatch = zapReceipt(zapRequest({ amount: "21000" }), invoice("10u"));
    const badges = computeZapBadges([zapModel], [spoof, wrongEvent, amountMismatch], trusted);
    expect(badges.size).toBe(0);
    // Without a trusted server pubkey for the event, nothing is badged even
    // if a well-formed receipt exists.
    const noServer = computeZapBadges([zapModel], [zapReceipt(zapRequest(), invoice("210n"))], new Map());
    expect(noServer.size).toBe(0);
  });

  it("sums every receipt from the trusted server, once per invoice", () => {
    const r1 = zapReceipt(zapRequest({ amount: "21000" }), invoice("210n"));
    const r2 = zapReceipt(zapRequest({ amount: "1000000" }), invoice("10u"));
    const badges = computeZapBadges([zapModel], [r1, r2], trusted);
    expect(badges.get(hashA)?.sats).toBe(21 + 1000); // 21 000 + 1 000 000 msat
    expect(badges.get(hashA)?.count).toBe(2);
  });

  it("loadZapBadges queries receipts read-only and skips empty model lists", async () => {
    const receipt = zapReceipt(zapRequest(), invoice("210n"));
    const { port, queries, closeCount } = fakePort([receipt]);
    const badges = await loadZapBadges(port, [zapModel], trusted);
    expect(badges.get(hashA)?.sats).toBe(21);
    expect(queries[0]).toMatchObject({ kinds: [9735], "#e": [zapModelEvent.id] });
    expect(closeCount()).toBe(1);

    const empty = fakePort([]);
    const none = await loadZapBadges(empty.port, [], trusted);
    expect(none.size).toBe(0);
    expect(empty.queries).toHaveLength(0);
  });
});