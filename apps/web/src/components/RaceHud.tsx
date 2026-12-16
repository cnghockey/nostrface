/**
 * Flight-race HUD — technical plan v1.1 §3.5 (Idea 5) "飞行竞速：在树冠之间飞,
 * 撞到叶子会掉下来（纯娱乐）".
 *
 * Thin glassmorphic React overlay (same Tailwind rounded border + backdrop-blur
 * + font-mono pattern as QuestHud / SoundHudToggle). All physics live in the
 * headless controller (lib/flightRace.ts); this component only renders the
 * snapshot and forwards start/exit. No scene or shared-logic file is modified.
 *
 * Scene wiring (CatalogTree.tsx is NOT modified here — the integrator does):
 *
 *   // once per scene mount:
 *   const race = useMemo(() => createFlightRace({
 *     onImpact: (i) => spawnLeafBurst(i.point), // 撞冠掉落粒子反馈
 *   }), []);
 *   const raceInput = useRef<RaceInput>({ thrust: {x:0,y:0,z:0}, lift: 0 });
 *   // key handler: derive thrust from camera forward/right + WASD/Space/Shift.
 *
 *   // inside the scene's animate():
 *   const frame = race.update(dtMs, camera.position, raceInput.current);
 *   if (frame) { ...optionally feed frame.speed to HUD or camera look-at... }
 *
 *   // exit (HUD button): race.stop(); controls.enabled = true; — OrbitControls
 *   // resume normal flight; while race.active() is false, update() returns
 *   // null so the animate loop skips all race handling (零干扰).
 */

import { useEffect, useState } from "react";
import { t, useLocale } from "../lib/i18n";
import type { FlightRaceController, RaceCanopy, RaceSnapshot, Vec3 } from "../lib/flightRace";

const HUD_BG =
  "bg-[#05131b]/82 border-white/15 text-slate-100 rounded border backdrop-blur-md px-3 py-2 font-mono text-xs";
const LIGHT_HUD_BG =
  "bg-[#0d1f1a]/82 border-white/20 text-slate-100 rounded border backdrop-blur-md px-3 py-2 font-mono text-xs";

function hudClass(daylight: boolean, className?: string): string {
  return `${daylight ? LIGHT_HUD_BG : HUD_BG} ${className ?? ""}`.trim();
}

function fmtTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(1, "0")}:${String(s % 60).padStart(2, "0")}`;
}

const POLL_MS = 150;

/**
 * Flight-race HUD: idle shows the start button; while racing it polls the
 * controller snapshot and shows speed/altitude/time plus the 撞冠掉落 warning
 * and the persisted best time. 退出竞速 calls stop() so the scene can hand
 * control back to OrbitControls.
 */
export function RaceHud({
  controller,
  canopies,
  spawn,
  daylight = false,
  className,
}: {
  controller: FlightRaceController;
  /** Canopy list mapped from PlacedTree ({x: origin.x, y: height, z: origin.z, radius: canopyRadius}). */
  canopies: readonly RaceCanopy[];
  /** Optional spawn point override. */
  spawn?: Vec3;
  className?: string;
  daylight?: boolean;
}) {
  useLocale(); // re-render on locale switch
  const [snap, setSnap] = useState<RaceSnapshot>(() => controller.snapshot());
  const [stats, setStats] = useState(() => controller.stats());

  useEffect(() => {
    if (!controller.active()) return;
    const timer = window.setInterval(() => {
      setSnap(controller.snapshot());
      setStats(controller.stats());
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [controller, snap.phase]);

  if (snap.phase === "idle") {
    const best = stats.bestElapsedMs !== null ? t("race.best", { time: fmtTime(stats.bestElapsedMs), runs: stats.runs }) : "";
    return (
      <div className={hudClass(daylight, className)} data-testid="race-hud">
        <button
          type="button"
          className="cursor-pointer text-sky-300 hover:text-sky-100"
          title={t("race.startTitle")}
          onClick={() => {
            controller.start(canopies, spawn);
            setSnap(controller.snapshot());
          }}
        >
          🏁 {t("race.title")} {best}
        </button>
      </div>
    );
  }

  const falling = snap.phase === "falling";
  return (
    <div
      className={`${hudClass(daylight, className)} ${falling ? "ring-1 ring-rose-400/60" : ""}`}
      data-testid="race-hud"
    >
      <div className="mb-1 text-sky-300">
        🏁 {t("race.title")}
        {falling && <span className="ml-2 text-rose-300" data-testid="race-fall-warning">💥 {t("race.falling")}</span>}
        {snap.phase === "recovered" && (
          <span className="ml-2 text-emerald-300" data-testid="race-recovered">🛬 {t("race.recovered")}</span>
        )}
      </div>
      <div className="flex gap-3 text-slate-300">
        <span>{t("race.speed", { value: snap.speed.toFixed(1) })}</span>
        <span>{t("race.altitude", { value: snap.altitude.toFixed(1) })}</span>
        <span>{t("race.time", { value: fmtTime(snap.elapsedMs) })}</span>
        <span>{t("race.passed", { value: snap.passedCanopies })}</span>
        <span className={snap.canopyHits > 0 ? "text-rose-300" : ""}>{t("race.hits", { value: snap.canopyHits })}</span>
      </div>
      <button
        type="button"
        className="mt-1 cursor-pointer text-slate-400 underline hover:text-slate-200"
        onClick={() => {
          controller.stop();
          setSnap(controller.snapshot());
          setStats(controller.stats());
        }}
      >
        {t("race.exit")}
      </button>
    </div>
  );
}