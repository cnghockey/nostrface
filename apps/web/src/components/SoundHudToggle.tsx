/**
 * Sound HUD toggle — technical plan v1.1 §3.7 (Idea 7, 声音设计).
 *
 * Glassmorphic overlay button ("🔊 开启声音") matching the existing HUD
 * pattern (rounded border + backdrop-blur + font-mono, see CatalogTree
 * hudBg). Clicking it is the user gesture that opts in to WebAudio:
 * `setAudioEnabled(true)` persists the preference under
 * `openweights:audio` (localStorage) and un-mutes the shared engine from
 * ./audio.ts. The engine itself stays muted by default and all scene
 * triggers are zero-overhead no-ops until this opt-in (acceptance §3.7 #3/#4).
 *
 * Reusable in both 3D scenes: Swarm3D.tsx and CatalogTree.tsx each render
 * this once inside their existing HUD overlay; no scene logic changes.
 */

import { useSyncExternalStore } from "react";
import { isAudioEnabled, setAudioEnabled } from "../lib/audio";
import { t, useLocale } from "../lib/i18n";

let cachedEnabled = isAudioEnabled();

function getSnapshot(): boolean {
  if (cachedEnabled !== isAudioEnabled()) cachedEnabled = isAudioEnabled();
  return cachedEnabled;
}

/* ------------------------------------------------------------------ */
/* Toggle store: same-tab subscribers must be notified when     */
/* this tab's own click changes the preference — `storage` events only */
/* fire in OTHER tabs, so the pre-fix subscribe() never re-rendered    */
/* the button after the user's opt-in gesture.                          */
/* ------------------------------------------------------------------ */

export type SoundToggleListener = () => void;

const listeners = new Set<SoundToggleListener>();

function notifyListeners(): void {
  for (const listener of [...listeners]) listener();
}

/**
 * Subscribe to sound-preference changes from BOTH sources: cross-tab
 * `storage` events and same-tab clicks via {@link clickSoundToggle}.
 */
export function subscribeSoundToggle(listener: SoundToggleListener): () => void {
  listeners.add(listener);
  const handler = (e: StorageEvent) => {
    if (e.key === "openweights:audio") {
      cachedEnabled = isAudioEnabled();
      listener();
    }
  };
  globalThis.addEventListener?.("storage", handler);
  return () => {
    listeners.delete(listener);
    globalThis.removeEventListener?.("storage", handler);
  };
}

/**
 * The button's click path: flip the persisted preference, refresh the cached
 * snapshot and synchronously notify every mounted toggle so the label
 * switches 🔇开启声音 ↔ 🔊关闭声音 immediately.
 */
export function clickSoundToggle(): boolean {
  cachedEnabled = setAudioEnabled(!isAudioEnabled());
  notifyListeners();
  return cachedEnabled;
}

/**
 * HUD sound on/off button. Pass `className` to position it within the
 * scene's HUD overlay; `daylight` selects the light-theme background like
 * the CatalogTree HUD.
 */
export function SoundHudToggle({
  className = "absolute bottom-3 right-3 z-30",
  daylight = false,
  compact = false,
  onToggle,
}: {
  className?: string;
  daylight?: boolean;
  /** Icon only. The accessible name stays on the button. */
  compact?: boolean;
  /** Optional hook for scenes that also start/stop their soundtrack loop. */
  onToggle?: (enabled: boolean) => void;
}) {
  // getSnapshot doubles as the server/hydration snapshot so a fresh page
  // load ("reload") renders the label from the persisted openweights:audio
  // preference instead of always showing the muted state.
  useLocale(); // re-render on locale switch
  const enabled = useSyncExternalStore(
    subscribeSoundToggle,
    getSnapshot,
    getSnapshot
  );

  const handleClick = () => {
    const next = clickSoundToggle();
    onToggle?.(next);
  };

  const hudBg = daylight
    ? "bg-[#0d1f1a]/82 border-white/20 text-slate-100"
    : "bg-[#05131b]/82 border-white/15 text-slate-100";

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-pressed={enabled}
      aria-label={enabled ? t("sound.off") : t("sound.on")}
      title={enabled ? t("sound.offTitle") : t("sound.onTitle")}
      className={`inline-flex items-center justify-center gap-1.5 rounded font-mono text-xs hover:text-emerald-300 transition-colors cursor-pointer ${
        compact ? "px-1.5 py-1" : `border backdrop-blur-md px-3 py-1.5 hover:border-emerald-400 ${hudBg}`
      } ${className}`}
    >
      <span aria-hidden="true">{enabled ? "🔊" : "🔇"}</span>
      {!compact && (enabled ? t("sound.off") : t("sound.on"))}
    </button>
  );
}