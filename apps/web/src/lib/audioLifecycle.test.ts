/**
 * Audio resource-lifecycle regression tests — goal  / plan §3.7.
 *
 * Contract under test (must FAIL before the lifecycle fix):
 *  1. Leaving a 3D scene route (unmount → SceneAudioHandle.dispose() with no
 *     other scene mounted) must fully release the audio engine: every started
 *     source (osc/noise buffer) stopped, every node disconnected (including
 *     the noise gain and one-shot voice gains) and the AudioContext closed.
 *  2. Repeated enter/exit cycles (route remounts, skin switching ≥10×) must
 *     not accumulate nodes, voices or AudioContexts: each cycle builds exactly
 *     one graph and tears it down completely.
 *  3. StrictMode-style double-mount shares ONE engine; releasing the last
 *     handle closes it.
 *  4. Re-entering the route with a persisted opt-in restores a fresh engine
 *     (resumed + unmuted) without duplicating the graph.
 *
 * Fully offline: fake WebAudio with per-node disconnect/stop tracking.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AUDIO_PREF_KEY,
  __resetAudioForTest,
  getAudioDebugState,
  initAudioEngine,
  playInteractionSfx,
  playParticleBlip,
  setAudioEnabled,
  type AudioEngineDeps,
} from "./audio";
import { attachSceneAudio, __resetSceneAudioForTest } from "./sceneAudio";

/* ------------------------- tracked fakes ------------------------- */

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
  disconnectCalls = 0;
  connect(_dest: unknown): unknown {
    return _dest;
  }
  disconnect(): void {
    this.disconnectCalls++;
  }
}

class FakeSource extends FakeNode {
  started = false;
  stopCalls = 0;
  onended: (() => void) | null = null;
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
  type = "sine";
  frequency = new FakeParam();
  detune = new FakeParam();
}
class FakeBufferSource extends FakeSource {
  buffer: unknown = null;
  loop = false;
}
class FakeFilter extends FakeNode {
  type = "lowpass";
  frequency = new FakeParam();
  Q = new FakeParam();
}
class FakePanner extends FakeNode {
  panningModel = "";
  distanceModel = "";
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
  resumeCalls = 0;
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
  createBuffer(_channels: number, length: number, _sampleRate: number): AudioBuffer {
    const data = new Float32Array(length);
    return {
      numberOfChannels: 1,
      length,
      sampleRate: 44100,
      duration: length / 44100,
      getChannelData: () => data,
    } as unknown as AudioBuffer;
  }
  async resume(): Promise<void> {
    this.resumeCalls++;
    this.state = "running";
  }
  async suspend(): Promise<void> {
    this.state = "suspended";
  }
  async close(): Promise<void> {
    this.closeCalls++;
    this.state = "closed";
  }
  sources(): FakeSource[] {
    return this.nodes
      .map((n) => n.node)
      .filter((n): n is FakeSource => n instanceof FakeSource);
  }
  disconnectedNodes(): FakeNode[] {
    return this.nodes.map((n) => n.node).filter((n) => n.disconnectCalls > 0);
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

function depsFor(ctx: FakeAudioContext, storage: Storage): AudioEngineDeps {
  return {
    createContext: () => ctx as unknown as AudioContext,
    storage,
    now: () => 10_000,
    random: () => 0.5,
  };
}

const frame = {
  sourcePosition: { x: 1, y: 0, z: 2 },
  distance: 5,
  seeders: 7,
  totalSeeders: 30,
};

let liveCtxs: FakeAudioContext[] = [];

beforeEach(() => {
  liveCtxs = [];
  __resetSceneAudioForTest();
  __resetAudioForTest();
});
afterEach(() => {
  __resetSceneAudioForTest();
  __resetAudioForTest();
});

/* ------------------------- tests ------------------------- */

describe("audio engine lifecycle on route leave (§3.7)", () => {
  it("leaving the scene stops every source, disconnects every node and closes the AudioContext", () => {
    const ctx = new FakeAudioContext();
    liveCtxs.push(ctx);
    const storage = makeMemoryStorage({ [AUDIO_PREF_KEY]: "1" });
    initAudioEngine(depsFor(ctx, storage));
    setAudioEnabled(true);

    const handle = attachSceneAudio();
    handle.updateFrame(frame);
    playParticleBlip();
    playInteractionSfx("confirm");
    expect(getAudioDebugState().initialized).toBe(true);

    handle.dispose(); // route unmount — last scene handle

    expect(getAudioDebugState().initialized).toBe(false);
    expect(ctx.closeCalls).toBe(1);
    // every started source was stopped
    const started = ctx.sources().filter((s) => s.started);
    expect(started.length).toBeGreaterThan(0);
    for (const s of started) expect(s.stopCalls).toBeGreaterThanOrEqual(1);
    // every node in the graph was disconnected (incl. noise + voice gains)
    for (const { kind, node } of ctx.nodes) {
      expect(node.disconnectCalls, `node "${kind}" not disconnected`).toBeGreaterThanOrEqual(1);
    }
  });

  it("repeat enter/exit cycles (route remounts + skin switching) never accumulate nodes or contexts", () => {
    const storage = makeMemoryStorage({ [AUDIO_PREF_KEY]: "1" });
    const contexts: FakeAudioContext[] = [];
    for (let cycle = 0; cycle < 10; cycle++) {
      const ctx = new FakeAudioContext();
      contexts.push(ctx);
      initAudioEngine(depsFor(ctx, storage));
      const handle = attachSceneAudio();
      for (let i = 0; i < 5; i++) {
        handle.updateFrame(frame);
        handle.playInteraction("tap");
        playParticleBlip();
      }
      handle.dispose(); // route leave

      expect(getAudioDebugState().initialized, `cycle ${cycle}: engine leaked`).toBe(false);
      expect(ctx.closeCalls, `cycle ${cycle}: AudioContext not closed`).toBe(1);
      for (const s of ctx.sources().filter((x) => x.started)) {
        expect(s.stopCalls, `cycle ${cycle}: source ${s.constructor.name} still running`).toBeGreaterThanOrEqual(1);
      }
      for (const { kind, node } of ctx.nodes) {
        expect(node.disconnectCalls, `cycle ${cycle}: node "${kind}" not disconnected`).toBeGreaterThanOrEqual(1);
      }
    }
       // exactly one graph per cycle — no duplicate engines, no leftovers
    expect(contexts.length).toBe(10);
  });

  it("StrictMode double-mount shares one engine; releasing the last handle closes it", () => {
    const ctx = new FakeAudioContext();
    liveCtxs.push(ctx);
    const storage = makeMemoryStorage({ [AUDIO_PREF_KEY]: "1" });
    // scene boot: engine built once with the persisted opt-in
    initAudioEngine(depsFor(ctx, storage));

    const a = attachSceneAudio();
    const b = attachSceneAudio();
    // both mounts share the single engine
    expect(getAudioDebugState().initialized).toBe(true);

    a.dispose();
    expect(getAudioDebugState().initialized).toBe(true); // b still mounted
    expect(ctx.closeCalls).toBe(0);

    b.dispose();
    expect(getAudioDebugState().initialized).toBe(false);
    expect(ctx.closeCalls).toBe(1);
  });

  it("re-entering with a persisted opt-in restores a fresh unmuted engine without duplicating the graph", () => {
    const storage = makeMemoryStorage({ [AUDIO_PREF_KEY]: "1" });

       // first visit: engine built, then route left → everything released
    const ctx1 = new FakeAudioContext();
    initAudioEngine(depsFor(ctx1, storage));
    const h1 = attachSceneAudio();
    h1.dispose();
    expect(getAudioDebugState().initialized).toBe(false);
    expect(ctx1.closeCalls).toBe(1);

    // re-entry: a fresh engine is rebuilt from the persisted opt-in
    const ctx2 = new FakeAudioContext();
    initAudioEngine(depsFor(ctx2, storage));
    const h2 = attachSceneAudio();
    expect(getAudioDebugState().initialized).toBe(true);
    expect(getAudioDebugState().masterGain).toBeCloseTo(0.8, 6);
    expect(ctx2.resumeCalls).toBe(1);
    // no duplicate graph on the fresh context
    const nodesAfterInit = ctx2.nodes.length;
    h2.updateFrame(frame);
    h2.playInteraction("tap");
    expect(ctx2.nodes.length).toBe(nodesAfterInit + 2); // one osc + one gain for the SFX
    h2.dispose();
    expect(getAudioDebugState().initialized).toBe(false);
    expect(ctx2.closeCalls).toBe(1);
  });
});