/**
 * Identity HUD — technical plan v1.1 §3.3 (Nostr 玩家身份) & §3.10 (个人贡献
 * 可视化) overlay.
 *
 * Glassmorphic overlay (same Tailwind pattern as SoundHudToggle / QuestHud:
 * rounded border + backdrop-blur + font-mono) rendered once inside each 3D
 * scene's existing HUD layer. Pure logic lives in ./identityHud.ts
 * (createIdentityHudController, offline-tested); this component is a thin
 * React wrapper over the live viewer state:
 *
 *  - 未登录 (§3.3 验收 1 / §3.10 验收 1): shows the login hint and renders
 *    the mine/total button disabled (no avatar interactions possible).
 *  - 登录 (§3.10 验收 3): shows "贡献 mine/total" from
 *    useContributionStats over the full model count; the button toggles the
 *    mine-only filtered view via the optional `onToggleMineView` callback
 *    (scenes wire the camera fly-to / opacity dim themselves).
 *
 * No scene logic changes; the firefly avatar visuals themselves are rendered
 * by ./identityFx.ts (createIdentityFx) inside each scene's animate loop.
 */

import { useState } from "react";
import { t, useLocale } from "../lib/i18n";
import {
  useContributionStats,
  useViewer,
  type ContributionStats,
} from "../lib/useViewer";
import { createIdentityHudController } from "../lib/identityHud";

export interface IdentityHudProps {
  className?: string;
 /** Light-theme background variant (CatalogTree daylight HUD). */
  daylight?: boolean;
 /** Total model count in the current scene (for mine/total). */
  totalModels: number;
 /** Called when the viewer toggles the "我的森林/我的星系" view. */
  onToggleMineView?: (active: boolean) => void;
 /**
 * Optional prebuilt controller (tests / scenes sharing one controller with
 * identityFx). Defaults to a fresh controller bound to localStorage.
 */
  controller?: ReturnType<typeof createIdentityHudController>;
 /** Optional stats override (scenes that already computed contribution stats). */
  stats?: ContributionStats;
 /** §3.3 领地标记 — infohash of the currently focused model, if any. */
  focusedHash?: string | null;
 /** Whether the focused model already carries a territory badge. */
  isTerritory?: (hash: string) => boolean;
 /** Toggle the territory badge for the focused model (scene persists it). */
  onToggleTerritory?: (hash: string) => void;
}

export function IdentityHud({
  className = "absolute top-3 left-3 z-30",
  daylight = false,
  totalModels,
  onToggleMineView,
  controller,
  stats,
  focusedHash,
  isTerritory,
  onToggleTerritory,
}: IdentityHudProps) {
  useLocale(); // re-render on locale switch
  const { loggedIn } = useViewer();
  const liveStats = useContributionStats(totalModels);
  const effective = stats ?? liveStats;

  const own = controller ?? createIdentityHudController();
  const [mineView, setMineView] = useState(false);
 // Bumped after each territory toggle so the active state re-reads
 // isTerritory against the freshly persisted badge set.
  const [, setTerritoryTick] = useState(0);

  const enabled = loggedIn;
  const hudBg = daylight
    ? "bg-[#0d1f1a]/82 border-white/20 text-slate-100"
    : "bg-[#05131b]/82 border-white/15 text-slate-100";

  if (!enabled) {
    return (
      <div
        className={`inline-flex items-center gap-1.5 rounded border backdrop-blur-md px-3 py-1.5 font-mono text-xs ${hudBg} ${className}`}
        role="status"
      >
        <span aria-hidden="true">🔒</span>
        {own.loginHint()}
      </div>
    );
  }

  const handleClick = () => {
    const next = !mineView;
    setMineView(next);
    onToggleMineView?.(next);
  };

  const terrActive = !!(enabled && focusedHash && isTerritory?.(focusedHash));

  return (
    <div className={`inline-flex flex-col items-start gap-1.5 ${className}`}>
      <button
        type="button"
        onClick={handleClick}
        aria-pressed={mineView}
        aria-label={t("identity.contributionsAria", { mine: effective.mine, total: effective.total })}
        title={t("identity.viewToggleTitle")}
        className={`inline-flex items-center gap-1.5 rounded border backdrop-blur-md px-3 py-1.5 font-mono text-xs hover:border-amber-400 hover:text-amber-300 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${hudBg}`}
      >
        <span aria-hidden="true">✨</span>
        {t("identity.contributions", { mine: effective.mine, total: effective.total })}
      </button>
      {enabled && focusedHash && (
        <button
          type="button"
          onClick={() => {
            onToggleTerritory?.(focusedHash);
            setTerritoryTick((x) => x + 1);
          }}
          aria-pressed={terrActive}
          aria-label={terrActive ? t("identity.releaseTerritory") : t("identity.claimTerritory")}
          title={terrActive ? t("identity.territoryTitleActive") : t("identity.territoryTitleIdle")}
          className={`inline-flex items-center gap-1.5 rounded border backdrop-blur-md px-3 py-1.5 font-mono text-xs hover:border-amber-400 hover:text-amber-300 transition-colors cursor-pointer ${hudBg}`}
        >
          <span aria-hidden="true">🚩</span>
          {terrActive ? t("identity.releaseTerritory") : t("identity.claimTerritory")}
        </button>
      )}
    </div>
  );
}