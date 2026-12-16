/**
 * Skin picker HUD — technical plan v1.1 §3.6 (狂野视觉主题) / §3.12
 * (主题皮肤包): a skin switcher shared by both 3D scenes, persisted under
 * the same `openweights:sceneSkin` localStorage key (openweights:* prefix).
 *
 * Glassmorphic overlay matching the existing HUD pattern (rounded border +
 * backdrop-blur + font-mono, see SoundHudToggle / CatalogTree hudBg). Each
 * scene renders this once with its own `scene` prop; the buttons switch
 * skins via setSceneSkin() (no scene rebuild — the scene build effect
 * hot-swaps textures/materials per skins.ts docking notes).
 */

import { useSyncExternalStore } from "react";
import { t, useLocale } from "../lib/i18n";
import {
  DEFAULT_SKIN,
  SKINS,
  SKINS_BY_SCENE,
  effectiveSkinId,
  setSceneSkin,
  subscribeSkinChanges,
  type SceneId,
} from "../lib/skins";

/**
 * HUD skin switcher. `daylight` selects the light-scheme default like the
 * CatalogTree HUD; pass it the scene's current daylight state.
 */
export function SkinHudSelect({
  scene,
  daylight,
  className = "absolute bottom-3 left-3 z-30",
}: {
  scene: SceneId;
  daylight: boolean;
  className?: string;
}) {
  useLocale(); // re-render on locale switch
  const current = useSyncExternalStore(
    subscribeSkinChanges,
    () => effectiveSkinId(scene, daylight),
    () => DEFAULT_SKIN[scene][daylight ? "light" : "dark"],
  );

  const hudBg = daylight
    ? "bg-[#0d1f1a]/82 border-white/20 text-slate-100"
    : "bg-[#05131b]/82 border-white/15 text-slate-100";

  return (
    <div
      role="group"
      aria-label={t("skin.groupLabel")}
      className={`inline-flex rounded border backdrop-blur-md p-0.5 font-mono text-[11px] gap-0.5 ${hudBg} ${className}`}
    >
      {SKINS_BY_SCENE[scene].map((id) => {
        const def = SKINS[id];
        const active = id === current;
        return (
          <button
            key={id}
            type="button"
            onClick={() => setSceneSkin(id)}
            aria-pressed={active}
            title={def.label}
            className={`rounded px-2 py-1 transition-colors cursor-pointer ${
              active
                ? "bg-emerald-400/25 text-emerald-300"
                : "hover:text-emerald-300"
            }`}
          >
            {t(`skin.${id}`)}
          </button>
        );
      })}
    </div>
  );
}