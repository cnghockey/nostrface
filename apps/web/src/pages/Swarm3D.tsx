/**
 * Swarm3D (`/swarm/3d`) — Interactive WebGL 3D Orbital Swarm Galaxy.
 *
 * Pure Three.js + OrbitControls + UnrealBloomPass (lazy-loaded in its own chunk).
 * Features:
 * - Selective CRT-phosphor UnrealBloomPass + ACESFilmic tone mapping
 * - Central dual-gimbal Nostr Relay Mesh core (EU + US + Tor .onion)
 * - Concentric orbital rings: Immortal (emerald + orbiting seeder satellites),
 *   Vulnerable (amber), Endangered (crimson), WebSeed halo (cyan), plus full
 *   1,250+ archive deep-space starfield
 * - Animated photonic data packets streaming along live P2P swarm filaments
 * - Dynamic org-family constellation arcs when hovering/selecting a model
 * - High-DPI 3D floating monospace labels for top swarms
 * - Smooth cinematic camera fly-to + Autopilot Tour mode (`T`) + Zen HUD mode (`H`)
 * - In-app inspector with one-click `nf pull --seed` / `nf run` + `/model/:hash`
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import {
  ArrowLeft,
  Check,
  Compass,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  GitBranch,
  List,
  Pause,
  Play,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Terminal,
  X,
} from "lucide-react";
import { HEALTH_THRESHOLDS, type ParsedModelEvent } from "@nostrface/core";
import { useModelFeed, useSwarmHealth } from "../lib/feed";
import { resolveHealth, type ModelHealth } from "../lib/health";
import { isLineageRelated } from "../lib/lineage";
import { shouldHideAuthor, useSocialGraph } from "../lib/socialGraph";
import { downloadCommandFor, humanSize, runCommandFor } from "../lib/format";
import { Badge, Chip, LoadingLine } from "../components/ui";
import { TypeBadge } from "../components/HealthBadge";

type HealthFilter = "all" | "immortal" | "vulnerable" | "endangered" | "webseed";
type FormatFilter = "all" | "gguf" | "safetensors" | "parquet" | "other";

interface SwarmNode {
  m: ParsedModelEvent;
  health: ModelHealth;
  bucket: Exclude<HealthFilter, "all">;
  org: string;
  position: THREE.Vector3;
  radius: number;
  orbitRadius: number;
  orbitSpeed: number;
  angle: number;
  yOffset: number;
}

const BUCKET_COLORS: Record<Exclude<HealthFilter, "all">, number> = {
  immortal: 0x22c55e,
  vulnerable: 0xf59e0b,
  endangered: 0xef4444,
  webseed: 0x38bdf8,
};

const BUCKET_HEX: Record<Exclude<HealthFilter, "all">, string> = {
  immortal: "#22c55e",
  vulnerable: "#f59e0b",
  endangered: "#ef4444",
  webseed: "#38bdf8",
};

const BUCKET_LABEL: Record<Exclude<HealthFilter, "all">, string> = {
  immortal: "Immortal",
  vulnerable: "Vulnerable",
  endangered: "Endangered",
  webseed: "WebSeed",
};

const MAX_INTERACTIVE_NODES = 140;
const TOP_3D_LABELS = 14;
const DEFAULT_CAM_POS = new THREE.Vector3(0, 21, 44);

function classifyBucket(seeders: number): Exclude<HealthFilter, "all"> {
  if (seeders >= HEALTH_THRESHOLDS.immortal) return "immortal";
  if (seeders >= HEALTH_THRESHOLDS.vulnerable) return "vulnerable";
  if (seeders >= 1) return "endangered";
  return "webseed";
}

function hash32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function seededUnit(str: string, salt: number): number {
  return (hash32(`${str}:${salt}`) % 100_000) / 100_000;
}

function extractOrg(modelId: string): string {
  const slash = modelId.indexOf("/");
  return slash > 0 ? modelId.slice(0, slash).toLowerCase() : "";
}

function matchesFormat(m: ParsedModelEvent, fmt: FormatFilter): boolean {
  if (fmt === "all") return true;
  if (fmt === "other") {
    return (
      m.formats.length === 0 ||
      m.formats.every((f) => f !== "gguf" && f !== "safetensors" && f !== "parquet")
    );
  }
  return m.formats.includes(fmt);
}

/** Soft radial glow texture for halos and photonic data packets. */
function createGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.2, "rgba(255,255,255,0.82)");
    grad.addColorStop(0.5, "rgba(255,255,255,0.18)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Crisp high-DPI 3D floating monospace label texture for top swarms. */
function createLabelSprite(title: string, badge: string, accentHex: string): {
  sprite: THREE.Sprite;
  texture: THREE.CanvasTexture;
  material: THREE.SpriteMaterial;
} {
  const canvas = document.createElement("canvas");
  const w = 512;
  const h = 84;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const shortTitle = title.length > 26 ? title.slice(0, 25) + "…" : title;
    ctx.font = "600 22px 'JetBrains Mono', ui-monospace, monospace";
    const titleWidth = ctx.measureText(shortTitle).width;
    ctx.font = "600 18px 'JetBrains Mono', ui-monospace, monospace";
    const badgeWidth = ctx.measureText(badge).width;
    const pillW = Math.min(w - 16, Math.max(150, titleWidth + badgeWidth + 52));
    const pillH = 48;
    const x = (w - pillW) / 2;
    const y = (h - pillH) / 2;

    // Translucent terminal pill
    ctx.fillStyle = "rgba(6, 12, 10, 0.82)";
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, pillW, pillH, 8);
    ctx.fill();
    ctx.stroke();

    // Accent dot
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.arc(x + 16, y + pillH / 2, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Title
    ctx.fillStyle = "#ecfdf5";
    ctx.font = "600 21px 'JetBrains Mono', ui-monospace, monospace";
    ctx.textBaseline = "middle";
    ctx.fillText(shortTitle, x + 28, y + pillH / 2 + 1);

    // Seeders badge
    ctx.fillStyle = accentHex;
    ctx.font = "600 18px 'JetBrains Mono', ui-monospace, monospace";
    ctx.fillText(badge, x + pillW - badgeWidth - 14, y + pillH / 2 + 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(6.4, 1.05, 1);
  return { sprite, texture, material };
}

function supportsWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return Boolean(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch {
    return false;
  }
}

export default function Swarm3D() {
  const { models, status } = useModelFeed();
  const { index } = useSwarmHealth();
  const sg = useSocialGraph();

  const [query, setQuery] = useState("");
  const [healthFilter, setHealthFilter] = useState<HealthFilter>("all");
  const [formatFilter, setFormatFilter] = useState<FormatFilter>("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [tourActive, setTourActive] = useState(false);
  const [autoOrbit, setAutoOrbit] = useState(() => {
    if (typeof window === "undefined") return true;
    return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  });
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [hovered, setHovered] = useState<{
    node: SwarmNode;
    x: number;
    y: number;
  } | null>(null);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [webglOk] = useState<boolean>(() => (typeof window !== "undefined" ? supportsWebGL() : true));

  const containerRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const flyTargetRef = useRef<THREE.Vector3 | null>(null);
  const flyCamPosRef = useRef<THREE.Vector3 | null>(null);
  const nodePositionsRef = useRef<Map<string, THREE.Vector3>>(new Map());
  const autoOrbitRef = useRef(autoOrbit);
  autoOrbitRef.current = autoOrbit;
  const selectedHashRef = useRef(selectedHash);
  selectedHashRef.current = selectedHash;
  const hoveredHashRef = useRef<string | null>(null);

  // Deduplicated catalog rows sorted by seeders desc, leechers desc, size desc
  const allRows = useMemo(() => {
    const seen = new Set<string>();
    const out: { m: ParsedModelEvent; health: ModelHealth; bucket: Exclude<HealthFilter, "all"> }[] = [];
    for (const m of models) {
      if (shouldHideAuthor(m.event.pubkey)) continue;
      const h = m.infoHashHex.toLowerCase();
      if (seen.has(h)) continue;
      seen.add(h);
      const health = resolveHealth(m, index);
      out.push({ m, health, bucket: classifyBucket(health.seeders) });
    }
    out.sort(
      (a, b) =>
        b.health.seeders - a.health.seeders ||
        b.health.leechers - a.health.leechers ||
        b.m.totalSize - a.m.totalSize,
    );
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [models, index, sg.version]);

  const counts = useMemo(() => {
    const c = { immortal: 0, vulnerable: 0, endangered: 0, webseed: 0, bytes: 0, seeders: 0, leechers: 0 };
    for (const r of allRows) {
      c[r.bucket] += 1;
      c.bytes += r.m.totalSize;
      c.seeders += r.health.seeders;
      c.leechers += r.health.leechers;
    }
    return c;
  }, [allRows]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allRows.filter((r) => {
      if (healthFilter !== "all" && r.bucket !== healthFilter) return false;
      if (!matchesFormat(r.m, formatFilter)) return false;
      if (q) {
        const hay = `${r.m.title} ${r.m.modelId} ${r.m.infoHashHex} ${r.m.architecture ?? ""} ${r.m.quantization ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allRows, query, healthFilter, formatFilter]);

  const nodes: SwarmNode[] = useMemo(() => {
    return filteredRows.slice(0, MAX_INTERACTIVE_NODES).map((r, idx) => {
      const h = r.m.infoHashHex.toLowerCase();
      const u1 = seededUnit(h, 1);
      const u2 = seededUnit(h, 2);
      const u3 = seededUnit(h, 3);

      const [rMin, rMax] =
        r.bucket === "immortal"
          ? [6.8, 13.8]
          : r.bucket === "vulnerable"
            ? [15, 23]
            : r.bucket === "endangered"
              ? [24.2, 33.5]
              : [35, 45];

      const orbitRadius = rMin + u1 * (rMax - rMin);
      const angle = (idx * 2.399963229728653 + u2 * Math.PI * 2) % (Math.PI * 2);
      const tilt = r.bucket === "immortal" ? 2.4 : r.bucket === "vulnerable" ? 4.2 : 6.2;
      const yOffset = (u3 - 0.5) * 2 * tilt;

      const gb = Math.max(0.05, r.m.totalSize / 1e9);
      const sizeFactor = Math.min(1, Math.max(0, Math.log10(gb + 1) / 3.0));
      const seederBoost = Math.min(0.28, Math.log10(r.health.seeders + 1) * 0.14);
      const radius = 0.28 + sizeFactor * 0.62 + seederBoost;
      const orbitSpeed = (0.012 + (1 - orbitRadius / 52) * 0.032) * (u2 > 0.5 ? 1 : -1);

      const position = new THREE.Vector3(
        Math.cos(angle) * orbitRadius,
        yOffset,
        Math.sin(angle) * orbitRadius,
      );

      return {
        ...r,
        org: extractOrg(r.m.modelId),
        position,
        radius,
        orbitRadius,
        orbitSpeed,
        angle,
        yOffset,
      };
    });
  }, [filteredRows]);

  const selectedNode = useMemo(
    () => (selectedHash ? nodes.find((n) => n.m.infoHashHex.toLowerCase() === selectedHash) ?? null : null),
    [nodes, selectedHash],
  );

  const selectedOrgSiblings = useMemo(() => {
    if (!selectedNode?.org) return 0;
    return nodes.filter((n) => n.org === selectedNode.org).length;
  }, [nodes, selectedNode]);

  const selectedLineageRelatives = useMemo(() => {
    if (!selectedNode) return 0;
    return nodes.filter((n) => isLineageRelated(selectedNode.m, n.m)).length;
  }, [nodes, selectedNode]);

  const flyToNode = useCallback((node: SwarmNode) => {
    const h = node.m.infoHashHex.toLowerCase();
    setSelectedHash(h);
    const livePos = (nodePositionsRef.current.get(h) ?? node.position).clone();
    flyTargetRef.current = livePos;

    // Dramatic close-up camera offset angled outward from core
    const outward = livePos.clone().normalize();
    if (outward.lengthSq() < 0.01) outward.set(0, 0, 1);
    const side = new THREE.Vector3(-outward.z, 0, outward.x).normalize();
    const dist = Math.max(12.5, node.radius * 14.5);
    flyCamPosRef.current = livePos
      .clone()
      .addScaledVector(outward, dist * 0.8)
      .addScaledVector(side, dist * 0.48)
      .add(new THREE.Vector3(0, dist * 0.45, 0));
  }, []);

  const resetCamera = useCallback(() => {
    setTourActive(false);
    setSelectedHash(null);
    flyTargetRef.current = new THREE.Vector3(0, 0, 0);
    flyCamPosRef.current = DEFAULT_CAM_POS.clone();
  }, []);

  // Autopilot Cinematic Tour: cycles through top active swarms every 5.5s
  useEffect(() => {
    if (!tourActive || nodes.length === 0) return;
    const tourPool = nodes.slice(0, Math.min(18, nodes.length));
    let idx = Math.max(
      0,
      selectedHash ? tourPool.findIndex((n) => n.m.infoHashHex.toLowerCase() === selectedHash) : 0,
    );
    flyToNode(tourPool[idx]);
    const id = window.setInterval(() => {
      idx = (idx + 1) % tourPool.length;
      flyToNode(tourPool[idx]);
    }, 5500);
    return () => window.clearInterval(id);
  }, [tourActive, nodes, flyToNode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard shortcuts (Space = Orbit, T = Tour, H = Zen, R = Reset, Esc = Clear)
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (ev.key === " " || ev.code === "Space") {
        ev.preventDefault();
        setAutoOrbit((v) => !v);
      } else if (ev.key === "t" || ev.key === "T") {
        setTourActive((v) => !v);
      } else if (ev.key === "h" || ev.key === "H") {
        setZenMode((v) => !v);
      } else if (ev.key === "r" || ev.key === "R") {
        resetCamera();
      } else if (ev.key === "Escape") {
        setTourActive(false);
        setSelectedHash(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [resetCamera]);

  // Main Three.js + UnrealBloomPass WebGL Scene
  useEffect(() => {
    if (!webglOk || !containerRef.current) return;
    const container = containerRef.current;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x040706);
    scene.fog = new THREE.FogExp2(0x040706, 0.0072);

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 360);
    camera.position.copy(DEFAULT_CAM_POS);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    // Post-processing: crisp selective CRT phosphor bloom
    const composer = new EffectComposer(renderer);
    const renderPass = new RenderPass(scene, camera);
    const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.34, 0.38, 0.52);
    const outputPass = new OutputPass();
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.minDistance = 5;
    controls.maxDistance = 125;
    controls.autoRotate = autoOrbitRef.current;
    controls.autoRotateSpeed = 0.4;
    controlsRef.current = controls;

    // Cancel camera fly-to if user manually grabs the scene
    const onControlStart = () => {
      flyCamPosRef.current = null;
      flyTargetRef.current = null;
    };
    controls.addEventListener("start", onControlStart);

    // Lights
    scene.add(new THREE.AmbientLight(0xd8f5e6, 0.55));
    const coreLight = new THREE.PointLight(0x22c55e, 4.2, 95, 1.4);
    scene.add(coreLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rimLight.position.set(32, 42, 24);
    scene.add(rimLight);

    const glowTexture = createGlowTexture();
    const disposables: { dispose: () => void }[] = [glowTexture];

    // Central Dual-Gimbal Nostr Relay Core (EU + US + Tor .onion)
    const coreGroup = new THREE.Group();
    const coreGeo = new THREE.IcosahedronGeometry(2.0, 1);
    const coreWireMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      wireframe: true,
      transparent: true,
      opacity: 0.62,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreWireMat);
    coreGroup.add(coreMesh);

    const innerGeo = new THREE.OctahedronGeometry(1.05, 1);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0x86efac,
      transparent: true,
      opacity: 0.9,
    });
    const innerCore = new THREE.Mesh(innerGeo, innerMat);
    coreGroup.add(innerCore);

    const gimbalGeo = new THREE.TorusGeometry(3.15, 0.04, 12, 72);
    const gimbalMat1 = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.55,
    });
    const gimbalMat2 = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
    });
    const gimbal1 = new THREE.Mesh(gimbalGeo, gimbalMat1);
    const gimbal2 = new THREE.Mesh(gimbalGeo, gimbalMat2);
    gimbal2.rotation.x = Math.PI / 2;
    gimbal2.scale.setScalar(1.22);
    coreGroup.add(gimbal1, gimbal2);

    const coreHaloMat = new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0x22c55e,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreHalo = new THREE.Sprite(coreHaloMat);
    coreHalo.scale.set(13, 13, 1);
    coreGroup.add(coreHalo);
    scene.add(coreGroup);
    disposables.push(coreGeo, coreWireMat, innerGeo, innerMat, gimbalGeo, gimbalMat1, gimbalMat2, coreHaloMat);

    // Subtle polar grid floor plane (deep holographic radar disk)
    const polarGrid = new THREE.PolarGridHelper(46, 12, 4, 96, 0x163829, 0x0c2218);
    polarGrid.position.y = -7.5;
    (polarGrid.material as THREE.Material).transparent = true;
    (polarGrid.material as THREE.Material).opacity = 0.28;
    scene.add(polarGrid);
    disposables.push(polarGrid.geometry, polarGrid.material as THREE.Material);

    // Concentric orbital guide rings
    const ringConfigs = [
      { r: 10.3, color: 0x22c55e, opacity: 0.26 },
      { r: 19.0, color: 0xf59e0b, opacity: 0.18 },
      { r: 28.8, color: 0xef4444, opacity: 0.14 },
      { r: 40.0, color: 0x38bdf8, opacity: 0.13 },
    ];
    for (const rc of ringConfigs) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 112; i++) {
        const a = (i / 112) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * rc.r, 0, Math.sin(a) * rc.r));
      }
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      const m = new THREE.LineBasicMaterial({ color: rc.color, transparent: true, opacity: rc.opacity });
      scene.add(new THREE.Line(g, m));
      disposables.push(g, m);
    }

    // Multi-layer deep-space starfield representing the entire 1,250+ archive halo
    const starCount = Math.max(550, allRows.length);
    const starPos = new Float32Array(starCount * 3);
    const starCols = new Float32Array(starCount * 3);
    const tmpCol = new THREE.Color();
    for (let i = 0; i < starCount; i++) {
      const r = 47 + (((i * 7919) % 1000) / 1000) * 78;
      const theta = ((i * 2654435761) % 3600) * (Math.PI / 1800);
      const phi = Math.acos(2 * (((i * 1597334677) % 1000) / 1000) - 1);
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi) * 0.52;
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const row = allRows[i];
      tmpCol.setHex(row ? BUCKET_COLORS[row.bucket] : 0x38bdf8);
      starCols[i * 3] = tmpCol.r;
      starCols[i * 3 + 1] = tmpCol.g;
      starCols[i * 3 + 2] = tmpCol.b;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute("color", new THREE.BufferAttribute(starCols, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.48,
      map: glowTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    scene.add(new THREE.Points(starGeo, starMat));
    disposables.push(starGeo, starMat);

    // Interactive archive nodes + satellites + 3D floating labels
    const sphereGeo = new THREE.SphereGeometry(1, 22, 22);
    const satGeo = new THREE.SphereGeometry(0.11, 8, 8);
    const satMat = new THREE.MeshBasicMaterial({ color: 0xbbf7d0 });
    disposables.push(sphereGeo, satGeo, satMat);

    interface MeshEntry {
      node: SwarmNode;
      group: THREE.Group;
      mesh: THREE.Mesh;
      mat: THREE.MeshStandardMaterial;
      halo: THREE.Sprite;
      label?: THREE.Sprite;
      satellites: { mesh: THREE.Mesh; radius: number; speed: number; phase: number }[];
      filamentIdx: number;
    }

    interface Packet {
      entryIdx: number;
      phase: number;
      speed: number;
      outward: boolean;
    }

    const entries: MeshEntry[] = [];
    const pickableMeshes: THREE.Object3D[] = [];
    const packets: Packet[] = [];

    const filamentPositions = new Float32Array(nodes.length * 6);
    const filamentColors = new Float32Array(nodes.length * 6);
    let filamentCount = 0;

    nodes.forEach((node, idx) => {
      const hex = BUCKET_COLORS[node.bucket];
      const group = new THREE.Group();
      group.position.copy(node.position);

      const mat = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: node.bucket === "immortal" ? 0.85 : node.bucket === "vulnerable" ? 0.55 : 0.42,
        roughness: 0.3,
        metalness: 0.2,
      });
      const mesh = new THREE.Mesh(sphereGeo, mat);
      mesh.scale.setScalar(node.radius);
      mesh.userData = { hash: node.m.infoHashHex.toLowerCase(), node };
      group.add(mesh);
      pickableMeshes.push(mesh);

      const haloMat = new THREE.SpriteMaterial({
        map: glowTexture,
        color: hex,
        transparent: true,
        opacity: node.bucket === "immortal" ? 0.45 : 0.26,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const halo = new THREE.Sprite(haloMat);
      halo.scale.setScalar(node.radius * 4.0);
      group.add(halo);
      disposables.push(mat, haloMat);

      // 3D floating monospace label for top active swarms
      let label: THREE.Sprite | undefined;
      if (idx < TOP_3D_LABELS && node.health.seeders > 0) {
        const badge = `${node.health.seeders}S`;
        const built = createLabelSprite(node.m.title, badge, BUCKET_HEX[node.bucket]);
        built.sprite.position.set(0, node.radius + 1.15, 0);
        group.add(built.sprite);
        label = built.sprite;
        disposables.push(built.texture, built.material);
      }

      // Orbiting seeder satellites around Immortal swarms
      const satellites: MeshEntry["satellites"] = [];
      if (node.bucket === "immortal") {
        const satCount = Math.min(5, Math.max(2, Math.floor(Math.log2(node.health.seeders))));
        for (let s = 0; s < satCount; s++) {
          const sm = new THREE.Mesh(satGeo, satMat);
          group.add(sm);
          satellites.push({
            mesh: sm,
            radius: node.radius + 0.55 + s * 0.22,
            speed: 1.15 + s * 0.42,
            phase: (s / satCount) * Math.PI * 2,
          });
        }
      }

      let filamentIdx = -1;
      if (node.health.seeders > 0) {
        filamentIdx = filamentCount;
        const base = filamentCount * 6;
        filamentPositions[base] = 0;
        filamentPositions[base + 1] = 0;
        filamentPositions[base + 2] = 0;
        filamentPositions[base + 3] = node.position.x;
        filamentPositions[base + 4] = node.position.y;
        filamentPositions[base + 5] = node.position.z;

        tmpCol.setHex(hex);
        filamentColors[base] = tmpCol.r * 0.35;
        filamentColors[base + 1] = tmpCol.g * 0.35;
        filamentColors[base + 2] = tmpCol.b * 0.35;
        filamentColors[base + 3] = tmpCol.r;
        filamentColors[base + 4] = tmpCol.g;
        filamentColors[base + 5] = tmpCol.b;
        filamentCount++;

        // Spawn photonic peer packets streaming along this swarm's filament
        const pktCount =
          node.bucket === "immortal" ? 3 : node.bucket === "vulnerable" ? 2 : 1;
        for (let p = 0; p < pktCount; p++) {
          packets.push({
            entryIdx: idx,
            phase: (p / pktCount + seededUnit(node.m.infoHashHex, 10 + p)) % 1,
            speed: 0.14 + Math.min(0.28, Math.log10(node.health.seeders + node.health.leechers + 1) * 0.1),
            outward: p % 2 === 0,
          });
        }
      }

      scene.add(group);
      entries.push({ node, group, mesh, mat, halo, label, satellites, filamentIdx });
    });

    // Active P2P filaments
    let filamentGeo: THREE.BufferGeometry | null = null;
    if (filamentCount > 0) {
      filamentGeo = new THREE.BufferGeometry();
      filamentGeo.setAttribute(
        "position",
        new THREE.BufferAttribute(filamentPositions.subarray(0, filamentCount * 6), 3),
      );
      filamentGeo.setAttribute(
        "color",
        new THREE.BufferAttribute(filamentColors.subarray(0, filamentCount * 6), 3),
      );
      const filamentMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.17,
        blending: THREE.AdditiveBlending,
      });
      scene.add(new THREE.LineSegments(filamentGeo, filamentMat));
      disposables.push(filamentGeo, filamentMat);
    }

    // Photonic Peer Data Packets (Points)
    let packetGeo: THREE.BufferGeometry | null = null;
    if (packets.length > 0) {
      const pktPos = new Float32Array(packets.length * 3);
      const pktCol = new Float32Array(packets.length * 3);
      for (let i = 0; i < packets.length; i++) {
        const entry = entries[packets[i].entryIdx];
        tmpCol.setHex(BUCKET_COLORS[entry.node.bucket]).lerp(new THREE.Color(0xffffff), 0.35);
        pktCol[i * 3] = tmpCol.r;
        pktCol[i * 3 + 1] = tmpCol.g;
        pktCol[i * 3 + 2] = tmpCol.b;
      }
      packetGeo = new THREE.BufferGeometry();
      packetGeo.setAttribute("position", new THREE.BufferAttribute(pktPos, 3));
      packetGeo.setAttribute("color", new THREE.BufferAttribute(pktCol, 3));
      const packetMat = new THREE.PointsMaterial({
        size: 0.72,
        map: glowTexture,
        vertexColors: true,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      scene.add(new THREE.Points(packetGeo, packetMat));
      disposables.push(packetGeo, packetMat);
    }

    // Dynamic Org-Family Constellation Lines (illuminates sibling models from the same org)
    const MAX_CONSTELLATION_SEGS = 48;
    const constPos = new Float32Array(MAX_CONSTELLATION_SEGS * 6);
    const constGeo = new THREE.BufferGeometry();
    constGeo.setAttribute("position", new THREE.BufferAttribute(constPos, 3));
    constGeo.setDrawRange(0, 0);
    const constMat = new THREE.LineBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
    });
    const constLines = new THREE.LineSegments(constGeo, constMat);
    scene.add(constLines);
    disposables.push(constGeo, constMat);

    // Dual Reticle Ring on selected node
    const reticleGroup = new THREE.Group();
    const reticleGeo1 = new THREE.RingGeometry(1.38, 1.54, 40);
    const reticleGeo2 = new THREE.RingGeometry(1.85, 1.92, 40);
    const reticleMat1 = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    });
    const reticleMat2 = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
    });
    reticleGroup.add(new THREE.Mesh(reticleGeo1, reticleMat1), new THREE.Mesh(reticleGeo2, reticleMat2));
    reticleGroup.visible = false;
    scene.add(reticleGroup);
    disposables.push(reticleGeo1, reticleGeo2, reticleMat1, reticleMat2);

    // Raycasting
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerMove = (ev: PointerEvent) => {
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickableMeshes, false);
      if (hits.length > 0) {
        const hitNode = hits[0].object.userData.node as SwarmNode;
        hoveredHashRef.current = hitNode.m.infoHashHex.toLowerCase();
        renderer.domElement.style.cursor = "pointer";
        setHovered({ node: hitNode, x: ev.clientX, y: ev.clientY });
      } else {
        hoveredHashRef.current = null;
        renderer.domElement.style.cursor = "grab";
        setHovered(null);
      }
    };

    const onPointerDown = (ev: PointerEvent) => {
      downPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      const dx = ev.clientX - downPos.x;
      const dy = ev.clientY - downPos.y;
      if (dx * dx + dy * dy > 36) return;
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickableMeshes, false);
      if (hits.length > 0) {
        const hitNode = hits[0].object.userData.node as SwarmNode;
        setTourActive(false);
        flyToNode(hitNode);
      }
    };

    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer.setSize(w, h);
      bloomPass.resolution.set(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    // 60 FPS Animation Loop
    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();

      // Central dual-gimbal relay core animation
      coreMesh.rotation.y = t * 0.24;
      coreMesh.rotation.x = t * 0.12;
      gimbal1.rotation.z = t * 0.35;
      gimbal1.rotation.x = Math.sin(t * 0.4) * 0.55;
      gimbal2.rotation.y = -t * 0.28;
      const pulse = 1 + Math.sin(t * 2.2) * 0.07;
      innerCore.scale.setScalar(pulse);
      coreHalo.scale.set(13 * pulse, 13 * pulse, 1);

      const activeHash = selectedHashRef.current;
      const focusHash = hoveredHashRef.current ?? activeHash;
      let activeEntry: MeshEntry | null = null;
      let focusEntry: MeshEntry | null = null;

      const filAttr = filamentGeo?.getAttribute("position") as THREE.BufferAttribute | undefined;

      for (const e of entries) {
        const a = e.node.angle + (autoOrbitRef.current ? t * e.node.orbitSpeed : 0);
        const x = Math.cos(a) * e.node.orbitRadius;
        const y = e.node.yOffset + Math.sin(t * 0.75 + e.node.angle) * 0.2;
        const z = Math.sin(a) * e.node.orbitRadius;
        e.group.position.set(x, y, z);

        const hashKey = e.node.m.infoHashHex.toLowerCase();
        let trackedPos = nodePositionsRef.current.get(hashKey);
        if (!trackedPos) {
          trackedPos = new THREE.Vector3();
          nodePositionsRef.current.set(hashKey, trackedPos);
        }
        trackedPos.set(x, y, z);

        for (const sat of e.satellites) {
          const sa = t * sat.speed + sat.phase;
          sat.mesh.position.set(
            Math.cos(sa) * sat.radius,
            Math.sin(sa * 0.7) * 0.36,
            Math.sin(sa) * sat.radius,
          );
        }

        if (e.filamentIdx >= 0 && filAttr) {
          filAttr.setXYZ(e.filamentIdx * 2 + 1, x, y, z);
        }

        // Distance-fade 3D labels so they never clutter from afar
        if (e.label) {
          const camDist = camera.position.distanceTo(e.group.position);
          const fade = THREE.MathUtils.clamp(1.25 - camDist / 72, 0.18, 0.92);
          (e.label.material as THREE.SpriteMaterial).opacity = fade;
        }

        if (activeHash && hashKey === activeHash) activeEntry = e;
        if (focusHash && hashKey === focusHash) focusEntry = e;
      }

      if (filAttr) filAttr.needsUpdate = true;

      // Update streaming photonic data packets
      const pktAttr = packetGeo?.getAttribute("position") as THREE.BufferAttribute | undefined;
      if (pktAttr) {
        for (let i = 0; i < packets.length; i++) {
          const p = packets[i];
          const pos = entries[p.entryIdx].group.position;
          const rawProgress = (p.phase + t * p.speed) % 1;
          const u = p.outward ? rawProgress : 1 - rawProgress;
          pktAttr.setXYZ(i, pos.x * u, pos.y * u, pos.z * u);
        }
        pktAttr.needsUpdate = true;
      }

      // Update dynamic lineage-family + org constellation arcs
      const cAttr = constGeo.getAttribute("position") as THREE.BufferAttribute;
      let segCount = 0;
      if (focusEntry) {
        const org = focusEntry.node.org;
        const p0 = focusEntry.group.position;
        const connected = new Set<typeof focusEntry>();
        // Prioritize cross-org model lineage relatives first (base/derivatives/quants)
        for (const e of entries) {
          if (e === focusEntry) continue;
          if (!isLineageRelated(focusEntry.node.m, e.node.m)) continue;
          if (segCount >= MAX_CONSTELLATION_SEGS) break;
          connected.add(e);
          const p1 = e.group.position;
          cAttr.setXYZ(segCount * 2, p0.x, p0.y, p0.z);
          cAttr.setXYZ(segCount * 2 + 1, p1.x, p1.y, p1.z);
          segCount++;
        }
        // Fill remaining budget with same-org constellation siblings
        if (org) {
          for (const e of entries) {
            if (e === focusEntry || connected.has(e) || e.node.org !== org) continue;
            if (segCount >= MAX_CONSTELLATION_SEGS) break;
            const p1 = e.group.position;
            cAttr.setXYZ(segCount * 2, p0.x, p0.y, p0.z);
            cAttr.setXYZ(segCount * 2 + 1, p1.x, p1.y, p1.z);
            segCount++;
          }
        }
      }
      constGeo.setDrawRange(0, segCount * 2);
      if (segCount > 0) cAttr.needsUpdate = true;

      // Reticle on selected node
      if (activeEntry) {
        reticleGroup.visible = true;
        reticleGroup.position.copy(activeEntry.group.position);
        reticleGroup.scale.setScalar(activeEntry.node.radius * (1 + Math.sin(t * 4) * 0.04));
        reticleGroup.lookAt(camera.position);
      } else {
        reticleGroup.visible = false;
      }

      // Smooth cinematic fly-to (both target AND camera position)
      if (flyTargetRef.current) {
        controls.target.lerp(flyTargetRef.current, 0.075);
        if (controls.target.distanceTo(flyTargetRef.current) < 0.06) {
          flyTargetRef.current = null;
        }
      }
      if (flyCamPosRef.current) {
        camera.position.lerp(flyCamPosRef.current, 0.06);
        if (camera.position.distanceTo(flyCamPosRef.current) < 0.12) {
          flyCamPosRef.current = null;
        }
      }

      controls.autoRotate = autoOrbitRef.current && !flyCamPosRef.current;
      controls.update();
      composer.render();
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener("start", onControlStart);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      controls.dispose();
      composer.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
    };
  }, [webglOk, nodes, allRows, flyToNode]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      /* denied */
    }
  };

  if (!webglOk) {
    return (
      <main className="mx-auto max-w-[760px] px-4 py-16 space-y-4">
        <div className="rounded border border-edge bg-panel p-6 space-y-3 font-mono text-xs">
          <div className="text-primary font-semibold uppercase tracking-widest">
            WEBGL UNAVAILABLE
          </div>
          <p className="text-ink-dim leading-relaxed">
            Your browser has WebGL disabled (standard in Tor Browser Safest mode). Use the full
            text/CSS Swarm dashboard instead — zero WebGL required.
          </p>
          <Link to="/swarm" className="inline-flex items-center gap-1.5 text-primary hover:underline">
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to Swarm Dashboard
          </Link>
        </div>
      </main>
    );
  }

  const activeFiltersCount =
    (healthFilter !== "all" ? 1 : 0) + (formatFilter !== "all" ? 1 : 0) + (query.trim() ? 1 : 0);

  return (
    <main className="relative h-[calc(100dvh-56px)] min-h-[560px] w-full overflow-hidden bg-[#040706] text-ink select-none">
      {/* WebGL Canvas Container */}
      <div ref={containerRef} className="absolute inset-0 touch-none" />

      {/* Zen Mode Floating Exit Pill */}
      {zenMode && (
        <button
          type="button"
          onClick={() => setZenMode(false)}
          className="absolute top-4 right-4 z-30 inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel/75 backdrop-blur-md px-3 py-1.5 font-mono text-xs text-ink-dim hover:border-primary hover:text-primary transition-colors cursor-pointer"
          title="Exit Zen Mode (H)"
        >
          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          Show HUD (H)
        </button>
      )}

      {/* Slim Glassmorphic Top HUD */}
      {!zenMode && (
        <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-2 p-3 sm:p-4">
          <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-2">
            {/* Left: Back + Compact Brand + Live Telemetry */}
            <div className="flex items-center gap-2 flex-wrap">
              <Link
                to="/swarm"
                className="inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel/80 backdrop-blur-md px-2.5 py-1.5 font-mono text-xs text-ink-dim hover:border-primary hover:text-primary transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Swarm
              </Link>
              <div className="inline-flex items-center gap-2.5 rounded border border-edge bg-panel/80 backdrop-blur-md px-3 py-1.5 font-mono text-[11px] tabular-nums">
                <span className="font-display font-bold text-xs text-primary tracking-wide">
                  3D GALAXY
                </span>
                <span className="text-edge-strong">|</span>
                <span className="text-ink font-semibold">{allRows.length.toLocaleString()}</span>
                <span className="hidden sm:inline text-ink-faint">{humanSize(counts.bytes)}</span>
                <span className="text-ok font-semibold">{counts.seeders.toLocaleString()} S</span>
                <span className="hidden md:inline text-warn">{counts.leechers.toLocaleString()} L</span>
              </div>
            </div>

            {/* Right: Quick Action Controls */}
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1.5 transition-colors cursor-pointer backdrop-blur-md ${
                  filtersOpen || activeFiltersCount > 0
                    ? "border-primary bg-primary/15 text-primary font-semibold"
                    : "border-edge bg-panel/80 text-ink-dim hover:border-edge-strong hover:text-ink"
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                Filter{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ""}
              </button>

              <button
                type="button"
                onClick={() => setTourActive((v) => !v)}
                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1.5 transition-colors cursor-pointer backdrop-blur-md ${
                  tourActive
                    ? "border-primary bg-primary text-on-primary font-semibold ow-glow"
                    : "border-edge bg-panel/80 text-ink-dim hover:border-primary hover:text-primary"
                }`}
                title="Cinematic auto-tour of top swarms (T)"
              >
                <Compass className={`w-3 h-3 ${tourActive ? "animate-spin" : ""}`} aria-hidden="true" />
                {tourActive ? "Touring" : "Tour"}
              </button>

              <button
                type="button"
                onClick={() => setAutoOrbit((v) => !v)}
                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1.5 transition-colors cursor-pointer backdrop-blur-md ${
                  autoOrbit
                    ? "border-primary/50 bg-primary/10 text-primary"
                    : "border-edge bg-panel/80 text-ink-dim hover:text-ink"
                }`}
                title="Toggle orbital motion (Space)"
              >
                {autoOrbit ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span className="hidden sm:inline">Orbit</span>
              </button>

              <button
                type="button"
                onClick={resetCamera}
                className="inline-flex items-center gap-1 rounded border border-edge bg-panel/80 backdrop-blur-md px-2.5 py-1.5 text-ink-dim hover:border-edge-strong hover:text-ink transition-colors cursor-pointer"
                title="Reset camera (R)"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span className="hidden md:inline">Reset</span>
              </button>

              <button
                type="button"
                onClick={() => setCatalogOpen((v) => !v)}
                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1.5 transition-colors cursor-pointer backdrop-blur-md ${
                  catalogOpen
                    ? "border-primary bg-primary/15 text-primary font-semibold"
                    : "border-edge bg-panel/80 text-ink-dim hover:text-ink"
                }`}
              >
                <List className="w-3 h-3" aria-hidden="true" />
                Nodes ({filteredRows.length})
              </button>

              <button
                type="button"
                onClick={() => setZenMode(true)}
                className="inline-flex items-center gap-1 rounded border border-edge bg-panel/80 backdrop-blur-md px-2 py-1.5 text-ink-dim hover:border-edge-strong hover:text-ink transition-colors cursor-pointer"
                title="Hide HUD for clean screenshots/recording (H)"
                aria-label="Hide HUD (Zen Mode)"
              >
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Collapsible Filter Drawer */}
          {filtersOpen && (
            <div className="pointer-events-auto rounded border border-edge-strong bg-panel/90 backdrop-blur-md p-3 space-y-2.5 max-w-3xl">
              <div className="flex flex-col sm:flex-row gap-2">
                <label className="flex items-center gap-2 rounded border border-edge-strong bg-panel-subtle px-2.5 py-1.5 flex-1 focus-within:border-primary">
                  <Search className="w-3.5 h-3.5 text-ink-faint shrink-0" aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search model, org (e.g. Qwen, deepseek-ai), quant, or hash…"
                    className="w-full bg-transparent font-mono text-xs text-ink placeholder:text-ink-faint focus:outline-none"
                    aria-label="Filter 3D swarm nodes"
                  />
                </label>
                {activeFiltersCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setHealthFilter("all");
                      setFormatFilter("all");
                    }}
                    className="rounded border border-edge bg-panel-subtle px-2.5 py-1.5 font-mono text-[11px] text-ink-dim hover:text-primary hover:border-primary cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                {(
                  [
                    { id: "all", label: `All ${allRows.length}`, cls: "text-ink" },
                    { id: "immortal", label: `Immortal ${counts.immortal}`, cls: "text-ok" },
                    { id: "vulnerable", label: `Vulnerable ${counts.vulnerable}`, cls: "text-warn" },
                    { id: "endangered", label: `Endangered ${counts.endangered}`, cls: "text-danger" },
                    { id: "webseed", label: `WebSeed ${counts.webseed}`, cls: "text-info" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setHealthFilter(opt.id)}
                    className={`rounded border px-2 py-0.5 transition-colors cursor-pointer ${
                      healthFilter === opt.id
                        ? `border-primary bg-primary/15 ${opt.cls} font-semibold`
                        : `border-edge bg-panel-subtle ${opt.cls} opacity-80 hover:opacity-100`
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                <span className="mx-1 text-edge-strong">|</span>
                {(["all", "gguf", "safetensors", "parquet", "other"] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setFormatFilter(fmt)}
                    className={`rounded border px-2 py-0.5 uppercase tracking-wider transition-colors cursor-pointer ${
                      formatFilter === fmt
                        ? "border-primary bg-primary/15 text-primary font-semibold"
                        : "border-edge bg-panel-subtle text-ink-dim hover:text-ink"
                    }`}
                  >
                    {fmt === "all" ? "Any format" : fmt}
                  </button>
                ))}
              </div>
            </div>
          )}
        </header>
      )}

      {/* Loading banner */}
      {status === "connecting" && allRows.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="rounded border border-edge bg-panel/90 px-4 py-3 backdrop-blur-md">
            <LoadingLine text="Mapping live NostrFace swarm topology…" />
          </div>
        </div>
      )}

      {/* Hover Tooltip */}
      {hovered && !zenMode && (
        <div
          className="pointer-events-none fixed z-30 rounded border border-primary/50 bg-panel/95 px-3 py-2 shadow-2xl backdrop-blur-md max-w-xs"
          style={{
            left: Math.min(hovered.x + 14, window.innerWidth - 260),
            top: Math.max(hovered.y - 72, 70),
          }}
        >
          <div className="flex items-center gap-1.5 font-mono text-[10px]">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: BUCKET_HEX[hovered.node.bucket] }}
            />
            <span className="uppercase tracking-wider text-ink-faint">
              {BUCKET_LABEL[hovered.node.bucket]}
            </span>
            <span className="text-ink-faint">·</span>
            <span className="text-ok font-semibold">{hovered.node.health.seeders} S</span>
            <span className="text-warn">{hovered.node.health.leechers} L</span>
            <span className="text-ink-faint">· {humanSize(hovered.node.m.totalSize)}</span>
          </div>
          <div className="font-display text-xs font-bold text-ink truncate mt-0.5">
            {hovered.node.m.title}
          </div>
          <div className="font-mono text-[10px] text-ink-faint truncate">
            {hovered.node.m.modelId}
          </div>
        </div>
      )}

      {/* Selected Archive Inspector Card (Bottom Left) */}
      {selectedNode && !zenMode && (
        <aside className="absolute left-3 right-3 sm:right-auto bottom-3 sm:left-4 sm:bottom-4 z-20 sm:w-[400px] rounded border border-primary/55 bg-panel/92 p-4 shadow-2xl backdrop-blur-md space-y-3 select-text">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap mb-1">
                <TypeBadge type={selectedNode.m.type} />
                <Badge
                  tone={
                    selectedNode.bucket === "immortal"
                      ? "verified"
                      : selectedNode.bucket === "vulnerable"
                        ? "claimed"
                        : selectedNode.bucket === "endangered"
                          ? "danger"
                          : "info"
                  }
                >
                  {BUCKET_LABEL[selectedNode.bucket]}
                </Badge>
                {selectedLineageRelatives > 0 && (
                  <Link
                    to={`/model/${selectedNode.m.infoHashHex}#lineage`}
                    className="inline-flex items-center gap-1 font-mono text-[10px] text-primary hover:underline"
                    title="Open Model Lineage Graph"
                  >
                    <GitBranch className="w-2.5 h-2.5" aria-hidden="true" />
                    {selectedLineageRelatives} lineage {selectedLineageRelatives === 1 ? "relative" : "relatives"}
                  </Link>
                )}
                {selectedOrgSiblings > 1 && (
                  <span className="font-mono text-[10px] text-ink-faint">
                    {selectedOrgSiblings} in {selectedNode.org}
                  </span>
                )}
              </div>
              <h2 className="font-display text-base font-bold text-ink truncate">
                {selectedNode.m.title}
              </h2>
              <div className="font-mono text-[11px] text-ink-faint truncate">
                {selectedNode.m.modelId}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setTourActive(false);
                setSelectedHash(null);
              }}
              className="rounded border border-edge bg-panel-subtle p-1 text-ink-dim hover:text-ink cursor-pointer"
              aria-label="Close inspector"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Chip>{humanSize(selectedNode.m.totalSize)}</Chip>
            <Chip tone="primary">{selectedNode.health.seeders} seeders</Chip>
            <Chip tone="warn">{selectedNode.health.leechers} leechers</Chip>
            {selectedNode.m.quantization && (
              <Chip tone="primary">{selectedNode.m.quantization}</Chip>
            )}
            {selectedNode.m.formats.map((f) => (
              <Chip key={f}>{f}</Chip>
            ))}
          </div>

          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => copyText("pull", downloadCommandFor(selectedNode.m, true))}
              className="w-full flex items-center justify-between gap-2 rounded border border-edge-strong bg-panel-subtle px-2.5 py-1.5 font-mono text-[11px] text-ink hover:border-primary transition-colors cursor-pointer text-left"
              title="Copy nf pull --seed command"
            >
              <span className="truncate">
                <span className="text-primary mr-1.5">$</span>
                {downloadCommandFor(selectedNode.m, true)}
              </span>
              {copied === "pull" ? (
                <Check className="w-3.5 h-3.5 text-ok shrink-0" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-ink-faint shrink-0" />
              )}
            </button>

            {selectedNode.m.type !== "dataset" && (
              <button
                type="button"
                onClick={() => copyText("run", runCommandFor(selectedNode.m))}
                className="w-full flex items-center justify-between gap-2 rounded border border-edge bg-panel-subtle px-2.5 py-1.5 font-mono text-[11px] text-ink-dim hover:border-primary hover:text-ink transition-colors cursor-pointer text-left"
                title="Copy nf run command"
              >
                <span className="truncate inline-flex items-center gap-1.5">
                  <Terminal className="w-3 h-3 text-primary shrink-0" />
                  nf run {selectedNode.m.modelId}
                </span>
                {copied === "run" ? (
                  <Check className="w-3.5 h-3.5 text-ok shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-ink-faint shrink-0" />
                )}
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <Link
              to={`/model/${selectedNode.m.infoHashHex}`}
              className="ow-btn-primary inline-flex items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover"
            >
              Open Model Page
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </Link>
            <span className="font-mono text-[10px] text-ink-faint">
              btih:{selectedNode.m.infoHashHex.slice(0, 10)}…
            </span>
          </div>
        </aside>
      )}

      {/* Collapsible Catalog Sidebar (Bottom Right) */}
      {catalogOpen && !zenMode && (
        <aside className="absolute right-3 bottom-3 sm:right-4 sm:bottom-4 z-20 flex w-[min(calc(100%-1.5rem),21rem)] max-h-[55dvh] lg:max-h-[calc(100dvh-10rem)] flex-col overflow-hidden rounded border border-edge bg-panel/90 shadow-2xl backdrop-blur-md">
          <div className="flex items-center justify-between gap-2 border-b border-edge px-3.5 py-2.5">
            <div>
              <div className="font-display text-xs font-bold text-ink">
                Swarm Nodes ({nodes.length} active)
              </div>
              <div className="font-mono text-[10px] text-ink-faint">
                Top {MAX_INTERACTIVE_NODES} drawn · {allRows.length} in galaxy halo
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCatalogOpen(false)}
              className="rounded border border-edge bg-panel-subtle p-1 text-ink-dim hover:text-ink cursor-pointer"
              aria-label="Hide catalog sidebar"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <ul className="min-h-0 flex-1 overflow-y-auto divide-y divide-edge/60">
            {nodes.length === 0 ? (
              <li className="px-3.5 py-6 font-mono text-xs text-ink-faint text-center">
                No archives match that filter.
              </li>
            ) : (
              nodes.map((node) => {
                const isSel = selectedHash === node.m.infoHashHex.toLowerCase();
                return (
                  <li key={node.m.infoHashHex}>
                    <button
                      type="button"
                      onClick={() => {
                        setTourActive(false);
                        flyToNode(node);
                        if (window.innerWidth < 1024) setCatalogOpen(false);
                      }}
                      className={`w-full px-3.5 py-2 text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        isSel ? "bg-primary/15" : "hover:bg-panel-elevated/70"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: BUCKET_HEX[node.bucket] }}
                          />
                          <span className="font-display text-xs font-semibold text-ink truncate">
                            {node.m.title}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-ink-faint truncate pl-3.5">
                          {humanSize(node.m.totalSize)}
                          {node.m.formats[0] ? ` · ${node.m.formats[0]}` : ""}
                        </div>
                      </div>
                      <span
                        className="font-mono text-[11px] font-semibold tabular-nums shrink-0"
                        style={{ color: BUCKET_HEX[node.bucket] }}
                      >
                        {node.health.seeders > 0 ? `${node.health.seeders} S` : "WS"}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </aside>
      )}

      {/* Minimal Bottom Legend & Shortcuts */}
      {!selectedNode && !zenMode && (
        <div className="pointer-events-none absolute bottom-3 left-4 z-10 hidden sm:flex items-center gap-3 rounded border border-edge/80 bg-panel/70 backdrop-blur-md px-3 py-1.5 font-mono text-[10px] text-ink-faint">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-ok" /> Immortal
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-warn" /> Vulnerable
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-danger" /> Endangered
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-info" /> WebSeed
          </span>
          <span className="text-edge-strong">|</span>
          <span>Click node · T Tour · Space Orbit · H Zen</span>
        </div>
      )}
    </main>
  );
}
