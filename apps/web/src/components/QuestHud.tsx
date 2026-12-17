/**
 * Quest HUD components — technical plan v1.1 §3.5 (Idea 5, 迷你游戏化探索)
 * and §3.9 (Idea 9, 救援模式).
 *
 * Thin glassmorphic React overlays (Tailwind rounded border + backdrop-blur
 * + font-mono, same HUD pattern as SoundHudToggle / CatalogTree hudBg). All
 * logic lives in the headless controller (lib/questHud.ts) and the reused
 * quests.ts state machine; these components only render and forward user
 * actions. No scene or shared-logic file is modified by this commit.
 *
 * Scene wiring (scenes are NOT modified here — the integrator mounts these):
 *
 *   const controller = useMemo(() => createQuestHudFor(models, {
 *     writeClipboard: (t) => navigator.clipboard.writeText(t),
 *     onCelebration: (c) => rescueFx.markRecovered(c.infoHashHex, c.at), // §3.9 green + burst
 *   }), [models]);
 *
 *   // inside the scene's HUD overlay:
 *   <TreasureHud controller={controller} />
 *   <GardenerHud controller={controller} models={models} seedersOf={resolveSeeders} />
 *   <RescueHud controller={controller} />
 */

import { useCallback, useEffect, useState } from "react";
import { t, useLocale } from "../lib/i18n";
import type { ParsedModelEvent } from "@nostrface/core";
import {
  TOAST_AUTO_DISMISS_MS,
  type QuestHudController,
} from "../lib/questHud";

const HUD_BG =
  "bg-[#05131b]/82 border-white/15 text-slate-100 rounded border backdrop-blur-md px-3 py-2 font-mono text-xs";
const LIGHT_HUD_BG =
  "bg-[#0d1f1a]/82 border-white/20 text-slate-100 rounded border backdrop-blur-md px-3 py-2 font-mono text-xs";

function hudClass(daylight: boolean, className?: string): string {
  return `${daylight ? LIGHT_HUD_BG : HUD_BG} ${className ?? ""}`.trim();
}

/** Small hook: re-render on controller toast changes with auto-dismiss. */
function useToast(controller: QuestHudController): string | null {
  const [toast, setToast] = useState<string | null>(controller.toast());
  useEffect(() => {
    const current = controller.toast();
    if (!current) {
      setToast(null);
      return;
    }
    setToast(current);
    const timer = setTimeout(() => {
      controller.dismissToast();
      setToast(null);
    }, TOAST_AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [controller, toast]);
  return toast;
}

/* ------------------------------------------------------------------ */
/* §3.5 寻宝 (treasure hunt)                                           */
/* ------------------------------------------------------------------ */

/**
 * Treasure hunt HUD: one chest button per hidden top-scored model. Clicking
 * reveals the real model and shows its one-click `nf pull --seed` command
 * (§3.5 acceptance 1: reveal + pull command). Revealed state persists via
 * the controller (openweights:gardener).
 */
export function TreasureHud({
  controller,
  className,
  daylight = false,
}: {
  controller: QuestHudController;
  className?: string;
  daylight?: boolean;
}) {
  useLocale(); // re-render on locale switch
  const [revealed, setRevealed] = useState<string[]>(controller.revealedHashes());
  const toast = useToast(controller);
  const chests = controller.treasures();
  const hidden = chests.filter((c) => !revealed.includes(c.infoHashHex));

  const handleReveal = useCallback(
    (index: number) => {
      const candidate = controller.revealTreasure(index);
      if (candidate) setRevealed(controller.revealedHashes());
    },
    [controller],
  );

  if (chests.length === 0) return null;

  return (
    <div className={hudClass(daylight, className)} data-testid="treasure-hud">
      <div className="mb-1 text-amber-300">🗺️ {t("quest.treasureTitle")}</div>
      <div className="flex flex-col gap-1">
        {chests.map((chest, index) => {
          const isRevealed = revealed.includes(chest.infoHashHex);
          return isRevealed ? (
            <div key={chest.infoHashHex} className="text-emerald-300">
              ✅ {chest.title}
              <button
                type="button"
                className="ml-2 cursor-pointer underline hover:text-emerald-200"
                onClick={() => {
                  void controller.copyRescueCommand({ infoHashHex: chest.infoHashHex } as ParsedModelEvent);
                }}
                title={chest.pullCommand}
              >
                {t("quest.copy", { command: chest.pullCommand })}
              </button>
            </div>
          ) : (
            <button
              key={chest.infoHashHex}
              type="button"
              className="cursor-pointer text-left text-amber-200 hover:text-amber-100"
              onClick={() => handleReveal(index)}
              title={t("quest.chestRevealTitle")}
            >
              🎁 {t("quest.chest", { index: index + 1 })}
            </button>
          );
        })}
      </div>
      {toast && <div className="mt-1 text-slate-300" data-testid="toast">{toast}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* §3.5 园丁任务 (gardener quests)                                    */
/* ------------------------------------------------------------------ */

/**
 * Gardener quest HUD: lists exactly the endangered models (§3.5 acceptance
 * 2). "浇水" copies the real `nf pull --seed` rescue command (真实操作语义)
 * and the completion state persists across refresh via the controller.
 */
export function GardenerHud({
  controller,
  models,
  seedersOf,
  className,
  daylight = false,
}: {
  controller: QuestHudController;
  models: readonly ParsedModelEvent[];
  /** Current seeder count per model (from the existing health index). */
  seedersOf: (m: ParsedModelEvent) => number;
  className?: string;
  daylight?: boolean;
}) {
  useLocale(); // re-render on locale switch
  const toast = useToast(controller);
  const [, force] = useState(0);
  const [page, setPage] = useState(0);
  const targets = controller.gardenerTargets(models, seedersOf);
  const pageSize = 6;
  const pages = Math.ceil(targets.length / pageSize);
  const current = Math.min(page, pages - 1);
  if (targets.length === 0) return null;

  return (
    <div className={hudClass(daylight, className)} data-testid="gardener-hud">
      <div className="mb-1 text-emerald-300">🌱 {t("quest.gardenerTitle")}</div>
      <div className="flex flex-col gap-1">
        {pages > 1 && (
          <div className="flex items-center justify-between">
            <button type="button" className="px-2 disabled:opacity-30" disabled={!current}
              aria-label={t("quest.previous")} onClick={() => setPage(current - 1)}>←</button>
            <span>{current + 1} / {pages}</span>
            <button type="button" className="px-2 disabled:opacity-30" disabled={current === pages - 1}
              aria-label={t("quest.next")} onClick={() => setPage(current + 1)}>→</button>
          </div>
        )}
        {targets.slice(current * pageSize, (current + 1) * pageSize).map((m) => {
          const done = controller.isWatered(m.infoHashHex);
          return (
            <button
              key={m.infoHashHex}
              type="button"
              disabled={done}
              className={`truncate cursor-pointer text-left hover:text-emerald-200 disabled:cursor-default disabled:text-slate-500 ${
                done ? "" : "text-emerald-200"
              }`}
              onClick={() => {
                void controller.water(m).then(() => force((n) => n + 1));
              }}
              title={m.title + " · " + (done ? t("quest.wateredTitle") : t("quest.waterTitle"))}
            >
              {done ? "💧✓" : "💧"} {m.title}
            </button>
          );
        })}
      </div>
      {toast && <div className="mt-1 text-slate-300" data-testid="toast">{toast}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* §3.9 救援模式 (rescue mode)                                         */
/* ------------------------------------------------------------------ */

/**
 * Rescue HUD: shows the persisted rescue count (openweights:quests), a
 * one-click copy button for a given endangered model's rescue command
 * (§3.9 acceptance 2), and the celebration toast fired when a model recovers
 * to ≥3 seeders within the 60 s window (§3.9 acceptance 3).
 */
export function RescueHud({
  controller,
  endangered,
  className,
  daylight = false,
}: {
  controller: QuestHudController;
  /** Endangered models currently visible in the scene (first is the default target). */
  endangered?: readonly ParsedModelEvent[];
  className?: string;
  daylight?: boolean;
}) {
  useLocale(); // re-render on locale switch
  const toast = useToast(controller);
  const [count, setCount] = useState(controller.rescuedCount());
  // Re-read the persisted count when a celebration fires (toast updates drive this).
  useEffect(() => {
    setCount(controller.rescuedCount());
  }, [controller, toast]);

  const target = endangered?.[0];

  return (
    <div className={hudClass(daylight, className)} data-testid="rescue-hud">
      <div className="text-rose-300">🚨 {t("quest.rescueTitle", { count })}</div>
      {target && (
        <button
          type="button"
          className="mt-1 cursor-pointer text-left text-rose-200 underline hover:text-rose-100"
          onClick={() => void controller.copyRescueCommand(target)}
          title={t("quest.rescueCommandTitle", { modelId: target.modelId })}
        >
          {t("quest.rescueButton", { title: target.title })}
        </button>
      )}
      {toast && <div className="mt-1 text-emerald-300" data-testid="toast">{toast}</div>}
    </div>
  );
}