import { describe, expect, it } from "vitest";
import type { ParsedModelEvent } from "@nostrface/core";
import {
  computeSocialGraph,
  createHybridBoard,
  hybridTreeSpec,
  modelHref,
  pollenPoint,
  rootBridgePoint,
  hybridRng,
  MAX_POLLEN_PAIRS,
  POLLEN_PARTICLE_BUDGET,
  SOCIAL_STORAGE_KEY,
} from "./forestSocial";

/* ------------------------- fakes ------------------------- */

function makeMemoryStorage(seed?: Record<string, string>): Storage {
  let map = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map = new Map();
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

function sha64(prefix: string): string {
  return (prefix + "0".repeat(64)).slice(0, 64);
}

/**
 * Fixtures mirroring scripts/demo/sample-data/demo-events.json (commit c5e56f2):
 * qwen family (base + 2 quants via base_model), a cross-family Qwen-compatible
 * legacy model sharing a weight shard with the 7B, and an unrelated Llama.
 */
function demoModels(): ParsedModelEvent[] {
  const mk = (
    infoHashHex: string,
    modelId: string,
    title: string,
    opts: {
      architecture: string;
      baseModel?: string;
      totalSize: number;
      weightShas: string[];
    },
  ): ParsedModelEvent =>
    ({
      infoHashHex,
      modelId,
      title,
      type: "model",
      totalSize: opts.totalSize,
      architecture: opts.architecture,
      baseModel: opts.baseModel,
      files: opts.weightShas.map((s, i) => ({
        name: `shard-${i}.safetensors`,
        size: 5 * 1024 * 1024 * 1024,
        sha256: sha64(s),
      })),
      event: { created_at: 0 } as ParsedModelEvent["event"],
    }) as ParsedModelEvent;

  return [
    mk("2d7ba435514a1beb927880e29c2e3f7553b3480f", "demo-local/Qwen3-Pandora-Base", "Qwen3-Pandora-Base", {
      architecture: "qwen3",
      totalSize: 15e9,
      weightShas: ["bb151f56"],
    }),
    mk("eb21f50d23a109d31c97eac4b5de741bafe9bdc4", "demo-local/Qwen3-Pandora-7B-GGUF--Q4_K_M", "Qwen3-Pandora-7B-GGUF", {
      architecture: "qwen3",
      baseModel: "demo-local/Qwen3-Pandora-Base",
      totalSize: 7e9,
      weightShas: ["8b6f638a"],
    }),
    mk("2e2778b7dd5f1b9afddd1749f024f0857defce5e", "demo-local/Qwen3-Pandora-32B-GGUF--Q8_0", "Qwen3-Pandora-32B-GGUF", {
      architecture: "qwen3",
      baseModel: "demo-local/Qwen3-Pandora-Base",
      totalSize: 32e9,
      weightShas: ["bb151f56"],
    }),
    mk("a9fc5891bffeb24072e793ce0a93460a49ced288", "demo-local/Qwen2.5-Pandora-Legacy-72B", "Qwen2.5-Pandora-Legacy", {
      architecture: "qwen3",
      totalSize: 72e9,
      weightShas: ["8b6f638a"],
    }),
    mk("b94beba0869578be9d540be3f59284d6fe86d9ce", "demo-local/Llama-Pandora-8B", "Llama-Pandora-8B", {
      architecture: "llama",
      totalSize: 16e9,
      weightShas: ["58327c63"],
    }),
    mk("42965046c0406002ba7c0949fb3bafaf817e97bc", "demo-local/Pandora-Sakura-13B", "Pandora-Sakura-13B", {
      architecture: "qwen3",
      totalSize: 26e9,
      weightShas: ["4764eaa5"],
    }),
  ];
}

function pairKey(a: string, b: string): string {
  return [a, b].sort().join("|");
}

/* --------------------- relation filtering (§3.2) --------------------- */

describe("relation filtering (§3.2)", () => {
  const models = demoModels();
  const graph = computeSocialGraph(models);

  it("builds root bridges between same-family (fork) trees only", () => {
    const keys = new Set(
      graph.bridges.map((br) => pairKey(br.aInfoHashHex, br.bInfoHashHex)),
    );
    const H = {
      base: "2d7ba435514a1beb927880e29c2e3f7553b3480f",
      q7b: "eb21f50d23a109d31c97eac4b5de741bafe9bdc4",
      q32b: "2e2778b7dd5f1b9afddd1749f024f0857defce5e",
    };
    expect(keys.has(pairKey(H.base, H.q7b))).toBe(true);
    expect(keys.has(pairKey(H.base, H.q32b))).toBe(true);
    expect(keys.has(pairKey(H.q7b, H.q32b))).toBe(true);
    // Llama / rescue / legacy are distinct families -> no root bridges.
    for (const br of graph.bridges) {
      const k = pairKey(br.aInfoHashHex, br.bInfoHashHex);
      expect(k.includes("b94beba")).toBe(false);
      expect(k.includes("42965046")).toBe(false);
      expect(k.includes("a9fc5891")).toBe(false);
    }
    // each bridge carries a deterministic shape seed
    for (const br of graph.bridges) {
      expect(Number.isInteger(br.seed)).toBe(true);
      expect(br.seed).toBe(br.seed >>> 0);
    }
  });

  it("spreads a full pollen budget across compatible families", () => {
    const catalog = Array.from({ length: 392 }, (_, i) => ({
      ...models[0],
      modelId: `demo/family${i}x`,
      infoHashHex: i.toString(16).padStart(40, "0"),
      baseModel: undefined,
      architecture: "qwen",
    }));
    const { pollen } = computeSocialGraph(catalog);
    expect(pollen).toHaveLength(MAX_POLLEN_PAIRS);
    expect(new Set(pollen.map(flow => flow.fromInfoHashHex)).size).toBe(MAX_POLLEN_PAIRS);
  });

  it("creates pollen flows for compatible cross-family pairs within the particle budget", () => {
    expect(graph.pollen.length).toBeGreaterThan(0);
    expect(graph.pollen.length).toBeLessThanOrEqual(MAX_POLLEN_PAIRS);
    const totalParticles = graph.pollen.reduce((s, f) => s + f.particleCount, 0);
    expect(totalParticles).toBeGreaterThan(0);
    expect(totalParticles).toBeLessThanOrEqual(POLLEN_PARTICLE_BUDGET);
    // shared-weight shard link: legacy <-> 7B share shard 8b6f638a
    const legacyPair = graph.pollen.find(
      (f) =>
        pairKey(f.fromInfoHashHex, f.toInfoHashHex) ===
        pairKey(
          "a9fc5891bffeb24072e793ce0a93460a49ced288",
          "eb21f50d23a109d31c97eac4b5de741bafe9bdc4",
        ),
    );
    expect(legacyPair).toBeDefined();
    expect(legacyPair!.reason).toBe("shared_weights");
    // no pollen flow between same-family bridge pairs
    const bridgeKeys = new Set(
      graph.bridges.map((br) => pairKey(br.aInfoHashHex, br.bInfoHashHex)),
    );
    for (const f of graph.pollen) {
      expect(bridgeKeys.has(pairKey(f.fromInfoHashHex, f.toInfoHashHex))).toBe(false);
    }
  });
});

/* --------------------- Bezier / animate interfaces --------------------- */

describe("animate() geometry helpers (§3.2)", () => {
  it("rootBridgePoint interpolates endpoints and sags below both trees", () => {
    const a = { x: -4, y: 2, z: 0 };
    const b = { x: 4, y: 2, z: 6 };
    const start = rootBridgePoint(a, b, 0);
    const end = rootBridgePoint(a, b, 1);
    expect(start).toEqual(a);
    expect(end).toEqual(b);
    const mid = rootBridgePoint(a, b, 0.5);
    expect(mid.y).toBeLessThan(Math.min(a.y, b.y)); // roots sink underground
    expect(mid.x).toBeCloseTo(0, 6);
    // out-of-range t clamps to endpoints
    expect(rootBridgePoint(a, b, -1)).toEqual(a);
    expect(rootBridgePoint(a, b, 2)).toEqual(b);
  });

  it("pollenPoint rises between canopies and wobbles deterministically per particle", () => {
    const a = { x: 0, y: 3, z: 0 };
    const b = { x: 6, y: 3, z: 0 };
    const start = pollenPoint(a, b, 0, 7, 0);
    expect(start.x).toBeCloseTo(0, 6);
    expect(start.y).toBeCloseTo(3, 6);
    const mid = pollenPoint(a, b, 0.5, 7, 0);
    expect(mid.y).toBeGreaterThan(Math.max(a.y, b.y)); // floats up
    // same input -> same output (no GC / reproducible for the instanced buffer)
    expect(pollenPoint(a, b, 0.5, 7, 1.25)).toEqual(pollenPoint(a, b, 0.5, 7, 1.25));
    // different particle indices get different wobble phases
    expect(pollenPoint(a, b, 0.5, 0, 1).x).not.toBe(
      pollenPoint(a, b, 0.5, 1, 1).x,
    );
  });
});

/* --------------------- drag-to-hybrid (§3.2 interaction) --------------------- */

describe("drag-to-hybrid state machine (§3.2)", () => {
  const H = {
    base: "2d7ba435514a1beb927880e29c2e3f7553b3480f",
    q7b: "eb21f50d23a109d31c97eac4b5de741bafe9bdc4",
  };

  function board(seed?: Record<string, string>, nowMs = 1_000_000) {
    return createHybridBoard({
      models: demoModels(),
      storage: makeMemoryStorage(seed),
      now: () => nowMs,
    });
  }

  it("cancels a drag without spawning anything", () => {
    const b = board();
    expect(b.beginDrag(H.base)).toBe(true);
    expect(b.dragOver(H.q7b)).toBe(H.q7b);
    b.cancelDrag();
    expect(b.draggingHash()).toBeNull();
    expect(b.endDrop()).toBeNull();
    expect(b.hybrids()).toHaveLength(0);
  });

  it("spawns one hybrid on drop (within the 1s acceptance window), linking real model pages", () => {
    const b = board();
    expect(b.beginDrag(H.base)).toBe(true);
    expect(b.dragOver(H.q7b)).toBe(H.q7b);
    const hybrid = b.endDrop();
    expect(hybrid).not.toBeNull();
    expect(hybrid!.parents.map((p) => p.infoHashHex).sort()).toEqual(
      [H.base, H.q7b].sort(),
    );
    // clicking the hybrid links to the two real /model/:hash pages
    expect(hybrid!.parents.every((p) => p.href.startsWith("/model/"))).toBe(true);
    expect(modelHref(H.base)).toBe(`/model/${H.base}`);
    // height input = mean totalSize (15e9 + 7e9) / 2
    expect(hybrid!.baseSize).toBeCloseTo(11e9, 0);
    expect(hybrid!.colorMix).toBe(0.5);
    // spawn is immediate on drop -> within HYBRID_SPAWN_DEADLINE_MS (1 s)
    expect(hybrid!.spawnedAtMs).toBe(1_000_000);
    expect(b.hybrids()).toHaveLength(1);
    // dropping the same pair again is deterministic (same seed/id)
    b.beginDrag(H.base);
    b.dragOver(H.q7b);
    const again = b.endDrop();
    expect(again!.id).toBe(hybrid!.id);
    expect(again!.seed).toBe(hybrid!.seed);
    expect(b.hybrids()).toHaveLength(2);
  });

  it("rejects invalid drags: unknown hash, self-target, end without drag", () => {
    const b = board();
    expect(b.beginDrag("f".repeat(40))).toBe(false);
    expect(b.beginDrag(H.base)).toBe(true);
    expect(b.endDrop()).toBeNull(); // no dragOver yet
    b.beginDrag(H.base);
    b.dragOver(H.base); // same tree
    expect(b.endDrop()).toBeNull();
    expect(b.hybrids()).toHaveLength(0);
  });

  it("restores only the layer preference after refresh; hybrids are session-only and vanish", () => {
    const storage = makeMemoryStorage();
    const b = createHybridBoard({ models: demoModels(), storage, now: () => 42 });
    b.setSettings({ showPollen: false });
    b.beginDrag(H.base);
    b.dragOver(H.q7b);
    b.endDrop();
    expect(b.hybrids()).toHaveLength(1);

    // "refresh": same storage, brand-new board (§3.2 acceptance 4)
    const after = createHybridBoard({ models: demoModels(), storage, now: () => 43 });
    expect(after.settings().showPollen).toBe(false); // preference restored
    expect(after.settings().showRootBridges).toBe(true);
    expect(after.graph().pollen).toHaveLength(0); // hidden layer respected
    expect(after.hybrids()).toHaveLength(0); // hybrids do NOT survive refresh
    // only the openweights:forest-social key was ever written
    const keys = [];
    for (let i = 0; i < storage.length; i++) keys.push(storage.key(i));
    expect(keys).toEqual([SOCIAL_STORAGE_KEY]);
    expect(SOCIAL_STORAGE_KEY.startsWith("openweights:")).toBe(true);
  });

  it("ignores malformed persisted settings without throwing", () => {
    const b = createHybridBoard({
      models: demoModels(),
      storage: makeMemoryStorage({ [SOCIAL_STORAGE_KEY]: "{not json" }),
    });
    expect(b.settings()).toEqual({ showRootBridges: true, showPollen: true });
  });
});

/* --------------------- hybrid determinism & zero relay --------------------- */

describe("hybrid spec determinism and relay isolation (§3.2)", () => {
  it("derives a reproducible procedural seed from hash32(seedA+seedB)", () => {
    const models = demoModels();
    const [a, b] = models;
    const s1 = hybridTreeSpec(a, b, 0);
    const s2 = hybridTreeSpec(b, a, 0);
    expect(s1.id).toBe(s2.id);
    expect(s1.seed).toBe(s2.seed);
    const rng1 = hybridRng(s1.seed);
    const rng2 = hybridRng(s1.seed);
    expect(rng1()).toBe(rng2());
    expect(rng1()).toBe(rng2());
  });

  it("module has zero feed/publish/network imports or calls", async () => {
    const fs = await import("node:fs");
    const src = await fs.promises.readFile(
      new URL("./forestSocial.ts", import.meta.url),
      "utf8",
    );
    expect(src).not.toMatch(/from "\.\/feed"/);
    expect(src).not.toMatch(/from "\.\/publishers"/);
    expect(src).not.toMatch(/from "\.\/socialGraph"/);
    expect(src).not.toMatch(/fetch\(/);
    expect(src).not.toMatch(/WebSocket/);
    expect(src).not.toMatch(/publish/);
  });
});
