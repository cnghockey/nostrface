/**
 * Weather & season state machine (plan v1.1 §3.4 — Idea 4).
 *
 * Pure TypeScript — no three.js, no React scene, no network. Every value is
 * derived from data the scenes ALREADY fetch through `useModelFeed()` /
 * `useSwarmHealth()` (feed.ts), so computing weather never opens a new relay
 * request or adds a subscription (acceptance criterion 4).
 *
 * Mapping (plan §3.4):
 *   - `weather = f(totalSeeders, totalBytes)`  → global sky clear/cloudy/rain
 *   - `bloom  = h(Δ new kind-2003 events/hour)` → season (spring blossoms)
 *   - `stormLocal = g(model with biggest totalSize whose seeders dropped)`
 *     → local rain cloud anchored at the node position; a large model whose
 *     seeders hit 0 shows its rain at full intensity within 30 s (验收 1).
 *   - aurora   = night mode AND high activity → only in 暗夜 (验收 3).
 *
 * Animate() interface (how the scenes consume this module):
 *   - Build one engine per scene: `const engine = createWeatherEngine()`.
 *   - In the animate() loop call `engine.advance(clockNowSec, input)` once per
 *     frame; the returned `WeatherFrame` is the uniform payload:
 *       frame.fogDensity   → FogExp2.density (CatalogTree fog / Swarm3D fog)
 *       frame.windStrength → existing GPU sway uniform amplitude
 *       frame.aurora      → aurora band opacity on the sky dome (night only)
 *       frame.blossom     → leaf blossom mix for the spring palette
 *       frame.stormAnchors[] → per-model local rain-cloud intensity at the
 *                            node's existing position (Swarm3D node / PlacedTree)
 *   - All values are already interpolated: sky/fog/wind transitions take at
 *     least SKY_TRANSITION_SECONDS (验收 2 — no jumps), aurora and blossom
 *     ramp on the same clock.
 */

/* ------------------------------------------------------------------ */
/* Types & constants                                                    */
/* ------------------------------------------------------------------ */

export type WeatherSky = "clear" | "cloudy" | "rain";
export type Season = "spring" | "summer" | "autumn" | "winter";

/** Acceptance 1: a big model at zero seeders shows its local rain fully within 30 s. */
export const STORM_APPEAR_SECONDS = 30;
/** Acceptance 2: clear↔rain sky changes interpolate over ≥ 2 s (no jumps). */
export const SKY_TRANSITION_SECONDS = 2;

/** weather = f(totalSeeders, totalBytes): "全网 swarm 总流量高 → 晴天". */
export const CLEAR_MIN_SEEDERS = 40;
export const CLOUDY_MIN_SEEDERS = 15;
export const CLEAR_MIN_BYTES = 64 * 1024 * 1024 * 1024; // 64 GiB total swarm size
export const CLOUDY_MIN_BYTES = 16 * 1024 * 1024 * 1024; // 16 GiB

/** "某大模型突然没人 seed" — only models at least this big get a storm anchor. */
export const STORM_MIN_TOTAL_SIZE = 1024 * 1024 * 1024; // 1 GiB

/** bloom = f(Δ new kind-2003 events/hour) → spring blossoms. */
export const BLOSSOM_MIN_ACTIVITY_PER_HOUR = 6;
/** aurora = night + "high activity". */
export const AURORA_MIN_ACTIVITY_PER_HOUR = 12;

const FOG_BY_SKY: Record<WeatherSky, number> = { clear: 0.0072, cloudy: 0.012, rain: 0.02 };
const WIND_BY_SKY: Record<WeatherSky, number> = { clear: 0.3, cloudy: 0.6, rain: 1 };

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function moveToward(current: number, target: number, maxStep: number): number {
  if (current === target) return target;
  const delta = target - current;
  const step = Math.sign(delta) * maxStep;
  return Math.abs(step) >= Math.abs(delta) ? target : current + step;
}

/* ------------------------------------------------------------------ */
/* Pure derivations                                                    */
/* ------------------------------------------------------------------ */

/** Global sky from total swarm traffic: high traffic → clear. */
export function globalSkyFor(totalSeeders: number, totalBytes: number): WeatherSky {
  if (totalSeeders >= CLEAR_MIN_SEEDERS || totalBytes >= CLEAR_MIN_BYTES) return "clear";
  if (totalSeeders >= CLOUDY_MIN_SEEDERS || totalBytes >= CLOUDY_MIN_BYTES) return "cloudy";
  return "rain";
}

/** Season from Δ new kind-2003 events per hour (many new models → spring). */
export function seasonFor(newModelsPerHour: number): Season {
  if (newModelsPerHour >= BLOSSOM_MIN_ACTIVITY_PER_HOUR) return "spring";
  if (newModelsPerHour >= 2) return "summer";
  if (newModelsPerHour >= 1) return "autumn";
  return "winter";
}

/** 验收 3: aurora only ever appears in night mode, and only with high activity. */
export function auroraVisible(nightMode: boolean, activityPerHour: number): boolean {
  return nightMode && activityPerHour >= AURORA_MIN_ACTIVITY_PER_HOUR;
}

/* ------------------------------------------------------------------ */
/* Engine (injectable clock — offline testable)                        */
/* ------------------------------------------------------------------ */

export interface WeatherModelInput {
  infoHashHex: string;
  totalSize: number;
}

export interface WeatherEngineInput {
  /** Already-fetched kind-2003 models (feed.ts useModelFeed result). */
  models: WeatherModelInput[];
  /** Resolved seeders per infohash (lowercase hex), from useSwarmHealth. */
  seedersByHash: ReadonlyMap<string, number>;
  /** Pandora-Night / 暗夜 mode flag from the scene theme. */
  nightMode: boolean;
  /** Δ new kind-2003 events per hour from the feed delta. */
  newModelsPerHour: number;
}

export interface StormAnchor {
  infoHashHex: string;
  totalSize: number;
  /** 0..1 local rain-cloud intensity, full at 30 s after the drop. */
  intensity: number;
}

export interface WeatherFrame {
  /** Sky currently displayed (mid-transition = the previous sky). */
  sky: WeatherSky;
  targetSky: WeatherSky;
  /** 0..1 progress of the current sky transition (1 = settled). */
  transition: number;
  fogDensity: number;
  windStrength: number;
  /** 0..1 aurora band intensity; always 0 outside night mode. */
  aurora: number;
  season: Season;
  /** 0..1 blossom mix (spring). */
  blossom: number;
  stormAnchors: StormAnchor[];
}

export interface WeatherEngine {
  /** Advance the state machine to `nowSec` (unix seconds) and return the frame. */
  advance(nowSec: number, input: WeatherEngineInput): WeatherFrame;
  /** Snapshot of tracked baselines (for tests/debug). */
  snapshot(): { baselines: Record<string, number> };
}

interface EngineState {
  baselines: Map<string, number>;
  zeroSince: Map<string, number>;
  displaySky: WeatherSky | null;
  fromSky: WeatherSky;
  transitionStartSec: number | null;
  auroraLevel: number;
  blossomLevel: number;
  lastNowSec: number;
}

export function createWeatherEngine(): WeatherEngine {
  const st: EngineState = {
    baselines: new Map(),
    zeroSince: new Map(),
    displaySky: null,
    fromSky: "clear",
    transitionStartSec: null,
    auroraLevel: 0,
    blossomLevel: 0,
    lastNowSec: Number.NaN,
  };

  return {
    advance(nowSec: number, input: WeatherEngineInput): WeatherFrame {
      const totalSeeders = sumSeeders(input.seedersByHash);
      const totalBytes = input.models.reduce((acc, m) => acc + m.totalSize, 0);
      const targetSky = globalSkyFor(totalSeeders, totalBytes);

      // --- sky transition state machine (验收 2: ≥ 2 s, no jumps) ---
      if (st.displaySky === null) {
        st.displaySky = targetSky;
        st.fromSky = targetSky;
        st.transitionStartSec = null;
      } else if (targetSky !== st.displaySky && st.transitionStartSec === null) {
        st.fromSky = st.displaySky;
        st.transitionStartSec = nowSec;
      }
      let blend = 1;
      if (st.transitionStartSec !== null) {
        blend = clamp01((nowSec - st.transitionStartSec) / SKY_TRANSITION_SECONDS);
        if (blend >= 1) {
          st.displaySky = targetSky;
          st.fromSky = targetSky;
          st.transitionStartSec = null;
        }
      }
      const shownSky: WeatherSky = st.displaySky ?? targetSky;

      // --- local storms (验收 1: full rain ≤ 30 s after zero seeders) ---
      const stormAnchors: StormAnchor[] = [];
      for (const m of input.models) {
        const key = m.infoHashHex.toLowerCase();
        const s = input.seedersByHash.get(key);
        if (s === undefined) continue;
        const base = Math.max(st.baselines.get(key) ?? 0, s);
        st.baselines.set(key, base);
        if (s > 0) {
          st.zeroSince.delete(key);
          continue;
        }
        if (base <= 0) continue; // never seeded — not a drop
        let zs = st.zeroSince.get(key);
        if (zs === undefined) {
          zs = nowSec;
          st.zeroSince.set(key, zs);
        }
        const intensity = clamp01((nowSec - zs) / STORM_APPEAR_SECONDS);
        if (m.totalSize >= STORM_MIN_TOTAL_SIZE && intensity > 0) {
          stormAnchors.push({ infoHashHex: key, totalSize: m.totalSize, intensity });
        }
      }

      // --- aurora / blossom ramps (same ≥ 2 s clock) ---
      const dt = Number.isNaN(st.lastNowSec) ? 0 : Math.max(0, nowSec - st.lastNowSec);
      st.lastNowSec = nowSec;
      const rampStep = dt / SKY_TRANSITION_SECONDS;
      const season = seasonFor(input.newModelsPerHour);
      st.auroraLevel = moveToward(
        st.auroraLevel,
        auroraVisible(input.nightMode, input.newModelsPerHour) ? 1 : 0,
        rampStep,
      );
      st.blossomLevel = moveToward(st.blossomLevel, season === "spring" ? 1 : 0, rampStep);

      return {
        sky: shownSky,
        targetSky,
        transition: st.transitionStartSec === null ? 1 : blend,
        fogDensity: lerp(FOG_BY_SKY[st.fromSky], FOG_BY_SKY[targetSky], st.transitionStartSec === null ? 1 : blend),
        windStrength: lerp(WIND_BY_SKY[st.fromSky], WIND_BY_SKY[targetSky], st.transitionStartSec === null ? 1 : blend),
        aurora: st.auroraLevel,
        season,
        blossom: st.blossomLevel,
        stormAnchors,
      };
    },

    snapshot() {
      const out: Record<string, number> = {};
      for (const [k, v] of st.baselines) out[k] = v;
      return { baselines: out };
    },
  };
}

function sumSeeders(m: ReadonlyMap<string, number>): number {
  let total = 0;
  for (const v of m.values()) total += v;
  return total;
}

/* ------------------------------------------------------------------ */
/* Thin React hook — recompute cadence only; pure above is the truth  */
/* ------------------------------------------------------------------ */
import { useEffect, useRef, useState } from "react";

/** Recompute cadence for derived weather inputs (plan §3.4: 5 minutes). */
export const WEATHER_RECOMPUTE_MS = 5 * 60 * 1000;

/**
 * Convenience hook for scene components: keeps one engine and refreshes a
 * WeatherFrame whenever `input` changes. Animate() loops should instead call
 * `engine.advance()` directly with the render clock for per-frame sampling.
 */
export function useWeatherFrame(input: WeatherEngineInput): WeatherFrame {
  const engineRef = useRef<WeatherEngine | null>(null);
  if (engineRef.current === null) engineRef.current = createWeatherEngine();
  const [frame, setFrame] = useState<WeatherFrame | null>(null);
  useEffect(() => {
    setFrame(engineRef.current!.advance(Date.now() / 1000, input));
  }, [input]);
  return frame ?? createWeatherEngine().advance(0, input);
}