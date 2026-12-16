/**
 * Forest scene audio integration tests — technical plan v1.1 §3.7 wiring in
 * CatalogTree.tsx (the /discover/3d procedural forest).
 *
 * Verifies the scene-side contract that CatalogTree.tsx now fulfils:
 *  - computeForestAudioSource picks the selected tree (or the tree nearest
 *    the camera) and emits a camera-relative source position + distance +
 *    health (seeders) — the exact inputs sceneAudio.updateFrame consumes;
 *  - muted by default (opt-in gesture only), preference persisted under
 *    openweights:audio;
 *  - enabled: drone loudness/panner follow camera distance and live
 *    seeder health, with ≥6 dB between an active area and a dead zone;
 *  - repeated mounts (StrictMode/route remount) never stack voices;
 *  - dispose on unmount releases the handle; zero fetch requests throughout
 *    (100% procedural WebAudio, no external sources).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AUDIO_PREF_KEY,
  __resetAudioForTest,
  getAudioDebugState,
  initAudioEngine,
  isAudioEnabled,
  setAudioEnabled,
  type AudioEngineDeps,
} from "../lib/audio";
import {
  AMBIENT_AUDIBLE_RADIUS,
  attachSceneAudio,
  distanceAttenuation,
  loudnessFromSeeders,
  type SceneAudioHandle,
} from "../lib/sceneAudio";
import {
  computeForestAudioSource,
  type ForestAudioTreeLike,
} from "./CatalogTree";

/* ---------------- fakes (mirror sceneAudio.test.ts) ---------------- */

class FakeParam {
  value = 0;
  setValueAtTime(v: number) {
    this.value = v;
  }
  linearRampToValueAtTime(v: number) {
    this.value = v;
  }
  exponentialRampToValueAtTime(v: number) {
    this.value = v;
  }
  setTargetAtTime(v: number) {
    this.value = v;
  }
  cancelScheduledValues() {}
}

class FakeNode {
  connect(dest: unknown): unknown {
    return dest;
  }
  disconnect(): void {}
}

class FakeSource extends FakeNode {
  started = false;
  stopCalls = 0;
  start(): void {
    this.started = true;
  }
  stop(): void {
    this.stopCalls++;
  }
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}
class FakeOsc extends FakeSource {
  frequency = new FakeParam();
  detune = new FakeParam();
}
class FakeBufferSource extends FakeSource {
  buffer: unknown = null;
  loop = false;
}
class FakeFilter extends FakeNode {
  frequency = new FakeParam();
  Q = new FakeParam();
}
class FakePanner extends FakeNode {
  panningModel = "";
  refDistance = 1;
  maxDistance = 10000;
  rolloffFactor = 1;
  positionX = new FakeParam();
  positionY = new FakeParam();
  positionZ = new FakeParam();
}
class FakeCompressor extends FakeNode {
  threshold = new FakeParam();
  knee = new FakeParam();
  ratio = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
}

class FakeAudioContext {
  state = "suspended";
  currentTime = 0;
  sampleRate = 44100;
  destination = new FakeNode();
  closeCalls = 0;
  nodes: { kind: string; node: FakeNode }[] = [];

  private track<T extends FakeNode>(kind: string, node: T): T {
    this.nodes.push({ kind, node });
    return node;
  }
  createGain(): GainNode {
    return this.track("gain", new FakeGain()) as unknown as GainNode;
  }
  createOscillator(): OscillatorNode {
    return this.track("oscillator", new FakeOsc()) as unknown as OscillatorNode;
  }
  createBufferSource(): AudioBufferSourceNode {
    return this.track("bufferSource", new FakeBufferSource()) as unknown as AudioBufferSourceNode;
  }
  createBiquadFilter(): BiquadFilterNode {
    return this.track("biquad", new FakeFilter()) as unknown as BiquadFilterNode;
  }
  createPanner(): PannerNode {
    return this.track("panner", new FakePanner()) as unknown as PannerNode;
  }
  createDynamicsCompressor(): DynamicsCompressorNode {
    return this.track("compressor", new FakeCompressor()) as unknown as DynamicsCompressorNode;
  }
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer {
    const data = new Float32Array(length);
    return {
      numberOfChannels: channels,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: () => data,
    } as unknown as AudioBuffer;
  }
  decodeAudioData(_data: ArrayBuffer): Promise<AudioBuffer> {
    return Promise.resolve(this.createBuffer(1, 4410, 44100) as unknown as AudioBuffer);
  }
  async resume(): Promise<void> {
    this.state = "running";
  }
  async close(): Promise<void> {
    this.closeCalls++;
    this.state = "closed";
  }
}

function makeMemoryStorage(seed?: Record<string, string>): Storage {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
  } as Storage;
}

interface Harness {
  ctx: FakeAudioContext;
  deps: AudioEngineDeps;
  storage: Storage;
  handles: SceneAudioHandle[];
}

function harness(seed?: Record<string, string>): Harness {
  const ctx = new FakeAudioContext();
  const storage = makeMemoryStorage(seed);
  const deps: AudioEngineDeps = {
    createContext: () => ctx as unknown as AudioContext,
    storage,
    now: () => 10_000,
    random: () => 0.5,
  };
  return { ctx, deps, storage, handles: [] };
}

function attach(h: Harness): SceneAudioHandle {
  const handle = attachSceneAudio();
  h.handles.push(handle);
  return handle;
}

async function withFetchSpy<T>(run: () => T | Promise<T>): Promise<{ calls: string[]; result: T }> {
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = ((url: string) => {
    calls.push(url);
    return Promise.resolve(new Response("", { status: 200 }));
  }) as unknown as typeof fetch;
  try {
    const result = await run();
    return { calls, result };
  } finally {
    globalThis.fetch = original;
  }
}

beforeEach(() => {
  __resetAudioForTest();
});
afterEach(() => {
  __resetAudioForTest();
});

/** Three fake PlacedTree-shaped trees with known origins and health. */
function makeForestTrees(): ForestAudioTreeLike[] {
  return [
    { origin: { x: -40, y: 8, z: 0 }, totalSeeders: 0 }, // dead zone tree, far west
    { origin: { x: 30, y: 12, z: 0 }, totalSeeders: 10 }, // active tree, far east
    { origin: { x: 10, y: 6, z: 4 }, totalSeeders: 4 }, // active tree, near
  ];
}

/* ---------------- source selection (pure) ---------------- */

describe("CatalogTree forest audio source selection (§3.7)", () => {
  it("returns null for an empty forest", () => {
    expect(computeForestAudioSource({ x: 0, y: 0, z: 0 }, [], null)).toBeNull();
  });

  it("picks the tree nearest the camera when nothing is selected", () => {
    const src = computeForestAudioSource({ x: 0, y: 0, z: 0 }, makeForestTrees(), null);
    expect(src).not.toBeNull();
       // nearest to origin is tree 2 (10,6,4): dist = sqrt(100+36+16)
    expect(src!.distance).toBeCloseTo(Math.sqrt(152), 6);
    expect(src!.seeders).toBe(4);
    expect(src!.sourcePosition).toEqual({ x: 10, y: 6, z: 4 });
  });

  it("honours the selected tree index even when a nearer tree exists", () => {
    const src = computeForestAudioSource({ x: 0, y: 0, z: 0 }, makeForestTrees(), 1);
    expect(src!.seeders).toBe(10);
    expect(src!.distance).toBeCloseTo(Math.sqrt(900 + 144), 6);
    expect(src!.sourcePosition).toEqual({ x: 30, y: 12, z: 0 });
  });

  it("emits the source position relative to the camera listener", () => {
    const src = computeForestAudioSource({ x: 2, y: 1, z: 2 }, makeForestTrees(), 2);
    expect(src!.sourcePosition).toEqual({ x: 8, y: 5, z: 2 });
  });

  it("acceptance §3.7 #2: active area vs dead zone differ by ≥ 6 dB at equal distance", () => {
    // Same camera distance from the dead tree (0 seeders) and the active
    // tree (10 seeders): amplitude ratio must be ≥ 10^(6/20) ≈ 2.
    const trees: ForestAudioTreeLike[] = [
      { origin: { x: 2, y: 0, z: 0 }, totalSeeders: 0 }, // dead zone
      { origin: { x: -2, y: 0, z: 0 }, totalSeeders: 10 }, // active zone
    ];
    const dead = computeForestAudioSource({ x: 0, y: 0, z: 0 }, trees, 0)!;
    const active = computeForestAudioSource({ x: 0, y: 0, z: 0 }, trees, 1)!;
    const deadAmp = loudnessFromSeeders(dead.seeders) * distanceAttenuation(dead.distance);
    const activeAmp = loudnessFromSeeders(active.seeders) * distanceAttenuation(active.distance);
    expect(activeAmp / Math.max(deadAmp, 1e-9)).toBeGreaterThanOrEqual(2); // ≥ 6 dB
    expect(activeAmp).toBeGreaterThan(0.9); // near source, no attenuation
    expect(deadAmp).toBe(0);
  });
});

/* ---------------- scene wiring behaviour ---------------- */

describe("CatalogTree forest scene audio wiring (§3.7)", () => {
  it("is muted by default: forest frames create no nodes and fire no requests", async () => {
    const h = harness();
    expect(isAudioEnabled()).toBe(false); // default silent
    const handle = attach(h);
    expect(isAudioEnabled()).toBe(false); // default silent
    const totalSeeders = 14; // 0 + 10 + 4
    const { calls } = await withFetchSpy(() => {
      for (let i = 0; i < 5; i++) {
        const src = computeForestAudioSource({ x: i, y: 2, z: 0 }, makeForestTrees(), null);
        handle.updateFrame({ ...src!, totalSeeders });
        handle.playInteraction("confirm");
      }
    });
    expect(h.ctx.nodes.length).toBe(0);
    expect(calls).toHaveLength(0);
    expect(getAudioDebugState().initialized).toBe(false);
    handle.dispose();
  });

  it("user gesture (setAudioEnabled) opts in and restores from openweights:audio", async () => {
       // fresh visitor: default silent, first gesture enables + persists
    const fresh = harness();
    expect(isAudioEnabled()).toBe(false);
    initAudioEngine(fresh.deps);
    const enabled = setAudioEnabled(true);
    expect(enabled).toBe(true);
    expect(isAudioEnabled()).toBe(true);
    expect(fresh.storage.getItem(AUDIO_PREF_KEY)).toBe("1"); // persisted by engine
    expect(fresh.ctx.state).toBe("running"); // resumed on gesture
    for (const handle of fresh.handles) handle.dispose();

       // persisted preference from a previous session is restored on load
    const restored = harness({ [AUDIO_PREF_KEY]: "1" });
    initAudioEngine(restored.deps);
    expect(isAudioEnabled()).toBe(true);
    expect(getAudioDebugState().initialized).toBe(true);
    restored.handles.push(attachSceneAudio());
    for (const handle of restored.handles) handle.dispose();
    __resetAudioForTest();
  });

  it("enabled: forest frames drive the drone by camera distance and live health", async () => {
    const h = harness({ [AUDIO_PREF_KEY]: "1" });
    initAudioEngine(h.deps);
    const handle = attach(h);
    const totalSeeders = 14;
    const { calls } = await withFetchSpy(() => {
           // camera at the active tree (10, 6, 4) → distance 0, no attenuation
      const src = computeForestAudioSource({ x: 10, y: 6, z: 4 }, makeForestTrees(), null);
      handle.updateFrame({ ...src!, totalSeeders });
      handle.playInteraction("tap");
    });
    expect(calls).toHaveLength(0);
    const panner = h.ctx.nodes.find((n) => n.kind === "panner")!.node as FakePanner;
    expect(panner.positionX.value).toBe(0);
    expect(panner.positionY.value).toBe(0);
    expect(panner.positionZ.value).toBe(0);
    const gains = h.ctx.nodes.filter((n) => n.kind === "gain");
    const expected = loudnessFromSeeders(4) * distanceAttenuation(0) * 0.35;
    expect(gains.some((n) => Math.abs((n.node as FakeGain).gain.value - expected) < 1e-9)).toBe(
      true,
    );
    handle.dispose();
  });

  it("enabled: drone gain falls continuously as the camera sweeps away", async () => {
    const h = harness({ [AUDIO_PREF_KEY]: "1" });
    initAudioEngine(h.deps);
    const handle = attach(h);
    const trees = makeForestTrees();
    let prevGain = Infinity;
    for (let i = 0; i <= 6; i++) {
      const d = i * 10; // sweep 0 → 60 units out
      const src = computeForestAudioSource({ x: 10 + d, y: 6, z: 4 }, trees, 2);
      handle.updateFrame({ ...src!, totalSeeders: 14 });
      const gains = h.ctx.nodes.filter((n) => n.kind === "gain");
      const expected = loudnessFromSeeders(4) * distanceAttenuation(d) * 0.35;
      expect(gains.some((n) => Math.abs((n.node as FakeGain).gain.value - expected) < 1e-9)).toBe(
        true,
      );
      const cur = loudnessFromSeeders(4) * distanceAttenuation(d);
      expect(cur).toBeLessThanOrEqual(prevGain); // continuous decay
      prevGain = cur;
    }
    handle.dispose();
  });

  it("repeated forest mounts never stack voices; dispose releases on unmount", async () => {
    const h = harness({ [AUDIO_PREF_KEY]: "1" });
    initAudioEngine(h.deps);
    const nodesAfterInit = h.ctx.nodes.length;

       // StrictMode double-mount / route remount of the forest scene
    const a = attach(h);
    const b = attach(h);
    for (const handle of [a, b]) {
      const src = computeForestAudioSource({ x: 10, y: 6, z: 4 }, makeForestTrees(), null);
      handle.updateFrame({ ...src!, totalSeeders: 14 });
    }
    expect(h.ctx.nodes.length).toBe(nodesAfterInit); // no duplicate graph

    // unmount releases this handle; re-mount drives audio again
    a.dispose();
    const nodesBefore = h.ctx.nodes.length;
    const src = computeForestAudioSource({ x: 10, y: 6, z: 4 }, makeForestTrees(), null);
    a.updateFrame({ ...src!, totalSeeders: 14 });
    expect(h.ctx.nodes.length).toBe(nodesBefore); // disposed handle is inert
    b.dispose();
    // goal : releasing the LAST scene handle stops all sources and
    // closes the AudioContext (route leave fully releases audio)
    expect(getAudioDebugState().initialized).toBe(false);
    expect(h.ctx.closeCalls).toBe(1);
  });
});