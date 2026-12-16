/**
 * Mini-game quest logic — technical plan v1.1 §3.5 (Idea 5, 迷你游戏化探索)
 * and §3.9 (Idea 9, 救援模式).
 *
 * Pure TypeScript module: scenes only consume snapshots; no logic in
 * shaders, no server state (per §3.5 技术选型 / §3.9 技术选型).
 *
 * Reuses existing interfaces (no new data pipelines):
 * - Treasure candidates (§3.5): `ParsedModelEvent.totalSize` + `params` +
 * event `created_at` (feed.ts) → `score = log10(totalSize) + recencyBonus`;
 * top-N become hidden "chest" nodes; revealing yields the real model and
 * the existing one-click `nf pull --seed` command (`downloadCommandFor`,
 * lib/format.ts) — same path the Swarm3D inspector already shows.
 * - Gardener quests (§3.5): targets are exactly the models whose
 * `classifyHealth(seeders) === "endangered"` (packages/core/health.ts,
 * < HEALTH_THRESHOLDS.vulnerable). "Watering" = the real seeding action:
 * copy the rescue pull command or publish a kind-2005 seeding status
 * (`publishSeedingStatus`, feed.ts).
 * - Rescue state machine (§3.9): per-model transitions observed from
 * existing `useSwarmHealth` data. A celebration fires exactly once, and
 * only for models that were actually observed ENDANGERED earlier
 * (seeders < HEALTH_THRESHOLDS.vulnerable), then recover to
 * >= HEALTH_THRESHOLDS.vulnerable (3) — a model that was never seen in
 * the endangered class never counts as "rescued" (review fix: healthy
 * models must not be mis-counted). The celebration shows a red→green
 * lerp + gold particles within the 60 s detection window,
 * RESCUE_CELEBRATION_WINDOW_MS. Duplicate health events never
 * re-count. Quest progress persists under `openweights:quests` in
 * localStorage (openweights:* prefix, same convention as `openweights:audio`).
 */
import {
  classifyHealth,
  type ParsedModelEvent,
} from "@nostrface/core";
import { downloadCommandFor } from "./format";

/** localStorage key for persisted quest/rescue state (openweights:* prefix). */
export const QUESTS_STORAGE_KEY = "openweights:quests";

/** §3.9 acceptance 3: rescue celebration must fire within this window. */
export const RESCUE_CELEBRATION_WINDOW_MS = 60_000;

/** §3.5 "rescue N endangered models" quest chain goal. */
export const RESCUE_QUEST_TARGET = 3;

/** §3.5 treasure hunt: how many top-scored models are hidden as chests. */
export const DEFAULT_TREASURE_LIMIT = 3;

/* ------------------------------------------------------------------ */
/* Treasure selection (§3.5 寻宝)                                      */
/* ------------------------------------------------------------------ */

const DAY_MS = 86_400_000;

/**
 * Treasure score per §3.5: `score = log10(totalSize) + recencyBonus`.
 * `recencyBonus` decays linearly from 1 (fresh, at or before `nowMs`) to 0
 * at 180 days old, so recent big-parameter releases surface as chests.
 */
export function treasureScore(
  totalSize: number,
  createdAtUnixSeconds: number,
  nowMs: number = Date.now(),
): number {
  const sizeTerm = Math.log10(Math.max(1, Number.isFinite(totalSize) ? totalSize : 1));
  const ageDays = Math.max(0, (nowMs - createdAtUnixSeconds * 1000) / DAY_MS);
  const recencyBonus = Math.max(0, Math.min(1, 1 - ageDays / 180));
  return sizeTerm + recencyBonus;
}

export interface TreasureCandidate {
  infoHashHex: string;
  title: string;
  score: number;
   /** Existing command path reused for the one-click reveal (§3.5 / §3.9). */
  pullCommand: string;
}

/**
 * Pick the top-`limit` models by treasure score, deterministically
 * (ties broken by infohash for stable scene layout). Returns at least one
 * candidate whenever `models` is non-empty, satisfying §3.5 acceptance 1
 * ("≥1 hidden chest visible on load").
 */
export function selectTreasures(
  models: readonly ParsedModelEvent[],
  opts: { limit?: number; nowMs?: number } = {},
): TreasureCandidate[] {
  const limit = Math.max(1, opts.limit ?? DEFAULT_TREASURE_LIMIT);
  const nowMs = opts.nowMs ?? Date.now();
  const scored = models.map((m) => ({
    infoHashHex: m.infoHashHex.toLowerCase(),
    title: m.title,
    score: treasureScore(m.totalSize, m.event.created_at, nowMs),
    pullCommand: downloadCommandFor(m),
  }));
  scored.sort((a, b) => b.score - a.score || (a.infoHashHex < b.infoHashHex ? -1 : 1));
  return scored.slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* Gardener quests (§3.5 园丁任务)                                     */
/* ------------------------------------------------------------------ */

/** True when `seeders` puts the model in the endangered class (§3.5). */
export function isEndangered(seeders: number): boolean {
  return classifyHealth(seeders) === "endangered";
}

/**
 * Gardener quest targets: exactly the endangered models (acceptance 2:
 * "园丁任务列表只含 endangered 模型"). `seedersOf` supplies each model's
 * current seeder count from the existing health index (resolveHealth).
 */
export function listGardenerTargets(
  models: readonly ParsedModelEvent[],
  seedersOf: (m: ParsedModelEvent) => number,
): ParsedModelEvent[] {
  return models.filter((m) => isEndangered(seedersOf(m)));
}

/* ------------------------------------------------------------------ */
/* Rescue command generation (§3.9 救援动作)                           */
/* ------------------------------------------------------------------ */

/**
 * Rescue ("fly over and water") command: the existing inspector path —
 * `downloadCommandFor` produces `nf pull <id> --seed`, i.e. the real
 * seeding action. No fake semantics (§7 数据真实性).
 */
export function rescueCommandFor(m: ParsedModelEvent): string {
  return downloadCommandFor(m);
}

/* ------------------------------------------------------------------ */
/* Rescue celebration state machine (§3.9 成功反馈 / 任务感) */
/* ------------------------------------------------------------------ */

export interface QuestTrackerDeps {
 /** Persistence for `openweights:quests` (injectable; null = in-memory). */
  storage: Storage | null;
 /** Monotonic-ish clock in ms (injectable for offline tests). */
  now: () => number;
}

export interface RescueCelebration {
  infoHashHex: string;
 /** clock ms at which the celebration was detected */
  at: number;
 /** total distinct models rescued so far (persisted) */
  rescuedCount: number;
 /** true once rescuedCount reaches RESCUE_QUEST_TARGET */
  questGoalReached: boolean;
}

interface PersistedState {
  v: 1;
  rescuedCount: number;
 /** infohash hex → celebration timestamp (ms), one entry per rescued model */
  celebrated: Record<string, number>;
 /**
 * infohash hex → timestamp (ms) of the first OBSERVED endangered health
 * update. A model only counts as "rescued" when it was seen endangered
 * and then recovered; models never seen in the
 * endangered class must not be mis-counted as successful rescues.
 */
  endangeredSeen: Record<string, number>;
}

export interface QuestTracker {
 /** distinct rescued models so far (restored from storage on creation) */
  rescuedCount(): number;
 /**
 * Observe one health update (e.g. from useSwarmHealth refresh). Returns a
 * celebration exactly when the model was previously OBSERVED endangered
 * (seeders < HEALTH_THRESHOLDS.vulnerable), has now recovered to
 * `>= HEALTH_THRESHOLDS.vulnerable`, and has not been celebrated yet;
 * models never seen endangered, repeated and already-celebrated
 * observations return null (§3.9: duplicates must not re-count).
 */
  observeHealth(infoHashHex: string, seeders: number): RescueCelebration | null;
 /** true while the last celebration for this model is inside the 60s window */
  isCelebrationActive(infoHashHex: string, nowMs?: number): boolean;
 /** drop all quest state (persisted and in-memory) */
  reset(): void;
}

function parsePersisted(raw: string | null): PersistedState {
  if (!raw) return emptyState();
  try {
    const obj = JSON.parse(raw) as Partial<PersistedState>;
    if (obj?.v !== 1 || typeof obj.rescuedCount !== "number") {
      return emptyState();
    }
    // Older records (from before the rescue-miscount fix) have no
    // endangeredSeen map — treat as "nothing observed endangered yet" so
    // stale counts cannot be resurrected: restore nothing from them at all.
    const hasEndangeredSeen =
      obj.endangeredSeen !== null && !Array.isArray(obj.endangeredSeen) && typeof obj.endangeredSeen === "object";
    if (!hasEndangeredSeen) {
      return emptyState();
    }
    const endangeredSeen: Record<string, number> = {};
    for (const [k, v] of Object.entries(obj.endangeredSeen as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v)) endangeredSeen[k] = v;
    }
    const celebrated: Record<string, number> = {};
    if (obj.celebrated && typeof obj.celebrated === "object") {
      for (const [k, v] of Object.entries(obj.celebrated)) {
        if (Object.hasOwn(endangeredSeen, k) && typeof v === "number" && Number.isFinite(v)) {
          celebrated[k] = v;
        }
      }
    }
    return {
      v: 1,
      rescuedCount: Object.keys(celebrated).length,
      celebrated,
      endangeredSeen,
    };
  } catch {
    return emptyState();
  }
}

function emptyState(): PersistedState {
  return { v: 1, rescuedCount: 0, celebrated: {}, endangeredSeen: {} };
}

function defaultStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Create a rescue/quest tracker. Restores persisted state from storage
 * (`openweights:quests`) if present, so a page refresh keeps the rescue
 * count and does not re-celebrate (§3.5 任务状态: localStorage, no server).
 */
export function createQuestTracker(overrideDeps?: Partial<QuestTrackerDeps>): QuestTracker {
  const deps: QuestTrackerDeps = {
    storage: overrideDeps?.storage === undefined ? defaultStorage() : overrideDeps.storage,
    now: overrideDeps?.now ?? (() => Date.now()),
  };
  let state: PersistedState = parsePersisted(safely(() => deps.storage?.getItem(QUESTS_STORAGE_KEY) ?? null));


  function safely<T>(fn: () => T): T | null {
    try {
      return fn();
    } catch {
      return null;
    }
  }

  function persist(): void {
    safely(() => deps.storage?.setItem(QUESTS_STORAGE_KEY, JSON.stringify(state)));
  }

  return {
    rescuedCount(): number {
      return state.rescuedCount;
    },
    observeHealth(infoHashHex: string, seeders: number): RescueCelebration | null {
      const key = String(infoHashHex).trim().toLowerCase();
      if (!key || state.celebrated[key]) return null; // duplicate / already celebrated
      const nowMs = deps.now();
      if (isEndangered(seeders)) {
 // Record the first observation of each endangered model — this is the
 // evidence that a later recovery counts as a real rescue.
        if (!state.endangeredSeen[key]) {
          state.endangeredSeen[key] = nowMs;
          persist();
        }
        return null;
      }
 // Healthy observation: celebrate ONLY if this model was previously seen
 // endangered. Previously-unseen healthy models
 // (e.g. seeders 15/12/4) are never mis-counted as rescues.
      if (!state.endangeredSeen[key]) return null;
      state.celebrated[key] = nowMs;
      state.rescuedCount = Object.keys(state.celebrated).length;
      persist();
      return {
        infoHashHex: key,
        at: nowMs,
        rescuedCount: state.rescuedCount,
        questGoalReached: state.rescuedCount >= RESCUE_QUEST_TARGET,
      };
    },
    isCelebrationActive(infoHashHex: string, nowMs?: number): boolean {
      const key = String(infoHashHex).trim().toLowerCase();
      const at = state.celebrated[key];
      if (at === undefined) return false;
      const now = nowMs ?? deps.now();
      return now - at < RESCUE_CELEBRATION_WINDOW_MS;
    },
    reset(): void {
      state = emptyState();
      persist();
    },
  };
}