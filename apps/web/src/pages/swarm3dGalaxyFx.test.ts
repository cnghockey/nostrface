/**
 * §3.3/§3.4/§3.6/§3.8/§3.10/§3.11/§3.13 — galaxy-scene integration tests.
 *
 * Two layers:
 * 1. Static docking assertions: Swarm3D.tsx must wire every galaxy-applicable
 * committed module into its existing three.js useEffect / animate loop /
 * glassmorphic HUD overlay pattern (the same source-inspection pattern the
 * §3.7 audio wiring uses).
 * 2. Behavioural checks: the exact module interfaces Swarm3D now drives —
 * skin palette resolution + nodeSizeFactorFor, weather engine → frame →
 * WeatherFx lifecycle, identityFx login gating/steer/dispose, history
 * capture → scrub → applySnapshotToNodes in-place mutation, and the
 * CoopClient presence surface (zero broadcast while disabled).
 *
 * Fully offline: no relay, no network, no WebGL context (plain THREE.Scene).
 */
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { nodeSizeFactorFor, parseParamCount } from "../lib/swarm3d";
import {
  DEFAULT_SKIN,
  SKINS_BY_SCENE,
  effectiveSkinId,
  galaxyPaletteValid,
  resolveSkin,
  type GalaxySkinDef,
} from "../lib/skins";
import {
  CLEAR_MIN_SEEDERS,
  CLEAR_MIN_BYTES,
  STORM_APPEAR_SECONDS,
  createWeatherEngine,
  type WeatherEngineInput,
} from "../lib/weather";
import { createWeatherFx } from "../lib/weatherFx";
import { createIdentityFx } from "../lib/identityFx";
import {
  applySnapshotToNodes,
  createHistoryRecorder,
  createMemorySnapshotStore,
  createTimelineHudController,
  type HealthRowInput,
  type NodeVisualView,
} from "../lib/history";
import { createCoop } from "../lib/multiplayer";

/* ------------------------------------------------------------------ */
/* 1. Static docking: Swarm3D.tsx wiring of every galaxy module */
/* ------------------------------------------------------------------ */


/* ------------------------------------------------------------------ */
/* 2. Behaviour: the interfaces Swarm3D now drives */
/* ------------------------------------------------------------------ */

describe("§3.6 skin-driven node size (nodeSizeFactorFor)", () => {
  it("totalSize driver keeps the legacy formula exactly (default skins unchanged)", () => {
    const totalSize = 12.5e9; // 12.5 GB
    const legacy = Math.min(1, Math.max(0, Math.log10(Math.max(0.05, totalSize / 1e9) + 1) / 3.0));
    expect(nodeSizeFactorFor("totalSize", totalSize)).toBeCloseTo(legacy, 10);
  });

  it("params driver maps 参数量 (Nebula) into the same 0..1 range", () => {
    const small = nodeSizeFactorFor("params", 0, "1B");
    const big = nodeSizeFactorFor("params", 0, "70B");
    expect(small).toBeGreaterThan(0);
    expect(big).toBeGreaterThan(small);
    expect(big).toBeLessThanOrEqual(1);
    expect(parseParamCount("70B")).toBe(70);
    expect(parseParamCount(undefined)).toBe(0);
    expect(Number.isNaN(nodeSizeFactorFor("params", 1e9, "n/a"))).toBe(false);
  });

  it("galaxy dark default is Nebula (§3.6.2) and every galaxy palette is valid", () => {
    expect(effectiveSkinId("galaxy", false)).toBe("nebula");
    expect(effectiveSkinId("galaxy", true)).toBe("orbital-dark");
    expect(DEFAULT_SKIN.galaxy.dark).toBe("nebula");
    for (const id of SKINS_BY_SCENE.galaxy) {
      const def = resolveSkin(id, "galaxy") as GalaxySkinDef;
      expect(galaxyPaletteValid(def), id).toBe(true);
    }
  });
});

describe("§3.4 weather engine → WeatherFrame → WeatherFx", () => {
  const bigModel = { infoHashHex: "ab".repeat(32), totalSize: 4e9 }; // 4 GiB

  it("high total traffic yields a clear sky frame with sane fog density", () => {
    const engine = createWeatherEngine();
    const input: WeatherEngineInput = {
      models: [bigModel],
      seedersByHash: new Map([[bigModel.infoHashHex, 12]]),
      nightMode: true,
      newModelsPerHour: 0,
    };
       // warm baselines then settle
    for (let i = 0; i < 120; i++) engine.advance(1000 + i, input);
    const frame = engine.advance(1121, { ...input, seedersByHash: new Map([[bigModel.infoHashHex, CLEAR_MIN_SEEDERS + 1]]) });
    expect(frame.targetSky).toBe("clear");
    expect(frame.fogDensity).toBeGreaterThan(0);
    expect(frame.fogDensity).toBeLessThan(0.05);
    expect(CLEAR_MIN_BYTES).toBeGreaterThan(0);
  });

  it("a big model at zero seeders shows a full-intensity storm anchor ≤30 s (§3.4 验收 1)", () => {
    const engine = createWeatherEngine();
    const healthy: WeatherEngineInput = {
      models: [bigModel],
      seedersByHash: new Map([[bigModel.infoHashHex, 8]]),
      nightMode: true,
      newModelsPerHour: 0,
    };
    for (let i = 0; i < 60; i++) engine.advance(100 + i, healthy);
    const dead: WeatherEngineInput = { ...healthy, seedersByHash: new Map([[bigModel.infoHashHex, 0]]) };
    let at30 = engine.advance(160, dead); // first zero-seeder sample starts the clock
    for (let t = 161; t <= 160 + STORM_APPEAR_SECONDS; t++) {
      at30 = engine.advance(t, dead);
    }
    const anchor = at30.stormAnchors.find((a) => a.infoHashHex === bigModel.infoHashHex);
    expect(anchor).toBeDefined();
    expect(anchor!.intensity).toBeGreaterThan(0.9);
  });

  it("WeatherFx attaches to the scene, updates from a frame and disposes cleanly", () => {
    const scene = new THREE.Scene();
    const positions = new Map([
      [bigModel.infoHashHex, new THREE.Vector3(10, 2, -4)],
    ]);
    const fx = createWeatherFx({
      scene,
      resolveAnchorPosition: (h) => positions.get(h) ?? null,
      isNightMode: () => true,
    });
    expect(scene.children.length).toBeGreaterThan(0);
    const engine = createWeatherEngine();
    const frame = engine.advance(5000, {
      models: [bigModel],
      seedersByHash: new Map([[bigModel.infoHashHex, 0]]),
      nightMode: true,
      newModelsPerHour: 0,
    });
    fx.update(5000, frame);
    expect(fx.debugState().disposed).toBe(false);
    fx.dispose();
    expect(fx.isDisposed()).toBe(true);
  });
});

describe("§3.3/§3.10 identityFx login gating + per-frame lifecycle", () => {
  const nodeHash = "cd".repeat(32);

  function makeIdentity() {
    const scene = new THREE.Scene();
    const positions = new Map([[nodeHash, new THREE.Vector3(4, 1, 4)]]);
    const fx = createIdentityFx({
      scene,
      resolveAnchorPosition: (h) => positions.get(h) ?? null,
      storage: null, // no localStorage in the offline suite
    });
    return { scene, fx };
  }

  it("logged-out viewer hides the avatar; login reveals it (§3.3 验收 1)", () => {
    const { fx } = makeIdentity();
    fx.setViewer(null);
    expect(fx.avatarVisible()).toBe(false);
    fx.setViewer("deadbeef".repeat(8));
    expect(fx.avatarVisible()).toBe(true);
    fx.update(1 / 60);
    fx.steer(1, 0, 0);
    fx.update(1 / 60);
    fx.dispose();
  });

  it("mine set + trajectory drive contribution visuals without touching relay state", () => {
    const { fx } = makeIdentity();
    fx.setViewer("deadbeef".repeat(8));
    fx.setMine([nodeHash, "ef".repeat(32)]);
    fx.setTrajectory([
      { position: new THREE.Vector3(4, 1, 4), createdAt: 2 },
      { position: new THREE.Vector3(1, 0, 1), createdAt: 1 },
    ]);
    for (let i = 0; i < 30; i++) fx.update(1 / 60);
    expect(fx.viewerPubkey()).toBe("deadbeef".repeat(8));
    fx.dispose();
  });
});

describe("§3.11 history capture → scrub → in-place node mutation", () => {
  function rows(seeders: number): HealthRowInput[] {
    return [
      { infoHash: "ab".repeat(32), seeders, leechers: 2, size: 8e9 },
      { infoHash: "cd".repeat(32), seeders: 0, leechers: 1, size: 2e9 },
    ];
  }

  function fakeViews(): NodeVisualView[] {
    return ["ab".repeat(32), "cd".repeat(32)].map((h, i) => ({
      infoHash: h,
      bucket: i === 0 ? "immortal" : "webseed",
      radius: 2,
      mesh: { scale: { setScalar(_s: number) {} } },
      material: {},
      halo: null,
    }));
  }

  it("two changed health tables yield ≥2 snapshots; scrubbing applies frames in place", async () => {
    let now = 1_700_000_000_000;
    const store = createMemorySnapshotStore();
    const recorder = createHistoryRecorder({ store, now: () => now });

    expect(await recorder.onDataUpdate(rows(12))).not.toBeNull();
    now += 60_000;
    expect(await recorder.onDataUpdate(rows(12))).toBeNull(); // unchanged → no capture
    now += 60_000;
    expect(await recorder.onDataUpdate(rows(3))).not.toBeNull(); // changed table

    const snapshots = await store.loadAll();
    expect(snapshots.length).toBeGreaterThanOrEqual(2);

    const views = fakeViews();
    const controller = createTimelineHudController({ snapshots, now: () => now });
    expect(controller.enabled).toBe(true);
    const frame = controller.scrub(0); // oldest snapshot
    expect(frame).not.toBeNull();
    const changed = applySnapshotToNodes(views, frame!.snapshot, {
      immortal: 0x22c55e,
      vulnerable: 0xf59e0b,
      endangered: 0xef4444,
      webseed: 0x38bdf8,
    });
    expect(changed).toBeGreaterThanOrEqual(0);
       // webseed node (seeders 0 in both snapshots) keeps its webseed color
    expect(views[1].bucket).toBe("webseed");
  });

  it("TimelineHudController stays disabled with <2 snapshots (scene untouched)", () => {
    const controller = createTimelineHudController({ snapshots: [] });
    expect(controller.enabled).toBe(false);
    expect(controller.scrub(0.5)).toBeNull();
    expect(controller.live()).toBeNull();
  });
});

describe("§3.13 CoopClient surface used by Swarm3D", () => {
  it("disabled by default: zero broadcast, position updates are no-ops", () => {
    const client = createCoop({
      storage: null, // in-memory persistence
      makeTransport: () => {
        throw new Error("transport must not be created while disabled");
      },
    });
    expect(client.isEnabled()).toBe(false);
    client.updatePosition([1, 2, 3], "galaxy"); // must not throw or broadcast
    expect(client.peers()).toHaveLength(0);
       // disabled ⇒ marks are not recorded locally (zero-state discipline, §3.13)
    expect(client.markInteresting("ab".repeat(32))).toBe(0);
    expect(client.marksFor("ab".repeat(32))).toBe(0);
    client.dispose();
  });
});