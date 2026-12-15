import { describe, it, expect } from "vitest";
import { generateSecretKey, finalizeEvent, type EventTemplate } from "nostr-tools";
import {
  createCommentEvent,
  parseCommentEvent,
  buildCommentTags,
  createSeedingStatusEvent,
  parseSeedingStatusEvent,
  buildSeedingStatusTags,
  createReportEvent,
  parseReportEvent,
  buildReportTags,
  createMuteListEvent,
  parseMuteListEvent,
  buildMuteListTags,
  verifySignedEvent,
  classifyTrust,
  swarmStatsFor,
  COMMENT_EVENT_KIND,
  SEEDING_STATUS_KIND,
  REPORT_EVENT_KIND,
  MUTE_LIST_KIND,
} from "../src/social.js";

const sk = generateSecretKey();
const rootEventId = "a".repeat(64);
const publisher = "b".repeat(64);
const infoHash = "c".repeat(40);

// nostr-tools v2 marks signed events with an internal verifiedSymbol that
// object spread copies; a JSON round-trip strips it so verifyEvent actually
// recomputes the hash over the mutated fields (mirrors nip35.test.ts).
function tamper<T extends object>(event: T, patch: Partial<T>): T {
  return JSON.parse(JSON.stringify({ ...event, ...patch })) as T;
}

describe("kind 2004 comment", () => {
  it("create/parse round-trip", () => {
    const ev = createCommentEvent(
      { rootEventId, modelAddress: "org/model", publisherPubkey: publisher, content: "nice model" },
      sk,
      1735689600,
    );
    expect(ev.kind).toBe(COMMENT_EVENT_KIND);
    expect(verifySignedEvent(ev)).toBe(true);
    const p = parseCommentEvent(ev);
    expect(p).not.toBeNull();
    expect(p!.rootEventId).toBe(rootEventId);
    expect(p!.modelAddress).toBe("org/model");
    expect(p!.publisherPubkey).toBe(publisher);
    expect(p!.content).toBe("nice model");
  });

  it("rejects tampered event", () => {
    const ev = createCommentEvent({ rootEventId, content: "good" }, sk, 1735689600);
    const t = tamper(ev, { content: "evil" });
    expect(parseCommentEvent(t)).toBeNull();
  });

  it("rejects wrong kind / empty content", () => {
    const wrong = finalizeEvent(
      { kind: 1, created_at: 1, tags: [], content: "x" } as EventTemplate,
      sk,
    );
    expect(parseCommentEvent(wrong)).toBeNull();
    const empty = createCommentEvent({ rootEventId, content: "   " }, sk, 1735689600);
    expect(parseCommentEvent(empty)).toBeNull();
  });

  it("buildCommentTags validates root event id", () => {
    expect(() => buildCommentTags({ rootEventId: "zzz", content: "x" })).toThrow();
  });
});

describe("kind 2005 seeding status", () => {
  it("create/parse round-trip", () => {
    const ev = createSeedingStatusEvent(
      { infoHashHex: infoHash, modelId: "org/model", note: "seeding 24h" },
      sk,
      1735689600,
    );
    expect(ev.kind).toBe(SEEDING_STATUS_KIND);
    const p = parseSeedingStatusEvent(ev);
    expect(p).not.toBeNull();
    expect(p!.infoHashHex).toBe(infoHash);
    expect(p!.modelId).toBe("org/model");
    expect(p!.note).toBe("seeding 24h");
  });

  it("rejects bad infohash and tampered event", () => {
    expect(() => buildSeedingStatusTags({ infoHashHex: "nope", modelId: "a/b" })).toThrow();
    const ev = createSeedingStatusEvent({ infoHashHex: infoHash, modelId: "org/model" }, sk, 1735689600);
    const badTags = JSON.parse(JSON.stringify(ev.tags));
    badTags[0][1] = "d".repeat(40);
    const t = tamper(ev, { tags: badTags });
    expect(parseSeedingStatusEvent(t)).toBeNull();
  });
});

describe("kind 1984 report", () => {
  it("create/parse round-trip", () => {
    const ev = createReportEvent(
      { reportType: "spam", eventId: rootEventId, targetPubkey: publisher, infoHashHex: infoHash },
      sk,
      1735689600,
    );
    expect(ev.kind).toBe(REPORT_EVENT_KIND);
    const p = parseReportEvent(ev);
    expect(p).not.toBeNull();
    expect(p!.reportType).toBe("spam");
    expect(p!.reportedEventId).toBe(rootEventId);
    expect(p!.targetPubkey).toBe(publisher);
    expect(p!.infoHashHex).toBe(infoHash);
  });

  it("buildReportTags validates ids", () => {
    expect(() => buildReportTags({ reportType: "spam", eventId: "bad", targetPubkey: publisher })).toThrow();
    expect(() => buildReportTags({ reportType: "spam", eventId: rootEventId, targetPubkey: publisher, infoHashHex: "nope" })).toThrow();
  });

  it("rejects tampered event", () => {
    const ev = createReportEvent({ reportType: "spam", eventId: rootEventId, targetPubkey: publisher }, sk, 1735689600);
    const badTags = JSON.parse(JSON.stringify(ev.tags));
    badTags[0][1] = "illegal";
    const t = tamper(ev, { tags: badTags });
    expect(parseReportEvent(t)).toBeNull();
  });
});

describe("kind 10000 mute list", () => {
  it("build/parse round-trip", () => {
    const tags = buildMuteListTags([publisher, publisher.toUpperCase(), "not-a-pubkey"]);
    expect(tags).toEqual([["p", publisher]]);
    const ev = createMuteListEvent([publisher], sk, 1735689600);
    expect(ev.kind).toBe(MUTE_LIST_KIND);
    const p = parseMuteListEvent(ev);
    expect(p).not.toBeNull();
    expect(p!.pubkeys).toEqual([publisher]);
  });

  it("rejects tampered event", () => {
    const ev = createMuteListEvent([publisher], sk, 1735689600);
    const badTags = JSON.parse(JSON.stringify(ev.tags));
    badTags[0][1] = "e".repeat(64);
    const t = tamper(ev, { tags: badTags });
    expect(parseMuteListEvent(t)).toBeNull();
  });
});

describe("verifySignedEvent", () => {
  it("handles null/undefined and valid events", () => {
    expect(verifySignedEvent(null)).toBe(false);
    expect(verifySignedEvent(undefined)).toBe(false);
    const ev = createCommentEvent({ rootEventId, content: "x" }, sk, 1735689600);
    expect(verifySignedEvent(ev)).toBe(true);
  });
});

describe("classifyTrust", () => {
  const good = createCommentEvent({ rootEventId, content: "x" }, sk, 1735689600);

  it("verified when signature valid + followed", () => {
    const t = classifyTrust({ event: good, followed: true, hashesPublished: true });
    expect(t.level).toBe("verified");
    expect(t.signatureValid).toBe(true);
    expect(t.warnings).toHaveLength(0);
  });

  it("followed when signature valid but not followed", () => {
    const t = classifyTrust({ event: good, followed: false, hashesPublished: true });
    expect(t.level).toBe("followed");
  });

  it("low-trust on invalid signature", () => {
    const good = createCommentEvent({ rootEventId, content: "x" }, sk, 1735689600);
    const bad = tamper(good, { content: "tampered" });
    const t = classifyTrust({ event: bad, followed: true });
    expect(t.level).toBe("low-trust");
    expect(t.signatureValid).toBe(false);
    expect(t.warnings.length).toBeGreaterThan(0);
  });

  it("low-trust on missing hashes or download mismatch", () => {
    expect(classifyTrust({ event: good, followed: true, hashesPublished: false }).level).toBe("low-trust");
    expect(classifyTrust({ event: good, followed: true, hashesPublished: true, downloadVerified: false }).level).toBe("low-trust");
  });

  it("low-trust when unfollowed publisher is overmuted, but followed overrides overmute", () => {
    const overmuted = classifyTrust({
      event: good,
      followed: false,
      followDistance: 1000,
      overmuted: true,
      hashesPublished: true,
    });
    expect(overmuted.level).toBe("low-trust");
    expect(overmuted.overmuted).toBe(true);
    expect(overmuted.warnings.some((w) => /mutes than follows/i.test(w))).toBe(true);

    const followedOverride = classifyTrust({
      event: good,
      followed: true,
      followDistance: 1,
      overmuted: true,
      hashesPublished: true,
    });
    expect(followedOverride.level).toBe("verified");
    expect(followedOverride.overmuted).toBe(false);
    expect(followedOverride.warnings).toHaveLength(0);
  });
});

describe("swarmStatsFor", () => {
  it("reads seeders/leechers tags", () => {
    const ev = finalizeEvent(
      {
        kind: 2003,
        created_at: 1735689600,
        tags: [
          ["seeders", "12"],
          ["leechers", "3"],
        ],
        content: "",
      } as EventTemplate,
      sk,
    );
    expect(swarmStatsFor(ev)).toEqual({ seeders: 12, leechers: 3 });
  });

  it("returns null when no stats tags", () => {
    const ev = createCommentEvent({ rootEventId, content: "x" }, sk, 1735689600);
    expect(swarmStatsFor(ev)).toBeNull();
  });
});