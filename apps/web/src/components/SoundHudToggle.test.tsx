/**
 * Regression tests for SoundHudToggle, plan §3.7.
 *
 * Bug: clicking the sound toggle flips audio state and persists
 * `openweights:audio`, but the button label stays "🔇 Sound on" because the
 * store subscription only listens for cross-tab `storage` events — a same-tab
 * click never notifies subscribers, so React never re-renders the label.
 *
 * These tests run offline with the injected fake AudioContext harness (same
 * pattern as lib/audio.test.ts) and render via react-dom/server (no DOM
 * needed): label content must follow the enabled state, and the toggle store
 * must notify same-tab subscribers synchronously on click.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SoundHudToggle,
  subscribeSoundToggle,
  clickSoundToggle,
} from "./SoundHudToggle";
import {
  AUDIO_PREF_KEY,
  __resetAudioForTest,
  initAudioEngine,
  isAudioEnabled,
  type AudioEngineDeps,
} from "../lib/audio";

/* ------------------------- fakes (from audio.test.ts) ------------------------- */

class FakeParam {
  value = 0;
  setValueAtTime(v: number) {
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
  start(): void {}
  stop(): void {}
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
  playbackRate = new FakeParam();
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

  createGain(): GainNode {
    return new FakeGain() as unknown as GainNode;
  }
  createOscillator(): OscillatorNode {
    return new FakeOsc() as unknown as OscillatorNode;
  }
  createBufferSource(): AudioBufferSourceNode {
    return new FakeBufferSource() as unknown as AudioBufferSourceNode;
  }
  createBiquadFilter(): BiquadFilterNode {
    return new FakeFilter() as unknown as BiquadFilterNode;
  }
  createPanner(): PannerNode {
    return new FakePanner() as unknown as PannerNode;
  }
  createDynamicsCompressor(): DynamicsCompressorNode {
    return new FakeCompressor() as unknown as DynamicsCompressorNode;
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
  async resume(): Promise<void> {
    this.state = "running";
  }
  async close(): Promise<void> {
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

function setup(seed?: Record<string, string>): { storage: Storage } {
  const storage = makeMemoryStorage(seed);
  const deps: AudioEngineDeps = {
    createContext: () => new FakeAudioContext() as unknown as AudioContext,
    storage,
    now: () => 1000,
    random: () => 0.5,
  };
  initAudioEngine(deps);
  return { storage };
}

beforeEach(() => {
  __resetAudioForTest();
});
afterEach(() => {
  __resetAudioForTest();
});

/* ------------------------------------------------------------------ */

describe("SoundHudToggle regressions", () => {
  it("clicking the toggle notifies same-tab subscribers immediately (label must re-render)", () => {
    setup(); // pref "0" → muted
    expect(isAudioEnabled()).toBe(false);

    let notifications = 0;
    const unsubscribe = subscribeSoundToggle(() => notifications++);

    expect(clickSoundToggle()).toBe(true); // gesture on
    expect(notifications).toBe(1); // must notify same-tab subscribers
    expect(isAudioEnabled()).toBe(true);

    expect(clickSoundToggle()).toBe(false); // gesture off
    expect(notifications).toBe(2);
    expect(isAudioEnabled()).toBe(false);

    unsubscribe();
  });

  it("rendered label follows the enabled state: 🔇 Sound on ↔ 🔊 Sound off", () => {
    setup();
    const off = renderToStaticMarkup(<SoundHudToggle />);
    expect(off).toContain("🔇");
    expect(off).toContain("Sound on");
    expect(off).not.toContain("Sound off");

    clickSoundToggle(); // click → state flips
    const on = renderToStaticMarkup(<SoundHudToggle />);
    expect(on).toContain("🔊");
    expect(on).toContain("Sound off");
    expect(on).not.toContain("Sound on");

    clickSoundToggle(); // click back
    const offAgain = renderToStaticMarkup(<SoundHudToggle />);
    expect(offAgain).toContain("🔇");
    expect(offAgain).toContain("Sound on");
  });

  it("after reload the label matches the persisted openweights:audio preference", () => {
    setup();
    clickSoundToggle(); // enable + persist
    expect(isAudioEnabled()).toBe(true);

    // "reload": a fresh render against the persisted preference must show the
    // enabled label (localStorage["openweights:audio"] === "1").
    __resetAudioForTest();
    setup({ [AUDIO_PREF_KEY]: "1" });
    const reloaded = renderToStaticMarkup(<SoundHudToggle />);
    expect(reloaded).toContain("🔊");
    expect(reloaded).toContain("Sound off");
  });

  it("cross-tab storage events still refresh mounted toggles", () => {
    const { storage } = setup();
    let notifications = 0;

    // Node's globalThis keeps addEventListener on the prototype, so spy-on
    // fails; install a stub listener registry instead (the component uses
    // optional chaining on globalThis.addEventListener).
    const origAdd = (globalThis as { addEventListener?: unknown }).addEventListener;
    const origRemove = (globalThis as { removeEventListener?: unknown }).removeEventListener;
    const handlers: Array<(e: StorageEvent) => void> = [];
    (globalThis as Record<string, unknown>).addEventListener = (
      type: string,
      fn: (e: StorageEvent) => void
    ) => {
      if (type === "storage") handlers.push(fn);
    };
    (globalThis as Record<string, unknown>).removeEventListener = () => {};

    try {
      const unsubscribe = subscribeSoundToggle(() => notifications++);

      // Simulate another tab enabling sound: the pref flips behind our back,
      // then the storage event arrives.
      storage.setItem(AUDIO_PREF_KEY, "1");
      expect(handlers.length).toBe(1);
      handlers[0]({ key: AUDIO_PREF_KEY } as StorageEvent);
      expect(notifications).toBe(1);

      // Unrelated keys must be ignored.
      handlers[0]({ key: "openweights:other" } as StorageEvent);
      expect(notifications).toBe(1);

      unsubscribe();
    } finally {
      (globalThis as Record<string, unknown>).addEventListener = origAdd;
      (globalThis as Record<string, unknown>).removeEventListener = origRemove;
    }
  });
});