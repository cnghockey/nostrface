/**
 * Animated interactive portal card on Home (`/`) leading to the WebGL 3D Swarm Galaxy (`/swarm/3d`).
 *
 * Uses a lightweight HiDPI Canvas2D 3D-perspective orbital engine (zero Three.js bundle cost
 * on the landing page), automatically pauses off-screen via IntersectionObserver, and honors
 * `prefers-reduced-motion`.
 */
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Orbit, Sparkles } from "lucide-react";
import { humanSize } from "../lib/format";
import { tCount, useT } from "../lib/i18n";

interface Swarm3DPreviewCardProps {
  total: number;
  bytes: number;
  seeders: number;
  leechers: number;
  p2pLive: number;
}

interface GalaxyNode {
  arm: number;
  radius: number;
  angle: number;
  speed: number;
  yOffset: number;
  size: number;
  color: string;
  glow: string;
  isHub: boolean;
}

interface Packet {
  nodeIdx: number;
  t: number;
  speed: number;
  outbound: boolean;
  color: string;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

export default function Swarm3DPreviewCard({
  total,
  bytes,
  seeders,
  leechers,
  p2pLive,
}: Swarm3DPreviewCardProps) {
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

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const rand = seededRand(2003);
    const palette = [
      { color: "#39ff88", glow: "rgba(57, 255, 136, 0.55)", weight: 0.22 }, // Immortal
      { color: "#ffb000", glow: "rgba(255, 176, 0, 0.5)", weight: 0.16 }, // Vulnerable
      { color: "#ff5566", glow: "rgba(255, 85, 102, 0.45)", weight: 0.14 }, // Endangered
      { color: "#4dd8ff", glow: "rgba(77, 216, 255, 0.45)", weight: 0.48 }, // WebSeed
    ];

    const pickColor = () => {
      const r = rand();
      let acc = 0;
      for (const p of palette) {
        acc += p.weight;
        if (r <= acc) return p;
      }
      return palette[3];
    };

    const nodes: GalaxyNode[] = [];
    for (let i = 0; i < 92; i++) {
      const isHub = i < 10;
      const arm = i % 4;
      const baseR = isHub ? 38 + rand() * 58 : 65 + rand() * 145;
      const angle = (arm * Math.PI) / 2 + baseR * 0.014 + (rand() - 0.5) * 0.75;
      const p = isHub ? palette[i < 5 ? 0 : 1] : pickColor();
      nodes.push({
        arm,
        radius: baseR,
        angle,
        speed: (0.14 + (1 - baseR / 220) * 0.24) * (isHub ? 1.15 : 0.85),
        yOffset: (rand() - 0.5) * (isHub ? 18 : 42),
        size: isHub ? 2.8 + rand() * 2.1 : 1.1 + rand() * 1.6,
        color: p.color,
        glow: p.glow,
        isHub,
      });
    }

    const packets: Packet[] = [];
    for (let i = 0; i < 20; i++) {
      const nodeIdx = Math.floor(rand() * 34);
      packets.push({
        nodeIdx,
        t: rand(),
        speed: 0.28 + rand() * 0.35,
        outbound: rand() > 0.45,
        color: nodes[nodeIdx].color,
      });
    }

    let w = 0;
    let h = 0;
    const resize = () => {
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(320, Math.floor(rect.width));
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
      if (!reducedMotion) elapsed += dt;

      // Smooth pointer parallax
      const ptr = pointerRef.current;
      ptr.x += (ptr.tx - ptr.x) * 0.08;
      ptr.y += (ptr.ty - ptr.y) * 0.08;

      ctx.clearRect(0, 0, w, h);

      // Deep space radial backdrop anchored toward right-center galaxy core
      const cx = w >= 720 ? w * 0.72 : w * 0.66;
      const cy = h * 0.52;
      const bgGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, Math.max(w * 0.45, 260));
      bgGrad.addColorStop(0, "rgba(57, 255, 136, 0.16)");
      bgGrad.addColorStop(0.35, "rgba(77, 216, 255, 0.07)");
      bgGrad.addColorStop(0.75, "rgba(5, 10, 9, 0.0)");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      const tiltX = 0.46 + ptr.y * 0.16;
      const yaw = elapsed * 0.22 + ptr.x * 0.35;
      const cosT = Math.cos(tiltX);
      const sinT = Math.sin(tiltX);
      const fov = 440;
      const scale = Math.min(1.15, Math.max(0.72, w / 920));

      const project = (x3: number, y3: number, z3: number) => {
        const x = x3 * scale;
        const y = y3 * scale;
        const z = z3 * scale;
        const ry = y * cosT - z * sinT;
        const rz = y * sinT + z * cosT;
        const p = fov / (fov + rz + 170);
        return { sx: cx + x * p, sy: cy + ry * p, depth: rz, p };
      };

      // Dual subtle orbital guide rings
      for (const ring of [
        { r: 84, color: "rgba(57, 255, 136, 0.22)", dash: [3, 5] },
        { r: 152, color: "rgba(77, 216, 255, 0.16)", dash: [2, 6] },
      ]) {
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash(ring.dash);
        for (let i = 0; i <= 64; i++) {
          const a = (i / 64) * Math.PI * 2 + yaw * 0.3;
          const pt = project(Math.cos(a) * ring.r, 0, Math.sin(a) * ring.r);
          if (i === 0) ctx.moveTo(pt.sx, pt.sy);
          else ctx.lineTo(pt.sx, pt.sy);
        }
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }

      // Compute projected node positions
      const projected = nodes.map((n, idx) => {
        const a = n.angle + elapsed * n.speed + yaw;
        const x3 = Math.cos(a) * n.radius;
        const z3 = Math.sin(a) * n.radius;
        const y3 = n.yOffset * Math.cos(a * 0.7);
        const pt = project(x3, y3, z3);
        return { n, idx, x3, y3, z3, ...pt };
      });

      const core = project(0, 0, 0);

      // Subtle constellation filaments from core to inner hub nodes
      ctx.lineWidth = 0.8;
      for (let i = 0; i < 18; i++) {
        const item = projected[i];
        const alpha = Math.max(0.05, Math.min(0.24, 0.22 * item.p));
        ctx.strokeStyle = item.n.isHub
          ? `rgba(57, 255, 136, ${alpha.toFixed(2)})`
          : `rgba(77, 216, 255, ${(alpha * 0.75).toFixed(2)})`;
        ctx.beginPath();
        ctx.moveTo(core.sx, core.sy);
        ctx.lineTo(item.sx, item.sy);
        ctx.stroke();
      }

      // Photonic peer packets streaming along trajectories
      for (const pk of packets) {
        if (!reducedMotion) {
          pk.t += dt * pk.speed;
          if (pk.t >= 1) {
            pk.t -= 1;
            pk.outbound = !pk.outbound;
          }
        }
        const target = projected[pk.nodeIdx];
        const u = pk.outbound ? pk.t : 1 - pk.t;
        const px = core.sx + (target.sx - core.sx) * u;
        const py = core.sy + (target.sy - core.sy) * u;
        const tailU = Math.max(0, Math.min(1, u + (pk.outbound ? -0.14 : 0.14)));
        const tx = core.sx + (target.sx - core.sx) * tailU;
        const ty = core.sy + (target.sy - core.sy) * tailU;

        const g = ctx.createLinearGradient(tx, ty, px, py);
        g.addColorStop(0, "rgba(57, 255, 136, 0)");
        g.addColorStop(1, pk.color);
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(px, py);
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(px, py, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Depth-sorted nodes (back to front) + glowing relay core at depth 0
      const sorted = [...projected].sort((a, b) => b.depth - a.depth);
      let coreDrawn = false;

      const drawCore = () => {
        const pulse = 1 + Math.sin(elapsed * 2.8) * 0.14;
        const rOuter = 22 * core.p * pulse;
        const coreGrad = ctx.createRadialGradient(core.sx, core.sy, 1, core.sx, core.sy, rOuter);
        coreGrad.addColorStop(0, "rgba(255, 255, 255, 0.95)");
        coreGrad.addColorStop(0.28, "rgba(57, 255, 136, 0.8)");
        coreGrad.addColorStop(0.65, "rgba(57, 255, 136, 0.18)");
        coreGrad.addColorStop(1, "rgba(57, 255, 136, 0)");
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(core.sx, core.sy, rOuter, 0, Math.PI * 2);
        ctx.fill();
      };

      for (const item of sorted) {
        if (!coreDrawn && item.depth < 0) {
          drawCore();
          coreDrawn = true;
        }
        const r = Math.max(0.9, item.n.size * item.p);
        const alpha = Math.max(0.25, Math.min(1, 0.45 + item.p * 0.55));

        if (item.n.isHub || r > 1.8) {
          const halo = ctx.createRadialGradient(item.sx, item.sy, 0, item.sx, item.sy, r * 3.8);
          halo.addColorStop(0, item.n.glow);
          halo.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(item.sx, item.sy, r * 3.8, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.globalAlpha = alpha;
        ctx.fillStyle = item.n.color;
        ctx.beginPath();
        ctx.arc(item.sx, item.sy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (!coreDrawn) drawCore();

      if (!reducedMotion && visible) {
        raf = requestAnimationFrame(draw);
      }
    };

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        if (!reducedMotion && visible && raf === 0) {
          lastTs = performance.now();
          raf = requestAnimationFrame(draw);
        }
      },
      { threshold: 0.05 },
    );
    io.observe(host);

    if (reducedMotion) {
      draw(performance.now());
    } else {
      raf = requestAnimationFrame(draw);
    }

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  return (
    <Link
      ref={hostRef}
      to="/swarm/3d"
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        pointerRef.current.tx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        pointerRef.current.ty = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      }}
      onMouseLeave={() => {
        pointerRef.current.tx = 0;
        pointerRef.current.ty = 0;
      }}
      className="group relative block h-full min-h-[320px] overflow-hidden rounded border border-primary/35 hover:border-primary bg-[#060a09] shadow-sm transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      aria-label={t("home.galaxy.aria")}
    >
      {/* Live animated 3D perspective canvas */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full pointer-events-none"
        aria-hidden="true"
      />

      {/* Reading scrim on left so copy stays razor-sharp over the animated galaxy */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "linear-gradient(95deg, rgba(6,10,9,0.92) 0%, rgba(6,10,9,0.72) 44%, rgba(6,10,9,0.08) 100%)",
        }}
        aria-hidden="true"
      />

      {/* Corner terminal brackets */}
      <span
        className="pointer-events-none absolute top-2.5 right-2.5 h-3 w-3 border-t border-r border-primary/45 group-hover:border-primary transition-colors"
        aria-hidden="true"
      />
      <span
        className="pointer-events-none absolute bottom-2.5 right-2.5 h-3 w-3 border-b border-r border-primary/45 group-hover:border-primary transition-colors"
        aria-hidden="true"
      />

      <div className="relative z-10 flex h-full min-h-[320px] flex-col justify-between gap-5 p-5 sm:p-6">
        <div className="space-y-3 max-w-xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/35 bg-[#0a1410]/90 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#39ff88]">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#39ff88] opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-[#39ff88]" />
            </span>
            {t("home.galaxy.badge")}
          </div>

          <div className="space-y-1.5">
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#e6ede8] flex items-center gap-2.5">
              <Orbit className="w-5 h-5 text-[#39ff88] shrink-0" aria-hidden="true" />
              <span>{t("home.galaxy.title")}</span>
            </h2>
            <p className="text-xs sm:text-sm text-[#9db1a4] leading-relaxed">
              {t("home.galaxy.bodyBefore")}{" "}
              <code className="text-[#39ff88] font-mono text-[11px]">nf pull</code>
              {" / "}
              <code className="text-[#39ff88] font-mono text-[11px]">nf run</code>{" "}
              {t("home.galaxy.bodyAfter")}
            </p>
          </div>

          <div className="flex items-center gap-3 flex-wrap font-mono text-[11px] text-[#9db1a4] tabular-nums">
            <span className="text-[#e6ede8] font-semibold">
              {total > 0
                ? tCount("home.galaxy.nodes", total, { n: total.toLocaleString() })
                : t("home.galaxy.nodesEmpty")}
            </span>
            <span className="opacity-40">·</span>
            <span>{bytes > 0 ? humanSize(bytes) : "—"}</span>
            <span className="opacity-40">·</span>
            <span className="text-[#39ff88]">
              {tCount("home.galaxy.seeders", seeders, { n: seeders.toLocaleString() })}
            </span>
            <span className="opacity-40">·</span>
            <span className="text-[#ffb000]">
              {tCount("home.galaxy.leechers", leechers, { n: leechers.toLocaleString() })}
            </span>
            {p2pLive > 0 && (
              <>
                <span className="opacity-40 hidden sm:inline">·</span>
                <span className="text-[#4dd8ff] hidden sm:inline">{tCount("home.galaxy.p2p", p2pLive)}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-col items-start gap-3">
          <span className="inline-flex items-center gap-2 rounded bg-[#39ff88] px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-wider text-[#04190c] shadow-[0_0_24px_rgba(57,255,136,0.28)] group-hover:bg-[#63ffa0] group-hover:shadow-[0_0_32px_rgba(57,255,136,0.45)] transition-all">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            {t("home.galaxy.launch")}
            <ArrowRight
              className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-1"
              aria-hidden="true"
            />
          </span>

          <div className="flex items-center gap-2.5 font-mono text-[10px] text-[#9db1a4]">
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#39ff88]" />
              {t("home.galaxy.immortal")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#ffb000]" />
              {t("home.galaxy.vulnerable")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#ff5566]" />
              {t("home.galaxy.endangered")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#4dd8ff]" />
              {t("home.galaxy.webseed")}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
