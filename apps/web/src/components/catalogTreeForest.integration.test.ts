/**
 * Forest scene integration tests — technical plan v1.1 §3.1–§3.13 (forest
 * branch) wiring in CatalogTree.tsx (/discover/3d procedural forest).
 *
 * Verifies the scene-side contracts CatalogTree.tsx fulfils for the already
 * committed standalone modules, using only pure/offline helpers:
 *  - §3.4  weather engine input derivation (seeder index, Δ new models/hour);
 *  - §3.5  race canopy mapping from placed trees + WASD/Space/Shift input;
 *  - §3.2  hybrid beacon midpoint (drag-to-breed);
 *  - §3.6  forest skin resolution defaults (sunlit/Pandora) + palette shape;
 *  - §3.11 snapshot rows + applySnapshotToNodes replay tinting through the
 *          same adapter shape the scene effect registers;
 *  - §3.5/§3.9 quest tracker one-shot recovery celebration + endangered gate.
 * Zero external services, zero network (offline vitest only).
 */
import { describe, expect, it } from "vitest";
import type { ParsedModelEvent } from "@nostrface/core";
import {
  computeForestRaceCanopies,
  deriveRaceInput,
  forestHealthRows,
  forestWeatherInput,
  hybridBeaconPoint,
  REPLAY_BUCKET_HEX,
} from "./CatalogTree";
import type { Row } from "../lib/facets";
import { effectiveSkinId, resolveSkin, type ForestSkinDef } from "../lib/skins";
import { applySnapshotToNodes, type NodeVisualView } from "../lib/history";
import { isEndangered } from "../lib/quests";
import { createQuestHudFor } from "../lib/questHud";

/* ------------------------------------------------------------------ */
/* fixtures                                                            */
/* ------------------------------------------------------------------ */

const HASH_A = "a".repeat(40);
const HASH_B = "b".repeat(40);

function makeRow(hash: string, seeders: number, createdSec: number): Row {
  const m = {
    infoHashHex: hash.toUpperCase(),
    totalSize: 12 * 1024 ** 3,
    event: { created_at: createdSec },
  } as unknown as ParsedModelEvent;
  return {
    m,
    health: {
      source: "claimed",
      health: null,
      seeders,
      leechers: 4,
      completed: null,
      scrapedAt: createdSec,
      reporter: null,
      trackers: [],
    },
  };
}

const NOW_MS = 1_765_900_000_000;

/* ------------------------------------------------------------------ */
/* §3.4 weather input derivation                                       */
/* ------------------------------------------------------------------ */

describe("§3.4 forestWeatherInput (CatalogTree scene seam)", () => {
  it("indexes seeders per lowercase hash and counts Δ new models/hour", () => {
    const rows = [
      makeRow(HASH_A, 12, Math.floor(NOW_MS / 1000) - 60), // fresh → counts
      makeRow(HASH_B, 2, Math.floor(NOW_MS / 1000) - 7200), // old → not
    ];
    const input = forestWeatherInput(rows, true, NOW_MS);
    expect(input.nightMode).toBe(true);
    expect(input.seedersByHash.get(HASH_A)).toBe(12);
    expect(input.seedersByHash.get(HASH_B)).toBe(2);
    expect(input.models.map((m) => m.infoHashHex)).toEqual([
      HASH_A.toUpperCase(),
      HASH_B.toUpperCase(),
    ]);
    expect(input.newModelsPerHour).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* §3.5 flight race wiring                                             */
/* ------------------------------------------------------------------ */

describe("§3.5 race canopy + input wiring", () => {
  it("maps placed trees to canopies (origin x/z, canopy top, radius)", () => {
    const trees = [
      { origin: { x: 10, y: 0, z: -4 }, height: 40, canopyRadius: 14, rootLabel: "a" },
      { origin: { x: -3, y: 2, z: 8 }, height: 12, canopyRadius: 0.2, rootLabel: "b" },
    ];
    const canopies = computeForestRaceCanopies(trees);
    expect(canopies).toEqual([
      { id: "a", x: 10, y: 40, z: -4, radius: 14 },
      { id: "b", x: -3, y: 14, z: 8, radius: 1 }, // radius clamped ≥ 1
    ]);
  });

  it("derives thrust/lift from held keys + camera axes", () => {
    const forward = { x: 0, y: 0, z: -1 };
    const right = { x: 1, y: 0, z: 0 };
    const idle = deriveRaceInput(new Set<string>(), forward, right);
    expect(idle.thrust).toEqual({ x: 0, y: 0, z: 0 });
    expect(idle.lift).toBe(0);

    const w = deriveRaceInput(new Set(["w"]), forward, right);
    expect(w.thrust.z).toBeCloseTo(-1);
    expect(w.lift).toBe(0);

    const space = deriveRaceInput(new Set([" "]), forward, right);
    expect(space.lift).toBe(1);

    const shift = deriveRaceInput(new Set(["shift"]), forward, right);
    expect(shift.lift).toBe(-1);

    const d = deriveRaceInput(new Set(["d"]), forward, right);
    expect(d.thrust.x).toBeCloseTo(1);
  });
});

/* ------------------------------------------------------------------ */
/* §3.2 hybrid beacon                                                   */
/* ------------------------------------------------------------------ */

describe("§3.2 hybridBeaconPoint", () => {
  it("returns the lifted midpoint of the two dragged trees", () => {
    const p = hybridBeaconPoint(
      { x: 0, y: 10, z: 0 },
      { x: 4, y: 30, z: 8 },
    );
    expect(p.x).toBe(2);
    expect(p.z).toBe(4);
    expect(p.y).toBe(36); // max(a.y, b.y) + 6
  });
});

/* ------------------------------------------------------------------ */
/* §3.6 forest skin defaults + palette contract                        */
/* ------------------------------------------------------------------ */

describe("§3.6 forest skin resolution", () => {
  it("defaults sunlit→sunlit-forest and dark→pandora-night with a full palette", () => {
    const daylightSkin = resolveSkin(effectiveSkinId("forest", true), "forest") as ForestSkinDef;
    const darkSkin = resolveSkin(effectiveSkinId("forest", false), "forest") as ForestSkinDef;
    expect(daylightSkin.id).toBe("sunlit-forest");
    expect(darkSkin.id).toBe("pandora-night");
    expect(daylightSkin.bloom.strength).toBe(0);
    expect(darkSkin.bloom.strength).toBeGreaterThan(0);
    for (const skin of [daylightSkin, darkSkin]) {
      expect(skin.scene).toBe("forest");
      expect(Object.keys(skin.rolePalette)).toEqual(["base", "derivative", "quant", "external"]);
      expect(skin.fog.density).toBeGreaterThan(0);
      expect(typeof skin.sky.top).toBe("number");
      expect(typeof skin.ground).toBe("number");
    }
  });
});

/* ------------------------------------------------------------------ */
/* §3.11 replay rows + adapter tinting                                  */
/* ------------------------------------------------------------------ */

describe("§3.11 history replay wiring", () => {
  it("keeps reported zero seeders distinct from missing health", () => {
    const unknown = makeRow(HASH_A, 0, 1);
    unknown.health.source = "none";
    const reported = makeRow(HASH_B, 0, 1);
    expect(forestHealthRows([unknown, reported]).map(row => row.infoHash)).toEqual([HASH_B]);
  });

  it("normalizes recorder rows (lowercase hash, seeders, leechers, size)", () => {
    const rows = [makeRow(HASH_A, 7, 1)];
    const healthRows = forestHealthRows(rows);
    expect(healthRows).toEqual([
      { infoHash: HASH_A, seeders: 7, leechers: 4, size: rows[0].m.totalSize },
    ]);
  });

  it("applySnapshotToNodes tints by historical bucket via the scene adapter", () => {
       // Same adapter shape the scene effect registers for replay.
    const scales: number[] = [];
    const hexes: number[] = [];
    const views: NodeVisualView[] = [
      {
        infoHash: HASH_A,
        bucket: "vulnerable",
        radius: 3,
        mesh: { scale: { setScalar: (s: number) => scales.push(s) } } as unknown as NodeVisualView["mesh"],
        material: { color: { setHex: (h: number) => hexes.push(h) } } as unknown as NodeVisualView["material"],
      },
    ];
    const frame = {
      t: 123,
      entries: [
        { infoHash: HASH_A, seeders: 10, leechers: 0, size: 12e9, bucket: "immortal" as const },
      ],
    };
    applySnapshotToNodes(views, frame, REPLAY_BUCKET_HEX);
    // Same formula as Swarm3D.tsx node builder: gb→log10(gb+1)/3
    // size factor + capped log10 seeder boost, absolute radius.
    const expectedRadius =
      0.28 + Math.min(1, Math.log10(12 + 1) / 3) * 0.62 + Math.min(0.28, Math.log10(11) * 0.14);
    expect(scales[0]).toBeCloseTo(expectedRadius, 6);
    expect(hexes[0]).toBe(REPLAY_BUCKET_HEX.immortal);
    expect(REPLAY_BUCKET_HEX).toMatchObject({
      immortal: expect.any(Number),
      vulnerable: expect.any(Number),
      endangered: expect.any(Number),
      webseed: expect.any(Number),
    });
  });
});

/* ------------------------------------------------------------------ */
/* §3.5/§3.9 quests + rescue celebration wiring                        */
/* ------------------------------------------------------------------ */

describe("§3.5/§3.9 quest + rescue wiring", () => {
  it("classifies seeders <3 as endangered and celebrates one-shot recovery", () => {
    expect(isEndangered(1)).toBe(true);
    expect(isEndangered(2)).toBe(true);
    expect(isEndangered(0)).toBe(true); // webseed still endangered
    expect(isEndangered(3)).toBe(false);

    const modelA = {
      infoHashHex: HASH_A,
      totalSize: 5e9,
      event: { created_at: Math.floor(NOW_MS / 1000) },
    } as unknown as ParsedModelEvent;
    const hud = createQuestHudFor([modelA]);
    hud.observeHealth(HASH_A, 1);
    const celebration = hud.observeHealth(HASH_A, 5);
    expect(celebration).not.toBeNull();
       // celebrated within the 60 s window → no double celebration
    expect(hud.observeHealth(HASH_A, 5)).toBeNull();
    expect(hud.rescuedCount()).toBe(1);
  });
});