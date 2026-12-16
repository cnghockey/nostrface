import { describe, expect, it } from "vitest";
import { HEALTH_THRESHOLDS } from "@nostrface/core";
import {
  autumnForLeecherShare,
  bloomForSeeders,
  bucketForSeeders,
  parseFocusHash,
  treeVitality,
  witherForScrape,
  WITHER_AGING_SECONDS,
} from "./forestVitality";

describe("bloomForSeeders (§3.1 acceptance 1: seeders >= 10 → top tier)", () => {
  it("reaches the maximum tier at exactly HEALTH_THRESHOLDS.immortal (10) seeders", () => {
    expect(bloomForSeeders(HEALTH_THRESHOLDS.immortal)).toBe(1);
    expect(bloomForSeeders(999)).toBe(1);
  });

  it("is strictly monotonic below the top tier", () => {
    expect(bloomForSeeders(0)).toBe(0);
    expect(bloomForSeeders(3)).toBeCloseTo(0.3);
    expect(bloomForSeeders(9)).toBeCloseTo(0.9);
    expect(bloomForSeeders(3)).toBeLessThan(bloomForSeeders(9));
  });

  it("clamps negatives to 0", () => {
    expect(bloomForSeeders(-5)).toBe(0);
  });
});

describe("witherForScrape (§3.1 acceptance 1: zero seeding withers within 60 s)", () => {
  const now = 1_800_000_000;

  it("withers a zero-seeder model within 60 s of a stale scrape report", () => {
    const scrapedAt = now - WITHER_AGING_SECONDS;
    expect(witherForScrape(0, scrapedAt, now)).toBe(1);
  });

  it("interpolates linearly with scrape age", () => {
    expect(witherForScrape(0, now - 30, now)).toBeCloseTo(0.5);
    expect(witherForScrape(0, now - 5, now)).toBeCloseTo(5 / 60);
  });

  it("never withers fresh reports or future-dated clocks", () => {
    expect(witherForScrape(0, now, now)).toBe(0);
    expect(witherForScrape(0, now + 10, now)).toBe(0);
  });

  it("stays lush while any seeder is present, however stale the report", () => {
    expect(witherForScrape(1, now - 10_000, now)).toBe(0);
    expect(witherForScrape(10, now - 10_000, now)).toBe(0);
  });

  it("does not wither without any scrape report (unknown ≠ dead)", () => {
    expect(witherForScrape(0, null, now)).toBe(0);
    expect(witherForScrape(0, Number.NaN, now)).toBe(0);
  });
});

describe("autumnForLeecherShare", () => {
  it("is 0 for purely seeded models", () => {
    expect(autumnForLeecherShare(0, 12)).toBe(0);
  });

  it("approaches the max when leechers dominate", () => {
    expect(autumnForLeecherShare(100, 1)).toBeCloseTo(1);
    expect(autumnForLeecherShare(1, 1)).toBeCloseTo(0.75);
    expect(autumnForLeecherShare(1, 1)).toBeLessThan(autumnForLeecherShare(9, 1));
  });
});

describe("treeVitality / bucketForSeeders", () => {
  it("buckets by HEALTH_THRESHOLDS (immortal ≥ 10, vulnerable ≥ 3)", () => {
    expect(bucketForSeeders(10, true)).toBe("immortal");
    expect(bucketForSeeders(3, true)).toBe("vulnerable");
    expect(bucketForSeeders(2, true)).toBe("endangered");
    expect(bucketForSeeders(0, false)).toBe("unknown");
  });

  it("aggregates a top-tier seeded tree as full bloom / no wither", () => {
    const v = treeVitality({ seeders: 10, leechers: 0, scrapedAt: 1 }, 1_800_000_000, true);
    expect(v.bloom).toBe(1);
    expect(v.autumn).toBe(0);
    expect(v.wither).toBe(0);
    expect(v.bucket).toBe("immortal");
  });

  it("marks a long-untouched zero-seeder tree withered", () => {
    const now = 1_800_000_000;
    const v = treeVitality(
      { seeders: 0, leechers: 4, scrapedAt: now - 61 },
      now,
      true,
    );
    expect(v.wither).toBe(1);
    expect(v.autumn).toBeGreaterThan(0.5);
    expect(v.bloom).toBe(0);
    expect(v.bucket).toBe("endangered");
  });
});

describe("parseFocusHash (§3.8 shareable ?focus=<infohash>)", () => {
  const hash = "0f1e2d3c4b5a69788796a5b4c3d2e1f009182736";

  it("accepts a 40-char hex infohash, normalised to lowercase and trimmed", () => {
    expect(parseFocusHash(hash)).toBe(hash);
    expect(parseFocusHash(`  ${hash.toUpperCase()} `)).toBe(hash);
  });

  it("rejects missing, empty, non-hex or wrong-length values (regression-safe null)", () => {
    expect(parseFocusHash(null)).toBeNull();
    expect(parseFocusHash(undefined)).toBeNull();
    expect(parseFocusHash("")).toBeNull();
    expect(parseFocusHash("zzzz")).toBeNull();
    expect(parseFocusHash("abc")).toBeNull();
    expect(parseFocusHash("not a hash at all")).toBeNull();
    expect(parseFocusHash(`${hash}ff`)).toBeNull();
  });
});