/**
 * Pure WebAudio sound engine — technical plan v1.1 §3.7 (Idea 7, 声音设计).
 *
 * Every sound is generated locally by WebAudio at runtime (oscillators,
 * procedural noise buffers) — there are NO external audio sources, NO file
 * tracks, NO fetch/decode of remote media, and zero network requests by
 * design (copyright-safe, fully offline).
 *
 * Layers (all procedural):
 *  - ambient layer : oscillator drone + filtered noise, HRTF `PannerNode`,
 *                    loudness driven by spatial proximity input (§3.7 环境层).
 *  - particle layer: short seeded-random-pitch blips, throttled ≥ 80ms
 *                    (§3.7 粒子层, "Seeder 流动 → 细碎粒子声").
 *  - ambience layer : looping pads whose filter cutoff / volume follow the
 *                    normalized activity level (§3.7 氛围层, 暗夜空灵氛围).
 *  - interaction layer: short procedural SFX (tap / confirm chimes) for
 *                    UI interaction feedback — pure oscillator synthesis.
 *
 * Mixing: master gain -> DynamicsCompressor limiter -> destination.
 * Default muted (opt-in via a user gesture, e.g. a HUD "🔊 开启声音" button);
 * the preference persists under `openweights:audio` in localStorage.
 *
 * Zero overhead on the muted path: with the engine disabled (or before the
 * first user gesture) every trigger call is a no-op — no AudioContext is
 * created and no nodes are touched.
 *
 * This module is standalone: scenes/HUD integrate by calling
 * `setAudioEnabled(true)` from a click handler, then feeding
 * `updateSpatialLoudness(...)` / `playParticleBlip()` /
 * `setAmbienceActivity(...)` / `playInteractionSfx(...)` from their
 * animate() and event handlers, and `disposeAudioEngine()` on unmount.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** localStorage key for the persisted sound preference (openweights:* prefix). */
export const AUDIO_PREF_KEY = "openweights:audio";

/** Minimum interval between particle blips (ms), per §3.7. */
export const BLIP_THROTTLE_MS = 80;

export interface AudioEngineDeps {
  /** Factory for the AudioContext (injectable for offline unit tests). */
  createContext: () => AudioContext;
  /** Storage for the persisted preference (injectable; null = unavailable). */
  storage: Storage | null;
  /** Monotonic clock in ms for blip throttling. */
  now: () => number;
  /** Random source for particle blip pitch (seedable). */
  random: () => number;
}

export interface AudioDebugState {
  initialized: boolean;
  enabled: boolean;
  contextState: string | null;
  activeVoiceCount: number;
  masterGain: number | null;
}

interface Engine {
  ctx: AudioContext;
  master: GainNode;
  limiter: DynamicsCompressorNode;
  // ambient layer
  droneOsc: OscillatorNode;
  droneNoise: AudioBufferSourceNode;
  droneNoiseGain: GainNode;
  droneFilter: BiquadFilterNode;
  droneGain: GainNode;
  panner: PannerNode;
  // ambience layer
  padOscs: OscillatorNode[];
  padFilter: BiquadFilterNode;
  padGain: GainNode;
  // lifecycle
  voices: Set<AudioScheduledSourceNode>;
  voiceGains: Set<GainNode>;
}

let engine: Engine | null = null;
let lastBlipAt = -Infinity;

/** Master volume used when unmuted (0..1). */
const MASTER_UNMUTED_GAIN = 0.8;

function defaultStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function makeDefaultDeps(): AudioEngineDeps {
  const g = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  return {
    createContext: () => {
      if (!Ctor) throw new Error("WebAudio unsupported in this environment");
      return new Ctor();
    },
    storage: defaultStorage(),
    now: () =>
      typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : Date.now(),
    random: Math.random,
  };
}

let deps: AudioEngineDeps = makeDefaultDeps();

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

/* ------------------------------------------------------------------ */
/* Preference persistence (openweights:audio)                         */
/* ------------------------------------------------------------------ */

function readPref(): boolean {
  try {
    return deps.storage?.getItem(AUDIO_PREF_KEY) === "1";
  } catch {
    return false;
  }
}

function writePref(enabled: boolean): void {
  try {
    if (!deps.storage) return;
    deps.storage.setItem(AUDIO_PREF_KEY, enabled ? "1" : "0");
  } catch {
    /* storage quota or unavailable — engine still works in-memory */
  }
}

/** Whether sound is enabled (persisted preference; default false = muted). */
export function isAudioEnabled(): boolean {
  return readPref();
}

/* ------------------------------------------------------------------ */
/* Engine construction                                                 */
/* ------------------------------------------------------------------ */

function makeNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // deterministic-ish pink-ish noise: cheap filtered white noise
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    last = 0.98 * last + 0.02 * white;
    data[i] = last * 3.5;
  }
  return buffer;
}

function buildEngine(): Engine {
  const ctx = deps.createContext();

  // master chain: master gain -> limiter -> destination
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.knee.value = 20;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  limiter.connect(ctx.destination);

  const master = ctx.createGain();
  master.gain.value = 0; // starts muted; unmuted by setAudioEnabled/init
  master.connect(limiter);

  // ambient layer: drone osc + noise -> lowpass -> gain -> HRTF panner
  const panner = ctx.createPanner();
  panner.panningModel = "HRTF";
  panner.distanceModel = "inverse";
  panner.refDistance = 2;
  panner.maxDistance = 200;
  panner.rolloffFactor = 1;
  panner.connect(master);

  const droneFilter = ctx.createBiquadFilter();
  droneFilter.type = "lowpass";
  droneFilter.frequency.value = 400;
  droneFilter.Q.value = 0.7;
  droneFilter.connect(panner);

  const droneGain = ctx.createGain();
  droneGain.gain.value = 0;
  droneGain.connect(droneFilter);

  const droneOsc = ctx.createOscillator();
  droneOsc.type = "sine";
  droneOsc.frequency.value = 55; // low ambient drone
  droneOsc.connect(droneGain);

  const droneNoise = ctx.createBufferSource();
  droneNoise.buffer = makeNoiseBuffer(ctx, 2);
  droneNoise.loop = true;
  const noiseGain = ctx.createGain();
  noiseGain.gain.value = 0.25;
  droneNoise.connect(noiseGain);
  noiseGain.connect(droneGain);

  // ambience layer: 3 detuned oscillators (A3/C#4/E4 pad) -> filter -> gain
  const padGain = ctx.createGain();
  padGain.gain.value = 0;
  padGain.connect(master);

  const padFilter = ctx.createBiquadFilter();
  padFilter.type = "lowpass";
  padFilter.frequency.value = 300;
  padFilter.Q.value = 1;
  padFilter.connect(padGain);

  const padOscs: OscillatorNode[] = [220, 277.18, 329.63].map((freq, i) => {
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = freq;
    osc.detune.value = i * 4 - 4;
    osc.connect(padFilter);
    return osc;
  });

  const e: Engine = {
    ctx,
    master,
    limiter,
    droneOsc,
    droneNoise,
    droneNoiseGain: noiseGain,
    droneFilter,
    droneGain,
    panner,
    padOscs,
    padFilter,
    padGain,
    voices: new Set(),
    voiceGains: new Set(),
  };

  droneOsc.start();
  droneNoise.start();
  for (const osc of padOscs) osc.start();
  return e;
}

/**
 * Create the audio graph. Idempotent — calling it repeatedly never builds a
 * second context. Must be invoked from (or after) a user gesture; if the
 * persisted preference says enabled, the context is resumed and the master
 * gain unmuted immediately.
 */
export function initAudioEngine(overrideDeps?: Partial<AudioEngineDeps>): void {
  if (engine) return;
  deps = { ...makeDefaultDeps(), ...overrideDeps };
  engine = buildEngine();
  if (readPref()) {
    void engine.ctx.resume().catch(() => {});
    engine.master.gain.value = MASTER_UNMUTED_GAIN;
  }
}

/* ------------------------------------------------------------------ */
/* Enable / disable (user gesture entry point)                         */
/* ------------------------------------------------------------------ */

/**
 * Opt-in/out of sound. Call from a user-gesture handler (HUD button).
 * Persists to localStorage (`openweights:audio`) and returns the new state.
 */
export function setAudioEnabled(enabled: boolean): boolean {
  if (enabled) {
    initAudioEngine();
  }
  writePref(enabled);
  if (engine) {
    if (enabled) {
      void engine.ctx.resume().catch(() => {});
      engine.master.gain.setTargetAtTime(MASTER_UNMUTED_GAIN, engine.ctx.currentTime, 0.05);
    } else {
      engine.master.gain.setTargetAtTime(0, engine.ctx.currentTime, 0.05);
      // silence in-flight one-shot voices while muted so nothing leaks
      // across a mute cycle; looping layers are silenced by the master ramp
      for (const voice of [...engine.voices]) {
        try {
          voice.stop();
          voice.disconnect();
        } catch {
          /* already stopped */
        }
        engine.voices.delete(voice);
      }
      for (const gain of [...engine.voiceGains]) {
        try {
          gain.disconnect();
        } catch {
          /* already disconnected */
        }
        engine.voiceGains.delete(gain);
      }
    }
  }
  return isAudioEnabled();
}

/** Convenience toggle; returns the new enabled state. */
export function toggleAudio(): boolean {
  return setAudioEnabled(!isAudioEnabled());
}

/* ------------------------------------------------------------------ */
/* Runtime triggers (all no-ops while muted / uninitialized)           */
/* ------------------------------------------------------------------ */

function active(): Engine | null {
  return engine && isAudioEnabled() ? engine : null;
}

/**
 * Ambient layer: update the drone loudness and spatial position.
 * `loudness` is 0..1 (e.g. derived from `health.seeders`); `position` is the
 * world position of the sound source relative to the camera listener.
 */
export function updateSpatialLoudness(position: Vec3 | null, loudness: number): void {
  const e = active();
  if (!e) return;
  const t = e.ctx.currentTime;
  const target = clamp01(loudness);
  e.droneGain.gain.setTargetAtTime(target * 0.35, t, 0.1);
  if (position) {
    if (e.panner.positionX) {
      e.panner.positionX.value = position.x;
      e.panner.positionY.value = position.y;
      e.panner.positionZ.value = position.z;
    }
  }
}

/**
 * Particle layer: fire one short blip with seeded-random pitch.
 * Throttled to at most one blip per {@link BLIP_THROTTLE_MS}.
 */
export function playParticleBlip(): void {
  const e = active();
  if (!e) return;
  const now = deps.now();
  if (now - lastBlipAt < BLIP_THROTTLE_MS) return;
  lastBlipAt = now;

  const ctx = e.ctx;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.value = 1200 + deps.random() * 2800; // seeded-random pitch
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.12, t + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  osc.connect(gain);
  gain.connect(e.master);
  e.voices.add(osc);
  e.voiceGains.add(gain);
  osc.onended = () => {
    e.voices.delete(osc);
    e.voiceGains.delete(gain);
  };
  osc.start(t);
  osc.stop(t + 0.08);
}

/**
 * Ambience layer: normalized activity (0..1) raises the pad's filter cutoff
 * and volume — closer/more active areas sound livelier.
 */
export function setAmbienceActivity(activity: number): void {
  const e = active();
  if (!e) return;
  const a = clamp01(activity);
  const t = e.ctx.currentTime;
  e.padFilter.frequency.setTargetAtTime(300 + a * 3700, t, 0.2);
  e.padGain.gain.setTargetAtTime(a * 0.12, t, 0.2);
}

/* ------------------------------------------------------------------ */
/* Interaction SFX (procedural, gesture feedback)                       */
/* ------------------------------------------------------------------ */

/** Kinds of procedural interaction sounds (no external assets). */
export type InteractionSfxKind = "tap" | "confirm" | "dismiss";

/**
 * Interaction layer: one-shot procedural SFX for UI feedback (selection,
 * confirm, dismiss). Pure oscillator synthesis; a no-op while muted.
 */
export function playInteractionSfx(kind: InteractionSfxKind = "tap"): void {
  const e = active();
  if (!e) return;
  const ctx = e.ctx;
  const t = ctx.currentTime;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  let duration = 0.09;
  switch (kind) {
    case "confirm": // rising two-note chime
      osc.type = "triangle";
      osc.frequency.setValueAtTime(660, t);
      osc.frequency.linearRampToValueAtTime(990, t + 0.12);
      duration = 0.18;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.14, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      break;
    case "dismiss": // short descending blip
      osc.type = "sine";
      osc.frequency.setValueAtTime(520, t);
      osc.frequency.linearRampToValueAtTime(340, t + 0.09);
      duration = 0.11;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.1, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      break;
    case "tap":
    default: // short neutral click
      osc.type = "sine";
      osc.frequency.value = 880;
      duration = 0.05;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.08, t + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      break;
  }
  osc.connect(gain);
  gain.connect(e.master);
  e.voices.add(osc);
  e.voiceGains.add(gain);
  osc.onended = () => {
    e.voices.delete(osc);
    e.voiceGains.delete(gain);
  };
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

/* ------------------------------------------------------------------ */
/* Teardown / debug                                                     */
/* ------------------------------------------------------------------ */

/**
 * Release every resource: stops all voices, disconnects the graph and
 * closes the AudioContext. Idempotent; the engine can be re-initialized
 * afterwards via {@link initAudioEngine}.
 */
export function disposeAudioEngine(): void {
  if (!engine) return;
  const e = engine;
  engine = null;
  lastBlipAt = -Infinity;

  for (const voice of e.voices) {
    try {
      voice.stop();
      voice.disconnect();
    } catch {
      /* already stopped */
    }
  }
  e.voices.clear();
  for (const gain of e.voiceGains) {
    try {
      gain.disconnect();
    } catch {
      /* already disconnected */
    }
  }
  e.voiceGains.clear();

  for (const osc of [e.droneOsc, e.droneNoise, ...e.padOscs]) {
    try {
      osc.stop();
      osc.disconnect();
    } catch {
      /* already stopped */
    }
  }
  for (const node of [
    e.master,
    e.limiter,
    e.panner,
    e.droneNoiseGain,
    e.droneFilter,
    e.droneGain,
    e.padFilter,
    e.padGain,
  ]) {
    try {
      node.disconnect();
    } catch {
      /* already disconnected */
    }
  }
  void e.ctx.close().catch(() => {});
}

/** Debug snapshot for tests and devtools. */
export function getAudioDebugState(): AudioDebugState {
  return {
    initialized: engine !== null,
    enabled: isAudioEnabled(),
    contextState: engine ? engine.ctx.state : null,
    activeVoiceCount: engine ? engine.voices.size : 0,
    masterGain: engine ? engine.master.gain.value : null,
  };
}

/** Reset all module state (tests only). */
export function __resetAudioForTest(): void {
  disposeAudioEngine();
  deps = makeDefaultDeps();
  lastBlipAt = -Infinity;
}