/**
 * Forest vitality scalars for the botanical forest (plan v1.1 §3.1 / §3.8).
 *
 * Pure functions only — no three.js, no DOM — so they are unit-testable offline.
 * The CatalogTree scene bakes the resulting scalars into per-leaf instanced
 * attributes and lets the leaf vertex/fragment shaders do breathing, autumn
 * tinting, withering and health-driven bioluminescence at zero extra draw cost.
 *
 * Focus-link (§3.8): both 3D scenes share the join key `infoHashHex` via the
 * `?focus=<infohash>` query param (`/discover/3d?focus=…` / `/swarm/3d?focus=…`).
 */
import { HEALTH_THRESHOLDS, type HealthClass } from "@nostrface/core";

/** Seconds of zero-seeding aging after which a tree is fully withered. */
export const WITHER_AGING_SECONDS = 60;

/** Seeders needed for the top ("immortal") canopy tier. */
export const BLOOM_MAX_SEEDERS = HEALTH_THRESHOLDS.immortal; // 10

export interface ForestSwarmStats {
  seeders: number;
  leechers: number;
  /** unix seconds of the newest scrape report, when known */
  scrapedAt: number | null;
}

export interface TreeVitality {
  /** 0..1 canopy bloom / glow tier, monotonically increasing with seeders */
  bloom: number;
  /** 0..1 autumn palette blend driven by the leecher share */
  autumn: number;
  /** 0..1 wither progress (0 = lush, 1 = dead + leaf fall) */
  wither: number;
  /** swarm health bucket for the aggregated seeder count */
  bucket: HealthClass | "unknown";
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/**
 * Bloom factor: linear ramp in seeders reaching the max tier at >= 10 seeders
 * (`HEALTH_THRESHOLDS.immortal`). seeders >= 10 → exactly 1 (top tier).
 */
export function bloomForSeeders(seeders: number): number {
  return clamp01(seeders / BLOOM_MAX_SEEDERS);
}

/**
 * Autumn blend from the leecher share of the swarm:
 * leecher-heavy models (leechers >> seeders) turn autumn (yellow→orange→brown),
 * purely seeded models never do.
 */
export function autumnForLeecherShare(leechers: number, seeders: number): number {
  const total = Math.max(1, leechers + seeders);
  return clamp01((leechers / total) * 1.5);
}

/**
 * Wither progress from zero-seeding aging:
 * a model with seeders === 0 and a known scrape report starts withering once
 * the report ages, reaching 1.0 after `WITHER_AGING_SECONDS` (60 s).
 * Any known seeder resets the tree to lush; an unknown scrape age never
 * withers (absence of data is not absence of life).
 */
export function witherForScrape(
  seeders: number,
  scrapedAt: number | null,
  nowUnixSeconds: number,
): number {
  if (seeders > 0) return 0;
  if (scrapedAt == null || !Number.isFinite(scrapedAt)) return 0;
  const age = Math.max(0, nowUnixSeconds - scrapedAt);
  return clamp01(age / WITHER_AGING_SECONDS);
}

/** Swarm bucket of the aggregated seeder count (unknown = no scrape at all). */
export function bucketForSeeders(seeders: number, hasScrape: boolean): HealthClass | "unknown" {
  if (!hasScrape) return "unknown";
  if (seeders >= HEALTH_THRESHOLDS.immortal) return "immortal";
  if (seeders >= HEALTH_THRESHOLDS.vulnerable) return "vulnerable";
  return "endangered";
}

/** Aggregate per-tree vitality from swarm stats and the current wall clock. */
export function treeVitality(
  stats: ForestSwarmStats | undefined,
  nowUnixSeconds: number,
  hasScrape: boolean,
): TreeVitality {
  const seeders = stats?.seeders ?? 0;
  const leechers = stats?.leechers ?? 0;
  const scrapedAt = stats?.scrapedAt ?? null;
  return {
    bloom: bloomForSeeders(seeders),
    autumn: autumnForLeecherShare(leechers, seeders),
    wither: witherForScrape(seeders, scrapedAt, nowUnixSeconds),
    bucket: bucketForSeeders(seeders, hasScrape),
  };
}

/**
 * Parse the §3.8 focus query param. Accepts a 40-char hex infohash
 * (case-insensitive, surrounding whitespace tolerated); anything else —
 * missing, empty, non-hex, wrong length — yields null so the scene keeps its
 * default behaviour (acceptance criterion: no-focus regression).
 */
const FOCUS_HASH_RE = /^[0-9a-f]{40}$/i;

export function parseFocusHash(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!FOCUS_HASH_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}