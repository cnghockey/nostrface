/**
 * Time-travel / history replay — technical plan v1.1 §3.11 (Idea 11, 时间旅行).
 *
 * The relay has NO time-range snapshot endpoint (NIP-01 filters only, and the
 * edge `/api/stats.json` only exposes the *current* state), so per the plan
 * §3.11 we keep a **client-side rolling snapshot**: every time the existing
 * `useSwarmHealth()` data refreshes (or every 15 minutes, whichever comes
 * first) one `{ t, entries: [{ infoHash, seeders, leechers, size, bucket }] }`
 * record is appended to IndexedDB under key `openweights:snapshots`.
 *
 * Retention (§3.11 acceptance 4 + plan text): last 30 days, at most 96
 * snapshots per day, and a hard 5 MB budget — oldest snapshots are evicted
 * automatically once the store exceeds the budget (storage < 5MB, ≤140
 * models per snapshot).
 *
 * Replay: `findSnapshotAt(t)` binary-searches the newest snapshot at or
 * before `t` (O(log n), far below the 200 ms timeline-scrub budget), and
 * `applySnapshotToNodes(...)` re-derives bucket + node radius from the
 * snapshot ONLY by mutating the existing meshes' scale / material properties —
 * the scene is never rebuilt (docking point: the two scenes' `animate()`
 * loops call `applySnapshotToNodes` before rendering while a replay is
 * active; radius follows the ACTIVE nodeSizeDriver with the exact
 * Swarm3D.tsx formula: `sizeFactor = nodeSizeFactorFor(driver, size,
 * params); radius = 0.28 + sizeFactor*0.62 +
 * min(0.28, log10(seeders+1)*0.14)` — the totalSize baseline by default,
 * the params driver via `{ sizeDriver: "params", paramsByHash }`.
 *
 * Mutation highlight (§3.11 "突变高亮"): `diffSnapshots(prev, next)` diffs two
 * consecutive snapshots and returns the top-10 changed nodes with the plan's
 * labels — "▲ 突然变大" (grow) / "✖ swarm 死亡" (seeders collapse).
 *
 * Pure TS + DI (controllable clock, injectable store) so the acceptance
 * criteria verify offline — same pattern as quests.ts / questHud.ts / audio.ts.
 * No new data pipelines, no new state library, no new dependencies.
 */

import { nodeSizeFactorFor } from "./swarm3d";
import { t } from "./i18n";

/** IndexedDB object-store key (openweights:* prefix, same convention as feed.ts). */
export const HISTORY_SNAPSHOT_KEY = "openweights:snapshots";

/** §3.11 retention window: snapshots older than 30 days are dropped. */
export const HISTORY_RETENTION_DAYS = 30;

/** §3.11: at most 96 snapshots per day (≈ one every 15 minutes). */
export const HISTORY_MAX_PER_DAY = 96;

/** §3.11 auto-capture interval (the "or every 15 minutes" branch). */
export const HISTORY_CAPTURE_INTERVAL_MS = 15 * 60_000;

/** §3.11 acceptance 4: IndexedDB usage must stay ≤ 5 MB, oldest evicted. */
export const HISTORY_MAX_BYTES = 5 * 1024 * 1024;

const DAY_MS = 86_400_000;

/** Bucket vocabulary identical to Swarm3D.tsx's `classifyBucket`. */
export type HistoryBucket = "immortal" | "vulnerable" | "endangered" | "webseed";

/** One model's row inside a snapshot (plan §3.11 snapshot entry shape). */
export interface HistorySnapshotEntry {
  infoHash: string;
  seeders: number;
  leechers: number;
  size: number;
  bucket: HistoryBucket;
}

/** A rolling snapshot: real timestamp + per-model health rows. */
export interface HistorySnapshot {
  /** unix ms when captured (`Date.now()` / injected clock). */
  t: number;
  entries: HistorySnapshotEntry[];
}

/** Raw health rows the recorder accepts (from `useSwarmHealth` + feed). */
export interface HealthRowInput {
  infoHash: string;
  seeders: number;
  leechers: number;
  /** ParsedModelEvent.totalSize (bytes). */
  size: number;
}

/* ------------------------------------------------------------------ */
/* Bucket classification (replica of Swarm3D.tsx classifyBucket —      */
/* pages must not be imported into lib, so the thresholds are reused   */
/* from @nostrface/core directly)                                       */
/* ------------------------------------------------------------------ */

const VULNERABLE_THRESHOLD = 3; // HEALTH_THRESHOLDS.vulnerable
const IMMORTAL_THRESHOLD = 10; // HEALTH_THRESHOLDS.immortal

export function bucketForSeeders(seeders: number): HistoryBucket {
  if (seeders >= IMMORTAL_THRESHOLD) return "immortal";
  if (seeders >= VULNERABLE_THRESHOLD) return "vulnerable";
  if (seeders >= 1) return "endangered";
  return "webseed";
}

/* ------------------------------------------------------------------ */
/* Store abstraction: IndexedDB in the browser, injectable in tests     */
/* ------------------------------------------------------------------ */

/** Minimal persistence surface the recorder needs (DI seam for tests). */
export interface SnapshotStore {
  append(snapshot: HistorySnapshot): Promise<void>;
  loadAll(): Promise<HistorySnapshot[]>;
  /** Approximate stored bytes, used for the 5 MB budget. */
  estimateBytes(): Promise<number>;
  /** Drop the oldest snapshots until estimateBytes() ≤ maxBytes. */
  evictToBudget(maxBytes: number): Promise<void>;
  /** Replace all stored snapshots (retention pruning on persistent stores). */
  replaceAll(snapshots: readonly HistorySnapshot[]): Promise<void>;
}

/** In-memory store (offline tests + the IndexedDB-failure fallback). */
export function createMemorySnapshotStore(): SnapshotStore & {
  snapshots: HistorySnapshot[];
} {
  const snapshots: HistorySnapshot[] = [];
  const estimate = () => {
    let n = 0;
    for (const s of snapshots) {
      n += JSON.stringify(s).length * 2; // UTF-16 code units → bytes (order-of-magnitude)
    }
    return n;
  };
  return {
    snapshots,
    async append(s) {
      snapshots.push(s);
    },
    async loadAll() {
      return [...snapshots];
    },
    async estimateBytes() {
      return estimate();
    },
    async evictToBudget(maxBytes) {
      while (snapshots.length > 0 && estimate() > maxBytes) snapshots.shift();
    },
    async replaceAll(next) {
      snapshots.length = 0;
      snapshots.push(...next);
    },
  };
}

/*
 * Real IndexedDB store. Kept intentionally loose (any) because the module is
 * also imported by vitest's node environment where `indexedDB` is absent;
 * `createSnapshotStore()` guards on the global and falls back to memory.
 */
/**
 * IndexedDB schema version: the pre-fix code opened this DB at
 * version 1 and could crash before creating the object store, leaving an
 * "empty v1" database behind. Re-opening it at version 1 fires no
 * onupgradeneeded, so the store is never created and every transaction fails
 * with NotFoundError forever. Bumping the version guarantees the upgrade
 * transaction runs for such legacy DBs (and for fresh DBs); the store is
 * created idempotently inside onupgradeneeded via objectStoreNames.
 */
export const HISTORY_DB_VERSION = 2;

interface RawIdb {
  open(name: string, version?: number): {
    onupgradeneeded: ((ev: unknown) => void) | null;
    onsuccess: ((ev: unknown) => void) | null;
    onerror: ((ev: unknown) => void) | null;
    result: {
      objectStoreNames: { contains(name: string): boolean };
      createObjectStore(name: string, opts?: { autoIncrement?: boolean }): unknown;
      transaction(name: string | string[], mode?: string): {
        objectStore(name: string): unknown;
        oncomplete: ((ev: unknown) => void) | null;
        onerror: ((ev: unknown) => void) | null;
      };
      /** close after each operation so stale connections never
       *  block a future version upgrade. */
      close(): void;
    };
  };
}

type IdbRequest<T> = {
  result: T;
  onsuccess: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  error?: unknown;
};

function promiseReq<T>(req: IdbRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("indexedDB request failed"));
  });
}

export function createIdbSnapshotStore(dbName = "openweights"): SnapshotStore {
  const idb = (globalThis as { indexedDB?: RawIdb }).indexedDB;
  if (!idb) return createMemorySnapshotStore();

  type OpenedDb = {
    objectStoreNames: { contains(name: string): boolean };
    createObjectStore(name: string, opts?: { autoIncrement?: boolean }): unknown;
    transaction(name: string | string[], mode?: string): {
      objectStore(name: string): unknown;
      oncomplete: ((ev: unknown) => void) | null;
      onerror: ((ev: unknown) => void) | null;
    };
    close(): void;
  };

  const open = (): Promise<OpenedDb> =>
    new Promise((resolve, reject) => {
      // HISTORY_DB_VERSION (≥2) so pre-existing legacy v1 databases — including
      // the "empty v1" DB left behind by the pre-fix code — always run
      // the upgrade transaction instead of silently skipping store creation.
      const openReq = idb.open(dbName, HISTORY_DB_VERSION) as unknown as IdbRequest<OpenedDb> & {
        onupgradeneeded: ((ev: unknown) => void) | null;
      };
      // createObjectStore is only legal inside the version-upgrade transaction;
      // calling it from onsuccess throws InvalidStateError. The
      // objectStoreNames check keeps the creation idempotent: a v1 database
      // that already HAS the store skips creation (and keeps its data),
      // while an empty v1 database gets the store now.
      openReq.onupgradeneeded = () => {
        const db = openReq.result;
        if (!db.objectStoreNames.contains(HISTORY_SNAPSHOT_KEY)) {
          db.createObjectStore(HISTORY_SNAPSHOT_KEY, { autoIncrement: true });
        }
      };
      openReq.onsuccess = () => resolve(openReq.result);
      openReq.onerror = () => reject(openReq.error ?? new Error("idb open failed"));
    });

  /** Open → run one operation → close. Closing after every transaction
   *  guarantees no stale connection can block a future version upgrade. */
  const withDb = async <T>(fn: (db: OpenedDb) => Promise<T>): Promise<T> => {
    const db = await open();
    try {
      return await fn(db);
    } finally {
      db.close();
    }
  };

  return {
    async append(snapshot) {
      await withDb(async (db) => {
        const tx = db.transaction([HISTORY_SNAPSHOT_KEY], "readwrite");
        const store = tx.objectStore(HISTORY_SNAPSHOT_KEY) as { add(v: unknown): IdbRequest<number> };
        await promiseReq(store.add(snapshot));
      });
    },
    async loadAll() {
      return withDb(async (db) => {
        const tx = db.transaction([HISTORY_SNAPSHOT_KEY], "readonly");
        const store = tx.objectStore(HISTORY_SNAPSHOT_KEY) as { getAll(): IdbRequest<HistorySnapshot[]> };
        try {
          return await promiseReq(store.getAll());
        } catch {
          return [];
        }
      });
    },
    async estimateBytes() {
      const all = await this.loadAll();
      let n = 0;
      for (const s of all) n += JSON.stringify(s).length * 2;
      return n;
    },
    async evictToBudget(maxBytes) {
      let bytes = await this.estimateBytes();
      if (bytes <= maxBytes) return;
      // getAll returns records in ascending primary-key order; with the
      // autoIncrement key the smallest key IS the oldest snapshot.
      const all = await this.loadAll();
      for (const s of all) {
        if (bytes <= maxBytes) break;
        const size = JSON.stringify(s).length * 2;
        await this.removeOldest();
        bytes -= size;
      }
    },
    async replaceAll(next) {
      await withDb(async (db) => {
        const tx = db.transaction([HISTORY_SNAPSHOT_KEY], "readwrite");
        const store = tx.objectStore(HISTORY_SNAPSHOT_KEY) as {
          clear(): IdbRequest<undefined>;
          add(v: unknown): IdbRequest<number>;
        };
        await promiseReq(store.clear());
        for (const s of next) await promiseReq(store.add(s));
      });
    },
    async removeOldest() {
      await withDb(async (db) => {
        const tx = db.transaction([HISTORY_SNAPSHOT_KEY], "readwrite");
        const store = tx.objectStore(HISTORY_SNAPSHOT_KEY) as {
          getAllKeys(): IdbRequest<unknown[]>;
          delete(k: IDBValidKey): IdbRequest<undefined>;
        };
        const keys = await promiseReq(store.getAllKeys());
        if (keys.length === 0) return;
        // delete by PRIMARY KEY (autoIncrement ⇒ numeric, ascending = oldest
        // first); the old code deleted the getAll array index, which is not the
        // key space.
        let oldest = keys[0];
        for (const k of keys) if (Number(k) < Number(oldest)) oldest = k;
        await promiseReq(store.delete(oldest as IDBValidKey));
      });
    },
  } as SnapshotStore & { removeOldest(): Promise<void> };
}

/** Prefer IndexedDB, fall back to an in-memory store when unavailable. */
export function createSnapshotStore(): SnapshotStore {
  const idb = createIdbSnapshotStore();
  return idb;
}

/* ------------------------------------------------------------------ */
/* Snapshot building + retention (30 days / 96 per day / 5 MB)        */
/* ------------------------------------------------------------------ */

export function buildSnapshot(entries: readonly HealthRowInput[], t: number): HistorySnapshot {
  return {
    t,
    entries: entries.map((e) => ({
      infoHash: e.infoHash,
      seeders: e.seeders,
      leechers: e.leechers,
      size: e.size,
      bucket: bucketForSeeders(e.seeders),
    })),
  };
}

function entriesEqual(a: readonly HistorySnapshotEntry[], b: readonly HistorySnapshotEntry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (
      x.infoHash !== y.infoHash ||
      x.seeders !== y.seeders ||
      x.leechers !== y.leechers ||
      x.size !== y.size
    )
      return false;
  }
  return true;
}

/** Retention enforcement applied on top of the store after each append. */
export async function enforceRetention(store: SnapshotStore, now: number): Promise<void> {
  const all = await store.loadAll();
  // 1) drop anything older than the 30-day window
  const cutoff = now - HISTORY_RETENTION_DAYS * DAY_MS;
  let kept = all.filter((s) => s.t >= cutoff);
  // 2) at most 96 per day (keep the newest of each day)
  const perDay = new Map<string, HistorySnapshot[]>();
  for (const s of kept) {
    const day = new Date(s.t).toISOString().slice(0, 10);
    const list = perDay.get(day) ?? [];
    list.push(s);
    perDay.set(day, list);
  }
  const deduped: HistorySnapshot[] = [];
  for (const list of perDay.values()) {
    list.sort((a, b) => a.t - b.t);
    deduped.push(...list.slice(-HISTORY_MAX_PER_DAY));
  }
  deduped.sort((a, b) => a.t - b.t);
  if (deduped.length !== all.length) {
    // Replace the WHOLE store so persistent (IndexedDB) stores also drop
    // expired / per-day-overflow records — previously only the in-memory
    // store's array was spliced, so a persistent store kept everything while
    // under the byte budget.
    await store.replaceAll(deduped);
  }
  // 3) 5 MB budget: drop oldest until under budget
  await store.evictToBudget(HISTORY_MAX_BYTES);
}

/* ------------------------------------------------------------------ */
/* HistoryRecorder — capture on data refresh OR every 15 min           */
/* ------------------------------------------------------------------ */

export interface HistoryRecorderDeps {
  store: SnapshotStore;
  /** Injected clock (unix ms). Default: Date.now. */
  now?: () => number;
}

export interface HistoryRecorder {
  /** Call whenever `useSwarmHealth`-derived rows refresh (plan §3.11 write point). */
  onDataUpdate(rows: readonly HealthRowInput[]): Promise<HistorySnapshot | null>;
  /** Periodic timer tick (the "or every 15 minutes" branch). */
  tick(): Promise<HistorySnapshot | null>;
  /** Snapshots appended so far in this session. */
  count(): number;
}

export function createHistoryRecorder(deps: HistoryRecorderDeps): HistoryRecorder {
  const now = deps.now ?? (() => Date.now());
  let lastRows: HistorySnapshotEntry[] = [];
  let lastCapture = 0;
  let captured = 0;

  async function capture(entries: readonly HistorySnapshotEntry[]): Promise<HistorySnapshot> {
    const snap: HistorySnapshot = { t: now(), entries: entries.map((e) => ({ ...e })) };
    await deps.store.append(snap);
    await enforceRetention(deps.store, snap.t);
    captured += 1;
    lastCapture = snap.t;
    lastRows = snap.entries;
    return snap;
  }

  return {
    async onDataUpdate(rows) {
      const entries: HistorySnapshotEntry[] = rows.map((e) => ({
        infoHash: e.infoHash,
        seeders: e.seeders,
        leechers: e.leechers,
        size: e.size,
        bucket: bucketForSeeders(e.seeders),
      }));
      if (entries.length === 0) return null;
      // Capture when the health table actually changed since the last capture.
      if (entriesEqual(entries, lastRows)) return null;
      return capture(entries);
    },
    async tick() {
      if (now() - lastCapture < HISTORY_CAPTURE_INTERVAL_MS) return null;
      if (lastRows.length === 0) return null;
      // The 15-minute branch re-captures the last known health rows even when
      // unchanged, so a quiet feed still leaves a time-travel breadcrumb.
      return capture(lastRows);
    },
    count: () => captured,
  };
}

/* ------------------------------------------------------------------ */
/* Replay lookup — findSnapshotAt + useTimelineSnapshot                */
/* ------------------------------------------------------------------ */

export interface ReplayFrame {
  snapshot: HistorySnapshot;
  /** ms between the replay cursor and the snapshot timestamp (≥ 0). */
  ageMs: number;
}

/**
 * Newest snapshot at or before `t` (binary search; O(log n) → well under the
 * §3.11 acceptance-2 200 ms scrub budget even for the max ~2,880 snapshots).
 */
export function findSnapshotAt(snapshots: readonly HistorySnapshot[], t: number): ReplayFrame | null {
  if (snapshots.length === 0) return null;
  let lo = 0;
  let hi = snapshots.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (snapshots[mid]!.t <= t) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (best < 0) return null;
  const snapshot = snapshots[best]!;
  return { snapshot, ageMs: t - snapshot.t };
}

/* ------------------------------------------------------------------ */
/* Mutation diff — 突变高亮 (§3.11)                                      */
/* ------------------------------------------------------------------ */

export type MutationKind = "grow" | "died";

export interface MutationHighlight {
  infoHash: string;
  kind: MutationKind;
  label: string; // "▲ 突然变大" / "✖ swarm 死亡"
  seedersDelta: number;
  sizeDelta: number;
}

/** Top-10 changed nodes between two consecutive snapshots. */
export function diffSnapshots(prev: HistorySnapshot, next: HistorySnapshot, topN = 10): MutationHighlight[] {
  const prevMap = new Map(prev.entries.map((e) => [e.infoHash, e]));
  const nextMap = new Map(next.entries.map((e) => [e.infoHash, e]));
  const out: MutationHighlight[] = [];
  const hashes = new Set([...prevMap.keys(), ...nextMap.keys()]);
  for (const h of hashes) {
    const p = prevMap.get(h);
    const n = nextMap.get(h);
    const prevSeeders = p?.seeders ?? 0;
    const nextSeeders = n?.seeders ?? 0;
    const seedersDelta = nextSeeders - prevSeeders;
    const sizeDelta = (n?.size ?? 0) - (p?.size ?? 0);
    if (seedersDelta === 0 && sizeDelta === 0) continue;
    // "✖ swarm 死亡" only when the seeders actually collapsed to zero.
    // Any negative seedersDelta (e.g. 20 → 11, still a healthy immortal
    // node) is NOT death.
    const died = nextSeeders === 0 && prevSeeders > 0;
    const grew = seedersDelta > 0 || sizeDelta > 0;
    // A shrinking-but-alive node is neither a mutation highlight nor death.
    if (!died && !grew) continue;
    const kind: MutationKind = died ? "died" : "grow";
    // Rank: absolute seeders swing dominates; size change breaks ties.
    const score = Math.abs(seedersDelta) * 1000 + Math.abs(sizeDelta) / 1e9;
    out.push({
      infoHash: h,
      kind,
      label: died ? t("history.diedLabel") : t("history.growLabel"),
      seedersDelta,
      sizeDelta,
    });
  }
  out.sort((a, b) => Math.abs(b.seedersDelta) * 1000 + Math.abs(b.sizeDelta) / 1e9 -
    (Math.abs(a.seedersDelta) * 1000 + Math.abs(a.sizeDelta) / 1e9));
  return out.slice(0, topN);
}

/* ------------------------------------------------------------------ */
/* Scene docking — updateNodeVisuals without rebuilding the scene      */
/* ------------------------------------------------------------------ */

/**
 * Minimal per-node view the scenes register (structure mirrors Swarm3D.tsx's
 * node table: a THREE.Mesh + material the animate() loop already owns).
 * `applySnapshotToNodes` only mutates existing properties — the scene graph
 * is never rebuilt and no dispose/geometry recreation happens.
 */
export interface NodeVisualView {
  infoHash: string;
  bucket: HistoryBucket;
  radius: number;
  mesh: { scale: { setScalar(s: number): void } };
  material: { color?: { setHex(hex: number): void }; needsUpdate?: boolean };
  halo?: { scale: { setScalar(s: number): void } } | null;
  /** Optional back-reference to the scene node: replay keeps `node.radius`
   * in sync with the driver-driven rendered radius so the selection
   * reticle and flyToNode/focus camera distance stay consistent. */
  node?: { radius: number };
}

/**
 * Size-driver options for the replay path: the §3.11 scrub and the
 * automatic live tick must size nodes with the ACTIVE skin's nodeSizeDriver,
 * not always the totalSize baseline.
 */
export interface ReplaySizeOptions {
  /** Active skin driver; defaults to "totalSize" (legacy behaviour). */
  sizeDriver?: "totalSize" | "params";
  /** `["params", "70B"]` tag value per infoHash — snapshot rows only carry
   * seeders/size, so params-driven sizing needs this lookup table. */
  paramsByHash?: ReadonlyMap<string, string | undefined>;
}

/** Re-derive bucket+radius from snapshot rows; mutate views in place. */
export function applySnapshotToNodes(
  views: readonly NodeVisualView[],
  snapshot: HistorySnapshot,
  bucketHex: Readonly<Record<HistoryBucket, number>>,
  opts?: ReplaySizeOptions,
): number {
  const byHash = new Map(snapshot.entries.map((e) => [e.infoHash, e]));
  let updated = 0;
  for (const v of views) {
    const e = byHash.get(v.infoHash);
    if (!e) continue;
    const bucket = bucketForSeeders(e.seeders);
    // Driver-aware node radius: the SAME formula as the skin
    // hot-swap applier (galaxyNodeRadiusFor), so a scrubbed or live-ticked
    // frame stays sized by the active nodeSizeDriver — params-driven under
    // Nebula, totalSize baseline under orbital-dark — instead of silently
    // falling back to the totalSize baseline (formula preserved).
    const sizeFactor = nodeSizeFactorFor(
      opts?.sizeDriver ?? "totalSize",
      e.size,
      opts?.paramsByHash?.get(v.infoHash),
    );
    const seederBoost = Math.min(0.28, Math.log10(e.seeders + 1) * 0.14);
    const radius = 0.28 + sizeFactor * 0.62 + seederBoost;
    v.bucket = bucket;
    v.radius = radius;
    // keep node.radius in sync so the selection reticle and the
    // flyToNode/focus camera distance match the replayed radius.
    if (v.node) v.node.radius = radius;
    v.mesh.scale.setScalar(radius);
    v.material.color?.setHex(bucketHex[bucket] ?? 0x38bdf8);
    if (v.material.needsUpdate !== undefined) v.material.needsUpdate = true;
    if (v.halo) v.halo.scale.setScalar(radius * 4.0);
    updated += 1;
  }
  return updated;
}

/* ------------------------------------------------------------------ */
/* Timeline HUD controller (headless; the React view stays thin)       */
/* ------------------------------------------------------------------ */

export interface TimelineHudControllerDeps {
  snapshots: readonly HistorySnapshot[];
  now?: () => number;
  /** Fired on every scrub (the scene's animate() applies frames per-frame). */
  onFrame?: (frame: ReplayFrame) => void;
}

export interface TimelineHudController {
  /** Snapshots sorted by t (timeline range ends at the newest). */
  range(): { start: number; end: number };
  /** 0..1 slider position → frame lookup; null when nothing to replay. */
  scrub(fraction: number): ReplayFrame | null;
  /** Replay at wall-clock time (slider pinned to the right edge). */
  live(): ReplayFrame | null;
  enabled: boolean;
}

export function createTimelineHudController(deps: TimelineHudControllerDeps): TimelineHudController {
  const now = deps.now ?? (() => Date.now());
  const sorted = [...deps.snapshots].sort((a, b) => a.t - b.t);
  const enabled = sorted.length >= 2; // need ≥2 snapshots to travel anywhere
  const start = sorted[0]?.t ?? 0;
  const end = sorted[sorted.length - 1]?.t ?? 0;

  function scrub(fraction: number): ReplayFrame | null {
    if (!enabled) return null;
    const clamped = Math.min(1, Math.max(0, fraction));
    const t = start + clamped * (end - start);
    const frame = findSnapshotAt(sorted, t);
    if (frame && deps.onFrame) deps.onFrame(frame);
    return frame;
  }

  return {
    range: () => ({ start, end }),
    scrub,
    live: () => {
      if (!enabled) return null;
      const frame = findSnapshotAt(sorted, now());
      if (frame && deps.onFrame) deps.onFrame(frame);
      return frame;
    },
    enabled,
  };
}