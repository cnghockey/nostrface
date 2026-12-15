/**
 * Swarm health (browser-safe): OpenFace-style classification plus signed
 * kind-2005 tracker-scrape reports.
 *
 * Health classes by seeder count (OpenFace thresholds):
 *   endangered  < 3
 *   vulnerable  3–9
 *   immortal    >= 10
 *
 * Scrape report event (kind 2005, same kind as "I'm seeding" status, told
 * apart by the `source` tag):
 *   ["x", v1hex]                      infohash scraped
 *   ["i", "btmh:1220<v2hex>"]         optional v2 infohash
 *   ["t", modelId]                    optional model id (as in 2005 status)
 *   ["source", "tracker-scrape"]      required discriminator
 *   ["seeders", n] ["leechers", n] ["completed", n]
 *   ["tracker", url]                  repeatable, trackers that answered
 */

import { finalizeEvent, verifyEvent, type Event, type EventTemplate } from "nostr-tools";

export const SWARM_HEALTH_KIND = 2005;
export const TRACKER_SCRAPE_SOURCE = "tracker-scrape";

export type HealthClass = "endangered" | "vulnerable" | "immortal";

/** Lower bounds (inclusive) for each class above `endangered`. */
export const HEALTH_THRESHOLDS = Object.freeze({ vulnerable: 3, immortal: 10 });

export function classifyHealth(seeders: number): HealthClass {
  const s = Number.isFinite(seeders) ? seeders : 0;
  if (s >= HEALTH_THRESHOLDS.immortal) return "immortal";
  if (s >= HEALTH_THRESHOLDS.vulnerable) return "vulnerable";
  return "endangered";
}

export interface SwarmHealthInput {
  infoHashHex: string;
  infoHashV2Hex?: string;
  modelId?: string;
  seeders: number;
  leechers: number;
  completed: number;
  trackers?: string[];
  createdAt?: number;
  content?: string;
}

function assertCount(name: string, n: number): void {
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`buildSwarmHealthTags: ${name} must be a non-negative integer`);
  }
}

export function buildSwarmHealthTags(input: SwarmHealthInput): string[][] {
  const v1 = input.infoHashHex.toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(v1)) {
    throw new Error(`buildSwarmHealthTags: invalid infohash "${input.infoHashHex}"`);
  }
  assertCount("seeders", input.seeders);
  assertCount("leechers", input.leechers);
  assertCount("completed", input.completed);
  const tags: string[][] = [["x", v1]];
  if (input.infoHashV2Hex) {
    const v2 = input.infoHashV2Hex.toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(v2)) {
      throw new Error(`buildSwarmHealthTags: invalid v2 infohash "${input.infoHashV2Hex}"`);
    }
    tags.push(["i", `btmh:1220${v2}`]);
  }
  if (input.modelId) tags.push(["t", input.modelId]);
  tags.push(["source", TRACKER_SCRAPE_SOURCE]);
  tags.push(["seeders", String(input.seeders)]);
  tags.push(["leechers", String(input.leechers)]);
  tags.push(["completed", String(input.completed)]);
  for (const t of input.trackers ?? []) tags.push(["tracker", t]);
  return tags;
}

export function createSwarmHealthEvent(input: SwarmHealthInput, secretKey: Uint8Array): Event {
  const template: EventTemplate = {
    kind: SWARM_HEALTH_KIND,
    created_at: input.createdAt ?? Math.floor(Date.now() / 1000),
    tags: buildSwarmHealthTags(input),
    content: input.content ?? "",
  };
  return finalizeEvent(template, secretKey);
}

export interface ParsedSwarmHealth {
  event: Event;
  pubkey: string;
  infoHashHex: string;
  infoHashV2Hex?: string;
  modelId?: string;
  seeders: number;
  leechers: number;
  completed: number;
  trackers: string[];
  /** event created_at (unix seconds) */
  scrapedAt: number;
  health: HealthClass;
}

function count(event: Event, name: string): number | null {
  const v = event.tags.find((t) => t[0] === name)?.[1];
  if (v === undefined || !/^\d+$/.test(v)) return null;
  return Number(v);
}

/** Parse a signed kind-2005 tracker-scrape report; null for anything else
 *  (plain seeding statuses, bad signatures, missing/invalid counts). */
export function parseSwarmHealthEvent(
  event: Event,
  options?: { skipSignatureVerification?: boolean },
): ParsedSwarmHealth | null {
  if (!event || event.kind !== SWARM_HEALTH_KIND) return null;
  if (!event.tags.some((t) => t[0] === "source" && t[1] === TRACKER_SCRAPE_SOURCE)) return null;
  if (!options?.skipSignatureVerification) {
    let ok = false;
    try {
      ok = verifyEvent(event);
    } catch {
      ok = false;
    }
    if (!ok) return null;
  }
  const x = event.tags.find((t) => t[0] === "x")?.[1]?.toLowerCase();
  if (!x || !/^[0-9a-f]{40}$/.test(x)) return null;
  const seeders = count(event, "seeders");
  const leechers = count(event, "leechers");
  const completed = count(event, "completed");
  if (seeders === null || leechers === null || completed === null) return null;
  const btmh = event.tags.find((t) => t[0] === "i" && t[1]?.startsWith("btmh:1220"))?.[1];
  const v2 = btmh?.slice("btmh:1220".length).toLowerCase();
  const out: ParsedSwarmHealth = {
    event,
    pubkey: event.pubkey,
    infoHashHex: x,
    seeders,
    leechers,
    completed,
    trackers: event.tags.filter((t) => t[0] === "tracker" && t[1]).map((t) => t[1]),
    scrapedAt: event.created_at,
    health: classifyHealth(seeders),
  };
  if (v2 && /^[0-9a-f]{64}$/.test(v2)) out.infoHashV2Hex = v2;
  const modelId = event.tags.find((t) => t[0] === "t")?.[1];
  if (modelId) out.modelId = modelId;
  return out;
}

/** Newest valid scrape report per v1 infohash, optionally restricted to
 *  trusted reporter pubkeys. */
export function latestSwarmHealth(
  events: Event[],
  options: { trustedPubkeys?: Iterable<string> } = {},
): Map<string, ParsedSwarmHealth> {
  const trusted = options.trustedPubkeys ? new Set(options.trustedPubkeys) : null;
  const out = new Map<string, ParsedSwarmHealth>();
  for (const ev of events) {
    const p = parseSwarmHealthEvent(ev);
    if (!p) continue;
    if (trusted && !trusted.has(p.pubkey)) continue;
    const prev = out.get(p.infoHashHex);
    if (!prev || p.scrapedAt > prev.scrapedAt) out.set(p.infoHashHex, p);
  }
  return out;
}
