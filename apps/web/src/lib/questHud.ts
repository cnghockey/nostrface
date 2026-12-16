/**
 * Quest HUD controller — technical plan v1.1 §3.5 (Idea 5, 迷你游戏化探索)
 * and §3.9 (Idea 9, 救援模式) HUD layer.
 *
 * Headless (DOM-free) state controller behind the glassmorphic HUD
 * components in components/QuestHud.tsx, so the acceptance criteria can be
 * verified offline with injected clock + clipboard (same DI pattern as
 * quests.ts / audio.ts). Pure TS; scenes only mount the thin React views.
 *
 * Reuses the existing interfaces — no new data pipelines, no new state
 * library:
 *  - Treasures (§3.5): `selectTreasures(models)` from lib/quests.ts; the HUD
 *    reveals chests one by one and shows the real `nf pull --seed` command
 *    produced by `downloadCommandFor` (lib/format.ts) — the exact command
 *    the Swarm3D inspector already displays.
 *  - Gardener (§3.5): `listGardenerTargets(models, seedersOf)` — targets are
 *    exactly the `classifyHealth(seeders) === "endangered"` models; "watering"
 *    copies the real rescue pull command (真实操作语义, §7 数据真实性) and
 *    the completion state persists under `openweights:gardener`
 *    (openweights:* prefix, survives refresh per §3.5 acceptance 2).
 *  - Rescue (§3.9): celebration detection is delegated to `createQuestTracker`
 *    (lib/quests.ts): a model crossing from endangered to ≥
 *    HEALTH_THRESHOLDS.vulnerable (3) seeders celebrates exactly once inside
 *    the 60 s RESCUE_CELEBRATION_WINDOW_MS; duplicates never re-count, and the
 *    rescued count persists under `openweights:quests`.
 *  - Toast (§3.9 acceptance 2): copying the rescue command via clipboard
 *    raises a UI toast ("已复制救援命令 …" / manual-copy fallback).
 */
import type { ParsedModelEvent } from "@nostrface/core";
import { t } from "./i18n";
import {
  createQuestTracker,
  listGardenerTargets,
  rescueCommandFor,
  selectTreasures,
  type QuestTracker,
  type RescueCelebration,
  type TreasureCandidate,
} from "./quests";

/** localStorage key for the gardener/treasure completion state (openweights:*). */
export const GARDENER_STORAGE_KEY = "openweights:gardener";

/** Toast auto-dismiss hint (HUD may clear via dismissToast after this). */
export const TOAST_AUTO_DISMISS_MS = 4_000;

export interface QuestHudDeps {
  /** Persistence for openweights:gardener (null = in-memory). Default: localStorage. */
  storage?: Storage | null;
  /** Injected clock in ms (offline tests use a controllable clock). */
  now?: () => number;
  /** Injected clipboard writer (§3.9 acceptance 2 uses the real Clipboard API in the scene). */
  writeClipboard?: (text: string) => Promise<void> | void;
  /** Fired once per rescued model (HUD toast / rescueFx celebration burst). */
  onCelebration?: (celebration: RescueCelebration) => void;
  /** Pre-computed chest list (see createQuestHudFor); empty when absent. */
  treasures?: readonly TreasureCandidate[];
  /** Shared QuestTracker; a fresh one is created when absent. */
  tracker?: QuestTracker;
}

export interface QuestHudOptions extends QuestHudDeps {
  /** Model feed snapshot used to compute the default chest list. */
  models?: readonly ParsedModelEvent[];
  /** Chest count override (§3.5 DEFAULT_TREASURE_LIMIT when absent). */
  limit?: number;
  /** Clock override for chest scoring (defaults to deps.now()). */
  nowMs?: number;
}

interface GardenerPersistedState {
  v: 1;
  /** infohash hex → completion timestamp (ms) of "watering" */
  watered: Record<string, number>;
  /** infohash hex → reveal timestamp (ms) of an opened treasure chest */
  revealed: Record<string, number>;
}

function defaultStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function parseGardener(raw: string | null): GardenerPersistedState {
  if (!raw) return { v: 1, watered: {}, revealed: {} };
  try {
    const obj = JSON.parse(raw) as Partial<GardenerPersistedState>;
    const numMap = (src: unknown): Record<string, number> => {
      const out: Record<string, number> = {};
      if (src && typeof src === "object") {
        for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
          if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
        }
      }
      return out;
    };
    return { v: 1, watered: numMap(obj?.watered), revealed: numMap(obj?.revealed) };
  } catch {
    return { v: 1, watered: {}, revealed: {} };
  }
}

export interface QuestHudController {
  /** Hidden treasure chests for the current model set (§3.5 acceptance 1: ≥1). */
  treasures(): readonly TreasureCandidate[];
  /** Open one chest by index; returns the revealed candidate, or null when invalid. */
  revealTreasure(index: number): TreasureCandidate | null;
  /** infohashes of chests already revealed (persisted; refresh keeps them revealed). */
  revealedHashes(): string[];
  /** Gardener quest targets: exactly the endangered models (§3.5 acceptance 2). */
  gardenerTargets(models: readonly ParsedModelEvent[], seedersOf: (m: ParsedModelEvent) => number): ParsedModelEvent[];
  /** True when this model was already watered (completion state survives refresh). */
  isWatered(infoHashHex: string): boolean;
  /**
   * "Water" an endangered model: copy the real `nf pull --seed` rescue
   * command via the clipboard and raise a toast; persists the completion.
   * Returns true when the copy succeeded.
   */
  water(model: ParsedModelEvent): Promise<boolean>;
  /**
   * Copy the rescue command for `model` (§3.9 acceptance 2) and raise the
   * confirming toast. Returns false when clipboard write failed (toast then
   * offers the manual fallback text).
   */
  copyRescueCommand(model: ParsedModelEvent): Promise<boolean>;
  /** Current toast message (null when nothing to show). */
  toast(): string | null;
  /** Clear the toast (HUD calls this after TOAST_AUTO_DISMISS_MS). */
  dismissToast(): void;
  /** Observe one health update; returns the celebration when the model crossed to ≥3 seeders. */
  observeHealth(infoHashHex: string, seeders: number): RescueCelebration | null;
  /** Distinct rescued models so far (restored from openweights:quests on refresh). */
  rescuedCount(): number;
  /** Drop quest + gardener state (persisted and in-memory). */
  reset(): void;
}

/**
 * Create the quest HUD controller. Chests are computed once from `models`
 * (deterministic ordering per quests.ts) so they do not reshuffle when the
 * feed refreshes; call createQuestHudFor again after a feed change.
 */
export function createQuestHudController(options: QuestHudOptions = {}): QuestHudController {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const now = options.now ?? (() => Date.now());
  const writeClipboard = options.writeClipboard;
  const onCelebration = options.onCelebration;
  const tracker =
    options.tracker ?? createQuestTracker({ storage: storage ?? null, now });

  const treasureCache: readonly TreasureCandidate[] = options.treasures ??
    (options.models ? selectTreasures(options.models, { limit: options.limit, nowMs: options.nowMs ?? now() }) : []);

  let state = parseGardener(safely(() => storage?.getItem(GARDENER_STORAGE_KEY) ?? null));
  let toastMessage: string | null = null;

  function safely<T>(fn: () => T): T | null {
    try {
      return fn();
    } catch {
      return null;
    }
  }

  function persist(): void {
    safely(() => storage?.setItem(GARDENER_STORAGE_KEY, JSON.stringify(state)));
  }

  function keyOf(infoHashHex: string): string {
    return String(infoHashHex).trim().toLowerCase();
  }

  async function copyWithToast(command: string): Promise<boolean> {
    if (!writeClipboard) {
      toastMessage = t("quest.toastCopyFailed", { command });
      return false;
    }
    try {
      await writeClipboard(command);
      toastMessage = t("quest.toastCopied", { command });
      return true;
    } catch {
      toastMessage = t("quest.toastCopyFailed", { command });
      return false;
    }
  }

  return {
    treasures() {
      return treasureCache;
    },
    revealTreasure(index: number) {
      const candidate = treasureCache[index];
      if (!candidate) return null;
      state.revealed[candidate.infoHashHex] = now();
      persist();
      toastMessage = t("quest.toastChestOpened", { title: candidate.title, command: candidate.pullCommand });
      return candidate;
    },
    revealedHashes() {
      return Object.keys(state.revealed);
    },
    gardenerTargets(models, seedersOf) {
      return listGardenerTargets(models, seedersOf);
    },
    isWatered(infoHashHex) {
      return state.watered[keyOf(infoHashHex)] !== undefined;
    },
    async water(model) {
      const command = rescueCommandFor(model);
      const ok = await copyWithToast(command);
      state.watered[keyOf(model.infoHashHex)] = now();
      persist();
      return ok;
    },
    copyRescueCommand(model) {
      return copyWithToast(rescueCommandFor(model));
    },
    toast() {
      return toastMessage;
    },
    dismissToast() {
      toastMessage = null;
    },
    observeHealth(infoHashHex, seeders) {
      const celebration = tracker.observeHealth(infoHashHex, seeders);
      if (celebration) {
        onCelebration?.(celebration);
        toastMessage = t("quest.toastRescued", { count: celebration.rescuedCount });
      }
      return celebration;
    },
    rescuedCount() {
      return tracker.rescuedCount();
    },
    reset() {
      state = { v: 1, watered: {}, revealed: {} };
      persist();
      tracker.reset();
      toastMessage = null;
    },
  };
}

/**
 * Convenience: build a controller from the current model feed snapshot and
 * compute its treasure chest list in one call (scenes call this whenever the
 * model list changes; ties are deterministic per quests.ts).
 */
export function createQuestHudFor(
  models: readonly ParsedModelEvent[],
  overrideDeps: QuestHudOptions = {},
): QuestHudController {
  return createQuestHudController({ ...overrideDeps, models });
}