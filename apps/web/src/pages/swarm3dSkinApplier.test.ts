import { describe, expect, it, vi } from "vitest";
import {
  createGalaxySkinApplier,
  galaxyPacketColorArray,
  type GalaxySkinHandles,
  type SkinColorLike,
} from "./Swarm3D";
import {
  DEFAULT_SWARM3D_PALETTE,
  nodeSizeFactorFor,
  type Swarm3DPaletteConfig,
} from "../lib/swarm3d";
import {
  applySnapshotToNodes,
  buildSnapshot,
  type NodeVisualView,
} from "../lib/history";
import {
  SKINS_BY_SCENE,
  resolveSkin,
  type GalaxySkinDef,
} from "../lib/skins";

/* ------------------------------------------------------------------ */
/* Regression guards for the label-texture lifecycle and        */
/* node-size hot-swap review findings.                      */
/*                                                                   */
/* applyGalaxySkin used to create a fresh CanvasTexture per     */
/*   label on EVERY call (initial mount + every skin switch), never    */
/*   dispose the replaced texture and never register the new one in    */
/*   `disposables` — leaking a texture generation per skin switch.     */
/* applyGalaxySkin never updated the P2P packet vertex colors,  */
/*   so packets stayed on the scene-creation bucket palette.         */
/* the replaced texture was disposed but never REMOVED from     */
/*   `disposables`, so every switch permanently retained a disposed    */
/*   512×84 CanvasTexture (~172KB) in the closure — disposables grew   */
/*   linearly with the number of skin switches.                      */
/* the nodes memo depended on skinDef.nodeSizeDriver, so an     */
/*   orbital-dark ↔ Nebula switch produced a new nodes array that      */
/*   re-ran the scene WebGL effect (renderer.dispose/forceContextLoss   */
/*   in cleanup), tearing down the whole scene. Node size must now be   */
/*   applied IN PLACE by the hot-swap applier per nodeSizeDriver.     */
/*                                                                   */
/* The applier seam is exercised with fake THREE-like handles (spy     */
/* dispose + setHex + setScalar recording) — no WebGL, no DOM,        */
/* fully offline.                                                     */
/* ------------------------------------------------------------------ */

/** fake color: records setHex calls and exposes r/g/b like THREE.Color */
const makeColor = (): SkinColorLike & { calls: number[] } => {
  const calls: number[] = [];
  return {
    calls,
    r: 0,
    g: 0,
    b: 0,
    setHex(hex: number) {
      calls.push(hex);
      this.r = ((hex >> 16) & 255) / 255;
      this.g = ((hex >> 8) & 255) / 255;
      this.b = (hex & 255) / 255;
    },
  };
};

type DisposeSpy = ReturnType<typeof vi.fn>;

interface FakeTexture {
  id: number;
  dispose: DisposeSpy;
}

/** fake THREE.Vector3-like scale recorder (size assertions) */
const makeScale = () => {
  const calls: number[] = [];
  return {
    calls,
    setScalar(n: number) {
      calls.push(n);
    },
  };
};

/** deterministic distinct palette per index (offline, no skin catalogue) */
const makePalette = (i: number): Swarm3DPaletteConfig => ({
  ...DEFAULT_SWARM3D_PALETTE,
  bg: 0x010101 * (i + 1),
  fog: { color: 0x020202 * (i + 1), density: 0.01 + i * 0.001 },
  bloom: { strength: 0.3 + i * 0.01, radius: 0.4, threshold: 0.5 },
  ambient: { color: 0x030303 * (i + 1), intensity: 0.5 },
  core: {
    wire: 0x040404 * (i + 1),
    inner: 0x050505 * (i + 1),
    halo: 0x060606 * (i + 1),
  },
  rim: { color: 0x070707 * (i + 1), intensity: 0.6 },
  nodes: {
    immortal: 0x101010 + i * 0x000101,
    vulnerable: 0x202020 + i * 0x000101,
    endangered: 0x303030 + i * 0x000101,
    webseed: 0x404040 + i * 0x000101,
  },
});

/** the exact in-place node radius formula the applier must reproduce */
const expectedRadius = (
  driver: "totalSize" | "params",
  totalSize: number,
  params: string | undefined,
  seeders: number,
): number => {
  const factor = nodeSizeFactorFor(driver, totalSize, params);
  const boost = Math.min(0.28, Math.log10(seeders + 1) * 0.14);
  return 0.28 + factor * 0.62 + boost;
};

function buildHandles(initialPalette: Swarm3DPaletteConfig) {
  const created: FakeTexture[] = [];
  const disposables: { dispose: () => void }[] = [];
  let nextId = 0;
  const createLabel = vi.fn(
    (title: string, badge: string, accentHex: string) => {
      void accentHex;
      void title;
      void badge;
      const texture: FakeTexture = { id: nextId++, dispose: vi.fn() };
      created.push(texture);
      return { texture, material: { dispose: vi.fn() } };
    },
  );

   // build-time label generation (what the scene effect creates on mount)
  const initialLabelA = createLabel("alpha", "3S", "#22c55e");
  const initialLabelB = createLabel("beta", "5S", "#38bdf8");
  const labelMeta: GalaxySkinHandles["labelMeta"] = [
    {
      sprite: {
        material: { map: initialLabelA.texture, needsUpdate: false },
        position: { y: 0 },
      },
      node: {
        m: { title: "alpha", totalSize: 8e9, params: "8B" },
        health: { seeders: 12 },
        bucket: "immortal",
      },
      badge: "3S",
      texture: initialLabelA.texture,
    },
    {
      sprite: {
        material: { map: initialLabelB.texture, needsUpdate: false },
        position: { y: 0 },
      },
      node: {
        m: { title: "beta", totalSize: 2e9 },
        health: { seeders: 0 },
        bucket: "webseed",
      },
      badge: "5S",
      texture: initialLabelB.texture,
    },
  ];
  disposables.push(initialLabelA.texture, initialLabelB.texture);

  const starAttr = { array: new Float32Array(6), needsUpdate: false }; // 2 stars
  const filamentAttr = { array: new Float32Array(12), needsUpdate: false }; // 2×2 verts
  const packetAttr = { array: new Float32Array(6), needsUpdate: false }; // 2 packets

  const meshScaleA = makeScale();
  const haloScaleA = makeScale();
  const meshScaleB = makeScale();
  const haloScaleB = makeScale();

  // §3.11 history views parallel to entries (): the applier must keep
  // view.radius in sync with the driver-driven node radius.
  const baselineA = expectedRadius("totalSize", 8e9, "8B", 12);
  const baselineB = expectedRadius("totalSize", 2e9, undefined, 0);
  const views: { radius: number }[] = [{ radius: baselineA }, { radius: baselineB }];

  const handles: GalaxySkinHandles = {
    scene: { background: makeColor(), fog: null },
    bloomPass: { strength: 0, radius: 0, threshold: 0 },
    ambientLight: { color: makeColor() },
    coreLight: { color: makeColor() },
    rimLight: { color: makeColor() },
    coreWireMat: { color: makeColor() },
    innerMat: { color: makeColor() },
    gimbalMat1: { color: makeColor() },
    gimbalMat2: { color: makeColor() },
    coreHaloMat: { color: makeColor() },
    ringMats: [
      { mat: { color: makeColor() }, bucket: "immortal" },
      { mat: { color: makeColor() }, bucket: "webseed" },
    ],
    starGeo: { getAttribute: (name) => (name === "color" ? starAttr : null) },
    starCount: 2,
    allRows: [{ bucket: "immortal" }, { bucket: "webseed" }],
    entries: [
      {
        node: {
          bucket: "immortal",
          m: { totalSize: 8e9, params: "8B" },
          health: { seeders: 12 },
          // §3.12 baseline radius (nodes memo always uses totalSize);
          // the applier must keep this in sync with the driver ()
          radius: baselineA,
        },
        mat: { color: makeColor(), emissive: makeColor() },
        halo: { material: { color: makeColor() }, scale: haloScaleA },
        mesh: { scale: meshScaleA },
        satellites: [{ radius: 0 }, { radius: 0 }],
        filamentIdx: 0,
      },
      {
        node: {
          bucket: "webseed",
          m: { totalSize: 2e9 },
          health: { seeders: 0 },
          radius: baselineB,
        },
        mat: { color: makeColor(), emissive: makeColor() },
        halo: { material: { color: makeColor() }, scale: haloScaleB },
        mesh: { scale: meshScaleB },
        satellites: [],
        filamentIdx: 1,
      },
    ],
    views,
    filamentGeo: { getAttribute: (name) => (name === "color" ? filamentAttr : null) },
    packetGeo: { getAttribute: (name) => (name === "color" ? packetAttr : null) },
    packets: [{ entryIdx: 0 }, { entryIdx: 1 }],
    labelMeta,
    disposables,
    tmpCol: makeColor(),
    initialPalette,
    createLabel,
    hexCss: (n: number) => `#${n.toString(16).padStart(6, "0")}`,
  };
  return {
    handles,
    created,
    createLabel,
    labelMeta,
    disposables,
    starAttr,
    filamentAttr,
    packetAttr,
    meshScaleA,
    haloScaleA,
    meshScaleB,
    haloScaleB,
    views,
    baselineA,
    baselineB,
  };
}

/** bucket color lerped 35% toward white, in the fake color's sRGB space */
const lerpWhite = (hex: number): [number, number, number] => {
  const r = ((hex >> 16) & 255) / 255;
  const g = ((hex >> 8) & 255) / 255;
  const b = (hex & 255) / 255;
  return [r + (1 - r) * 0.35, g + (1 - g) * 0.35, b + (1 - b) * 0.35];
};

describe("§3.12 label texture lifecycle across skin hot-swaps", () => {
  it("initial-mount apply (same palette object) regenerates no label texture", () => {
    const p0 = makePalette(0);
    const { handles, createLabel, created, labelMeta } = buildHandles(p0);
    const apply = createGalaxySkinApplier(handles);
    // the hot-swap effect applies the creation palette on mount — labels
    // must NOT regenerate a second texture generation ()
    apply(p0, "totalSize");
    expect(createLabel).toHaveBeenCalledTimes(2); // build-time generation only
    expect(created.length).toBe(2);
    expect(labelMeta[0].texture).toBe(created[0]);
    expect(labelMeta[1].texture).toBe(created[1]);
    expect(labelMeta[0].sprite.material.map).toBe(created[0]);
  });

  it("≥10 skin switches accumulate zero live textures (dispose-on-replace + register)", () => {
    const p0 = makePalette(0);
    const { handles, createLabel, created, labelMeta, disposables } = buildHandles(p0);
    const apply = createGalaxySkinApplier(handles);
    apply(p0, "totalSize"); // mount: no regeneration
    const switches = 10;
    for (let s = 1; s <= switches; s++) apply(makePalette(s), "totalSize");

    // 2 labels × 10 switches = 20 regenerations + 2 build-time = 22 created
    expect(createLabel).toHaveBeenCalledTimes(2 + switches * labelMeta.length);
    expect(created.length).toBe(2 + switches * labelMeta.length);

    // every replaced texture disposed exactly once
    const disposed = created.filter((t) => t.dispose.mock.calls.length > 0);
    expect(disposed.length).toBe(switches * labelMeta.length);
    for (const t of disposed) expect(t.dispose).toHaveBeenCalledTimes(1);

    // live (created but never disposed) set = exactly one generation
    const live = created.filter((t) => t.dispose.mock.calls.length === 0);
    expect(live.length).toBe(labelMeta.length);

    // current textures bound to sprites, tracked in labelMeta + disposables
    for (const lm of labelMeta) {
      expect(lm.sprite.material.map).toBe(lm.texture);
      expect(lm.sprite.material.needsUpdate).toBe(true);
      expect(disposables).toContain(lm.texture);
    }
    // disposables stays BOUNDED — replaced textures are removed
    // on swap, so only one texture generation per label is registered. The
    // old assertion (2 + switches × labels) treated the unbounded accumulation
    // as expected; it now must stay at exactly the build-time count.
    expect(disposables.length).toBe(2);
  });

  it("replaced textures are removed from disposables on every swap (bounded across ≥10 switches)", () => {
    const p0 = makePalette(0);
    const { handles, created, labelMeta, disposables } = buildHandles(p0);
    const apply = createGalaxySkinApplier(handles);
    apply(p0, "totalSize");
    const switches = 12;
    const removed: { dispose: () => void }[] = [];
    for (let s = 1; s <= switches; s++) {
      const before = [...disposables];
      apply(makePalette(s), "totalSize");
      // every texture that was registered but is no longer registered was
      // replaced this round → it must have been disposed AND unregistered
      for (const t of before) {
        if (!disposables.includes(t)) {
          removed.push(t);
          expect(t.dispose).toHaveBeenCalled();
        }
      }
      // register count never grows beyond one generation per label
      expect(disposables.length).toBe(labelMeta.length);
    }
    // all 12×2 replaced textures left the registry exactly once each
    expect(removed.length).toBe(switches * labelMeta.length);
    // final registry = exactly the current generation, no disposed residue
    expect(disposables).toEqual([labelMeta[0].texture, labelMeta[1].texture]);
    const registeredDisposed = disposables.filter(
      (t) => (t as FakeTexture).dispose.mock.calls.length > 0,
    );
    expect(registeredDisposed).toHaveLength(0);
    expect(created.length).toBe(2 + switches * labelMeta.length);
  });
});

describe("§3.12 node size hot-swaps in place per nodeSizeDriver", () => {
  it("params driver rescales mesh/halo/satellites/label position in place", () => {
    const p0 = makePalette(0);
    const {
      handles,
      meshScaleA,
      haloScaleA,
      meshScaleB,
      haloScaleB,
      labelMeta,
    } = buildHandles(p0);
    const apply = createGalaxySkinApplier(handles);
    apply(p0, "params");

    // entry 0: 8B params, 12 seeders → params-driven radius
    const rA = expectedRadius("params", 8e9, "8B", 12);
    expect(meshScaleA.calls.at(-1)).toBeCloseTo(rA, 10);
    expect(haloScaleA.calls.at(-1)).toBeCloseTo(rA * 4.0, 10);
    // satellites orbit at radius + 0.55 + s×0.22 (updated in place)
    const entry0 = handles.entries[0];
    entry0.satellites.forEach((sat, s) => {
      expect(sat.radius).toBeCloseTo(rA + 0.55 + s * 0.22, 10);
    });
    // label sprite rides above the (resized) node
    expect(labelMeta[0].sprite.position.y).toBeCloseTo(rA + 1.15, 10);

    // entry 1: no params → factor 0 → legacy floor radius
    const rB = expectedRadius("params", 2e9, undefined, 0);
    expect(meshScaleB.calls.at(-1)).toBeCloseTo(rB, 10);
    expect(haloScaleB.calls.at(-1)).toBeCloseTo(rB * 4.0, 10);
    expect(labelMeta[1].sprite.position.y).toBeCloseTo(rB + 1.15, 10);
  });

  it("orbital-dark ↔ Nebula ≥10 switches: sizes follow the driver, nothing accumulates", () => {
    const orbital = resolveSkin("orbital-dark", "galaxy") as GalaxySkinDef;
    const nebula = resolveSkin("nebula", "galaxy") as GalaxySkinDef;
    expect(orbital.nodeSizeDriver).toBe("totalSize");
    expect(nebula.nodeSizeDriver).toBe("params");

    const {
      handles,
      disposables,
      meshScaleA,
      haloScaleA,
      meshScaleB,
      labelMeta,
    } = buildHandles(orbital.palette);
    const apply = createGalaxySkinApplier(handles);
    apply(orbital.palette, orbital.nodeSizeDriver); // mount

    const switches = 12;
    for (let s = 0; s < switches; s++) {
      const useParams = s % 2 === 1; // alternate orbital-dark ↔ Nebula
      const def = useParams ? nebula : orbital;
      apply(def.palette, def.nodeSizeDriver);

      const driver = def.nodeSizeDriver;
      const rA = expectedRadius(driver, 8e9, "8B", 12);
      const rB = expectedRadius(driver, 2e9, undefined, 0);
      expect(meshScaleA.calls.at(-1)).toBeCloseTo(rA, 10);
      expect(haloScaleA.calls.at(-1)).toBeCloseTo(rA * 4.0, 10);
      expect(meshScaleB.calls.at(-1)).toBeCloseTo(rB, 10);
      expect(labelMeta[0].sprite.position.y).toBeCloseTo(rA + 1.15, 10);
      expect(labelMeta[1].sprite.position.y).toBeCloseTo(rB + 1.15, 10);
           // no texture/registry accumulation across alternating switches ()()
      expect(disposables.length).toBe(labelMeta.length);
    }
  });

  it("all galaxy skins apply in place without registry/texture growth", () => {
    const { handles, disposables, meshScaleA } = buildHandles(
      (resolveSkin("orbital-dark", "galaxy") as GalaxySkinDef).palette,
    );
    const apply = createGalaxySkinApplier(handles);
    const galaxySkins = SKINS_BY_SCENE.galaxy.map(
      (id) => resolveSkin(id, "galaxy") as GalaxySkinDef,
    );
    expect(galaxySkins.length).toBeGreaterThanOrEqual(4);
    apply(galaxySkins[0].palette, galaxySkins[0].nodeSizeDriver);
       // ≥10 applies rotating through every galaxy skin and driver
    for (let s = 1; s <= 12; s++) {
      const def = galaxySkins[s % galaxySkins.length];
      apply(def.palette, def.nodeSizeDriver);
      expect(disposables.length).toBe(2); // one generation per label only
      expect(meshScaleA.calls.length).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("scene rebuild under a params-driven skin applies the driver immediately", () => {
  it("a fresh scene build applies nebula.params right away — no skin toggle needed", () => {
    const nebula = resolveSkin("nebula", "galaxy") as GalaxySkinDef;
    expect(nebula.nodeSizeDriver).toBe("params");

    // scene build #1: nodes memo baseline (totalSize formula)
    const h1 = buildHandles(nebula.palette);
    const apply1 = createGalaxySkinApplier(h1.handles);
    // the scene-build effect must apply palette AND driver right after
    // creating the applier (the hot-swap effect's deps do not change on
    // rebuild, so nothing else re-applies the driver)
    apply1(nebula.palette, nebula.nodeSizeDriver);

    const rA = expectedRadius("params", 8e9, "8B", 12);
    const rB = expectedRadius("params", 2e9, undefined, 0);
    expect(h1.meshScaleA.calls.at(-1)).toBeCloseTo(rA, 10);
    expect(h1.meshScaleB.calls.at(-1)).toBeCloseTo(rB, 10);
    // node.radius + history view radius follow the driver too
    expect(h1.handles.entries[0].node.radius).toBeCloseTo(rA, 10);
    expect(h1.handles.entries[1].node.radius).toBeCloseTo(rB, 10);
    expect(h1.views[0].radius).toBeCloseTo(rA, 10);
    expect(h1.views[1].radius).toBeCloseTo(rB, 10);

    // scene rebuild (nodes/allRows change → brand-new applier + baseline
    // nodes): the rebuild itself must land on the driver-driven sizes
    const h2 = buildHandles(nebula.palette);
    const apply2 = createGalaxySkinApplier(h2.handles);
    apply2(nebula.palette, nebula.nodeSizeDriver);
    expect(h2.meshScaleA.calls.at(-1)).toBeCloseTo(rA, 10);
    expect(h2.handles.entries[0].node.radius).toBeCloseTo(rA, 10);
    expect(h2.views[0].radius).toBeCloseTo(rA, 10);
    // build-time apply regenerated no extra label textures (stays intact)
    expect(h2.createLabel).toHaveBeenCalledTimes(2);
  });
});

describe("node.radius / history views stay in sync across ≥10 skin round-trips", () => {
  it("orbital-dark ↔ Nebula: reticle/fly-to/history radius matches rendered size and switches back exactly", () => {
    const orbital = resolveSkin("orbital-dark", "galaxy") as GalaxySkinDef;
    const nebula = resolveSkin("nebula", "galaxy") as GalaxySkinDef;
    const { handles, meshScaleA, meshScaleB, views, baselineA, baselineB } =
      buildHandles(orbital.palette);
    const apply = createGalaxySkinApplier(handles);
    apply(orbital.palette, orbital.nodeSizeDriver); // mount

    const switches = 12;
    for (let s = 0; s < switches; s++) {
      const def = s % 2 === 1 ? nebula : orbital; // alternate the two drivers
      apply(def.palette, def.nodeSizeDriver);

      const rA = expectedRadius(def.nodeSizeDriver, 8e9, "8B", 12);
      const rB = expectedRadius(def.nodeSizeDriver, 2e9, undefined, 0);

      // node.radius (reticle source, line ~1759; flyToNode/focus
      // distance node.radius × 14.5, lines ~846/951) equals the rendered
      // mesh scale — reticle, camera focus and history views stay consistent
      expect(handles.entries[0].node.radius).toBeCloseTo(rA, 10);
      expect(meshScaleA.calls.at(-1)).toBeCloseTo(handles.entries[0].node.radius, 10);
      expect(handles.entries[1].node.radius).toBeCloseTo(rB, 10);
      expect(meshScaleB.calls.at(-1)).toBeCloseTo(handles.entries[1].node.radius, 10);
      // §3.11 history view radius tracks the rendered size too (line ~1429)
      expect(views[0].radius).toBeCloseTo(rA, 10);
      expect(views[1].radius).toBeCloseTo(rB, 10);
      // satellites orbit at the driver-driven radius
      handles.entries[0].satellites.forEach((sat, i) => {
        expect(sat.radius).toBeCloseTo(rA + 0.55 + i * 0.22, 10);
      });
    }

    // switch back to orbital-dark: node.radius/views return to the exact
    // totalSize baseline (recomputable from the kept driver inputs — no drift)
    apply(orbital.palette, orbital.nodeSizeDriver);
    expect(handles.entries[0].node.radius).toBeCloseTo(baselineA, 10);
    expect(handles.entries[1].node.radius).toBeCloseTo(baselineB, 10);
    expect(views[0].radius).toBeCloseTo(baselineA, 10);
    expect(views[1].radius).toBeCloseTo(baselineB, 10);
    expect(meshScaleA.calls.at(-1)).toBeCloseTo(baselineA, 10);
  });
});

describe("§3.2 P2P packet vertex colors follow the skin", () => {
  it("switching skin recolors the packet color attribute", () => {
    const p0 = makePalette(0);
    const p1 = makePalette(1);
    const { handles, packetAttr } = buildHandles(p0);
    const apply = createGalaxySkinApplier(handles);
    apply(p1, "totalSize");
    const expected = [
      ...lerpWhite(p1.nodes.immortal),
      ...lerpWhite(p1.nodes.webseed),
    ].map((v) => Math.fround(v)); // packet attr is a Float32Array
    expect(Array.from(packetAttr.array)).toEqual(expected);
    expect(packetAttr.needsUpdate).toBe(true);
  });

  it("galaxyPacketColorArray lerps each bucket color 35% toward white", () => {
    const tmp = makeColor();
    const colors = galaxyPacketColorArray(
      [{ entryIdx: 0 }, { entryIdx: 1 }],
      (i) => (i === 0 ? 0x22c55e : 0xf59e0b),
      tmp,
    );
    expect(Array.from(colors)).toEqual(
      [
        ...lerpWhite(0x22c55e),
        ...lerpWhite(0xf59e0b),
      ].map((v) => Math.fround(v)),
    );
  });
});

describe("§3.12 hot-swap applier recolors everything else on every apply", () => {
  it("starfield, filaments, lights and bloom update per apply (guard is labels-only)", () => {
    const p0 = makePalette(0);
    const p1 = makePalette(1);
    const { handles, starAttr, filamentAttr } = buildHandles(p0);
    const apply = createGalaxySkinApplier(handles);
    apply(p1, "totalSize");

       // starfield: raw bucket colors (no lerp), float32-quantized
    expect(Array.from(starAttr.array)).toEqual(
      [
        ...hexRgb(p1.nodes.immortal),
        ...hexRgb(p1.nodes.webseed),
      ].map((v) => Math.fround(v)),
    );
    expect(starAttr.needsUpdate).toBe(true);

       // filaments: first vertex dimmed 0.35×, second full
    const imm = hexRgb(p1.nodes.immortal);
    const web = hexRgb(p1.nodes.webseed);
    expect(Array.from(filamentAttr.array)).toEqual(
      [
        imm[0] * 0.35, imm[1] * 0.35, imm[2] * 0.35, imm[0], imm[1], imm[2],
        web[0] * 0.35, web[1] * 0.35, web[2] * 0.35, web[0], web[1], web[2],
      ].map((v) => Math.fround(v)),
    );
    expect(filamentAttr.needsUpdate).toBe(true);

       // background / bloom / lights
    expect((handles.scene.background as unknown as { calls: number[] }).calls).toContain(p1.bg);
    expect(handles.bloomPass.strength).toBe(p1.bloom.strength);
    expect(handles.bloomPass.radius).toBe(p1.bloom.radius);
    expect(handles.bloomPass.threshold).toBe(p1.bloom.threshold);
    expect((handles.ambientLight.color as unknown as { calls: number[] }).calls).toContain(
      p1.ambient.color,
    );
    expect((handles.coreLight.color as unknown as { calls: number[] }).calls).toContain(
      p1.core.halo,
    );
    expect((handles.rimLight.color as unknown as { calls: number[] }).calls).toContain(
      p1.rim.color,
    );
  });
});

/* ------------------------------------------------------------------ */
/* Review findings — §3.11 replay/live-tick sizing          */
/* ------------------------------------------------------------------ */

describe("§3.11 replay under the active params driver", () => {
  const replayHex = {
    immortal: 0x22c55e,
    vulnerable: 0xf59e0b,
    endangered: 0xef4444,
    webseed: 0x38bdf8,
  };

  /** Replay views sharing mesh/halo/node objects with the entries — the
   * exact Swarm3D scene wiring (). */
  function buildReplayViews(handles: GalaxySkinHandles): NodeVisualView[] {
    return handles.entries.map((e, i) => ({
      infoHash: i === 0 ? "aa11" : "bb22",
      bucket: (i === 0 ? "immortal" : "webseed") as NodeVisualView["bucket"],
      radius: e.node.radius,
      mesh: e.mesh,
      material: e.mat,
      halo: e.halo,
      node: e.node,
    }));
  }

  it("applyGalaxySkin(nebula, params) → applySnapshotToNodes stays params-driven and mutually consistent", () => {
    const nebula = resolveSkin("nebula", "galaxy") as GalaxySkinDef;
    const p0 = makePalette(0);
    const { handles, meshScaleA, haloScaleA, meshScaleB, haloScaleB } = buildHandles(p0);
    const apply = createGalaxySkinApplier(handles);
    apply(nebula.palette, "params"); // mount under Nebula (params driver)

    const views = buildReplayViews(handles);
    handles.views = views; // applier and replay share the same view objects

    // snapshot inputs match the live driver inputs → radii must equal the
    // params-driven radii the applier just applied (regression: the
    // old code silently fell back to the totalSize baseline here)
    const snap = buildSnapshot(
      [
        { infoHash: "aa11", seeders: 12, leechers: 0, size: 8e9 },
        { infoHash: "bb22", seeders: 0, leechers: 1, size: 2e9 },
      ],
      3_000,
    );
    const paramsByHash = new Map<string, string | undefined>([
      ["aa11", "8B"],
      ["bb22", undefined],
    ]);
    const updated = applySnapshotToNodes(views, snap, replayHex, {
      sizeDriver: "params",
      paramsByHash,
    });
    expect(updated).toBe(2);

    const rA = expectedRadius("params", 8e9, "8B", 12);
    const rB = expectedRadius("params", 2e9, undefined, 0);
    // node.radius, view.radius, mesh.scale and halo.scale all follow the
    // params driver AND are mutually consistent
    expect(views[0]!.radius).toBeCloseTo(rA, 10);
    expect(views[0]!.node!.radius).toBeCloseTo(rA, 10);
    expect(meshScaleA.calls.at(-1)).toBeCloseTo(rA, 10);
    expect(haloScaleA.calls.at(-1)).toBeCloseTo(rA * 4.0, 10);
    expect(views[1]!.radius).toBeCloseTo(rB, 10);
    expect(views[1]!.node!.radius).toBeCloseTo(rB, 10);
    expect(meshScaleB.calls.at(-1)).toBeCloseTo(rB, 10);
    expect(haloScaleB.calls.at(-1)).toBeCloseTo(rB * 4.0, 10);
       // shared view objects: the applier's view row is the replay view row
    expect(handles.views[0]).toBe(views[0]);
  });

  it("scrub frames with different seeders stay params-driven; node.radius re-syncs", () => {
    const nebula = resolveSkin("nebula", "galaxy") as GalaxySkinDef;
    const { handles, meshScaleA, haloScaleA } = buildHandles(nebula.palette);
    const apply = createGalaxySkinApplier(handles);
    apply(nebula.palette, "params");
    const views = buildReplayViews(handles);
    handles.views = views;

       // older snapshot: aa11 dropped from 12 → 3 seeders
    const snap = buildSnapshot(
      [{ infoHash: "aa11", seeders: 3, leechers: 0, size: 8e9 }],
      2_000,
    );
    const paramsByHash = new Map<string, string | undefined>([["aa11", "8B"]]);
    applySnapshotToNodes(views, snap, replayHex, {
      sizeDriver: "params",
      paramsByHash,
    });

    const rA = expectedRadius("params", 8e9, "8B", 3);
    expect(views[0]!.radius).toBeCloseTo(rA, 10);
    expect(views[0]!.node!.radius).toBeCloseTo(rA, 10);
    expect(meshScaleA.calls.at(-1)).toBeCloseTo(rA, 10);
    expect(haloScaleA.calls.at(-1)).toBeCloseTo(rA * 4.0, 10);
  });

  it("switching back to totalSize restores the legacy baseline after replay", () => {
    const nebula = resolveSkin("nebula", "galaxy") as GalaxySkinDef;
    const orbital = resolveSkin("orbital-dark", "galaxy") as GalaxySkinDef;
    const { handles, meshScaleA, haloScaleA } = buildHandles(orbital.palette);
    const apply = createGalaxySkinApplier(handles);
    apply(nebula.palette, "params");
    const views = buildReplayViews(handles);
    handles.views = views;

    const snap = buildSnapshot(
      [{ infoHash: "aa11", seeders: 12, leechers: 0, size: 8e9 }],
      3_000,
    );
    const paramsByHash = new Map<string, string | undefined>([["aa11", "8B"]]);
    applySnapshotToNodes(views, snap, replayHex, {
      sizeDriver: "params",
      paramsByHash,
    });
    expect(views[0]!.radius).toBeCloseTo(expectedRadius("params", 8e9, "8B", 12), 10);

    // switch back to orbital-dark → the applier must restore the exact
    // totalSize baseline (reversible, drift-free after replay)
    apply(orbital.palette, orbital.nodeSizeDriver);
    const baseline = expectedRadius("totalSize", 8e9, "8B", 12);
    expect(views[0]!.radius).toBeCloseTo(baseline, 10);
    expect(views[0]!.node!.radius).toBeCloseTo(baseline, 10);
    expect(meshScaleA.calls.at(-1)).toBeCloseTo(baseline, 10);
    expect(haloScaleA.calls.at(-1)).toBeCloseTo(baseline * 4.0, 10);
  });
});

const hexRgb = (hex: number): [number, number, number] => [
  ((hex >> 16) & 255) / 255,
  ((hex >> 8) & 255) / 255,
  (hex & 255) / 255,
];