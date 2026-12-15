import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  findGuide,
  GUIDE_CATEGORIES,
  GUIDES,
  HERO_MISSION_GOALS,
} from "../src/lib/guides";

describe("Operator Field Manual (16 dossiers)", () => {
  it("starts with fundamentals and contains 16 unique dossiers with sequential DOC codes", () => {
    const validCategories = new Set(
      GUIDE_CATEGORIES.filter((c) => c.id !== "all").map((c) => c.id),
    );
    const seenSlugs = new Set<string>();
    const seenCodes = new Set<string>();
    expect(GUIDES.length).toBeGreaterThanOrEqual(16);
    expect(GUIDES[0].slug).toBe("what-are-open-weights");
    expect(GUIDES[1].slug).toBe("why-decentralization");
    expect(GUIDES[2].slug).toBe("what-is-nostr");
    expect(GUIDES[3].slug).toBe("what-is-nsite");

    GUIDES.forEach((g, idx) => {
      const expectedCode = `DOC-${String(idx + 1).padStart(2, "0")}`;
      expect(g.docCode).toBe(expectedCode);
      expect(seenCodes.has(g.docCode)).toBe(false);
      seenCodes.add(g.docCode);

      expect(g.slug).toMatch(/^[a-z0-9-]+$/);
      expect(seenSlugs.has(g.slug)).toBe(false);
      seenSlugs.add(g.slug);

      expect(validCategories.has(g.category)).toBe(true);
      expect(g.title.trim().length).toBeGreaterThan(10);
      expect(g.summary.trim().length).toBeGreaterThan(20);
      expect(g.oneLiner.trim().length).toBeGreaterThan(8);
      expect(g.highlights.length).toBeGreaterThanOrEqual(3);
      expect(g.steps.length).toBeGreaterThanOrEqual(2);
      expect(g.cta.to.startsWith("/")).toBe(true);
    });
  });

  it("wires every hero mission goal to a real dossier", () => {
    expect(HERO_MISSION_GOALS.length).toBeGreaterThanOrEqual(6);
    for (const goal of HERO_MISSION_GOALS) {
      const match = findGuide(goal.slug);
      expect(match).not.toBeNull();
      expect(match?.docCode).toBe(goal.docCode);
    }
  });

  it("finds dossiers case-insensitively, supports tor-opsec alias, and returns null for unknown slugs", () => {
    expect(findGuide("what-are-open-weights")?.docCode).toBe("DOC-01");
    expect(findGuide("quickstart")?.docCode).toBe("DOC-05");
    expect(findGuide("  QUICKSTART ")?.slug).toBe("quickstart");
    expect(findGuide("tor-opsec")?.slug).toBe("relay-mirror");
    expect(findGuide("non-existent-guide")).toBeNull();
    expect(findGuide(undefined)).toBeNull();
  });

  it("keeps every dossier slug registered in worker.ts SSR metadata", () => {
    const workerSrc = readFileSync(resolve(__dirname, "../worker.ts"), "utf8");
    for (const g of GUIDES) {
      expect(
        workerSrc.includes(`"${g.slug}":`) || workerSrc.includes(`${g.slug}:`),
      ).toBe(true);
    }
  });
});
