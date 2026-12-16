/**
 * Swarm3D dedicated logic module (plan v1.1 — §5 P0 palette extraction,
 * §3.1 health-driven breathing glow, §3.7 galaxy sound-field wiring,
 * §3.8 Forest×Galaxy focus link).
 *
 * Pure TypeScript, zero Three.js/React imports so everything here is
 * offline-testable. The scene (pages/Swarm3D.tsx) consumes these helpers
 * inside its existing useEffect scene builder and animate() loop.
 */
import { HEALTH_THRESHOLDS } from "@nostrface/core";

/* ------------------------------------------------------------------ */
/* §5 P0 / §3.6 — Swarm3DPalette (replaces the hardcoded 0x040706     */
/* dark palette; mirrors CatalogTree's activeRolePalette pattern).    */
/* ------------------------------------------------------------------ */

export type SwarmBucket = "immortal" | "vulnerable" | "endangered" | "webseed";

export interface Swarm3DPaletteConfig {
  bg: number;
  fog: { color: number; density: number };
  ambient: { color: number; intensity: number };
  core: { wire: number; inner: number; halo: number };
  rim: { color: number; intensity: number };
  bloom: { strength: number; radius: number; threshold: number };
  nodes: Record<SwarmBucket, number>;
}

/**
 * Default palette — byte-for-byte identical to the palette that was
 * hardcoded in Swarm3D.tsx before extraction, so the no-focus regression
 * path renders exactly as before.
 */
export const DEFAULT_SWARM3D_PALETTE: Swarm3DPaletteConfig = {
  bg: 0x040706,
  fog: { color: 0x040706, density: 0.0072 },
  ambient: { color: 0xd8f5e6, intensity: 0.55 },
  core: { wire: 0x4ade80, inner: 0x86efac, halo: 0x22c55e },
  rim: { color: 0x38bdf8, intensity: 0.85 },
  bloom: { strength: 0.34, radius: 0.38, threshold: 0.52 },
  nodes: {
    immortal: 0x22c55e,
    vulnerable: 0xf59e0b,
    endangered: 0xef4444,
    webseed: 0x38bdf8,
  },
};

/* ------------------------------------------------------------------ */
/* §3.1 — health-driven breathing glow tiers (亮度分档).               */
/* ------------------------------------------------------------------ */

export type SwarmGlowTier = SwarmBucket;

export interface GlowTierSpec {
  tier: SwarmGlowTier;
  /** steady emissive floor */
  baseEmissive: number;
  /** breathing amplitude added on top of the base */
  breatheAmp: number;
  /** breathing angular speed (rad/s) */
  breatheSpeed: number;
  /** steady halo sprite opacity */
  haloOpacity: number;
}

/**
 * Brightness tiers derived from swarm health (seeders count), bounded by
 * HEALTH_THRESHOLDS so tiers stay in lockstep with classifyBucket:
 *   webseed (0 seeders) < endangered (1–2) < vulnerable (3–9) < immortal (≥10).
 */
export const GLOW_TIER_SPECS: Record<SwarmGlowTier, GlowTierSpec> = {
  webseed: { tier: "webseed", baseEmissive: 0.16, breatheAmp: 0.04, breatheSpeed: 0.8, haloOpacity: 0.14 },
  endangered: { tier: "endangered", baseEmissive: 0.3, breatheAmp: 0.1, breatheSpeed: 1.4, haloOpacity: 0.22 },
  vulnerable: { tier: "vulnerable", baseEmissive: 0.48, breatheAmp: 0.14, breatheSpeed: 1.9, haloOpacity: 0.3 },
  immortal: { tier: "immortal", baseEmissive: 0.72, breatheAmp: 0.16, breatheSpeed: 2.4, haloOpacity: 0.42 },
};

const TIER_ORDER: readonly SwarmGlowTier[] = ["webseed", "endangered", "vulnerable", "immortal"];

/** Bucket → glow tier uses the exact same boundaries as classifyBucket. */
export function glowTierForBucket(bucket: SwarmBucket): SwarmGlowTier {
  return bucket;
}

/** Seeders count → glow tier, honoring HEALTH_THRESHOLDS {vulnerable:3, immortal:10}. */
export function glowTierForSeeders(seeders: number): SwarmGlowTier {
  const s = Number.isFinite(seeders) ? seeders : 0;
  if (s >= HEALTH_THRESHOLDS.immortal) return "immortal";
  if (s >= HEALTH_THRESHOLDS.vulnerable) return "vulnerable";
  if (s >= 1) return "endangered";
  return "webseed";
}

/** Breathing glow value = base + amp * sin(t * speed); always in [base-amp, base+amp]. */
export function breathGlow(spec: GlowTierSpec, tSec: number): number {
  return spec.baseEmissive + spec.breatheAmp * Math.sin(tSec * spec.breatheSpeed);
}

/* ------------------------------------------------------------------ */
/* §3.8 — ?focus=<infohash> link param + deterministic 3s fly-in.     */
/* ------------------------------------------------------------------ */

/** Guaranteed fly-to arrival window for the focus deep link (acceptance §3.8.1). */
export const FOCUS_FLY_DURATION_MS = 3000;

/**
 * Validate and normalize a ?focus=<infohash> query value.
 * Accepts v1 (40-hex SHA-1) or v2 (64-hex SHA-256) infohashes, matching the
 * repo-wide /^[0-9a-f]{40,64}$/ convention; everything else → null.
 */
export function normalizeFocusHash(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  return /^[0-9a-f]{40,64}$/.test(v) ? v : null;
}

/** Case-insensitive lookup of a focus hash among candidate infohashes; -1 when absent. */
export function matchFocusIndex(candidates: readonly { infoHashHex: string }[], focus: string | null): number {
  if (!focus) return -1;
  for (let i = 0; i < candidates.length; i++) {
    if (candidates[i].infoHashHex.toLowerCase() === focus) return i;
  }
  return -1;
}

/**
 * Smoothstep ease-in-out used for the focus fly-to ("文档飞行手感"):
 * f(0)=0, f(1)=1, monotone on [0,1], exactly 0.5 at u=0.5, clamped outside.
 */
export function focusFlyEase(u: number): number {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
}

/* ------------------------------------------------------------------ */
/* §3.7 — Galaxy sound-field wiring helpers (pure, offline-testable). */
/* Consumed by pages/Swarm3D.tsx inside its useEffect scene builder   */
/* and animate() loop; the actual WebAudio calls go through          */
/* lib/sceneAudio.ts (attachSceneAudio), which is a no-op while      */
/* muted, so these helpers keep the muted path zero-overhead.       */
/* ------------------------------------------------------------------ */

/** Minimal 3D vector shape (THREE.Vector3 satisfies it structurally). */
export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** One galaxy node as seen by the audio wiring (live position read per frame). */
export interface GalaxyAudioNodeInput {
  infoHashHex: string;
  /** Live world position (object is mutated by the scene each frame). */
  position: Vec3Like;
  /** health.seeders for this node (drives loudness per §3.7 环境层). */
  seeders: number;
}

export interface GalaxyAudioFocusInput {
  cameraPosition: Vec3Like;
  selectedHash: string | null;
  hoveredHash: string | null;
  nodes: readonly GalaxyAudioNodeInput[];
  /** Total seeder flow across the swarm (ambience activity input). */
  totalSeeders: number;
}

/**
 * Per-frame sound-field frame ready to feed `attachSceneAudio().updateFrame()`:
 * the focus node's position relative to the camera listener plus distance,
 * the focus node's seeder count and the swarm-wide seeder total.
 */
export interface GalaxyAudioFrame {
  /** Focus node world position minus the camera position (listener-relative). */
  sourcePosition: Vec3Like;
  distance: number;
  seeders: number;
  totalSeeders: number;
}

function vecDist(a: Vec3Like, b: Vec3Like): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Pick the node that drives the ambient drone this frame:
 * hovered node → selected node → nearest node with seeders > 0 (active
 * area) → nearest node overall. Returns null when there are no nodes.
 */
export function pickGalaxyAudioFocus(input: GalaxyAudioFocusInput): GalaxyAudioFrame | null {
  const { cameraPosition, nodes } = input;
  if (nodes.length === 0) return null;

  const norm = (h: string | null): string | null => (h ? h.trim().toLowerCase() : null);
  const hovered = norm(input.hoveredHash);
  const selected = norm(input.selectedHash);

  let chosen: GalaxyAudioNodeInput | null = null;
  if (hovered) {
    chosen = nodes.find((n) => n.infoHashHex.toLowerCase() === hovered) ?? null;
  }
  if (!chosen && selected) {
    chosen = nodes.find((n) => n.infoHashHex.toLowerCase() === selected) ?? null;
  }
  if (!chosen) {
    // Nearest active node (seeders > 0); fall back to nearest node overall.
    let activeBest: GalaxyAudioNodeInput | null = null;
    let activeBestDist = Infinity;
    let anyBest: GalaxyAudioNodeInput | null = null;
    let anyBestDist = Infinity;
    for (const n of nodes) {
      const d = vecDist(cameraPosition, n.position);
      if (d < anyBestDist) {
        anyBestDist = d;
        anyBest = n;
      }
      if (n.seeders > 0 && d < activeBestDist) {
        activeBestDist = d;
        activeBest = n;
      }
    }
    chosen = activeBest ?? anyBest;
  }
  if (!chosen) return null;

  const p = chosen.position;
  return {
    sourcePosition: {
      x: p.x - cameraPosition.x,
      y: p.y - cameraPosition.y,
      z: p.z - cameraPosition.z,
    },
    distance: vecDist(cameraPosition, p),
    seeders: chosen.seeders,
    totalSeeders: input.totalSeeders,
  };
}

/**
 * Particle-layer gate (§3.7 粒子层): blips fire only around nodes that
 * actually have seeder flow; the engine throttles to ≥ 80 ms internally.
 */
export function galaxyBlipEligible(frame: GalaxyAudioFrame | null): boolean {
  return frame !== null && frame.seeders > 0;
}
/* ------------------------------------------------------------------ */
/* §3.6 — skin-driven node size driver (galaxy).                        */
/* ------------------------------------------------------------------ */

/**
 * Parse a `["params", "70B"]` tag value into a numeric parameter count.
 * Returns 0 for missing/malformed values (falls back to the totalSize
 * driver downstream, never NaN).
 */
export function parseParamCount(params: string | undefined): number {
  if (!params) return 0;
  const m = /(\d+(?:\.\d+)?)/.exec(params);
  return m ? Number(m[1]) : 0;
}

/**
 * Node size factor per GalaxySkinDef.nodeSizeDriver (§3.6 太空星云:
 * 「星球 = 模型，大小 = 参数量」). The "totalSize" branch is byte-for-byte
 * the legacy Swarm3D formula (gb = totalSize/1e9; log10(gb+1)/3, clamped)
 * so the default skin renders exactly as before — the branch history.ts
 * replay must stay in sync with. The "params" branch maps a parsed
 * parameter count (e.g. 70B → 70) onto the same 0..1 range.
 */
export function nodeSizeFactorFor(
  driver: "totalSize" | "params",
  totalSize: number,
  params?: string,
): number {
  if (driver === "params") {
    const p = parseParamCount(params);
    return Math.min(1, Math.max(0, Math.log10(p + 1) / 2.2));
  }
  const gb = Math.max(0.05, totalSize / 1e9);
  return Math.min(1, Math.max(0, Math.log10(gb + 1) / 3.0));
}
