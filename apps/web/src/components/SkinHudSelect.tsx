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

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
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
  menu = "down",
  tone = "glass",
  className = "absolute bottom-3 left-3 z-30",
}: {
  scene: SceneId;
  daylight: boolean;
  /** Open the list above the button when the control sits on the bottom edge. */
  menu?: "up" | "down";
  /** `panel` matches the themed galaxy toolbar. `glass` is the dark forest overlay. */
  tone?: "glass" | "panel";
  className?: string;
}) {
  useLocale(); // re-render on locale switch
  const current = useSyncExternalStore(
    subscribeSkinChanges,
    () => effectiveSkinId(scene, daylight),
    () => DEFAULT_SKIN[scene][daylight ? "light" : "dark"],
  );
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const hudBg = tone === "panel"
    ? "border-edge bg-panel/95 text-ink"
    : daylight
      ? "bg-[#0d1f1a]/82 border-white/20 text-slate-100"
      : "bg-[#05131b]/82 border-white/15 text-slate-100";
  const idleHover = tone === "panel"
    ? "hover:border-edge-strong hover:text-ink"
    : "hover:border-emerald-400 hover:text-emerald-300";

  return (
    <div className={className}>
      <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        title={t("skin.groupLabel")}
        onClick={() => setOpen((value) => !value)}
        className={`inline-flex items-center gap-1.5 rounded border backdrop-blur-md px-2.5 py-1.5 font-mono text-[11px] transition-colors cursor-pointer ${idleHover} ${hudBg}`}
      >
        <span className="max-w-[9rem] truncate">{t(`skin.${current}`)}</span>
        <span aria-hidden="true" className="text-[9px] opacity-70">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t("skin.groupLabel")}
          className={`absolute right-0 z-50 min-w-full whitespace-nowrap rounded border py-1 shadow-lg backdrop-blur-md ${
            menu === "up" ? "bottom-full mb-1" : "top-full mt-1"
          } ${hudBg}`}
        >
          {SKINS_BY_SCENE[scene].map((id) => {
            const active = id === current;
            return (
              <li key={id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  title={SKINS[id].label}
                  onClick={() => {
                    setSceneSkin(id);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center px-2.5 py-1.5 text-left font-mono text-[11px] cursor-pointer ${
                    active
                      ? tone === "panel"
                        ? "bg-primary/15 text-primary"
                        : "bg-emerald-400/25 text-emerald-300"
                      : tone === "panel"
                        ? "text-ink-dim hover:bg-panel-elevated hover:text-ink"
                        : "hover:bg-white/10 hover:text-emerald-300"
                  }`}
                >
                  {t(`skin.${id}`)}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      </div>
    </div>
  );
}