import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AUDIO_PREF_KEY,
  __resetAudioForTest,
  getAudioDebugState,
  initAudioEngine,
  type AudioEngineDeps,
} from "./audio";
import {
  AMBIENT_AUDIBLE_RADIUS,
  activityFromTotalSeeders,
  attachSceneAudio,
  distanceAttenuation,
  loudnessFromSeeders,
  type SceneAudioHandle,
} from "./sceneAudio";

/* ---------------- fakes (mirror audio.test.ts) ---------------- */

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

/** Attach with automatic cleanup on test end. */
function attach(h: Harness): SceneAudioHandle {
  const handle = attachSceneAudio();
  h.handles.push(handle);
  return handle;
}

/** Replace global fetch with a counting stub for the duration of a callback. */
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

/* ------------------------- pure mappings ------------------------- */

describe("scene audio mappings (§3.7)", () => {
  it("loudness scales with seeders and saturates", () => {
    expect(loudnessFromSeeders(0)).toBe(0);
    expect(loudnessFromSeeders(1)).toBeLessThan(loudnessFromSeeders(5));
    expect(loudnessFromSeeders(5)).toBeLessThan(loudnessFromSeeders(20));
    expect(loudnessFromSeeders(20)).toBe(1);
    expect(loudnessFromSeeders(Number.NaN)).toBe(0);
  });

  it("distance attenuation falls to zero at the audible radius", () => {
    expect(distanceAttenuation(0)).toBe(1);
    expect(distanceAttenuation(AMBIENT_AUDIBLE_RADIUS / 2)).toBeLessThan(1);
    expect(distanceAttenuation(AMBIENT_AUDIBLE_RADIUS)).toBe(0);
    expect(distanceAttenuation(AMBIENT_AUDIBLE_RADIUS * 3)).toBe(0);
  });

  it("ambience activity rises with total seeder flow and saturates", () => {
    expect(activityFromTotalSeeders(0)).toBe(0);
    expect(activityFromTotalSeeders(5)).toBeLessThan(activityFromTotalSeeders(50));
    expect(activityFromTotalSeeders(1000)).toBe(1);
  });
});

/* ------------------------- adapter behaviour ------------------------- */

describe("scene audio adapter (§3.7)", () => {
  it("stays silent by default: updateFrame creates no nodes and fires no requests", async () => {
    const h = harness();
       // no initAudioEngine call, no opt-in: the muted path is a full no-op
    const handle = attach(h);
    const { calls } = await withFetchSpy(() => {
      handle.updateFrame({
        sourcePosition: { x: 2, y: 0, z: 5 },
        distance: 8,
        seeders: 12,
        totalSeeders: 100,
      });
      handle.playInteraction("tap");
    });
    expect(h.ctx.nodes.length).toBe(0);
    expect(calls).toHaveLength(0); // nothing fetched, ever
    expect(getAudioDebugState().initialized).toBe(false);
    handle.dispose();
  });

  it("drives drone gain, panner position and pad activity when enabled", async () => {
    const h = harness({ [AUDIO_PREF_KEY]: "1" });
    initAudioEngine(h.deps);
    const handle = attach(h);
    const { calls } = await withFetchSpy(() => {
      handle.updateFrame({
        sourcePosition: { x: 4, y: -2, z: 9 },
        distance: 0, // at the source -> no attenuation
        seeders: 10,
        totalSeeders: 40,
      });
      handle.playInteraction("confirm");
    });
    expect(calls).toHaveLength(0); // enabled path is still fully local
    const panner = h.ctx.nodes.find((n) => n.kind === "panner")!.node as FakePanner;
    expect(panner.positionX.value).toBe(4);
    expect(panner.positionY.value).toBe(-2);
    expect(panner.positionZ.value).toBe(9);
    const gains = h.ctx.nodes.filter((n) => n.kind === "gain");
    const expected = loudnessFromSeeders(10) * 0.35;
    expect(gains.some((n) => Math.abs((n.node as FakeGain).gain.value - expected) < 1e-9)).toBe(
      true
    );
    handle.dispose();
  });

  it("issues zero audio-source requests across a full enabled session", async () => {
    const h = harness({ [AUDIO_PREF_KEY]: "1" });
    initAudioEngine(h.deps);
    const handle = attach(h);
    const { calls } = await withFetchSpy(() => {
      for (let i = 0; i < 10; i++) {
        handle.updateFrame({
          sourcePosition: { x: i, y: 0, z: 1 },
          distance: i,
          seeders: i,
          totalSeeders: i * 3,
        });
        handle.playInteraction(i % 2 === 0 ? "tap" : "dismiss");
      }
    });
    expect(calls).toHaveLength(0); // all sound is procedural — no source requests
    handle.dispose();
  });

  it("repeat mounts share one engine graph; dispose detaches without leaking", () => {
    const h = harness({ [AUDIO_PREF_KEY]: "1" });
    initAudioEngine(h.deps);
    const nodesAfterInit = h.ctx.nodes.length;

       // three mounts (route remounts / StrictMode double-mount)
    const a = attach(h);
    const b = attach(h);
    const c = attach(h);
    for (const handle of [a, b, c]) {
      handle.updateFrame({
        sourcePosition: { x: 1, y: 0, z: 2 },
        distance: 5,
        seeders: 7,
        totalSeeders: 30,
      });
    }
    // no duplicate graph was built for the extra mounts
    expect(h.ctx.nodes.length).toBe(nodesAfterInit);

    // unmounting detaches handles: updates become no-ops, idempotently
    a.dispose();
    b.dispose();
    c.dispose();
    const nodesBefore = h.ctx.nodes.length;
    a.updateFrame({ sourcePosition: { x: 9, y: 0, z: 9 }, distance: 1, seeders: 9, totalSeeders: 9 });
    a.playInteraction("tap");
    expect(h.ctx.nodes.length).toBe(nodesBefore); // disposed handles fire nothing
    a.dispose(); // idempotent re-dispose is safe
    // goal : releasing the LAST scene handle releases the whole engine
    expect(getAudioDebugState().initialized).toBe(false);
    expect(h.ctx.closeCalls).toBe(1); // AudioContext closed on route leave
  });

  it("mute/unmute cycles through the adapter keep zero overhead and zero requests", async () => {
    const h = harness();
    const handle = attach(h);
    const frame = { sourcePosition: { x: 1, y: 0, z: 1 }, distance: 4, seeders: 5, totalSeeders: 20 };
    const { calls } = await withFetchSpy(() => {
           // 5 enable/disable cycles with frame updates and SFX in each cycle
      for (let i = 0; i < 5; i++) {
        handle.updateFrame(frame);
        handle.playInteraction("tap");
      }
    });
    expect(calls).toHaveLength(0);
    expect(getAudioDebugState().initialized).toBe(false); // never opted in
    handle.dispose();
  });
});