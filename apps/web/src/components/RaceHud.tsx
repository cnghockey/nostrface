import { useEffect, useReducer, useRef } from "react";
import { t, useLocale } from "../lib/i18n";
import type { RaceCanopy } from "../lib/flightRace";
import type { ForestRace } from "../lib/forestRace";

function clock(ms: number) {
  return (ms / 1000).toFixed(2) + "s";
}

function RaceCameraInput({ race }: { race: ForestRace }) {
  const drag = useRef<{ id: number; x: number; y: number; free: boolean } | null>(null);
  useEffect(() => {
    const cancel = () => {
      drag.current = null;
      race.releaseCamera();
    };
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      cancel();
    };
  }, [race]);
  return <div className="absolute inset-0 z-20 touch-none cursor-grab active:cursor-grabbing"
    data-testid="race-camera"
    onContextMenu={event => event.preventDefault()}
    onPointerDown={event => {
      if (drag.current || (event.button !== 0 && event.button !== 2)) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, free: event.button === 2 };
    }}
    onPointerMove={event => {
      const last = drag.current;
      if (!last || event.pointerId !== last.id) return;
      race.dragCamera(event.clientX - last.x, event.clientY - last.y, last.free);
      last.x = event.clientX;
      last.y = event.clientY;
    }}
    onLostPointerCapture={event => {
      if (event.pointerId !== drag.current?.id) return;
      drag.current = null;
      race.releaseCamera();
    }}
  />;
}

export function RaceHud({ controller: race, canopies, onActive }: {
  controller: ForestRace;
  canopies: readonly RaceCanopy[];
  onActive: (active: boolean) => void;
}) {
  const zh = useLocale() === "zh";
  const [, refresh] = useReducer(n => n+1, 0);
  const active = race.active();
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(refresh, 75);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { race.stop(); onActive(false); }
    };
    window.addEventListener("keydown", escape);
    return () => { clearInterval(timer); window.removeEventListener("keydown", escape); };
  }, [race, active, onActive]);
  const start = () => { race.start(canopies); onActive(true); refresh(); };
  const panel = "absolute z-30 rounded-lg border border-white/20 bg-slate-950/90 px-4 py-2 font-mono text-xs text-white shadow-lg";
  if (!active) return <button className={panel + " right-3 top-20 cursor-pointer"} onClick={start}
    data-testid="race-hud" title={zh ? "依次穿过八个光环" : "Fly through eight rings in order"}>🏁 {t("race.title")}</button>;
  const gate = race.points[race.next];
  const dy = gate ? gate.y - race.position.y : 0;
  const angle = gate ? Math.atan2(gate.x-race.position.x, race.position.z-gate.z) - race.cameraYaw : 0;
  const bearing = Math.atan2(Math.sin(angle), Math.cos(angle));
  const cue = race.countdown ? Math.ceil(race.countdown/1000) : race.falling ? (zh ? "撞树 +2s" : "Hit +2s")
    : race.missed ? (zh ? "错过光环 · 重试" : "Missed · retry") : race.elapsed < 700 ? "GO!"
    : race.boost > 0 ? (zh ? "加速" : "BOOST") : "";
  return <div data-testid="race-hud">
    {!race.finished && <RaceCameraInput race={race} />}
    <div className={panel+" top-3 left-1/2 -translate-x-1/2 text-center tabular-nums"}>
      {zh ? "光环" : "Gates"} {race.next-1}/{race.points.length-1} · {clock(race.time)} · {race.speed.toFixed(0)} m/s · {t("race.hits",{value:race.hits})}
      {gate && <div className="mt-1 text-emerald-300">
        {Math.abs(bearing)<0.1 ? "↑" : bearing>0 ? "→" : "←"} {Math.round(Math.hypot(gate.x-race.position.x,gate.z-race.position.z))} m
        {Math.abs(dy)>1 && (dy>0 ? " · Space ↑" : " · Shift ↓")}
      </div>}
    </div>
    <button className={panel+" right-3 bottom-3 cursor-pointer"} onClick={() => { race.stop(); onActive(false); }}>{t("race.exit")} · Esc</button>
    {race.finished ? <div className={panel+" top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-center"}>
      <h2 className="text-xl text-amber-300">🏁 {clock(race.time)}</h2>
      {race.record && <p>{zh ? "个人最佳" : "Personal best"}</p>}
      <h3 className="my-2 text-sky-300">{zh ? "本机排行榜" : "Local leaderboard"}</h3>
      {race.scores.map((ms,i) => <div key={i}>{i+1}. {clock(ms)}</div>)}
      <button className="mt-3 cursor-pointer rounded bg-emerald-700 px-4 py-2" onClick={start}>{zh ? "再来一次" : "Race again"}</button>
    </div> : <>
      {cue && <div className={panel+" top-1/4 left-1/2 -translate-x-1/2 text-2xl text-amber-300"}>{cue}</div>}
      <div className={panel+" bottom-14 left-1/2 -translate-x-1/2 text-center sm:bottom-3"}>
        {zh ? "拖动转向 · 右拖环视 · ↑↓ 前后 · ←→ 转向 · A/D 平移 · Space/Shift 高度" : "Drag to steer · Right-drag to look · ↑↓ Drive · ←→ Turn · A/D Strafe · Space/Shift Height"}
      </div>
    </>}
  </div>;
}
