/**
 * Homepage portal for the procedural model forest (`/discover/3d`).
 * Canvas2D only, so the landing page does not load Three.js.
 */
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Trees } from "lucide-react";
import { tCount, useT } from "../lib/i18n";

interface GroveTree {
  x: number;
  z: number;
  h: number;
  phase: number;
  speed: number;
  color: string;
  glow: string;
}

interface Mote {
  x: number;
  z: number;
  y: number;
  phase: number;
  color: string;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

export default function ForestPreviewCard({ planted }: { planted: number }) {
  const t = useT();
  const hostRef = useRef<HTMLAnchorElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ tx: 0, ty: 0, x: 0, y: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const rand = seededRand(1703);
    const palette = [
      { color: "#39ff88", glow: "rgba(57, 255, 136, 0.55)" },
      { color: "#4dd8ff", glow: "rgba(77, 216, 255, 0.5)" },
      { color: "#c4b5fd", glow: "rgba(196, 181, 253, 0.5)" },
    ];
    const trees: GroveTree[] = [];
    for (let i = 0; i < 86; i++) {
      const tone = palette[rand() < 0.62 ? 0 : rand() < 0.75 ? 1 : 2];
      const along = rand();
      trees.push({
        x: -20 + along * 40 + (rand() - 0.35) * 150,
        z: -130 + along * 250 + (rand() - 0.5) * 36,
        h: 28 + rand() * 36,
        phase: rand() * Math.PI * 2,
        speed: 0.45 + rand() * 0.55,
        color: tone.color,
        glow: tone.glow,
      });
    }
    const motes: Mote[] = [];
    for (let i = 0; i < 28; i++) {
      motes.push({
        x: -10 + rand() * 180,
        z: -40 + rand() * 180,
        y: -(8 + rand() * 48),
        phase: rand() * Math.PI * 2,
        color: palette[i % 3].color,
      });
    }

    let w = 0;
    let h = 0;
    const resize = () => {
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(280, Math.floor(rect.width));
      h = Math.max(180, Math.floor(rect.height));
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    let visible = true;
    let raf = 0;
    let lastTs = performance.now();
    let elapsed = 0;

    const draw = (ts: number) => {
      raf = 0;
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      if (!reduced) elapsed += dt;

      const ptr = pointerRef.current;
      ptr.x += (ptr.tx - ptr.x) * 0.08;
      ptr.y += (ptr.ty - ptr.y) * 0.08;

      ctx.clearRect(0, 0, w, h);
      const cx = w * 0.7;
      const cy = h * 0.56;
      const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, Math.max(w * 0.5, 240));
      glow.addColorStop(0, "rgba(57, 255, 136, 0.16)");
      glow.addColorStop(0.42, "rgba(20, 60, 48, 0.08)");
      glow.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      const tilt = 0.52 + ptr.y * 0.1;
      const yaw = elapsed * 0.05 + ptr.x * 0.22;
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);
      const fov = 440;
      const scale = Math.min(1.15, Math.max(0.8, w / 680));

      const project = (x3: number, y3: number, z3: number) => {
        const x = x3 * scale;
        const y = y3 * scale;
        const z = z3 * scale;
        const ry = y * cosT - z * sinT;
        const rz = y * sinT + z * cosT;
        const persp = fov / (fov + rz + 160);
        return { sx: cx + x * persp, sy: cy + ry * persp, p: persp, depth: rz };
      };

      ctx.save();
      ctx.setLineDash([2, 7]);
      ctx.lineWidth = 1;
      for (const ring of [70, 130, 190]) {
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const a = (i / 48) * Math.PI * 2;
          const pt = project(Math.cos(a) * ring * 0.85, 0, Math.sin(a) * ring * 0.55);
          if (i === 0) ctx.moveTo(pt.sx, pt.sy);
          else ctx.lineTo(pt.sx, pt.sy);
        }
        ctx.strokeStyle = "rgba(57, 255, 136, 0.13)";
        ctx.stroke();
      }
      ctx.restore();

      const placed = trees
        .map((tree) => {
          const sway = reduced ? 0 : Math.sin(elapsed * tree.speed + tree.phase) * 3.2;
          const base = project(tree.x, 0, tree.z);
          const top = project(tree.x + sway, -tree.h, tree.z);
          return { tree, base, top };
        })
        .sort((a, b) => b.base.depth - a.base.depth);

      for (const item of placed) {
        const { tree, base, top } = item;
        if (base.p < 0.2 || base.p > 1.35) continue;
        ctx.strokeStyle = "rgba(186, 154, 112, 0.55)";
        ctx.lineWidth = Math.max(0.4, 0.9 * base.p);
        ctx.beginPath();
        ctx.moveTo(base.sx, base.sy);
        ctx.lineTo(top.sx, top.sy);
        ctx.stroke();

        const crown = Math.max(1.1, 7 * top.p);
        const halo = ctx.createRadialGradient(top.sx, top.sy, 0, top.sx, top.sy, crown * 3.2);
        halo.addColorStop(0, tree.glow);
        halo.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(top.sx, top.sy, crown * 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = tree.color;
        for (let k = 0; k < 4; k++) {
          const ang = tree.phase + k * 1.6 + elapsed * 0.2;
          ctx.beginPath();
          ctx.arc(
            top.sx + Math.cos(ang) * crown * 0.7,
            top.sy + Math.sin(ang) * crown * 0.35,
            Math.max(0.7, crown * 0.28),
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#f4fff8";
        ctx.beginPath();
        ctx.arc(top.sx, top.sy, Math.max(0.6, 1.1 * top.p), 0, Math.PI * 2);
        ctx.fill();
      }

      for (const mote of motes) {
        const rise = reduced ? 0 : (elapsed * 6 + mote.phase * 4) % 28;
        const pt = project(mote.x, mote.y - rise, mote.z);
        ctx.fillStyle = mote.color;
        ctx.globalAlpha = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(elapsed * 2 + mote.phase));
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, Math.max(0.6, 1.3 * pt.p), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      if (!reduced && visible) raf = requestAnimationFrame(draw);
    };

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        if (!reduced && visible && raf === 0) {
          lastTs = performance.now();
          raf = requestAnimationFrame(draw);
        }
      },
      { threshold: 0.05 },
    );
    io.observe(host);
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  return (
    <Link
      ref={hostRef}
      to="/discover/3d"
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        pointerRef.current.tx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        pointerRef.current.ty = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      }}
      onMouseLeave={() => {
        pointerRef.current.tx = 0;
        pointerRef.current.ty = 0;
      }}
      className="group relative block h-full min-h-[320px] overflow-hidden rounded border border-emerald-400/35 bg-[#060a09] shadow-sm transition-all duration-300 hover:border-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
      aria-label={t("home.forest.aria")}
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full pointer-events-none" aria-hidden="true" />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "linear-gradient(95deg, rgba(6,10,9,0.92) 0%, rgba(6,10,9,0.72) 42%, rgba(6,10,9,0.08) 100%)",
        }}
        aria-hidden="true"
      />
      <span className="pointer-events-none absolute top-2.5 right-2.5 h-3 w-3 border-t border-r border-emerald-300/50 group-hover:border-emerald-200" aria-hidden="true" />
      <span className="pointer-events-none absolute bottom-2.5 right-2.5 h-3 w-3 border-b border-r border-emerald-300/50 group-hover:border-emerald-200" aria-hidden="true" />

      <div className="relative z-10 flex h-full min-h-[320px] flex-col justify-between gap-5 p-5 sm:p-6">
        <div className="max-w-xl space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-300/35 bg-[#0a1410]/90 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-widest text-emerald-300">
            <Trees className="h-3 w-3" aria-hidden="true" />
            {t("home.forest.badge")}
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-xl font-bold tracking-tight text-[#e6ede8] sm:text-2xl">
              {t("home.forest.title")}
            </h2>
            <p className="text-xs leading-relaxed text-[#9db1a4] sm:text-sm">{t("home.forest.body")}</p>
          </div>
          <div className="font-mono text-[11px] tabular-nums text-emerald-200">
            {planted > 0
              ? tCount("home.forest.planted", planted, { n: planted.toLocaleString() })
              : t("home.forest.planted.other", { n: "—" })}
          </div>
        </div>
        <div className="flex flex-col items-start gap-3">
          <span className="inline-flex items-center gap-2 rounded bg-emerald-300 px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-wider text-[#062116] transition-all group-hover:bg-emerald-200">
            {t("home.forest.launch")}
            <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" />
          </span>
          <div className="flex items-center gap-2.5 font-mono text-[10px] text-[#9db1a4]">
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#34d399]" />
              {t("home.forest.base")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#22d3ee]" />
              {t("home.forest.derivative")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#c4b5fd]" />
              {t("home.forest.quant")}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
