/**
 * Galaxy (§3.7) scene-audio wiring tests — pages/Swarm3D.tsx integration.
 *
 * Verifies the pure sound-field selection helpers in lib/swarm3d.ts
 * (pickGalaxyAudioFocus / galaxyBlipEligible) and their end-to-end wiring
 * through attachSceneAudio(): default muted, gesture opt-in, camera-distance
 * × node-health sound field, active-vs-dead volume gap, cross-scene
 * preference restore and unmount release. Fully offline (fake WebAudio).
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
} from "./audio";
import {
  attachSceneAudio,
  distanceAttenuation,
  loudnessFromSeeders,
  type SceneAudioHandle,
} from "./sceneAudio";
import {
  galaxyBlipEligible,
  pickGalaxyAudioFocus,
  type GalaxyAudioNodeInput,
} from "./swarm3d";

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
  handles: SceneAudioHandle[];
}

function harness(seedStorage?: Record<string, string>): Harness {
  const ctx = new FakeAudioContext();
  const deps: AudioEngineDeps = {
    createContext: () => ctx as unknown as AudioContext,
    storage: makeMemoryStorage(seedStorage),
    now: () => 10_000,
    random: () => 0.5,
  };
  return { ctx, deps, handles: [] };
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

function node(
  infoHashHex: string,
  x: number,
  y: number,
  z: number,
  seeders: number,
): GalaxyAudioNodeInput {
  return { infoHashHex, position: { x, y, z }, seeders };
}

beforeEach(() => {
  __resetAudioForTest();
});
afterEach(() => {
  __resetAudioForTest();
  for (const handles of handlesOf) for (const handle of handles) handle.dispose();
});

const handlesOf: SceneAudioHandle[][] = [];
function trackHandles(h: Harness): Harness {
  handlesOf.push(h.handles);
  return h;
}

/* ---------------- pure selection helpers ---------------- */

describe("pickGalaxyAudioFocus (§3.7 galaxy sound-field selection)", () => {
  const camera = { x: 0, y: 0, z: 0 };

  it("prefers the hovered node over selection and nearest", () => {
    const nodes = [
      node("a".repeat(40), 30, 0, 0, 1), // nearest
      node("b".repeat(40), 5, 0, 0, 0), // selected
      node("c".repeat(40), 50, 0, 0, 0), // hovered
    ];
    const frame = pickGalaxyAudioFocus({
      cameraPosition: camera,
      selectedHash: "b".repeat(40),
      hoveredHash: "C".repeat(40), // case-insensitive
      nodes,
      totalSeeders: 7,
    });
    expect(frame).not.toBeNull();
    expect(frame!.distance).toBe(50);
    expect(frame!.seeders).toBe(0);
    expect(frame!.totalSeeders).toBe(7);
  });

  it("falls back to selection when nothing is hovered", () => {
    const nodes = [
      node("a".repeat(40), 30, 0, 0, 1),
      node("b".repeat(40), 5, 0, 0, 2),
    ];
    const frame = pickGalaxyAudioFocus({
      cameraPosition: camera,
      selectedHash: "B".repeat(40),
      hoveredHash: null,
      nodes,
      totalSeeders: 3,
    });
    expect(frame!.distance).toBe(5);
    expect(frame!.seeders).toBe(2);
  });

  it("sourcePosition is the focus position minus the camera position", () => {
    const cam = { x: 1, y: 2, z: 3 };
    const nodes = [node("a".repeat(40), 4, 2, 9, 0)];
    const frame = pickGalaxyAudioFocus({
      cameraPosition: cam,
      selectedHash: null,
      hoveredHash: null,
      nodes,
      totalSeeders: 0,
    });
    expect(frame!.sourcePosition).toEqual({ x: 3, y: 0, z: 6 });
    expect(Math.abs(frame!.distance - Math.sqrt(9 + 36))).toBeLessThan(1e-12);
  });

  it("with no hover/selection picks the nearest ACTIVE node, else nearest overall", () => {
    const nodes = [
      node("a".repeat(40), 10, 0, 0, 0), // nearest but dead
      node("b".repeat(40), 20, 0, 0, 4), // nearest active
      node("c".repeat(40), 40, 0, 0, 1),
    ];
    const frame = pickGalaxyAudioFocus({
      cameraPosition: camera,
      selectedHash: null,
      hoveredHash: null,
      nodes,
      totalSeeders: 5,
    });
    expect(frame!.distance).toBe(20);
    expect(frame!.seeders).toBe(4);

    const allDead = nodes.map((n) => ({ ...n, seeders: 0 }));
    const fallback = pickGalaxyAudioFocus({
      cameraPosition: camera,
      selectedHash: null,
      hoveredHash: null,
      nodes: allDead,
      totalSeeders: 0,
    });
    expect(fallback!.distance).toBe(10); // nearest overall when nothing is active
  });

  it("returns null for an empty node set", () => {
    expect(
      pickGalaxyAudioFocus({
        cameraPosition: camera,
        selectedHash: "a".repeat(40),
        hoveredHash: null,
        nodes: [],
        totalSeeders: 0,
      }),
    ).toBeNull();
  });

  it("galaxyBlipEligible fires only for seeder-active frames", () => {
    expect(galaxyBlipEligible(null)).toBe(false);
    const dead = pickGalaxyAudioFocus({
      cameraPosition: camera,
      selectedHash: null,
      hoveredHash: null,
      nodes: [node("a".repeat(40), 1, 0, 0, 0)],
      totalSeeders: 0,
    });
    const active = pickGalaxyAudioFocus({
      cameraPosition: camera,
      selectedHash: null,
      hoveredHash: null,
      nodes: [node("a".repeat(40), 1, 0, 0, 3)],
      totalSeeders: 3,
    });
    expect(galaxyBlipEligible(dead)).toBe(false);
    expect(galaxyBlipEligible(active)).toBe(true);
  });
});

/* ---------------- end-to-end wiring through attachSceneAudio ---------------- */

describe("Swarm3D §3.7 audio wiring (offline, fake WebAudio)", () => {
  it("default muted: a galaxy animate frame creates no engine and fires no requests", async () => {
    let contextCreations = 0;
    const ctx = new FakeAudioContext();
    const h = trackHandles(
      harness(),
    );
    h.deps.createContext = () => {
      contextCreations++;
      return ctx as unknown as AudioContext;
    };
    // No initAudioEngine, no opt-in: the exact muted animate() path
    const frame = pickGalaxyAudioFocus({
      cameraPosition: { x: 0, y: 0, z: 0 },
      selectedHash: null,
      hoveredHash: null,
      nodes: [node("a".repeat(40), 5, 0, 0, 8)],
      totalSeeders: 42,
    });
    const handle = attach(h);
    const { calls } = await withFetchSpy(() => {
      handle.updateFrame(frame!);
    });
    expect(contextCreations).toBe(0); // engine never built while muted
    expect(h.ctx.nodes.length).toBe(0);
    expect(calls).toHaveLength(0);
    expect(getAudioDebugState().initialized).toBe(false);
    handle.dispose();
  });

  it("gesture opt-in drives the panner and drone from camera distance × node health", async () => {
    const h = trackHandles(harness());
    initAudioEngine(h.deps);
    const enabled = setAudioEnabled(true);
    expect(enabled).toBe(true);
    expect(isAudioEnabled()).toBe(true);

    const camera = { x: 0, y: 0, z: 0 };
    const nodes = [
      node("a".repeat(40), 0, 0, 6, 10), // active, close: at the source
      node("b".repeat(40), 0, 0, 80, 10), // active but beyond audible radius
    ];
    const frame = pickGalaxyAudioFocus({
      cameraPosition: camera,
      selectedHash: "a".repeat(40),
      hoveredHash: null,
      nodes,
      totalSeeders: 40,
    });
    const handle = attach(h);
    const { calls } = await withFetchSpy(() => {
      handle.updateFrame(frame!);
    });
    expect(calls).toHaveLength(0); // fully procedural, zero source requests

    const panner = h.ctx.nodes.find((n) => n.kind === "panner")!.node as FakePanner;
    expect(panner.positionX.value).toBe(0);
    expect(panner.positionZ.value).toBe(6); // sourcePosition = node - camera
    // droneGain is the second gain node built (master first) in buildEngine
    const gains = h.ctx.nodes.filter((n) => n.kind === "gain");
    const droneGain = gains[1].node as FakeGain;
    const expected =
      loudnessFromSeeders(10) * distanceAttenuation(6) * 0.35;
    expect(droneGain.gain.value).toBeCloseTo(expected, 9); // health × distance loudness

    // Dead node at the same distance → zero drone loudness
    handle.updateFrame({
      sourcePosition: { x: 0, y: 0, z: 6 },
      distance: 6,
      seeders: 0,
      totalSeeders: 40,
    });
    expect(droneGain.gain.value).toBe(0);
    handle.dispose();
  });

  it("active vs weak node gap is >= 6 dB at equal distance (§3.7 acceptance 2)", () => {
    const h = trackHandles(harness({ [AUDIO_PREF_KEY]: "1" }));
    initAudioEngine(h.deps);
    const handle = attach(h);
    const gains = h.ctx.nodes.filter((n) => n.kind === "gain");
    const droneGain = gains[1].node as FakeGain;

    handle.updateFrame({
      sourcePosition: { x: 0, y: 0, z: 4 },
      distance: 4,
      seeders: 10, // immortal-tier node
      totalSeeders: 30,
    });
    const strong = droneGain.gain.value;
    handle.updateFrame({
      sourcePosition: { x: 0, y: 0, z: 4 },
      distance: 4,
      seeders: 1, // same distance, single seeder
      totalSeeders: 30,
    });
    const weak = droneGain.gain.value;
    expect(strong).toBeGreaterThan(0);
    const db = 20 * Math.log10(strong / weak);
    expect(db).toBeGreaterThanOrEqual(6);
    handle.dispose();
  });

  it("cross-scene preference restore: a stored opt-in un-mutes on reload/re-mount", () => {
    // Scene A: user opts in via gesture → persisted under openweights:audio
    const ha = trackHandles(harness());
    initAudioEngine(ha.deps);
    setAudioEnabled(true);
    expect(ha.deps.storage!.getItem(AUDIO_PREF_KEY)).toBe("1");
    ha.handles.forEach((x) => x.dispose());

    // "Reload": fresh module state, same storage → restored enabled + unmuted
    __resetAudioForTest();
    const hb = trackHandles(harness({ [AUDIO_PREF_KEY]: "1" }));
    initAudioEngine(hb.deps);
    expect(isAudioEnabled()).toBe(true);
    const dbg = getAudioDebugState();
    expect(dbg.initialized).toBe(true);
    expect(dbg.masterGain).toBeCloseTo(0.8, 6); // unmuted master on restore
    hb.handles.forEach((x) => x.dispose());
  });

  it("unmount release: disposed handle stops driving the shared engine", () => {
    const h = trackHandles(harness({ [AUDIO_PREF_KEY]: "1" }));
    initAudioEngine(h.deps);
    const nodesAfterInit = h.ctx.nodes.length;

       // Route remounts / StrictMode double-mount share one engine graph
    const a = attach(h);
    const b = attach(h);
    expect(h.ctx.nodes.length).toBe(nodesAfterInit);

    a.updateFrame({ sourcePosition: { x: 1, y: 0, z: 2 }, distance: 2, seeders: 5, totalSeeders: 9 });
    a.dispose();
    a.dispose(); // idempotent
    const before = h.ctx.nodes.length;
    a.updateFrame({ sourcePosition: { x: 9, y: 9, z: 9 }, distance: 0.5, seeders: 9, totalSeeders: 9 });
    a.playInteraction("tap");
    expect(h.ctx.nodes.length).toBe(before); // disposed handle fires nothing

    // The still-mounted scene handle keeps working on the same graph
    const gains = h.ctx.nodes.filter((n) => n.kind === "gain");
    const droneGain = gains[1].node as FakeGain;
    b.updateFrame({ sourcePosition: { x: 0, y: 0, z: 3 }, distance: 3, seeders: 10, totalSeeders: 9 });
    expect(droneGain.gain.value).toBeGreaterThan(0);
    b.dispose();
    // goal : releasing the LAST scene handle stops all sources and
    // closes the AudioContext (route leave fully releases audio)
    expect(getAudioDebugState().initialized).toBe(false);
    expect(h.ctx.closeCalls).toBe(1);
  });
});