/**
 * Timeline HUD — technical plan v1.1 §3.11 (Idea 11, 时间旅行 / 历史回看).
 *
 * Glassmorphic bottom slider matching the existing HUD pattern (rounded
 * border + backdrop-blur + font-mono, see SkinHudSelect / SoundHudToggle).
 * All replay logic lives in the headless controller in lib/history.ts
 * (`createTimelineHudController`); this component is a thin view: dragging
 * the slider calls `scrub(fraction)` and the scene's animate() loop applies
 * the returned frame via `applySnapshotToNodes` — the scene is NEVER
 * rebuilt, matching §3.11 acceptance 2 (≤ 200 ms visual update).
 *
 * Docking: each scene mounts this once with the snapshot list loaded from
 * IndexedDB (`openweights:snapshots`) and an `onFrame` callback that feeds
 * `applySnapshotToNodes` before rendering.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { t, useLocale } from "../lib/i18n";
import {
  createTimelineHudController,
  findSnapshotAt,
  type HistorySnapshot,
  type ReplayFrame,
} from "../lib/history";

export function TimelineHud({
  snapshots,
  onFrame,
  onLive,
  daylight = false,
  className = "absolute bottom-14 left-1/2 -translate-x-1/2 z-30",
}: {
  /** Snapshots loaded from the snapshot store (lib/history.ts). */
  snapshots: readonly HistorySnapshot[];
  /** Fired on every scrub/live tick — the scene applies this frame in animate(). */
  onFrame?: (frame: ReplayFrame) => void;
  onLive?: () => void;
  daylight?: boolean;
  className?: string;
}) {
  const controller = useMemo(
    () => createTimelineHudController({ snapshots, onFrame }),
    [snapshots, onFrame],
  );
  const [fraction, setFraction] = useState(1);
  const [, forceTick] = useState(0);

  // "Live" follow mode: when pinned to the right edge, re-evaluate against
  // the wall clock on an interval so new snapshots stream in.
  useEffect(() => {
    if (!controller.enabled || fraction < 1) return;
    const id = setInterval(() => {
      if (onLive) onLive();
      else controller.live();
      forceTick((n) => n + 1);
    }, 30_000);
    return () => clearInterval(id);
  }, [controller, fraction, onLive]);

  const handleScrub = useCallback(
    (value: number) => {
      setFraction(value);
      if (value === 1 && onLive) onLive();
      else controller.scrub(value);
    },
    [controller, onLive],
  );

  const frame = useMemo(() => {
    const { start, end } = controller.range();
    if (start === end) return null;
    return findSnapshotAt(snapshots, start + fraction * (end - start));
  }, [controller, fraction, snapshots]);

  useLocale(); // re-render on locale switch
  if (!controller.enabled) return null;

  const hudBg = daylight
    ? "bg-[#0d1f1a]/82 border-white/20 text-slate-100"
    : "bg-[#05131b]/82 border-white/15 text-slate-100";

  return (
    <div
      role="group"
      title={t("timeline.scrubAria")}
      aria-label={t("timeline.groupLabel")}
      className={`flex max-w-[95%] items-center gap-2 rounded border px-2 py-1 backdrop-blur-md font-mono text-[11px] ${hudBg} ${className}`}
    >
      <span className="opacity-70">{t("timeline.label")}</span>
      <input
        type="range"
        min={0}
        max={1000}
        value={Math.round(fraction * 1000)}
        onChange={(e) => handleScrub(Number(e.target.value) / 1000)}
        className="h-1 min-w-16 w-40 accent-emerald-400"
        aria-label={t("timeline.scrubAria")}
      />
      <span className="w-24 text-right tabular-nums">
        {fraction === 1 ? t("timeline.live") : frame ? new Date(frame.snapshot.t).toLocaleString() : "—"}
      </span>
    </div>
  );
}