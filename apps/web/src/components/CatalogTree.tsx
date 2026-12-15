/**
 * CatalogTree — Interactive 3D Living Lineage Forest (`/discover?view=tree`).
 *
 * Renders the entire catalog as a continuous, explorable 3D forest where each
 * model family grows as an organic tree anchored on a shared mossy valley floor:
 * - Trees with more descendants/leaves grow taller, thicker, and fuller with
 *   flaring roots, curved 3D branches, and lush bioluminescent canopies.
 * - Free-roam sweep & dive-in navigation: orbit, pan/sweep across the forest
 *   floor (right-drag / Shift+drag / WASD), zoom straight into any canopy,
 *   or click/search any tree or leaf for cinematic fly-to inspection.
 * - Batched InstancedMesh geometry + UnrealBloomPass keeps 1,400+ trees smooth,
 *   with a clean WebGL-unavailable fallback for Tor Browser Safest mode.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import {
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
  Sparkles,
  Trees,
  Wind,
  X,
} from "lucide-react";
import type { Row } from "../lib/facets";
import { catalogForest, type LineageRole } from "../lib/lineage";
import { downloadCommandFor, humanSize } from "../lib/format";
import { Badge, Chip } from "./ui";

type Forest = ReturnType<typeof catalogForest>;
type ForestTree = Forest["trees"][number];

const ROLE_HEX: Record<LineageRole | "external", string> = {
  base: "#34d399",
  derivative: "#38bdf8",
  quant: "#c084fc",
  external: "#fbbf24",
};

const ROLE_COLOR: Record<LineageRole | "external", number> = {
  base: 0x34d399,
  derivative: 0x38bdf8,
  quant: 0xc084fc,
  external: 0xfbbf24,
};

const GOLDEN_ANGLE = 2.399963229728653;
const DEFAULT_CAM_POS = new THREE.Vector3(0, 28, 56);
const DEFAULT_CAM_TARGET = new THREE.Vector3(0, 5, 0);
const TOP_SIGNPOST_TREES = 20;

interface PlacedNode {
  id: number; // >= 0 index into forest.nodes, < 0 external virtual root
  treeIdx: number;
  role: LineageRole | "external";
  pos: THREE.Vector3;
  basePos: THREE.Vector3;
  radius: number;
  heightNorm: number; // 0..1 within its tree (for wind sway)
  phase: number;
  label: string;
}

interface PlacedTree {
  treeIdx: number;
  tree: ForestTree;
  origin: THREE.Vector3;
  height: number;
  trunkRadius: number;
  canopyRadius: number;
  leafCount: number;
  totalSeeders: number;
  rootLabel: string;
  nodeIndices: number[]; // indices into placedNodes
}

interface BranchSegment {
  from: THREE.Vector3;
  to: THREE.Vector3;
  radiusBottom: number;
  radiusTop: number;
  color: number;
  treeIdx: number;
  isBranch: boolean;
}

interface FoliageCluster {
  pos: THREE.Vector3;
  basePos: THREE.Vector3;
  scale: number;
  color: number;
  treeIdx: number;
  heightNorm: number;
  phase: number;
}

interface ForestGeometryPlan {
  trees: PlacedTree[];
  nodes: PlacedNode[];
  nodeByForestId: Map<number, number>; // forest node idx -> placedNode idx
  segments: BranchSegment[];
  foliage: FoliageCluster[];
  maxRadius: number;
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

function groundHeight(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  const valley = Math.min(2.4, (dist * dist) * 0.00014);
  const undulation = Math.sin(x * 0.045) * Math.cos(z * 0.045) * 0.55;
  return valley + undulation;
}

function shortModelName(modelId: string, maxLen = 26): string {
  const clean = modelId.replace(/\/+$/, "");
  const tail = clean.split("/").pop() || clean;
  if (tail.length <= maxLen) return tail;
  return `${tail.slice(0, Math.floor(maxLen / 2) - 1)}…${tail.slice(-(Math.floor(maxLen / 2) - 1))}`;
}

function detectWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

function makeLabelSprite(
  text: string,
  accentHex: string,
  subText?: string,
  scaleFactor = 1,
): { sprite: THREE.Sprite; tex: THREE.CanvasTexture; mat: THREE.SpriteMaterial } {
  const canvas = document.createElement("canvas");
  const dpr = 2;
  const w = 380;
  const h = subText ? 68 : 48;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);

  ctx.fillStyle = "rgba(4, 15, 20, 0.84)";
  ctx.strokeStyle = `${accentHex}99`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(6, 4, w - 12, h - 8, 7);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.arc(20, subText ? 24 : 24, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = "600 16px 'JetBrains Mono', ui-monospace, monospace";
  ctx.fillStyle = "#ecfdf5";
  ctx.textBaseline = "middle";
  ctx.fillText(shortModelName(text, 28), 32, subText ? 24 : 25);

  if (subText) {
    ctx.font = "500 12px 'JetBrains Mono', ui-monospace, monospace";
    ctx.fillStyle = "#94a3b8";
    ctx.fillText(subText, 32, 46);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(5.6 * scaleFactor, (subText ? 1.0 : 0.72) * scaleFactor, 1);
  return { sprite, tex, mat };
}

/**
 * Lay out every family tree on a continuous mossy valley floor.
 * Larger families (more leaves) grow taller, thicker, stronger, and claim wider clearings.
 */
function buildForestPlan(
  forest: Forest,
  seederMap: Map<string, number>,
  familiesOnly: boolean,
): ForestGeometryPlan {
  const sourceTrees = familiesOnly
    ? forest.trees.filter((t) => t.ids.length > 1 || Boolean(t.external))
    : forest.trees;
  const activeTrees = sourceTrees.length > 0 ? sourceTrees : forest.trees;

  const placedTrees: PlacedTree[] = [];
  const placedNodes: PlacedNode[] = [];
  const nodeByForestId = new Map<number, number>();
  const segments: BranchSegment[] = [];
  const foliage: FoliageCluster[] = [];

  // Place trees in a non-overlapping organic Fibonacci grove spiral.
  // Biggest multi-leaf ancient trees occupy the sunlit central clearing;
  // medium trees form the mid-grove; saplings blanket the outer twilight woodland.
  const placedCircles: { x: number; z: number; r: number }[] = [];
  let maxRadius = 24;

  activeTrees.forEach((tree, treeIdx) => {
    const leafCount = tree.ids.length;
    const seedKey = tree.external || forest.nodes[tree.id].m.infoHashHex;
    const uAngle = seededUnit(seedKey, 1);
    const uJitter = seededUnit(seedKey, 2);

    let totalSeeders = 0;
    for (const id of tree.ids) {
      totalSeeders += seederMap.get(forest.nodes[id].m.infoHashHex.toLowerCase()) ?? 0;
    }

    // Organic growth curve: more leaves = dramatically taller, thicker, wider canopy!
    const growth = Math.log2(leafCount + 1); // 1 leaf -> 1.0, 3 -> 2.0, 5 -> 2.58, 13 -> 3.81
    const seederBoost = Math.min(1.6, Math.log10(totalSeeders + 1) * 0.65);
    const height =
      leafCount === 1
        ? 1.9 + uJitter * 1.1 + seederBoost * 0.4
        : 3.4 + Math.pow(leafCount, 0.56) * 2.5 + seederBoost;
    const trunkRadius =
      leafCount === 1
        ? 0.065 + uJitter * 0.025
        : 0.13 + Math.pow(leafCount, 0.46) * 0.14;
    const canopyRadius =
      leafCount === 1
        ? 0.55 + uJitter * 0.2
        : 1.55 + Math.pow(leafCount, 0.55) * 1.15;

    // Footprint radius needed so adjacent canopies breathe organically
    const minClearance = leafCount === 1 ? 2.1 : canopyRadius * 1.65 + 1.8;

    let gx = 0;
    let gz = 0;
    if (treeIdx > 0) {
      // Start searching along Fibonacci spiral; expand until clear of neighbors
      let spiralR =
        leafCount > 1
          ? 4.2 + Math.sqrt(treeIdx) * 4.9
          : Math.max(26, Math.sqrt(treeIdx) * 3.15);
      const baseTheta = treeIdx * GOLDEN_ANGLE + (uAngle - 0.5) * 0.35;
      for (let attempt = 0; attempt < 28; attempt++) {
        const theta = baseTheta + attempt * 0.42;
        const candX = Math.cos(theta) * spiralR;
        const candZ = Math.sin(theta) * spiralR;
        let collides = false;
        // Check against recent/large trees
        const checkLimit = Math.min(placedCircles.length, leafCount > 1 ? placedCircles.length : 120);
        for (let c = 0; c < checkLimit; c++) {
          const other = placedCircles[c];
          const minDist = other.r + minClearance;
          const dx = candX - other.x;
          const dz = candZ - other.z;
          if (dx * dx + dz * dz < minDist * minDist) {
            collides = true;
            break;
          }
        }
        if (!collides) {
          gx = candX;
          gz = candZ;
          break;
        }
        spiralR += leafCount > 1 ? 2.4 : 1.5;
        gx = Math.cos(theta) * spiralR;
        gz = Math.sin(theta) * spiralR;
      }
    }

    placedCircles.push({ x: gx, z: gz, r: minClearance });
    maxRadius = Math.max(maxRadius, Math.hypot(gx, gz) + canopyRadius + 4);

    const gy = groundHeight(gx, gz);
    const origin = new THREE.Vector3(gx, gy, gz);
    const rootLabel = tree.external || forest.nodes[tree.id].m.modelId;

    // 1. Build gently curved, tapered 3D trunk (3 segments for bigger trees, 2 for saplings)
    const trunkCrownHeight = leafCount === 1 ? height : height * 0.56;
    const leanX = (seededUnit(seedKey, 3) - 0.5) * (leafCount === 1 ? 0.35 : 0.65);
    const leanZ = (seededUnit(seedKey, 4) - 0.5) * (leafCount === 1 ? 0.35 : 0.65);
    const trunkSegs = leafCount >= 3 ? 3 : 2;
    const trunkPoints: THREE.Vector3[] = [];
    for (let s = 0; s <= trunkSegs; s++) {
      const f = s / trunkSegs;
      const curve = Math.sin(f * Math.PI * 0.75);
      trunkPoints.push(
        new THREE.Vector3(
          gx + leanX * curve,
          gy + trunkCrownHeight * f,
          gz + leanZ * curve,
        ),
      );
    }

    const barkColor =
      leafCount >= 6 ? 0x264d42 : leafCount >= 2 ? 0x1d3f39 : 0x17312e;
    for (let s = 0; s < trunkSegs; s++) {
      const t0 = s / trunkSegs;
      const t1 = (s + 1) / trunkSegs;
      segments.push({
        from: trunkPoints[s],
        to: trunkPoints[s + 1],
        radiusBottom: trunkRadius * (1 - t0 * 0.48),
        radiusTop: trunkRadius * (1 - t1 * 0.48),
        color: barkColor,
        treeIdx,
        isBranch: false,
      });
    }

    // 2. Flaring surface root buttresses on strong multi-leaf trees
    if (leafCount >= 3) {
      const rootCount = Math.min(6, 3 + Math.floor(growth));
      for (let r = 0; r < rootCount; r++) {
        const ang = (r / rootCount) * Math.PI * 2 + uAngle * 2;
        const reach = trunkRadius * 3.8 + canopyRadius * 0.22;
        const rx = gx + Math.cos(ang) * reach;
        const rz = gz + Math.sin(ang) * reach;
        const ry = groundHeight(rx, rz) - 0.12;
        const start = new THREE.Vector3(
          gx + Math.cos(ang) * trunkRadius * 0.45,
          gy + trunkCrownHeight * 0.22,
          gz + Math.sin(ang) * trunkRadius * 0.45,
        );
        const end = new THREE.Vector3(rx, ry, rz);
        segments.push({
          from: start,
          to: end,
          radiusBottom: trunkRadius * 0.46,
          radiusTop: trunkRadius * 0.14,
          color: 0x1b3a33,
          treeIdx,
          isBranch: false,
        });
      }
    }

    const crownTop = trunkPoints[trunkPoints.length - 1];
    const treeNodeIndices: number[] = [];
    const localPos = new Map<number, THREE.Vector3>();

    // Helper to register a node in the 3D scene
    const addPlacedNode = (
      id: number,
      role: LineageRole | "external",
      pos: THREE.Vector3,
      heightNorm: number,
      label: string,
      radius: number,
    ) => {
      const pIdx = placedNodes.length;
      placedNodes.push({
        id,
        treeIdx,
        role,
        pos: pos.clone(),
        basePos: pos.clone(),
        radius,
        heightNorm,
        phase: treeIdx * 0.73 + pIdx * 0.31,
        label,
      });
      treeNodeIndices.push(pIdx);
      if (id >= 0) nodeByForestId.set(id, pIdx);
      localPos.set(id, pos);
    };

    // Place root node (or external virtual root) at crown fork
    const rootId = tree.external ? -1 - treeIdx : tree.id;
    const rootRole: LineageRole | "external" = tree.external
      ? "external"
      : forest.nodes[tree.id].role;
    const rootNodeRadius =
      leafCount === 1
        ? 0.24 + seederBoost * 0.06
        : Math.min(0.68, 0.32 + Math.log2(leafCount + 1) * 0.1);
    addPlacedNode(rootId, rootRole, crownTop, leafCount === 1 ? 1 : 0.45, rootLabel, rootNodeRadius);

    // Saplings get a soft glowing leaf bud halo
    if (leafCount === 1) {
      foliage.push({
        pos: crownTop.clone().add(new THREE.Vector3(0, 0.16, 0)),
        basePos: crownTop.clone().add(new THREE.Vector3(0, 0.16, 0)),
        scale: 0.46 + uJitter * 0.18,
        color: ROLE_COLOR[rootRole],
        treeIdx,
        heightNorm: 1,
        phase: treeIdx * 0.73,
      });
    } else {
      // Multi-leaf trees: group children by parent and fan them in 3D golden-angle whorls!
      const childrenByParent = new Map<number, number[]>();
      for (const nid of tree.ids) {
        if (nid === rootId) continue;
        const p = forest.nodes[nid].parent < 0 ? rootId : forest.nodes[nid].parent;
        let list = childrenByParent.get(p);
        if (!list) {
          list = [];
          childrenByParent.set(p, list);
        }
        list.push(nid);
      }

      // Breadth-first placement from root outward & upward into the canopy
      const queue: number[] = [rootId];
      const maxDepth = Math.max(1, tree.depth);

      // Add a lush central crown heart canopy cluster
      foliage.push({
        pos: crownTop.clone().add(new THREE.Vector3(0, height * 0.16, 0)),
        basePos: crownTop.clone().add(new THREE.Vector3(0, height * 0.16, 0)),
        scale: canopyRadius * 0.48,
        color: 0x10b981,
        treeIdx,
        heightNorm: 0.65,
        phase: treeIdx * 0.73,
      });

      while (queue.length > 0) {
        const parentId = queue.shift()!;
        const kids = childrenByParent.get(parentId);
        if (!kids || kids.length === 0) continue;
        const parentPos = localPos.get(parentId) ?? crownTop;
        const parentDepth = parentId < 0 ? 0 : forest.nodes[parentId].depth;

        kids.forEach((childId, kIdx) => {
          const n = forest.nodes[childId];
          const depthFrac = Math.min(1, n.depth / maxDepth);
          const count = kids.length;

          // Distribute limbs in 360° around parent with organic elevation dome
          const ringAngle =
            (kIdx / count) * Math.PI * 2 +
            parentDepth * 1.15 +
            uAngle * Math.PI * 2;
          const layerFrac = count > 6 ? (kIdx % 2 === 0 ? 1.0 : 0.68) : 1.0;
          const radialSpan =
            (parentId === rootId ? canopyRadius : canopyRadius * 0.58) *
            layerFrac *
            (0.84 + seededUnit(n.m.infoHashHex, 5) * 0.32);
          const rise =
            (height * 0.46) / maxDepth *
            (0.75 + (1 - layerFrac * 0.35) * 0.5 + seededUnit(n.m.infoHashHex, 6) * 0.35);

          const childPos = new THREE.Vector3(
            parentPos.x + Math.cos(ringAngle) * radialSpan,
            parentPos.y + rise,
            parentPos.z + Math.sin(ringAngle) * radialSpan,
          );

          // Arching 2-segment organic 3D branch from parentPos -> mid -> childPos
          const mid = parentPos.clone().lerp(childPos, 0.52);
          mid.y += rise * 0.24; // gentle upward natural arch
          const bRad = Math.max(0.032, trunkRadius * (0.44 - depthFrac * 0.18));
          const branchColor = n.inferred ? 0x265b63 : 0x2d6e5a;

          segments.push({
            from: parentPos,
            to: mid,
            radiusBottom: bRad,
            radiusTop: bRad * 0.68,
            color: branchColor,
            treeIdx,
            isBranch: true,
          });
          segments.push({
            from: mid,
            to: childPos,
            radiusBottom: bRad * 0.68,
            radiusTop: bRad * 0.38,
            color: branchColor,
            treeIdx,
            isBranch: true,
          });

          const childSeeders = seederMap.get(n.m.infoHashHex.toLowerCase()) ?? 0;
          const leafRadius =
            0.22 +
            Math.min(0.18, Math.log10(childSeeders + 1) * 0.08) +
            (n.role === "derivative" ? 0.05 : 0);

          addPlacedNode(
            childId,
            n.role,
            childPos,
            0.55 + depthFrac * 0.45,
            n.m.modelId,
            leafRadius,
          );

          // Lush translucent foliage cloud around each branch tip!
          foliage.push({
            pos: childPos.clone().add(new THREE.Vector3(0, 0.12, 0)),
            basePos: childPos.clone().add(new THREE.Vector3(0, 0.12, 0)),
            scale: 0.68 + Math.min(0.65, growth * 0.18) + seededUnit(n.m.infoHashHex, 7) * 0.28,
            color: ROLE_COLOR[n.role],
            treeIdx,
            heightNorm: 0.6 + depthFrac * 0.4,
            phase: treeIdx * 0.73 + childId * 0.19,
          });

          queue.push(childId);
        });
      }
    }

    placedTrees.push({
      treeIdx,
      tree,
      origin,
      height,
      trunkRadius,
      canopyRadius,
      leafCount,
      totalSeeders,
      rootLabel,
      nodeIndices: treeNodeIndices,
    });
  });

  return {
    trees: placedTrees,
    nodes: placedNodes,
    nodeByForestId,
    segments,
    foliage,
    maxRadius,
  };
}

export default function CatalogTree({ rows }: { rows: Row[] }) {
  const [params] = useSearchParams();
  const [webglOk] = useState(detectWebGL);
  const [familiesOnly, setFamiliesOnly] = useState(false);
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [windOn, setWindOn] = useState(() =>
    typeof window !== "undefined"
      ? !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : true,
  );
  const [tourActive, setTourActive] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [grovesOpen, setGrovesOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true,
  );
  const [hovered, setHovered] = useState<{
    node: PlacedNode;
    tree: PlacedTree;
    x: number;
    y: number;
  } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const originPrefix =
    import.meta.env.DEV && params.get("catalog") === "public"
      ? "https://nostrface.co"
      : "";

  const forest = useMemo(() => catalogForest(rows.map((r) => r.m)), [rows]);

  const seederMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rows) {
      map.set(r.m.infoHashHex.toLowerCase(), r.health.seeders);
    }
    return map;
  }, [rows]);

  const multiNodeCount = useMemo(
    () => forest.trees.filter((t) => t.ids.length > 1 || Boolean(t.external)).length,
    [forest],
  );

  const plan = useMemo(
    () => buildForestPlan(forest, seederMap, familiesOnly),
    [forest, seederMap, familiesOnly],
  );

  const term = query.trim().toLowerCase();
  const matchedForestIds = useMemo(() => {
    if (!term) return null;
    const set = new Set<number>();
    forest.nodes.forEach((n, idx) => {
      if (n.m.modelId.toLowerCase().includes(term)) set.add(idx);
    });
    return set;
  }, [forest, term]);

  const matchedTrees = useMemo(() => {
    if (!term) return plan.trees;
    return plan.trees.filter(
      (pt) =>
        pt.rootLabel.toLowerCase().includes(term) ||
        pt.tree.ids.some((id) => matchedForestIds?.has(id)),
    );
  }, [plan.trees, term, matchedForestIds]);

  const selectedPlacedNode = useMemo(() => {
    if (!selectedHash) return null;
    const targetHash = selectedHash.toLowerCase();
    return (
      plan.nodes.find(
        (pn) =>
          pn.id >= 0 && forest.nodes[pn.id].m.infoHashHex.toLowerCase() === targetHash,
      ) ?? null
    );
  }, [selectedHash, plan.nodes, forest.nodes]);

  const selectedTree = useMemo(() => {
    if (!selectedPlacedNode) return null;
    return plan.trees[selectedPlacedNode.treeIdx] ?? null;
  }, [selectedPlacedNode, plan.trees]);

  // Camera & refs for Three.js scene
  const containerRef = useRef<HTMLDivElement>(null);
  const flyTargetRef = useRef<THREE.Vector3 | null>(null);
  const flyCamPosRef = useRef<THREE.Vector3 | null>(null);
  const windOnRef = useRef(windOn);
  windOnRef.current = windOn;
  const selectedTreeIdxRef = useRef<number | null>(selectedTree?.treeIdx ?? null);
  selectedTreeIdxRef.current = selectedTree?.treeIdx ?? null;
  const selectedPlacedIdxRef = useRef<number | null>(
    selectedPlacedNode ? plan.nodes.indexOf(selectedPlacedNode) : null,
  );
  selectedPlacedIdxRef.current = selectedPlacedNode
    ? plan.nodes.indexOf(selectedPlacedNode)
    : null;
  const matchedTreeIdxSetRef = useRef<Set<number> | null>(null);
  matchedTreeIdxSetRef.current = term
    ? new Set(matchedTrees.map((t) => t.treeIdx))
    : null;

  const flyToTree = useCallback(
    (pt: PlacedTree, focusNode?: PlacedNode) => {
      const targetPos = focusNode
        ? focusNode.basePos.clone()
        : new THREE.Vector3(
            pt.origin.x,
            pt.origin.y + pt.height * 0.58,
            pt.origin.z,
          );
      flyTargetRef.current = targetPos;

      // Angle camera gracefully outward from center so the tree fills the frame
      const outward = new THREE.Vector3(pt.origin.x, 0, pt.origin.z);
      if (outward.lengthSq() < 0.01) outward.set(0.35, 0, 1);
      outward.normalize();
      const side = new THREE.Vector3(-outward.z, 0, outward.x);
      const dist = focusNode
        ? Math.max(6.5, pt.canopyRadius * 1.45)
        : Math.max(9.5, pt.height * 1.25 + pt.canopyRadius * 1.15);

      flyCamPosRef.current = targetPos
        .clone()
        .addScaledVector(outward, dist * 0.88)
        .addScaledVector(side, dist * 0.36)
        .add(new THREE.Vector3(0, Math.max(3.2, pt.height * 0.35), 0));

      const focusForestId =
        focusNode && focusNode.id >= 0 ? focusNode.id : pt.tree.id;
      setSelectedHash(forest.nodes[focusForestId].m.infoHashHex);
    },
    [forest.nodes],
  );

  const resetCamera = useCallback(() => {
    setTourActive(false);
    setSelectedHash(null);
    flyTargetRef.current = DEFAULT_CAM_TARGET.clone();
    flyCamPosRef.current = DEFAULT_CAM_POS.clone();
  }, []);

  // Autopilot Cinematic Tour across top multi-leaf flagship trees
  useEffect(() => {
    if (!tourActive || plan.trees.length === 0) return;
    const pool = plan.trees.slice(0, Math.min(20, plan.trees.length));
    let idx = Math.max(
      0,
      selectedTree ? pool.findIndex((t) => t.treeIdx === selectedTree.treeIdx) : 0,
    );
    flyToTree(pool[idx]);
    const id = window.setInterval(() => {
      idx = (idx + 1) % pool.length;
      flyToTree(pool[idx]);
    }, 6200);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourActive, plan.trees]);

  // Global keyboard shortcuts (R reset, T tour, H zen, Esc clear)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) {
        return;
      }
      if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        resetCamera();
      } else if (e.key === "t" || e.key === "T") {
        e.preventDefault();
        setTourActive((v) => !v);
      } else if (e.key === "h" || e.key === "H") {
        e.preventDefault();
        setZenMode((v) => !v);
      } else if (e.key === "Escape") {
        setTourActive(false);
        setSelectedHash(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [resetCamera]);

  // Main Three.js WebGL Forest Scene
  useEffect(() => {
    if (!webglOk || !containerRef.current || plan.trees.length === 0) return;
    const container = containerRef.current;
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);
    const disposables: { dispose: () => void }[] = [];

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x040b0e);
    scene.fog = new THREE.FogExp2(0x040b0e, 0.0085);

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.25, 420);
    camera.position.copy(DEFAULT_CAM_POS);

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

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.42,
      0.55,
      0.38,
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(DEFAULT_CAM_TARGET);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.enablePan = true;
    controls.screenSpacePanning = false; // pan smoothly parallel to forest floor!
    controls.panSpeed = 1.15;
    controls.rotateSpeed = 0.72;
    controls.minDistance = 4;
    controls.maxDistance = Math.max(130, plan.maxRadius * 1.35);
    controls.minPolarAngle = 0.14;
    controls.maxPolarAngle = Math.PI * 0.485; // never clip beneath the valley floor
    controls.update();

    const onControlStart = () => {
      flyTargetRef.current = null;
      flyCamPosRef.current = null;
      setTourActive(false);
    };
    controls.addEventListener("start", onControlStart);

    // Lighting — twilight moonlight + warm emerald bounce from the forest clearing
    scene.add(new THREE.AmbientLight(0x284e57, 1.35));
    const moon = new THREE.DirectionalLight(0xa7f3d0, 1.6);
    moon.position.set(35, 65, 28);
    scene.add(moon);
    const rim = new THREE.DirectionalLight(0x38bdf8, 0.7);
    rim.position.set(-45, 25, -40);
    scene.add(rim);
    const clearingGlow = new THREE.PointLight(0x34d399, 2.2, 65, 1.4);
    clearingGlow.position.set(0, 14, 0);
    scene.add(clearingGlow);

    // 1. Undulating mossy valley forest floor
    const floorSize = Math.max(260, plan.maxRadius * 2.5);
    const floorGeo = new THREE.PlaneGeometry(floorSize, floorSize, 64, 64);
    floorGeo.rotateX(-Math.PI / 2);
    const floorPos = floorGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < floorPos.count; i++) {
      const x = floorPos.getX(i);
      const z = floorPos.getZ(i);
      floorPos.setY(i, groundHeight(x, z) - 0.06);
    }
    floorGeo.computeVertexNormals();
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x061519,
      roughness: 0.94,
      metalness: 0.08,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    scene.add(floorMesh);
    disposables.push(floorGeo, floorMat);

    // Subtle glowing concentric grove clearing rings on the valley floor
    for (const r of [12, 26, 44, 68, 96]) {
      if (r > plan.maxRadius * 1.15) continue;
      const pts: THREE.Vector3[] = [];
      const steps = 96;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        pts.push(new THREE.Vector3(x, groundHeight(x, z) + 0.04, z));
      }
      const rGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const rMat = new THREE.LineBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: r <= 26 ? 0.16 : 0.08,
      });
      scene.add(new THREE.Line(rGeo, rMat));
      disposables.push(rGeo, rMat);
    }

    // 2. Glowing root moss puddles beneath multi-leaf trees
    const bigTrees = plan.trees.filter((t) => t.leafCount >= 2);
    if (bigTrees.length > 0) {
      const puddleGeo = new THREE.CircleGeometry(1, 20);
      puddleGeo.rotateX(-Math.PI / 2);
      const puddleMat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.13,
        depthWrite: false,
      });
      const puddleMesh = new THREE.InstancedMesh(puddleGeo, puddleMat, bigTrees.length);
      const dummy = new THREE.Object3D();
      bigTrees.forEach((pt, idx) => {
        dummy.position.set(pt.origin.x, pt.origin.y + 0.05, pt.origin.z);
        const rad = pt.canopyRadius * 0.95;
        dummy.scale.set(rad, 1, rad);
        dummy.updateMatrix();
        puddleMesh.setMatrixAt(idx, dummy.matrix);
      });
      puddleMesh.instanceMatrix.needsUpdate = true;
      scene.add(puddleMesh);
      disposables.push(puddleGeo, puddleMat);
    }

    // 3. Instanced tapered 3D trunks, root flares, and curved limbs
    const segGeo = new THREE.CylinderGeometry(0.68, 1.0, 1, 7, 1, false);
    const segMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.12,
    });
    const segMesh = new THREE.InstancedMesh(
      segGeo,
      segMat,
      Math.max(1, plan.segments.length),
    );
    const upVec = new THREE.Vector3(0, 1, 0);
    const dirVec = new THREE.Vector3();
    const midVec = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scaleVec = new THREE.Vector3();
    const mat4 = new THREE.Matrix4();
    const colorTmp = new THREE.Color();

    plan.segments.forEach((seg, idx) => {
      dirVec.subVectors(seg.to, seg.from);
      const len = Math.max(0.001, dirVec.length());
      midVec.addVectors(seg.from, seg.to).multiplyScalar(0.5);
      quat.setFromUnitVectors(upVec, dirVec.normalize());
      scaleVec.set(seg.radiusBottom, len, seg.radiusBottom);
      mat4.compose(midVec, quat, scaleVec);
      segMesh.setMatrixAt(idx, mat4);
      colorTmp.setHex(seg.color);
      segMesh.setColorAt(idx, colorTmp);
    });
    segMesh.instanceMatrix.needsUpdate = true;
    if (segMesh.instanceColor) segMesh.instanceColor.needsUpdate = true;
    scene.add(segMesh);
    disposables.push(segGeo, segMat);

    // 3b. Subtle glowing bioluminescent sap veins along all branches
    const branchSegs = plan.segments.filter((s) => s.isBranch);
    if (branchSegs.length > 0) {
      const veinPos = new Float32Array(branchSegs.length * 6);
      branchSegs.forEach((s, i) => {
        veinPos[i * 6] = s.from.x;
        veinPos[i * 6 + 1] = s.from.y;
        veinPos[i * 6 + 2] = s.from.z;
        veinPos[i * 6 + 3] = s.to.x;
        veinPos[i * 6 + 4] = s.to.y;
        veinPos[i * 6 + 5] = s.to.z;
      });
      const veinGeo = new THREE.BufferGeometry();
      veinGeo.setAttribute("position", new THREE.BufferAttribute(veinPos, 3));
      const veinMat = new THREE.LineBasicMaterial({
        color: 0x6ee7b7,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      scene.add(new THREE.LineSegments(veinGeo, veinMat));
      disposables.push(veinGeo, veinMat);
    }

    // 4. Translucent organic foliage crowns (makes bigger trees look genuinely lush!)
    const folGeo = new THREE.IcosahedronGeometry(1, 1);
    const folMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x064e3b,
      emissiveIntensity: 0.35,
      roughness: 0.85,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const folMesh = new THREE.InstancedMesh(
      folGeo,
      folMat,
      Math.max(1, plan.foliage.length),
    );
    const folDummy = new THREE.Object3D();
    plan.foliage.forEach((f, idx) => {
      folDummy.position.copy(f.pos);
      folDummy.scale.set(f.scale * 1.15, f.scale * 0.72, f.scale * 1.15);
      folDummy.rotation.set(0, f.phase, 0);
      folDummy.updateMatrix();
      folMesh.setMatrixAt(idx, folDummy.matrix);
      colorTmp.setHex(f.color);
      folMesh.setColorAt(idx, colorTmp);
    });
    folMesh.instanceMatrix.needsUpdate = true;
    if (folMesh.instanceColor) folMesh.instanceColor.needsUpdate = true;
    scene.add(folMesh);
    disposables.push(folGeo, folMat);

    // 5. Interactive glowing leaf/model nodes (InstancedMesh for crisp raycasting & 60fps sway)
    const leafGeo = new THREE.SphereGeometry(1, 14, 12);
    const leafMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const leafMesh = new THREE.InstancedMesh(
      leafGeo,
      leafMat,
      Math.max(1, plan.nodes.length),
    );
    const leafDummy = new THREE.Object3D();
    plan.nodes.forEach((pn, idx) => {
      leafDummy.position.copy(pn.pos);
      leafDummy.scale.setScalar(pn.radius);
      leafDummy.updateMatrix();
      leafMesh.setMatrixAt(idx, leafDummy.matrix);
      colorTmp.setHex(ROLE_COLOR[pn.role]);
      leafMesh.setColorAt(idx, colorTmp);
    });
    leafMesh.instanceMatrix.needsUpdate = true;
    if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
    scene.add(leafMesh);
    disposables.push(leafGeo, leafMat);

    // 6. Starfield twilight dome + rising bioluminescent fireflies
    const starCount = 700;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = seededUnit("stars", i);
      const v = seededUnit("stars-v", i);
      const theta = u * Math.PI * 2;
      const phi = Math.acos(0.15 + v * 0.85);
      const r = 185 + seededUnit("stars-r", i) * 75;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xa7f3d0,
      size: 0.75,
      transparent: true,
      opacity: 0.55,
      sizeAttenuation: true,
    });
    scene.add(new THREE.Points(starGeo, starMat));
    disposables.push(starGeo, starMat);

    const fireflyCount = 320;
    const ffPos = new Float32Array(fireflyCount * 3);
    const ffMeta: { baseX: number; baseZ: number; speed: number; phase: number; maxH: number }[] = [];
    const ffSpread = Math.min(95, plan.maxRadius * 0.9);
    for (let i = 0; i < fireflyCount; i++) {
      const a = seededUnit("ff-a", i) * Math.PI * 2;
      const r = Math.sqrt(seededUnit("ff-r", i)) * ffSpread;
      const bx = Math.cos(a) * r;
      const bz = Math.sin(a) * r;
      const maxH = 4 + seededUnit("ff-h", i) * 14;
      ffMeta.push({
        baseX: bx,
        baseZ: bz,
        speed: 0.25 + seededUnit("ff-s", i) * 0.45,
        phase: seededUnit("ff-p", i) * Math.PI * 2,
        maxH,
      });
      ffPos[i * 3] = bx;
      ffPos[i * 3 + 1] = groundHeight(bx, bz) + 1;
      ffPos[i * 3 + 2] = bz;
    }
    const ffGeo = new THREE.BufferGeometry();
    ffGeo.setAttribute("position", new THREE.BufferAttribute(ffPos, 3));
    const ffMat = new THREE.PointsMaterial({
      color: 0x6ee7b7,
      size: 0.36,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    scene.add(new THREE.Points(ffGeo, ffMat));
    disposables.push(ffGeo, ffMat);

    // 7. Landmark floating 3D signposts above the top ancient flagship trees
    const signpostEntries: { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; anchor: THREE.Vector3 }[] = [];
    const landmarkTrees = plan.trees.filter((t) => t.leafCount >= 2).slice(0, TOP_SIGNPOST_TREES);
    for (const pt of landmarkTrees) {
      const sub = `${pt.leafCount} archive${pt.leafCount === 1 ? "" : "s"}${pt.totalSeeders > 0 ? ` · ${pt.totalSeeders} S` : ""}`;
      const { sprite, tex, mat } = makeLabelSprite(
        pt.rootLabel,
        pt.tree.external ? ROLE_HEX.external : ROLE_HEX.base,
        sub,
        1.05,
      );
      const anchor = new THREE.Vector3(
        pt.origin.x,
        pt.origin.y + pt.height + 1.5,
        pt.origin.z,
      );
      sprite.position.copy(anchor);
      scene.add(sprite);
      signpostEntries.push({ sprite, mat, anchor });
      disposables.push(tex, mat);
    }

    // 8. Selection beacon ring (at focused tree base) + leaf reticle
    const beaconGeo = new THREE.RingGeometry(0.92, 1.08, 48);
    beaconGeo.rotateX(-Math.PI / 2);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const beaconRing = new THREE.Mesh(beaconGeo, beaconMat);
    beaconRing.visible = false;
    scene.add(beaconRing);
    disposables.push(beaconGeo, beaconMat);

    const reticleGeo = new THREE.RingGeometry(1.35, 1.62, 32);
    const reticleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
    });
    const reticle = new THREE.Mesh(reticleGeo, reticleMat);
    reticle.visible = false;
    scene.add(reticle);
    disposables.push(reticleGeo, reticleMat);

    // Dynamic focused-tree branch labels group (rebuilt only when selected tree changes)
    const focusedLabelsGroup = new THREE.Group();
    scene.add(focusedLabelsGroup);
    let focusedLabelTreeIdx: number | null = null;
    let focusedLabelDisposables: { dispose: () => void }[] = [];

    const rebuildFocusedLabels = (treeIdx: number | null) => {
      if (focusedLabelTreeIdx === treeIdx) return;
      focusedLabelTreeIdx = treeIdx;
      focusedLabelsGroup.clear();
      for (const d of focusedLabelDisposables) d.dispose();
      focusedLabelDisposables = [];
      if (treeIdx === null) return;
      const pt = plan.trees[treeIdx];
      if (!pt) return;
      // Show floating labels for up to 16 nodes in the focused tree
      for (const pIdx of pt.nodeIndices.slice(0, 16)) {
        const pn = plan.nodes[pIdx];
        const { sprite, tex, mat } = makeLabelSprite(
          pn.label,
          ROLE_HEX[pn.role],
          undefined,
          0.74,
        );
        sprite.position.copy(pn.pos).add(new THREE.Vector3(0, pn.radius + 0.65, 0));
        focusedLabelsGroup.add(sprite);
        focusedLabelDisposables.push(tex, mat);
      }
    };

    // Raycasting for hover & click-to-fly
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let lastHoverIdx = -1;

    const pickNode = (clientX: number, clientY: number): number => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const leafHits = raycaster.intersectObject(leafMesh, false);
      if (leafHits.length > 0 && leafHits[0].instanceId !== undefined) {
        return leafHits[0].instanceId;
      }
      // Also allow clicking a tree's trunk or canopy foliage to select its root!
      const trunkHits = raycaster.intersectObject(segMesh, false);
      if (trunkHits.length > 0 && trunkHits[0].instanceId !== undefined) {
        const seg = plan.segments[trunkHits[0].instanceId];
        if (seg) return plan.trees[seg.treeIdx]?.nodeIndices[0] ?? -1;
      }
      const folHits = raycaster.intersectObject(folMesh, false);
      if (folHits.length > 0 && folHits[0].instanceId !== undefined) {
        const fol = plan.foliage[folHits[0].instanceId];
        if (fol) return plan.trees[fol.treeIdx]?.nodeIndices[0] ?? -1;
      }
      return -1;
    };

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      const idx = pickNode(e.clientX, e.clientY);
      renderer.domElement.style.cursor = idx >= 0 ? "pointer" : "grab";
      if (idx >= 0) {
        const pn = plan.nodes[idx];
        const pt = plan.trees[pn.treeIdx];
        if (idx !== lastHoverIdx) {
          lastHoverIdx = idx;
        }
        setHovered({ node: pn, tree: pt, x: e.clientX, y: e.clientY });
      } else if (lastHoverIdx !== -1) {
        lastHoverIdx = -1;
        setHovered(null);
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const idx = pickNode(e.clientX, e.clientY);
      if (idx >= 0) {
        const pn = plan.nodes[idx];
        const pt = plan.trees[pn.treeIdx];
        setTourActive(false);
        flyToTree(pt, pn);
      }
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    // WASD / Arrow keyboard smooth sweeping across the forest floor
    const keysDown = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (["w", "a", "s", "d", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        keysDown.add(e.key.toLowerCase());
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysDown.delete(e.key.toLowerCase());
    };
    const onBlur = () => keysDown.clear();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    // Resize observer
    const ro = new ResizeObserver(() => {
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 320);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer.setSize(w, h);
    });
    ro.observe(container);

    // Animation loop
    let rafId = 0;
    let windTime = 0;
    let lastTs = performance.now();
    const forwardVec = new THREE.Vector3();
    const rightVec = new THREE.Vector3();
    const moveVec = new THREE.Vector3();
    let prevSearchKey = "";

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      if (windOnRef.current) windTime += dt;

      // Smooth WASD / arrow forest floor sweeping
      if (keysDown.size > 0) {
        flyTargetRef.current = null;
        flyCamPosRef.current = null;
        setTourActive(false);
        camera.getWorldDirection(forwardVec);
        forwardVec.y = 0;
        if (forwardVec.lengthSq() > 0.0001) forwardVec.normalize();
        rightVec.crossVectors(forwardVec, upVec).normalize();
        moveVec.set(0, 0, 0);
        if (keysDown.has("w") || keysDown.has("arrowup")) moveVec.add(forwardVec);
        if (keysDown.has("s") || keysDown.has("arrowdown")) moveVec.sub(forwardVec);
        if (keysDown.has("d") || keysDown.has("arrowright")) moveVec.add(rightVec);
        if (keysDown.has("a") || keysDown.has("arrowleft")) moveVec.sub(rightVec);
        if (moveVec.lengthSq() > 0) {
          const speed = Math.max(12, camera.position.distanceTo(controls.target) * 0.65) * dt;
          moveVec.normalize().multiplyScalar(speed);
          camera.position.add(moveVec);
          controls.target.add(moveVec);
        }
      }

      // Apply search dimming / highlighting colors when filter changes
      const matchSet = matchedTreeIdxSetRef.current;
      const searchKey = matchSet ? `${matchSet.size}:${selectedTreeIdxRef.current ?? -1}` : `all:${selectedTreeIdxRef.current ?? -1}`;
      if (searchKey !== prevSearchKey) {
        prevSearchKey = searchKey;
        const selT = selectedTreeIdxRef.current;
        plan.nodes.forEach((pn, idx) => {
          const dim = matchSet !== null && !matchSet.has(pn.treeIdx);
          const highlight = selT === pn.treeIdx;
          colorTmp.setHex(ROLE_COLOR[pn.role]);
          if (dim) colorTmp.multiplyScalar(0.18);
          else if (highlight) colorTmp.lerp(new THREE.Color(0xffffff), 0.22);
          leafMesh.setColorAt(idx, colorTmp);
        });
        if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;

        plan.foliage.forEach((f, idx) => {
          const dim = matchSet !== null && !matchSet.has(f.treeIdx);
          colorTmp.setHex(f.color);
          if (dim) colorTmp.multiplyScalar(0.15);
          folMesh.setColorAt(idx, colorTmp);
        });
        if (folMesh.instanceColor) folMesh.instanceColor.needsUpdate = true;
      }

      // Gentle forest breeze swaying canopy foliage & upper leaf tips
      if (windOnRef.current) {
        for (let i = 0; i < plan.nodes.length; i++) {
          const pn = plan.nodes[i];
          const sway = pn.heightNorm * pn.heightNorm * 0.14;
          const wave = Math.sin(windTime * 1.15 - pn.basePos.x * 0.08 + pn.phase);
          pn.pos.set(
            pn.basePos.x + wave * sway,
            pn.basePos.y + Math.cos(windTime * 0.9 + pn.phase) * sway * 0.35,
            pn.basePos.z + wave * sway * 0.55,
          );
          leafDummy.position.copy(pn.pos);
          leafDummy.scale.setScalar(pn.radius);
          leafDummy.updateMatrix();
          leafMesh.setMatrixAt(i, leafDummy.matrix);
        }
        leafMesh.instanceMatrix.needsUpdate = true;

        for (let i = 0; i < plan.foliage.length; i++) {
          const f = plan.foliage[i];
          const sway = f.heightNorm * f.heightNorm * 0.18;
          const wave = Math.sin(windTime * 1.1 - f.basePos.x * 0.08 + f.phase);
          folDummy.position.set(
            f.basePos.x + wave * sway,
            f.basePos.y,
            f.basePos.z + wave * sway * 0.5,
          );
          folDummy.scale.set(f.scale * 1.15, f.scale * 0.72, f.scale * 1.15);
          folDummy.rotation.set(0, f.phase + wave * 0.04, 0);
          folDummy.updateMatrix();
          folMesh.setMatrixAt(i, folDummy.matrix);
        }
        folMesh.instanceMatrix.needsUpdate = true;

        // Drift rising bioluminescent fireflies
        const ffAttr = ffGeo.getAttribute("position") as THREE.BufferAttribute;
        for (let i = 0; i < fireflyCount; i++) {
          const m = ffMeta[i];
          const cyc = ((windTime * m.speed + m.phase) % m.maxH);
          const x = m.baseX + Math.sin(windTime * 0.6 + m.phase) * 1.2;
          const z = m.baseZ + Math.cos(windTime * 0.5 + m.phase) * 1.2;
          ffAttr.setXYZ(i, x, groundHeight(x, z) + 0.5 + cyc, z);
        }
        ffAttr.needsUpdate = true;
      }

      // Distance-fade landmark tree signposts so skyline stays crisp
      for (const sp of signpostEntries) {
        const d = camera.position.distanceTo(sp.anchor);
        const fade = THREE.MathUtils.clamp(1.3 - d / 115, 0.14, 0.92);
        sp.mat.opacity = selectedTreeIdxRef.current !== null ? fade * 0.45 : fade;
      }

      // Update focused tree beacon + leaf reticle + branch labels
      const selTreeIdx = selectedTreeIdxRef.current;
      const selNodeIdx = selectedPlacedIdxRef.current;
      rebuildFocusedLabels(selTreeIdx);
      if (selTreeIdx !== null && plan.trees[selTreeIdx]) {
        const pt = plan.trees[selTreeIdx];
        beaconRing.visible = true;
        beaconRing.position.set(pt.origin.x, pt.origin.y + 0.1, pt.origin.z);
        const pulse = 1 + Math.sin(windTime * 3.2) * 0.05;
        beaconRing.scale.setScalar((pt.canopyRadius + 0.8) * pulse);
      } else {
        beaconRing.visible = false;
      }
      if (selNodeIdx !== null && plan.nodes[selNodeIdx]) {
        const pn = plan.nodes[selNodeIdx];
        reticle.visible = true;
        reticle.position.copy(pn.pos);
        reticle.scale.setScalar(pn.radius * (1 + Math.sin(windTime * 4) * 0.08));
        reticle.lookAt(camera.position);
      } else {
        reticle.visible = false;
      }

      // Smooth cinematic fly-to lerp
      if (flyTargetRef.current) {
        controls.target.lerp(flyTargetRef.current, 0.08);
        if (controls.target.distanceTo(flyTargetRef.current) < 0.06) {
          flyTargetRef.current = null;
        }
      }
      if (flyCamPosRef.current) {
        camera.position.lerp(flyCamPosRef.current, 0.07);
        if (camera.position.distanceTo(flyCamPosRef.current) < 0.12) {
          flyCamPosRef.current = null;
        }
      }

      controls.update();
      composer.render();
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener("start", onControlStart);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      for (const d of focusedLabelDisposables) d.dispose();
      controls.dispose();
      composer.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
    };
  }, [webglOk, plan, flyToTree]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      /* denied */
    }
  };

  if (!rows.length || !forest.nodes.length) return null;

  if (!webglOk) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="max-w-md rounded border border-edge bg-panel p-6 space-y-3 font-mono text-xs">
          <div className="text-primary font-semibold uppercase tracking-widest">
            WEBGL UNAVAILABLE
          </div>
          <p className="text-ink-dim leading-relaxed">
            Your browser has WebGL disabled (standard in Tor Browser Safest mode). Switch back to
            Cards or Table view in Discover — individual model pages still include the zero-WebGL
            SVG lineage tree.
          </p>
        </div>
      </div>
    );
  }

  const selectedForestNode =
    selectedPlacedNode && selectedPlacedNode.id >= 0
      ? forest.nodes[selectedPlacedNode.id]
      : null;

  return (
    <section className="relative flex-1 min-h-0 w-full overflow-hidden bg-[#040b0e] text-slate-100 select-none">
      {/* Full-bleed WebGL 3D Forest Canvas */}
      <div ref={containerRef} className="absolute inset-0 touch-none" />

      {/* Zen Mode Floating Exit Pill */}
      {zenMode && (
        <button
          type="button"
          onClick={() => setZenMode(false)}
          className="absolute top-3 right-3 z-30 inline-flex items-center gap-1.5 rounded border border-white/20 bg-[#05131b]/80 backdrop-blur-md px-3 py-1.5 font-mono text-xs text-slate-200 hover:border-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          Show HUD (H)
        </button>
      )}

      {/* Floating Top Forest Controls HUD */}
      {!zenMode && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-center justify-between gap-2 p-3">
          {/* Left: Forest stats + Grove scope toggle + Legend */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded border border-white/15 bg-[#05131b]/80 backdrop-blur-md px-2.5 py-1.5 font-mono text-[11px] tabular-nums">
              <Trees className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span className="text-emerald-300 font-semibold">{multiNodeCount}</span>
              <span className="text-slate-400">family trees</span>
              <span className="text-white/20">·</span>
              <span className="text-slate-200">{plan.trees.length}</span>
              <span className="text-slate-400">planted</span>
            </div>

            <div className="inline-flex rounded border border-white/15 bg-[#05131b]/80 backdrop-blur-md p-0.5 font-mono text-[11px]">
              <button
                type="button"
                onClick={() => setFamiliesOnly(false)}
                className={`rounded px-2 py-1 transition-colors cursor-pointer ${
                  !familiesOnly
                    ? "bg-emerald-500/20 text-emerald-300 font-semibold"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Full Forest
              </button>
              <button
                type="button"
                onClick={() => setFamiliesOnly(true)}
                className={`rounded px-2 py-1 transition-colors cursor-pointer ${
                  familiesOnly
                    ? "bg-emerald-500/20 text-emerald-300 font-semibold"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Families ({multiNodeCount})
              </button>
            </div>

            <div className="hidden xl:inline-flex items-center gap-2.5 rounded border border-white/10 bg-[#05131b]/70 backdrop-blur-md px-2.5 py-1.5 font-mono text-[10px]">
              <span style={{ color: ROLE_HEX.base }}>● base</span>
              <span style={{ color: ROLE_HEX.derivative }}>● derivative</span>
              <span style={{ color: ROLE_HEX.quant }}>● quant</span>
            </div>
          </div>

          {/* Right: Search & Fly-To + Camera/Tour/Wind Controls */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
            <form
              className="relative"
              onSubmit={(e) => {
                e.preventDefault();
                if (matchedTrees.length > 0) {
                  setTourActive(false);
                  flyToTree(matchedTrees[0]);
                }
              }}
            >
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Fly to tree (e.g. deepseek, qwen)…"
                aria-label="Search and fly to a tree"
                className="w-48 sm:w-60 rounded border border-white/15 bg-[#05131b]/85 backdrop-blur-md pl-8 pr-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
              />
              {term && matchedTrees.length > 0 && (
                <span className="absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[10px] text-emerald-400 pointer-events-none">
                  {matchedTrees.length}
                </span>
              )}
            </form>

            <button
              type="button"
              onClick={() => setTourActive((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-2.5 py-1.5 font-mono text-[11px] backdrop-blur-md transition-colors cursor-pointer ${
                tourActive
                  ? "border-emerald-400 bg-emerald-500/20 text-emerald-300"
                  : "border-white/15 bg-[#05131b]/80 text-slate-300 hover:border-emerald-400 hover:text-emerald-300"
              }`}
              title="Autopilot sweep across flagship trees (T)"
            >
              {tourActive ? <Pause className="w-3 h-3" /> : <Compass className="w-3 h-3" />}
              <span className="hidden sm:inline">{tourActive ? "Stop Tour" : "Tour"}</span>
            </button>

            <button
              type="button"
              onClick={() => setWindOn((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-2.5 py-1.5 font-mono text-[11px] backdrop-blur-md transition-colors cursor-pointer ${
                windOn
                  ? "border-white/15 bg-[#05131b]/80 text-slate-300 hover:border-emerald-400 hover:text-emerald-300"
                  : "border-amber-400/50 bg-amber-500/15 text-amber-300"
              }`}
              title="Toggle forest wind sway"
            >
              {windOn ? <Wind className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span className="hidden md:inline">{windOn ? "Wind" : "Paused"}</span>
            </button>

            <button
              type="button"
              onClick={resetCamera}
              className="inline-flex items-center gap-1 rounded border border-white/15 bg-[#05131b]/80 backdrop-blur-md px-2.5 py-1.5 font-mono text-[11px] text-slate-300 hover:border-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer"
              title="Reset forest vista (R)"
            >
              <RotateCcw className="w-3 h-3" />
              <span className="hidden md:inline">Vista</span>
            </button>

            <button
              type="button"
              onClick={() => setGrovesOpen((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-2.5 py-1.5 font-mono text-[11px] backdrop-blur-md transition-colors cursor-pointer ${
                grovesOpen
                  ? "border-emerald-400/70 bg-emerald-500/15 text-emerald-300"
                  : "border-white/15 bg-[#05131b]/80 text-slate-300 hover:border-emerald-400"
              }`}
              title="Toggle Flagship Groves list"
            >
              <List className="w-3 h-3" />
              <span className="hidden sm:inline">Groves</span>
            </button>

            <button
              type="button"
              onClick={() => setZenMode(true)}
              className="inline-flex items-center rounded border border-white/15 bg-[#05131b]/80 backdrop-blur-md p-1.5 text-slate-300 hover:border-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer"
              title="Zen Mode (H)"
              aria-label="Hide HUD"
            >
              <EyeOff className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Subtle Bottom Navigation Hint */}
      {!zenMode && !selectedTree && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-10 hidden sm:flex items-center gap-2 rounded-full border border-white/10 bg-[#05131b]/75 backdrop-blur-md px-3.5 py-1 font-mono text-[10px] text-slate-400 whitespace-nowrap">
          <Sparkles className="w-3 h-3 text-emerald-400" aria-hidden="true" />
          Drag to orbit · Right-drag or WASD to sweep forest · Scroll to dive into canopies · Click any tree or leaf
        </div>
      )}

      {/* Hover Tooltip */}
      {hovered && !zenMode && (
        <div
          className="pointer-events-none fixed z-30 rounded border border-emerald-400/50 bg-[#05131b]/95 px-3 py-2 shadow-2xl backdrop-blur-md max-w-xs"
          style={{
            left: Math.min(hovered.x + 14, window.innerWidth - 270),
            top: Math.max(hovered.y - 76, 68),
          }}
        >
          <div className="flex items-center gap-1.5 font-mono text-[10px]">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: ROLE_HEX[hovered.node.role] }}
            />
            <span className="uppercase tracking-wider text-slate-300">
              {hovered.node.role}
            </span>
            <span className="text-slate-500">·</span>
            <span className="text-emerald-300 font-semibold">
              {hovered.tree.leafCount} {hovered.tree.leafCount === 1 ? "node" : "nodes"} in tree
            </span>
          </div>
          <div className="font-mono text-xs font-semibold text-white truncate mt-0.5">
            {hovered.node.label}
          </div>
          {hovered.node.id >= 0 && (
            <div className="font-mono text-[10px] text-slate-400">
              {humanSize(forest.nodes[hovered.node.id].m.totalSize)} · click to swoop in
            </div>
          )}
        </div>
      )}

      {/* Selected Tree & Leaf Inspector (Bottom Left) */}
      {selectedTree && selectedForestNode && !zenMode && (
        <aside className="absolute left-3 right-3 sm:right-auto bottom-3 sm:w-[400px] z-20 rounded border border-emerald-400/45 bg-[#05131b]/92 p-4 shadow-2xl backdrop-blur-md space-y-3 select-text">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <Badge
                  tone={
                    selectedForestNode.role === "base"
                      ? "verified"
                      : selectedForestNode.role === "derivative"
                        ? "wot"
                        : "info"
                  }
                >
                  {selectedForestNode.role}
                </Badge>
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-300">
                  <GitBranch className="w-3 h-3" aria-hidden="true" />
                  {selectedTree.leafCount} {selectedTree.leafCount === 1 ? "archive" : "archives"} in tree
                </span>
              </div>
              <h2 className="font-mono text-xs font-bold text-white break-all leading-snug">
                {selectedForestNode.m.modelId}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setTourActive(false);
                setSelectedHash(null);
              }}
              className="rounded border border-white/15 bg-white/5 p-1 text-slate-400 hover:text-white cursor-pointer shrink-0"
              aria-label="Close tree inspector"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Chip>{humanSize(selectedForestNode.m.totalSize)}</Chip>
            {(seederMap.get(selectedForestNode.m.infoHashHex.toLowerCase()) ?? 0) > 0 && (
              <Chip tone="primary">
                {seederMap.get(selectedForestNode.m.infoHashHex.toLowerCase())} seeders
              </Chip>
            )}
            {selectedForestNode.m.quantization && (
              <Chip tone="primary">{selectedForestNode.m.quantization}</Chip>
            )}
            {selectedForestNode.m.formats.slice(0, 2).map((f) => (
              <Chip key={f}>{f}</Chip>
            ))}
          </div>

          {selectedTree.tree.external && (
            <div className="rounded border border-amber-400/35 bg-amber-500/10 px-2.5 py-1.5 font-mono text-[11px] text-amber-200 flex items-center justify-between gap-2">
              <span className="truncate">Base: {selectedTree.tree.external}</span>
              <Link
                to={`/archive?repo=${encodeURIComponent(selectedTree.tree.external)}`}
                className="shrink-0 text-amber-300 underline hover:text-white"
              >
                Archive
              </Link>
            </div>
          )}

          {/* Clickable Branches & Leaves inside this tree */}
          {selectedTree.nodeIndices.length > 1 && (
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] uppercase tracking-widest text-slate-400">
                Branches &amp; Leaves ({selectedTree.nodeIndices.length})
              </div>
              <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                {selectedTree.nodeIndices.map((pIdx) => {
                  const pn = plan.nodes[pIdx];
                  const isActive =
                    pn.id >= 0 &&
                    forest.nodes[pn.id].m.infoHashHex === selectedForestNode.m.infoHashHex;
                  return (
                    <button
                      key={pIdx}
                      type="button"
                      onClick={() => flyToTree(selectedTree, pn)}
                      className={`w-full flex items-center justify-between gap-2 rounded border px-2 py-1 font-mono text-[11px] text-left transition-colors cursor-pointer ${
                        isActive
                          ? "border-emerald-400/70 bg-emerald-500/15 text-white"
                          : "border-white/10 bg-white/5 text-slate-300 hover:border-emerald-400/50 hover:text-white"
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: ROLE_HEX[pn.role] }}
                        />
                        <span className="truncate">{pn.label}</span>
                      </span>
                      <span className="text-[10px] text-slate-400 shrink-0 uppercase">
                        {pn.role}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* One-click pull command */}
          <button
            type="button"
            onClick={() => copyText("pull", downloadCommandFor(selectedForestNode.m, true))}
            className="w-full flex items-center justify-between gap-2 rounded border border-white/15 bg-black/30 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 hover:border-emerald-400 transition-colors cursor-pointer text-left"
          >
            <span className="truncate">
              <span className="text-emerald-400 mr-1.5">$</span>
              {downloadCommandFor(selectedForestNode.m, true)}
            </span>
            {copied === "pull" ? (
              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
          </button>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            {originPrefix ? (
              <a
                href={`${originPrefix}/model/${selectedForestNode.m.infoHashHex}${selectedForestNode.m.type === "dataset" ? "" : "#lineage"}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded bg-emerald-400 px-3.5 py-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-[#041319] hover:bg-emerald-300 transition-colors"
              >
                Open Model Page
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            ) : (
              <Link
                to={`/model/${selectedForestNode.m.infoHashHex}${selectedForestNode.m.type === "dataset" ? "" : "#lineage"}`}
                className="inline-flex items-center gap-1.5 rounded bg-emerald-400 px-3.5 py-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-[#041319] hover:bg-emerald-300 transition-colors"
              >
                Open Model Page
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </Link>
            )}
            <span className="font-mono text-[10px] text-slate-400">
              btih:{selectedForestNode.m.infoHashHex.slice(0, 10)}…
            </span>
          </div>
        </aside>
      )}

      {/* Collapsible Flagship Groves Directory (Bottom Right) */}
      {grovesOpen && !zenMode && (
        <aside className="absolute right-3 bottom-3 z-20 flex w-[min(calc(100%-1.5rem),20rem)] max-h-[52dvh] flex-col overflow-hidden rounded border border-white/15 bg-[#05131b]/88 shadow-2xl backdrop-blur-md">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3.5 py-2.5">
            <div>
              <div className="font-mono text-xs font-bold text-white">
                {term ? `Matches (${matchedTrees.length})` : "Largest Trees"}
              </div>
              <div className="font-mono text-[10px] text-slate-400">
                Click any tree to swoop into its canopy
              </div>
            </div>
            <button
              type="button"
              onClick={() => setGrovesOpen(false)}
              className="rounded border border-white/15 bg-white/5 p-1 text-slate-400 hover:text-white cursor-pointer"
              aria-label="Hide groves list"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-y-auto divide-y divide-white/5">
            {matchedTrees.slice(0, 60).map((pt) => {
              const active = selectedTree?.treeIdx === pt.treeIdx;
              const barPct = Math.min(
                100,
                Math.round((pt.leafCount / Math.max(1, plan.trees[0]?.leafCount || 1)) * 100),
              );
              return (
                <button
                  key={pt.treeIdx}
                  type="button"
                  onClick={() => {
                    setTourActive(false);
                    flyToTree(pt);
                  }}
                  className={`w-full px-3.5 py-2 text-left transition-colors cursor-pointer ${
                    active
                      ? "bg-emerald-500/15 text-white"
                      : "hover:bg-white/5 text-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="truncate font-semibold">{shortModelName(pt.rootLabel, 24)}</span>
                    <span className="shrink-0 text-emerald-300 tabular-nums">
                      {pt.leafCount} {pt.leafCount === 1 ? "leaf" : "leaves"}
                    </span>
                  </div>
                  <div className="mt-1 h-1 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400"
                      style={{ width: `${Math.max(8, barPct)}%` }}
                    />
                  </div>
                </button>
              );
            })}
            {matchedTrees.length === 0 && (
              <div className="px-3.5 py-6 text-center font-mono text-xs text-slate-400">
                No matching trees in forest.
              </div>
            )}
          </div>
        </aside>
      )}
    </section>
  );
}
