import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { MOUSE, OrthographicCamera, Vector3 } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Row } from "../lib/facets";
import { catalogForest } from "../lib/lineage";
import { humanSize } from "../lib/format";
import { useTreeOrbit } from "./useTreeOrbit";

const palette = { base: "#74ffbc", derivative: "#6bcaff", quant: "#d3a1ff" };


export default function CatalogTree({ rows }: { rows: Row[] }) {
  const { nodes, trees: allTrees } = useMemo(() => catalogForest(rows.map(r => r.m)), [rows]);
  const [hash, select] = useState("");
  const [focused, focus] = useState(false);
  const [paused, pause] = useState(false);
  const [params] = useSearchParams();
  const [query, search] = useState(params.get("q") ?? "");
  const term = query.trim().toLowerCase();
  const matches = useMemo(() => nodes.filter(n => n.m.modelId.toLowerCase().includes(term)), [nodes, term]);
  const trees = useMemo(() => {
    if (!term) return allTrees;
    const families = new Set(matches.map(n => n.family));
    return allTrees.filter(t => families.has(t.id) || t.external?.toLowerCase().includes(term));
  }, [allTrees, matches, term]);
  const [compact, setCompact] = useState(window.innerWidth < 760);
  const [overview, setOverview] = useState(false);
  const match = nodes.findIndex(n => n.m.infoHashHex === hash);
  const selected = match >= 0 && trees.some(t => t.id === nodes[match].family)
    ? match : trees[0]?.id ?? 0;
  const currentNode = nodes[selected];
  const m = currentNode?.m;
  const family = currentNode?.family ?? -1;
  const index = Math.max(0, trees.findIndex(t => t.id === family));
  const tree = trees[index];
  const count = focused ? 1 : overview ? Math.max(1, trees.length) : compact ? 1 : 3;
  const start = Math.floor(index / count) * count;
  const visible = useMemo(() => trees.slice(start, start + count), [trees, start, count]);
  const go = (i: number) => {
    select(nodes[trees[i].id].m.infoHashHex);
  };
  const dataset = m?.type === "dataset";
  const origin = import.meta.env.DEV && params.get("catalog") === "public" ? "https://nostrface.co" : "";
  const [reset, resetAll] = useState(0);
  useEffect(() => {
    const resize = () => setCompact(window.innerWidth < 760);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const panels = useMemo(() => overview ? [visible] : visible.map(t => [t]), [overview, visible]);
  if (!m) return null;
  return (
    <section className="flex flex-1 min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <button disabled={!start} className="disabled:opacity-30" onClick={() => go(start - count)}>← Prev</button>
        <strong>{trees.length ? `Trees ${start + 1}–${start + visible.length} of ${trees.length}` : "No matches"}</strong>
        <button disabled={start + count >= trees.length} className="disabled:opacity-30" onClick={() => go(start + count)}>Next →</button>
        <button className="underline" onClick={() => { setOverview(!overview); focus(false); resetAll(v => v + 1); }}>
          {overview ? "Browse trees" : "Overview"}
        </button>
        {!dataset && Object.entries(palette).map(([role, color]) =>
          <span key={role} style={{ color }}>● {role}</span>)}
        <button className="ml-auto underline motion-reduce:hidden" onClick={() => pause(!paused)}>
          {paused ? "Resume motion" : "Pause motion"}
        </button>
        <button className="underline" onClick={() => resetAll(v => v + 1)}>Reset view</button>
      </div>
      <div className="flex flex-1 min-h-0 divide-x divide-white/10">
        {!trees.length ? <p className="m-auto">No matching trees in the loaded archives.</p> : panels.map((panel, i) => (
          <TreeCanvas key={nodes[panel[0].id].m.infoHashHex + reset + overview}
            visible={panel} nodes={nodes} selected={selected} select={select}
            paused={paused} overview={overview} phase={i} />
        ))}
      </div>
      <p className="px-4 py-2 text-[11px] text-slate-400">
        Drag to orbit · Space + drag to pan · Scroll or pinch over a tree to zoom.
        {" "}Read from the bottom up. Solid branches show declared parents, dotted branches show name matches. Amber roots are outside this view.
      </p>
      <div className="space-y-3 border-t border-white/15 bg-white/5 p-4">
        <div className="flex flex-wrap gap-2">
          <input value={query} type="search" onChange={e => { search(e.target.value); select(""); }} aria-label="Find an archive"
            placeholder="Filter trees by archive or base…" className="min-w-0 grow rounded border border-white/20 bg-[#102630] p-2" />
          <select aria-label="Select archive" value={hash && matches.some(n => n.m.infoHashHex === hash) ? hash : ""}
            className="min-w-0 flex-1 basis-64 rounded bg-[#102630] p-2"
            onChange={e => { select(e.target.value); resetAll(v => v + 1); }}>
            <option value="" disabled>{matches.length} matching archives</option>
            {matches.map(n => <option key={n.m.infoHashHex} value={n.m.infoHashHex}>{n.m.modelId}</option>)}
          </select>
        </div>
        {tree && <div className="flex flex-wrap items-center gap-3">
          {origin ? (
            <a className="break-all text-emerald-300 underline" href={`${origin}/model/${m.infoHashHex}${dataset ? "" : "#lineage"}`} target="_blank" rel="noreferrer">{m.modelId} ↗</a>
          ) : (
            <Link className="break-all text-emerald-300 underline" to={`/model/${m.infoHashHex}${dataset ? "" : "#lineage"}`}>{m.modelId} ↗</Link>
          )}
          <span>{humanSize(m.totalSize)}</span>
          {nodes[selected].parent >= 0 && <button className="break-all underline" onClick={() => select(nodes[nodes[selected].parent].m.infoHashHex)}>
            {nodes[selected].inferred ? "Possible base" : "Parent"} · {nodes[nodes[selected].parent].m.modelId}
          </button>}
          {(focused || visible.length > 1) && <button className="ml-auto rounded border border-white/30 px-2 py-1"
            onClick={() => { focus(!focused); setOverview(false); resetAll(v => v + 1); }}>
            {focused ? "Browse trees" : `Focus tree (${tree.ids.length})`}
          </button>}
        </div>}
      </div>
    </section>
  );
}

type Forest = ReturnType<typeof catalogForest>;

function TreeCanvas({ visible, nodes, selected, select, paused, overview, phase }: {
  visible: Forest["trees"];
  nodes: Forest["nodes"];
  selected: number;
  select: (hash: string) => void;
  paused: boolean;
  overview: boolean;
  phase: number;
}) {
  const family = nodes[selected].family;
  const dataset = nodes[selected].m.type === "dataset";
  const wind = useRef(0);
  const space = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const orbit = useRef<OrbitControls | null>(null);
  const camera = useMemo(() => {
    const c = new OrthographicCamera(-1, 1, 1, -1, .01, 30);
    c.position.set(0, 1.1, 8);
    c.lookAt(0, 0, 0);
    return c;
  }, []);
  const hits = useRef<{ x: number; y: number; id: number }[]>([]);
  const down = useRef([0, 0]);
  const draw = useRef(() => {});
  useEffect(() => {
    const controls = new OrbitControls(camera, canvas.current!);
    controls.minZoom = .6;
    controls.maxZoom = 10;
    controls.enablePan = true;
    controls.zoomToCursor = !overview;
    const el = canvas.current!;
    const pan = (pressed: boolean) => {
      space.current = pressed;
      controls.mouseButtons.LEFT = pressed ? MOUSE.PAN : MOUSE.ROTATE;
      el.style.cursor = pressed ? "move" : "";
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      if (event.type === "keyup") return pan(false);
      if (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.closest("input,textarea,select,button,a"))) return;
      event.preventDefault();
      pan(true);
    };
    const release = () => pan(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", release);
    controls.minPolarAngle = 1.06;
    controls.maxPolarAngle = 2.08;
    controls.minAzimuthAngle = -.95;
    controls.maxAzimuthAngle = .95;
    controls.addEventListener("change", () => draw.current());
    orbit.current = controls;
    const observer = new ResizeObserver(() => draw.current());
    observer.observe(canvas.current!);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", release);
      observer.disconnect();
      controls.dispose();
    };
  }, [camera, overview]);
  const animate = useCallback((elapsed: number) => {
    wind.current += elapsed / 1000;
    draw.current();
  }, []);
  useTreeOrbit(orbit, paused || overview, camera, animate);
  const zoom = (factor: number) => {
    canvas.current?.focus({ preventScroll: true });
    camera.zoom = Math.min(10, Math.max(.6, camera.zoom * factor));
    camera.updateProjectionMatrix();
    draw.current();
  };

  // Project each tree around its own trunk, so orbiting never swaps families.
  const layout = useMemo(() => {
    const points = new Map<number, Vector3>();
    const cells = new Map<number, number>();
    const hubs = new Map<number, string>();
    const edges: [number, number, boolean][] = [];
    visible.forEach((t, k) => {
      const hub = t.external ? -1 - k : t.id;
      hubs.set(hub, t.external || nodes[t.id].m.modelId);
      cells.set(hub, k);
      if (t.external) points.set(hub, new Vector3(0, -.72, 0));
      for (const i of t.ids) {
        const n = nodes[i];
        const y = t.depth ? -.72 + 1.43 * n.depth / t.depth : 0;
        const z = n.depth ? .18 * Math.sin(i * 2.4) : 0;
        points.set(i, new Vector3(n.offset * 1.8, y, z));
        cells.set(i, k);
        if (i !== hub) edges.push([n.parent < 0 ? hub : n.parent, i, !n.inferred]);
      }
    });
    return { points, hubs, edges, cells };
  }, [visible, nodes]);

  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d")!;
    const projected = new Map<number, Vector3>();
    for (const i of layout.points.keys()) projected.set(i, new Vector3());
    const coords = [...projected].map(([id, pos]) => ({ id, pos, x: 0, y: 0 }));
    hits.current = coords.filter(p => p.id >= 0);
    draw.current = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      const scale = Math.min(2, devicePixelRatio);
      if (el.width !== Math.round(w * scale) || el.height !== Math.round(h * scale)) {
        el.width = Math.round(w * scale);
        el.height = Math.round(h * scale);
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const cols = visible.length <= 3 ? visible.length : Math.ceil(Math.sqrt(visible.length * w / h));
      const cw = w / cols, ch = h / Math.ceil(visible.length / cols);
      ctx.strokeStyle = "#81cccd20";
      ctx.lineWidth = 1;
      for (let i = 1; i < cols; i++) {
        ctx.beginPath(); ctx.moveTo(i * cw, 0); ctx.lineTo(i * cw, h); ctx.stroke();
      }
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      ctx.fillStyle = "#b0ddfa66";
      for (let i = 1; i < 400; i++) ctx.fillRect((i * 137.31) % w, (i * i * 17.9) % h, 1, 1);
      for (const item of coords) {
        const v = item.pos.copy(layout.points.get(item.id)!);
        const cell = layout.cells.get(item.id)!;
        // Wind travels across the forest. Higher branches flex more and lag the trunk.
        const height = item.id < 0 ? 0 : nodes[item.id].depth / (visible[cell].depth || 1);
        const t = wind.current - (phase + cell) * .65 - height * .55;
        v.x += height ** 1.5 * (.063 * Math.sin(t * .92) + .017 * Math.sin(t * 1.72 + v.x));
        v.project(camera);
        item.x = v.x = (cell % cols + .5 + .5 * v.x) * cw;
        item.y = v.y = (Math.floor(cell / cols) + .5 - .5 * v.y) * ch;
      }
      // A short trunk separates the root label from the branching canopy.
      for (const id of layout.hubs.keys()) {
        const p = projected.get(id)!;
        const t = visible[layout.cells.get(id)!];
        if (!t.depth) continue;
        ctx.strokeStyle = id < 0 ? "#ffce8699" : "#83ebc8ad";
        ctx.lineWidth = overview ? 1 : 3;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x, p.y - ch * .13 / t.depth * camera.zoom);
        ctx.stroke();
      }
      for (const [a, b, declared] of layout.edges) {
        const from = projected.get(a)!, to = projected.get(b)!;
        ctx.strokeStyle = nodes[b].family === family ? "#91ffe7bf" : "#72bed799";
        ctx.lineWidth = overview ? .7 : 1.4;
        ctx.setLineDash(declared ? [] : [2, 4]);
        ctx.beginPath();
        const branchY = layout.hubs.has(a)
          ? from.y - ch * .13 / visible[layout.cells.get(a)!].depth * camera.zoom : from.y;
        ctx.moveTo(from.x, branchY);
        const mid = (branchY + to.y) / 2;
        ctx.bezierCurveTo(from.x, mid, to.x, mid, to.x, to.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
      for (const { id, x, y } of coords) {
        const color = id < 0 ? "#ffce86" : dataset ? "#74ffbc" : palette[nodes[id].role];
        const r = Math.min(cw / 12, id === selected ? 7 : layout.hubs.has(id) ? 6 : 3.5);
        ctx.fillStyle = color + "22";
        ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, 2 * Math.PI); ctx.fill();
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fill();
      }
      const marker = projected.get(selected);
      ctx.strokeStyle = "#fff";
      if (marker) { ctx.beginPath(); ctx.arc(marker.x, marker.y, 11, 0, 2 * Math.PI); ctx.stroke(); }
      ctx.font = "11px monospace";
      const labels: { x: number; y: number; width: number }[] = [];
      const names = new Set([selected, ...layout.hubs.keys(), ...layout.points.keys()]);
      for (const id of names) {
        if (labels.length >= 36) break;
        const p = projected.get(id);
        if (!p) continue;
        const rawName = (layout.hubs.get(id) || nodes[id].m.modelId).replace(/\/+$/, "");
        const name = rawName.split("/").pop() || rawName;
        const text = name.length > 26 ? name.slice(0, 11) + "…" + name.slice(-12) : name;
        const width = ctx.measureText(text).width + 12;
        const x = Math.min(w - width - 3, Math.max(3, p.x - width / 2)), y = p.y + (layout.hubs.has(id) ? 16 : -32);
        if (y < 0 || y > h - 20 || p.x < 0 || p.x > w ||
          labels.some(l => Math.abs(l.y - y) < 22 && x < l.x + l.width && x + width > l.x)) continue;
        labels.push({ x, y, width });
        ctx.fillStyle = "#041119e6";
        ctx.fillRect(x, y, width, 18);
        ctx.fillStyle = id < 0 ? "#ffce86" : id === selected ? "#ffffff" : layout.hubs.has(id) ? "#74ffbc" : "#a2cbd6";
        ctx.fillText(text, x + 6, y + 13);
      }
    };
    draw.current();
  }, [camera, layout, nodes, family, selected, dataset, visible, overview, phase]);

  return (
    <div className="relative min-w-0 flex-1">
      <canvas ref={canvas} aria-label="3D archive tree" className="absolute inset-0 block w-full h-full cursor-grab active:cursor-grabbing bg-[radial-gradient(ellipse,#10363e,transparent_70%)]"
        tabIndex={0} onPointerDownCapture={e => { e.currentTarget.focus({ preventScroll: true }); down.current = [e.clientX, e.clientY]; }}
        onPointerUpCapture={e => {
          if (space.current || !e.isPrimary || Math.hypot(e.clientX - down.current[0], e.clientY - down.current[1]) > 6) return;
          const rect = e.currentTarget.getBoundingClientRect();
          let best = 15;
          for (const p of hits.current) {
            const d = Math.hypot(p.x + rect.left - e.clientX, p.y + rect.top - e.clientY);
            if (d < best) { best = d; select(nodes[p.id].m.infoHashHex); }
          }
        }} />
      {!overview && (
        <div className="absolute right-2 bottom-2 flex gap-1">
          <button className="rounded border border-white/25 bg-black/40 px-3 py-2" aria-label="Zoom out" onClick={() => zoom(.8)}>−</button>
          <button className="rounded border border-white/25 bg-black/40 px-3 py-2" onClick={() => { canvas.current?.focus({ preventScroll: true }); orbit.current?.reset(); }}>Fit</button>
          <button className="rounded border border-white/25 bg-black/40 px-3 py-2" aria-label="Zoom in" onClick={() => zoom(1.25)}>+</button>
        </div>
      )}
    </div>
  );
}
