/**
 * Reactive batched kind:0 profile name cache with localStorage SWR persistence.
 *
 * Components call `useProfileName(pubkey)` to render a user's Nostr display
 * name alongside `SocialDistanceBadge`. Missing pubkeys are coalesced over a
 * short batch window into a single NIP-01 `{ kinds: [0], authors }` query with
 * strict Schnorr signature verification.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { Event } from "nostr-tools";
import { RelayPool, verifySignedEvent } from "@nostrface/core";
import { isOnionOrigin, loadRelays } from "./store";

const STORAGE_KEY = "openweights:profiles:v1";
const PROFILE_TTL_MS = 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 10 * 60 * 1000;
const MAX_STORED_ENTRIES = 512;
const BATCH_DELAY_MS = 40;
const MAX_BATCH_AUTHORS = 64;

interface CachedProfileEntry {
  name: string | null;
  createdAt: number;
  fetchedAt: number;
}

const PUBLIC_PROFILE_RELAYS = [
  "wss://relay.damus.io",
  "wss://relay.primal.net",
] as const;

const memoryCache = new Map<string, CachedProfileEntry>();
const pendingQueue = new Set<string>();
const inFlight = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
let hydratedFromStorage = false;
let batchTimer: ReturnType<typeof setTimeout> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function isHex64(value: string | null | undefined): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function normalize(pubkey: string | null | undefined): string | null {
  if (typeof pubkey !== "string") return null;
  const clean = pubkey.trim().toLowerCase();
  return isHex64(clean) ? clean : null;
}

function notify(): void {
  version += 1;
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* isolate UI listener errors */
    }
  }
}

function hydrateStorageOnce(): void {
  if (hydratedFromStorage) return;
  hydratedFromStorage = true;
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedProfileEntry>;
    if (!parsed || typeof parsed !== "object") return;
    const now = Date.now();
    for (const [pk, entry] of Object.entries(parsed)) {
      if (!isHex64(pk) || !entry || typeof entry !== "object") continue;
      const ttl = entry.name ? PROFILE_TTL_MS : MISS_TTL_MS;
      if (typeof entry.fetchedAt !== "number" || now - entry.fetchedAt > ttl) continue;
      if (entry.name !== null && typeof entry.name !== "string") continue;
      memoryCache.set(pk, {
        name: entry.name ? entry.name.trim().slice(0, 80) : null,
        createdAt: typeof entry.createdAt === "number" ? entry.createdAt : 0,
        fetchedAt: entry.fetchedAt,
      });
    }
  } catch {
    /* ignore malformed storage */
  }
}

function schedulePersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const entries = [...memoryCache.entries()]
        .filter(([, v]) => v.name !== null)
        .sort((a, b) => b[1].fetchedAt - a[1].fetchedAt)
        .slice(0, MAX_STORED_ENTRIES);
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
    } catch {
      /* storage quota or unavailable */
    }
  }, 800);
}

/** Parse display_name / name cleanly from a kind:0 content string. */
export function extractProfileName(content: string): string | null {
  try {
    const data = JSON.parse(content) as Record<string, unknown>;
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const displayName =
      typeof data.display_name === "string"
        ? data.display_name.trim()
        : typeof data.displayName === "string"
          ? data.displayName.trim()
          : "";
    const name = typeof data.name === "string" ? data.name.trim() : "";
    const chosen = (displayName || name).replace(/\s+/g, " ").slice(0, 80);
    return chosen.length > 0 ? chosen : null;
  } catch {
    return null;
  }
}

/** Store a known profile name (e.g. from kind:0 profile fetch or verified handle). */
export function rememberProfileName(
  rawPubkey: string,
  name: string | null,
  createdAt = 0,
): void {
  hydrateStorageOnce();
  const pk = normalize(rawPubkey);
  if (!pk) return;
  const cleanName = name ? name.trim().replace(/\s+/g, " ").slice(0, 80) || null : null;
  const prev = memoryCache.get(pk);
  if (prev && createdAt > 0 && prev.createdAt > createdAt) return;
  if (prev && prev.name === cleanName && cleanName !== null && prev.createdAt >= createdAt) {
    return;
  }
  memoryCache.set(pk, {
    name: cleanName ?? prev?.name ?? null,
    createdAt: Math.max(createdAt, prev?.createdAt ?? 0),
    fetchedAt: Date.now(),
  });
  if (cleanName) schedulePersist();
  notify();
}

/** Ingest a verified kind:0 Nostr event into the profile name store. */
export function observeProfileEvent(event: Event): boolean {
  hydrateStorageOnce();
  if (!event || event.kind !== 0 || !verifySignedEvent(event)) return false;
  const pk = normalize(event.pubkey);
  if (!pk) return false;
  const prev = memoryCache.get(pk);
  if (prev && prev.createdAt > event.created_at) return false;
  const name = extractProfileName(event.content);
  memoryCache.set(pk, {
    name,
    createdAt: event.created_at,
    fetchedAt: Date.now(),
  });
  if (name) schedulePersist();
  notify();
  return true;
}

function needsFetch(pk: string): boolean {
  const entry = memoryCache.get(pk);
  if (!entry) return true;
  const ttl = entry.name ? PROFILE_TTL_MS : MISS_TTL_MS;
  return Date.now() - entry.fetchedAt > ttl;
}

function profileRelays(): string[] {
  const configured = loadRelays();
  if (isOnionOrigin()) return configured;
  return [...new Set([...configured, ...PUBLIC_PROFILE_RELAYS])];
}

async function flushBatch(): Promise<void> {
  if (pendingQueue.size === 0) return;
  const batch: string[] = [];
  for (const pk of pendingQueue) {
    pendingQueue.delete(pk);
    if (inFlight.has(pk) || !needsFetch(pk)) continue;
    inFlight.add(pk);
    batch.push(pk);
    if (batch.length >= MAX_BATCH_AUTHORS) break;
  }
  if (pendingQueue.size > 0 && !batchTimer) {
    batchTimer = setTimeout(() => {
      batchTimer = null;
      void flushBatch();
    }, BATCH_DELAY_MS);
  }
  if (batch.length === 0) return;

  const relays = profileRelays();
  if (relays.length === 0) {
    for (const pk of batch) inFlight.delete(pk);
    return;
  }

  const pool = new RelayPool(relays, { timeoutMs: 4500 });
  try {
    try {
      await pool.connect();
    } catch {
      /* partial relay connect ok */
    }
    if (pool.connectedRelays.length === 0) return;

    const events = await pool.query({
      kinds: [0],
      authors: batch,
      limit: batch.length * 2,
    });

    const latestByAuthor = new Map<string, Event>();
    for (const ev of events) {
      if (ev.kind !== 0 || !verifySignedEvent(ev)) continue;
      const pk = normalize(ev.pubkey);
      if (!pk) continue;
      const prev = latestByAuthor.get(pk);
      if (!prev || ev.created_at > prev.created_at) latestByAuthor.set(pk, ev);
    }

    const now = Date.now();
    let changed = false;
    for (const pk of batch) {
      const ev = latestByAuthor.get(pk);
      const prev = memoryCache.get(pk);
      if (ev && (!prev || ev.created_at >= prev.createdAt)) {
        const name = extractProfileName(ev.content);
        if (!prev || prev.name !== name || prev.createdAt !== ev.created_at) changed = true;
        memoryCache.set(pk, { name, createdAt: ev.created_at, fetchedAt: now });
      } else if (!prev) {
        memoryCache.set(pk, { name: null, createdAt: 0, fetchedAt: now });
      }
    }
    if (changed) {
      schedulePersist();
      notify();
    }
  } finally {
    for (const pk of batch) inFlight.delete(pk);
    pool.close();
  }
}

export function requestProfileName(rawPubkey: string | null | undefined): void {
  hydrateStorageOnce();
  const pk = normalize(rawPubkey);
  if (!pk || inFlight.has(pk) || !needsFetch(pk)) return;
  pendingQueue.add(pk);
  if (!batchTimer) {
    batchTimer = setTimeout(() => {
      batchTimer = null;
      void flushBatch();
    }, BATCH_DELAY_MS);
  }
}

export function getCachedProfileName(rawPubkey: string | null | undefined): string | null {
  hydrateStorageOnce();
  const pk = normalize(rawPubkey);
  if (!pk) return null;
  return memoryCache.get(pk)?.name ?? null;
}

function subscribeProfiles(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getProfilesVersion(): number {
  return version;
}

/** Reactive React hook returning the resolved kind:0 user name (or null while loading / unnamed). */
export function useProfileName(rawPubkey: string | null | undefined): string | null {
  useSyncExternalStore(subscribeProfiles, getProfilesVersion, getProfilesVersion);
  useEffect(() => {
    if (rawPubkey) requestProfileName(rawPubkey);
  }, [rawPubkey]);
  return getCachedProfileName(rawPubkey);
}

/** Test-only helper to clear profile memory cache cleanly. */
export function __resetProfilesForTest(): void {
  if (batchTimer) {
    clearTimeout(batchTimer);
    batchTimer = null;
  }
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  memoryCache.clear();
  pendingQueue.clear();
  inFlight.clear();
  hydratedFromStorage = false;
  notify();
}
