import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { findGuide, GUIDE_CATEGORIES, GUIDES } from "../src/lib/guides";

describe("Visual How-To Guides catalog", () => {
  it("contains unique slugs, valid categories, non-empty steps, and valid CTAs", () => {
    const validCategories = new Set(
      GUIDE_CATEGORIES.filter((c) => c.id !== "all").map((c) => c.id),
    );
    const seen = new Set<string>();
    expect(GUIDES.length).toBeGreaterThanOrEqual(8);

    for (const g of GUIDES) {
      expect(g.slug).toMatch(/^[a-z0-9-]+$/);
      expect(seen.has(g.slug)).toBe(false);
      seen.add(g.slug);

      expect(validCategories.has(g.category)).toBe(true);
      expect(g.title.trim().length).toBeGreaterThan(10);
      expect(g.summary.trim().length).toBeGreaterThan(20);
      expect(g.highlights.length).toBeGreaterThanOrEqual(3);
      expect(g.steps.length).toBeGreaterThanOrEqual(2);
      expect(g.cta.to.startsWith("/")).toBe(true);
    }
  });

  it("finds guides case-insensitively and returns null for unknown slugs", () => {
    expect(findGuide("quickstart")?.slug).toBe("quickstart");
    expect(findGuide("  QUICKSTART ")?.slug).toBe("quickstart");
    expect(findGuide("non-existent-guide")).toBeNull();
    expect(findGuide(undefined)).toBeNull();
  });

  it("keeps every guide slug registered in worker.ts SSR metadata", () => {
    const workerSrc = readFileSync(resolve(__dirname, "../worker.ts"), "utf8");
    for (const g of GUIDES) {
      expect(
        workerSrc.includes(`"${g.slug}":`) || workerSrc.includes(`${g.slug}:`),
      ).toBe(true);
    }
  });
});
