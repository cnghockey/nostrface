/**
 * CatalogTree — Procedural Botanical 3D Lineage Forest (`/discover?view=tree`).
 *
 * Inspired by high-performance instanced procedural Three.js forests:
 * - Every NostrFace model family grows as a real recursive botanical 3D tree
 *   with procedural painted bark grain, vertex-shader flaring surface roots,
 *   painted veined leaves, subsurface sunlight scattering, GPU wind sway, and
 *   distance LOD + green bark tinting (all in 3 instanced draw calls!).
 * - Trees with more descendants/leaves grow taller, thicker, deeper-branched,
 *   and richer in foliage; solo models start as slender young saplings.
 * - Each archive in a tree blooms as an interactive blossom node inside the
 *   canopy (emerald base, cyan derivative, lavender quant, amber external root).
 * - Continuous free-roam sweep across the entire meadow (orbit, right-drag /
 *   WASD pan, scroll dive-in, search & fly-to, autopilot tour, Sunlit/Twilight).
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
  Moon,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  Trees,
  Wind,
  X,
} from "lucide-react";
import type { Row } from "../lib/facets";
import { catalogForest, type LineageRole } from "../lib/lineage";
import { downloadCommandFor, humanSize } from "../lib/format";
import { useTheme } from "../lib/theme";
import { Badge, Chip } from "./ui";

type Forest = ReturnType<typeof catalogForest>;
type ForestTree = Forest["trees"][number];

const ROLE_HEX: Record<LineageRole | "external", string> = {
  base: "#10b981",
  derivative: "#38bdf8",
  quant: "#c084fc",
  external: "#f59e0b",
};

const ROLE_COLOR: Record<LineageRole | "external", number> = {
  base: 0x34d399,
  derivative: 0x38bdf8,
  quant: 0xc084fc,
  external: 0xfbbf24,
};

// Radiant Avatar / Pandora bioluminescent hues for Night Mode
const PANDORA_COLOR: Record<LineageRole | "external", number> = {
  base: 0x5effd8,       // luminous cyan-emerald spirit heart
  derivative: 0x38e8ff, // electric Pandora aqua
  quant: 0xf075ff,      // Tree-of-Souls radiant violet-magenta
  external: 0xffe066,   // warm golden spirit seed
};

const GOLDEN_ANGLE = 2.399963229728653;
const DEFAULT_CAM_POS = new THREE.Vector3(0, 20, 48);
const DEFAULT_CAM_TARGET = new THREE.Vector3(0, 6, 0);
const TOP_SIGNPOST_TREES = 18;

const LOD_FADE_START = 115;
const LOD_MAX_DISTANCE = 220;
const LOD_SWAY_FADE_START = 35;
const LOD_SWAY_DISTANCE = 75;

interface PlacedNode {
  id: number; // >= 0 index into forest.nodes, < 0 external virtual root
  treeIdx: number;
  role: LineageRole | "external";
  pos: THREE.Vector3;
  radius: number;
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

interface BotanicalForestData {
  trees: PlacedTree[];
  nodes: PlacedNode[];
  branchMatrices: THREE.Matrix4[];
  branchTreeIds: number[];
  leafMatrices: THREE.Matrix4[];
  leafTreeIds: number[];
  leafColors: number[];
  leafRandoms: number[];
  leafWobbleX: number[];
  leafWobbleY: number[];
  leafSwayPhase: number[];
  maxRadius: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function shortModelName(modelId: string, maxLen = 26): string {
  const clean = modelId.replace(/\/+$/, "");
  const tail = clean.split("/").pop() || clean;
  if (tail.length <= maxLen) return tail;
  const half = Math.floor(maxLen / 2) - 1;
  return `${tail.slice(0, half)}…${tail.slice(-half)}`;
}

function detectWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Procedural 128x128 painted botanical leaf with central + side veins & mipmaps. */
function createLeafTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, size, size);

  const leafPath = () => {
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.03);
    ctx.bezierCurveTo(size * 0.78, size * 0.18, size * 0.82, size * 0.65, size * 0.5, size * 0.97);
    ctx.bezierCurveTo(size * 0.18, size * 0.65, size * 0.22, size * 0.18, size * 0.5, size * 0.03);
  };

  const gradient = ctx.createLinearGradient(0, 0, 0, size);
  gradient.addColorStop(0, "#76c46b");
  gradient.addColorStop(0.3, "#5ea856");
  gradient.addColorStop(0.7, "#4b9446");
  gradient.addColorStop(1, "#3c8037");

  leafPath();
  ctx.fillStyle = gradient;
  ctx.fill();

  const rand = mulberry32(90210);
  ctx.globalCompositeOperation = "overlay";
  for (let i = 0; i < 500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const b = rand() * 40 - 20;
    ctx.fillStyle = `rgba(${128 + b}, ${128 + b}, ${128 + b}, 0.04)`;
    ctx.fillRect(x, y, 3, 3);
  }
  ctx.globalCompositeOperation = "source-over";

  ctx.save();
  leafPath();
  ctx.clip();

  // Central vein
  ctx.strokeStyle = "rgba(32, 58, 28, 0.2)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.08);
  ctx.quadraticCurveTo(size * 0.5, size * 0.5, size * 0.5, size * 0.92);
  ctx.stroke();

  // Highlight along midrib
  ctx.strokeStyle = "rgba(155, 200, 145, 0.12)";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.1);
  ctx.quadraticCurveTo(size * 0.48, size * 0.5, size * 0.5, size * 0.88);
  ctx.stroke();

  // Side veins
  ctx.strokeStyle = "rgba(38, 64, 34, 0.12)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 6; i++) {
    const y = size * (0.2 + i * 0.11);
    const spread = size * (0.18 + i * 0.02);
    ctx.beginPath();
    ctx.moveTo(size * 0.5, y);
    ctx.quadraticCurveTo(size * 0.5 - spread * 0.5, y + size * 0.04, size * 0.5 - spread, y + size * 0.06);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(size * 0.5, y);
    ctx.quadraticCurveTo(size * 0.5 + spread * 0.5, y + size * 0.04, size * 0.5 + spread, y + size * 0.06);
    ctx.stroke();
  }
  ctx.restore();

  ctx.globalCompositeOperation = "source-atop";
  const edgeGrad = ctx.createRadialGradient(size / 2, size / 2, size * 0.15, size / 2, size / 2, size * 0.5);
  edgeGrad.addColorStop(0, "rgba(0,0,0,0)");
  edgeGrad.addColorStop(0.7, "rgba(0,0,0,0)");
  edgeGrad.addColorStop(1, "rgba(0,0,0,0.09)");
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

/** Procedural 256x256 bark grain texture with cracks, raised wood, and knots. */
function createBarkTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const rand = mulberry32(424242);

  ctx.fillStyle = "#4a3520";
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 42; i++) {
    const x = rand() * size;
    const width = 1 + rand() * 4;
    const l = rand() > 0.5 ? 25 : -25;
    ctx.fillStyle = `rgba(${100 + l}, ${60 + l}, ${30 + l}, 0.4)`;
    ctx.fillRect(x, 0, width, size);
  }

  for (let i = 0; i < 20; i++) {
    const y = rand() * size;
    ctx.strokeStyle = `rgba(0, 0, 0, ${0.15 + rand() * 0.25})`;
    ctx.lineWidth = 1 + rand() * 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x < size; x += 8) {
      ctx.lineTo(x, y + (rand() - 0.5) * 6);
    }
    ctx.stroke();
  }

  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = `rgba(160, 120, 80, ${0.1 + rand() * 0.15})`;
    ctx.fillRect(rand() * size, rand() * size, 5 + rand() * 15, 20 + rand() * 40);
  }

  for (let i = 0; i < 750; i++) {
    const b = rand() > 0.5 ? 35 : -35;
    ctx.fillStyle = `rgba(${100 + b}, ${65 + b}, ${35 + b}, 0.15)`;
    ctx.fillRect(rand() * size, rand() * size, 2, 2);
  }

  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, 3 + rand() * 8, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(20, 10, 5, ${0.3 + rand() * 0.3})`;
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

function makeLabelSprite(
  text: string,
  accentHex: string,
  subText: string | undefined,
  daylight: boolean,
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

  ctx.fillStyle = daylight ? "rgba(15, 29, 24, 0.84)" : "rgba(4, 15, 20, 0.86)";
  ctx.strokeStyle = `${accentHex}cc`;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(6, 4, w - 12, h - 8, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.arc(20, 24, 4.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = "600 16px 'JetBrains Mono', ui-monospace, monospace";
  ctx.fillStyle = "#f8fafc";
  ctx.textBaseline = "middle";
  ctx.fillText(shortModelName(text, 28), 32, 24);

  if (subText) {
    ctx.font = "500 12px 'JetBrains Mono', ui-monospace, monospace";
    ctx.fillStyle = "#cbd5e1";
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
  sprite.scale.set(5.4 * scaleFactor, (subText ? 0.96 : 0.7) * scaleFactor, 1);
  return { sprite, tex, mat };
}

/**
 * Procedurally generate an entire botanical forest from NostrFace's model families.
 * Families with more descendants grow taller, thicker, deeper-branched, and fuller
 * with veined leaves; standalone models grow as delicate saplings around the outer grove.
 */
function buildBotanicalForest(
  forest: Forest,
  seederMap: Map<string, number>,
  familiesOnly: boolean,
): BotanicalForestData {
  const sourceTrees = familiesOnly
    ? forest.trees.filter((t) => t.ids.length > 1 || Boolean(t.external))
    : forest.trees;
  const activeTrees = sourceTrees.length > 0 ? sourceTrees : forest.trees;

  const placedTrees: PlacedTree[] = [];
  const placedNodes: PlacedNode[] = [];
  const branchMatrices: THREE.Matrix4[] = [];
  const branchTreeIds: number[] = [];
  const leafMatrices: THREE.Matrix4[] = [];
  const leafTreeIds: number[] = [];
  const leafColors: number[] = [];
  const leafRandoms: number[] = [];
  const leafWobbleX: number[] = [];
  const leafWobbleY: number[] = [];
  const leafSwayPhase: number[] = [];

  const up = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion();
  const scaleVec = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();
  const colorTmp = new THREE.Color();
  const localBottom = new THREE.Vector3(0, -0.5, 0);

  const treePresets = [
    { branchAngle: 0.52, lengthFalloff: 0.70, radiusFalloff: 0.56, branches: 3 },
    { branchAngle: 0.44, lengthFalloff: 0.67, radiusFalloff: 0.53, branches: 3 },
    { branchAngle: 0.62, lengthFalloff: 0.72, radiusFalloff: 0.59, branches: 4 },
    { branchAngle: 0.56, lengthFalloff: 0.73, radiusFalloff: 0.57, branches: 3 },
    { branchAngle: 0.49, lengthFalloff: 0.69, radiusFalloff: 0.54, branches: 3 },
  ];

  const placedCircles: { x: number; z: number; r: number }[] = [];
  let maxRadius = 28;

  const addFoliageLeaves = (
    branchEnd: THREE.Vector3,
    branchDir: THREE.Vector3,
    leafSize: number,
    density: number,
    spread: number,
    leafHue: number,
    leafLightness: number,
    topRadius: number,
    level: number,
    maxLevel: number,
    treeIdx: number,
    rand: () => number,
  ) => {
    const perp1 = new THREE.Vector3(1, 0, 0);
    if (Math.abs(branchDir.y) > 0.9) perp1.set(0, 0, 1);
    perp1.crossVectors(branchDir, perp1).normalize();
    const perp2 = new THREE.Vector3().crossVectors(branchDir, perp1).normalize();

    for (let i = 0; i < density; i++) {
      const aroundAngle = rand() * Math.PI * 2;
      const outward = new THREE.Vector3()
        .addScaledVector(perp1, Math.cos(aroundAngle))
        .addScaledVector(perp2, Math.sin(aroundAngle))
        .normalize();

      const along = (rand() - 0.35) * spread * 0.55;
      const attachPoint = branchEnd
        .clone()
        .addScaledVector(branchDir, along)
        .addScaledVector(outward, topRadius);

      const stemDir = new THREE.Vector3()
        .addScaledVector(outward, 0.5 + rand() * 0.32)
        .addScaledVector(branchDir, 0.3 + rand() * 0.4)
        .add(new THREE.Vector3(0, 0.22 + rand() * 0.3, 0))
        .normalize();

      const leafUp = stemDir;
      const leafNormal = new THREE.Vector3(0, 1, 0).addScaledVector(
        outward,
        (rand() - 0.5) * 0.5,
      );
      leafNormal.sub(leafUp.clone().multiplyScalar(leafNormal.dot(leafUp))).normalize();
      if (leafNormal.lengthSq() < 0.1) {
        leafNormal.copy(outward);
        leafNormal.sub(leafUp.clone().multiplyScalar(leafNormal.dot(leafUp))).normalize();
      }
      const leafRight = new THREE.Vector3().crossVectors(leafUp, leafNormal).normalize();
      leafNormal.crossVectors(leafRight, leafUp).normalize();

      const rotMatrix = new THREE.Matrix4().makeBasis(leafRight, leafUp, leafNormal);
      const jitterQuat = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(
          (rand() - 0.5) * 0.32,
          (rand() - 0.5) * 0.32,
          (rand() - 0.5) * 0.22,
        ),
      );
      const leafQuat = new THREE.Quaternion().setFromRotationMatrix(rotMatrix).multiply(jitterQuat);
      const rotatedBottom = localBottom.clone().applyQuaternion(leafQuat);

      const taperFactor = 0.82 + 0.18 * (1 - level / Math.max(1, maxLevel));
      const leafScale = leafSize * (0.55 + rand() * 0.52) * taperFactor;
      const leafPos = attachPoint.clone().sub(rotatedBottom.multiplyScalar(leafScale));

      scaleVec.set(leafScale, leafScale, leafScale);
      mat4.compose(leafPos, leafQuat, scaleVec);
      leafMatrices.push(mat4.clone());
      leafTreeIds.push(treeIdx);

      // Natural botanical green with subtle warm/sage variation
      let h = leafHue + (rand() - 0.5) * 0.05;
      let s = 0.55 + rand() * 0.16;
      let l = leafLightness + (rand() - 0.5) * 0.08;
      if (rand() < 0.16) {
        if (rand() < 0.55) {
          h += 0.032; // sunlit warm gold-green tinge
          l = Math.min(0.9, l + 0.08);
        } else {
          s = Math.max(0.1, s - 0.24); // soft sage-gray tinge
          l = Math.max(0.18, l - 0.06);
        }
      }
      colorTmp.setHSL(h, s, l);
      leafColors.push(colorTmp.r, colorTmp.g, colorTmp.b);
      leafRandoms.push(rand());
      leafWobbleX.push((rand() - 0.5) * 0.12);
      leafWobbleY.push((rand() - 0.5) * 0.12);
      leafSwayPhase.push(rand() * Math.PI * 2);
    }
  };

  activeTrees.forEach((tree, treeIdx) => {
    const leafCount = tree.ids.length;
    const seedKey = tree.external || forest.nodes[tree.id].m.infoHashHex;
    const rand = mulberry32(hash32(seedKey) ^ (treeIdx * 2654435761));

    let totalSeeders = 0;
    for (const id of tree.ids) {
      totalSeeders += seederMap.get(forest.nodes[id].m.infoHashHex.toLowerCase()) ?? 0;
    }

    // Strength & growth driven directly by how many descendants/leaves the family has!
    const seederBoost = Math.min(0.28, Math.log10(totalSeeders + 1) * 0.12);
    const treeScale =
      leafCount === 1
        ? 0.42 + rand() * 0.22 + seederBoost * 0.35
        : Math.min(2.15, 0.72 + Math.pow(leafCount, 0.42) * 0.42 + seederBoost);

    const maxLevels =
      leafCount >= 10 ? 4 : leafCount >= 4 ? 3 : leafCount >= 2 ? 3 : 1;
    const preset = treePresets[Math.floor(rand() * treePresets.length)];
    const branchesPerNode =
      leafCount >= 8 ? Math.max(3, preset.branches) : leafCount >= 2 ? 3 : 2;

    const trunkLength = (leafCount === 1 ? 2.5 + rand() * 1.1 : 3.8 + rand() * 1.6) * treeScale;
    const trunkRadius = (leafCount === 1 ? 0.14 + rand() * 0.05 : 0.22 + rand() * 0.08) * treeScale;
    const estimatedHeight = trunkLength * (leafCount === 1 ? 1.65 : 2.25);
    const canopyRadius = trunkLength * (leafCount === 1 ? 0.48 : 0.95);
    const minClearance = leafCount === 1 ? 2.8 : canopyRadius * 1.38 + 2.4;

    // Non-overlapping Fibonacci meadow clearing: ancient giant trees near center, saplings outward
    let gx = 0;
    let gz = 0;
    if (treeIdx > 0) {
      let spiralR =
        leafCount > 1
          ? 6.0 + Math.sqrt(treeIdx) * 6.4
          : Math.max(34, Math.sqrt(treeIdx) * 4.2);
      const baseTheta = treeIdx * GOLDEN_ANGLE + (rand() - 0.5) * 0.4;
      for (let attempt = 0; attempt < 26; attempt++) {
        const theta = baseTheta + attempt * 0.44;
        const candX = Math.cos(theta) * spiralR;
        const candZ = Math.sin(theta) * spiralR;
        let collides = false;
        const checkLimit = Math.min(placedCircles.length, leafCount > 1 ? placedCircles.length : 130);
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
        spiralR += leafCount > 1 ? 2.8 : 1.8;
        gx = Math.cos(theta) * spiralR;
        gz = Math.sin(theta) * spiralR;
      }
    }

    placedCircles.push({ x: gx, z: gz, r: minClearance });
    maxRadius = Math.max(maxRadius, Math.hypot(gx, gz) + canopyRadius + 8);

    const origin = new THREE.Vector3(gx, 0, gz);
    const treeRotation = rand() * Math.PI * 2;
    // Healthy emerald/forest hues; strongly seeded trees lean richer emerald
    const leafHue = 0.26 + rand() * 0.1 + (totalSeeders > 0 ? 0.025 : 0);
    const leafLightness = 0.36 + rand() * 0.14;

    const dir0 = new THREE.Vector3((rand() - 0.5) * 0.1, 1, (rand() - 0.5) * 0.1).normalize();
    const terminalTips: THREE.Vector3[] = [];
    let trunkTopPos = new THREE.Vector3(gx, trunkLength, gz);
    let maxY = trunkLength;

    const growBranch = (
      start: THREE.Vector3,
      direction: THREE.Vector3,
      length: number,
      radius: number,
      level: number,
    ) => {
      if (level > maxLevels || radius < 0.015) return;

      const end = start.clone().addScaledVector(direction, length);
      const mid = start.clone().lerp(end, 0.5);
      if (level === 0) trunkTopPos = end.clone();
      if (end.y > maxY) maxY = end.y;

      quat.setFromUnitVectors(up, direction);
      const topRadius = radius * preset.radiusFalloff;
      const avgRadius = (radius + topRadius) * 0.5;
      scaleVec.set(avgRadius, length, avgRadius);
      mat4.compose(mid, quat, scaleVec);
      branchMatrices.push(mat4.clone());
      branchTreeIds.push(treeIdx);

      // Attach lush painted botanical leaves across outer canopy boughs
      const leafStartLevel = leafCount >= 6 ? Math.max(1, maxLevels - 2) : Math.max(1, maxLevels - 1);
      if (level >= leafStartLevel) {
        if (level >= Math.max(1, maxLevels - 1)) terminalTips.push(end.clone());
        const baseDensity =
          leafCount === 1
            ? 5 + Math.floor(rand() * 3)
            : leafCount >= 8
              ? 9 + Math.floor(rand() * 4)
              : 7 + Math.floor(rand() * 3);
        const leafSize = (leafCount === 1 ? 0.9 : 1.04) * Math.min(1.5, Math.max(0.68, treeScale));
        addFoliageLeaves(
          end,
          direction,
          leafSize,
          baseDensity,
          0.95 * Math.min(1.45, treeScale),
          leafHue,
          leafLightness,
          topRadius,
          level,
          maxLevels,
          treeIdx,
          rand,
        );
      }

      if (level < maxLevels) {
        const numChildren =
          level === 0
            ? branchesPerNode + (leafCount >= 3 ? Math.floor(rand() * 2) : 0)
            : Math.max(2, branchesPerNode - Math.floor(level * 0.35));

        for (let i = 0; i < numChildren; i++) {
          const twistAngle = (i / numChildren) * Math.PI * 2 + rand() * 0.55 + treeRotation;
          const bendAngle = preset.branchAngle + (rand() - 0.5) * 0.42;

          const perp = new THREE.Vector3(1, 0, 0);
          if (Math.abs(direction.y) < 0.9) {
            perp.crossVectors(up, direction).normalize();
          } else {
            perp.crossVectors(new THREE.Vector3(0, 0, 1), direction).normalize();
          }

          const childDir = direction
            .clone()
            .applyAxisAngle(perp, bendAngle)
            .applyAxisAngle(direction, twistAngle)
            .normalize();
          // Keep limbs gently aspiring upward so canopies never droop into the ground
          if (childDir.y < 0.12) {
            childDir.y = 0.18 + rand() * 0.25;
            childDir.normalize();
          }

          const startT = level === 0 ? 0.58 + rand() * 0.38 : 0.45 + rand() * 0.48;
          const childStart = start.clone().lerp(end, startT);
          const childLength = length * preset.lengthFalloff * (0.82 + rand() * 0.34);
          const childRadius = radius * preset.radiusFalloff;

          growBranch(childStart, childDir, childLength, childRadius, level + 1);
        }
      }
    };

    growBranch(origin, dir0, trunkLength, trunkRadius, 0);

    // Place interactive lineage blossoms (archive nodes) onto real branch tips of this tree!
    const rootLabel = tree.external || forest.nodes[tree.id].m.modelId;
    const rootId = tree.external ? -1 - treeIdx : tree.id;
    const rootRole: LineageRole | "external" = tree.external
      ? "external"
      : forest.nodes[tree.id].role;

    const treeNodeIndices: number[] = [];
    const registerNode = (
      id: number,
      role: LineageRole | "external",
      pos: THREE.Vector3,
      radius: number,
      label: string,
    ) => {
      const idx = placedNodes.length;
      placedNodes.push({ id, treeIdx, role, pos, radius, label });
      treeNodeIndices.push(idx);
    };

    // Root blossom nestled right at the main trunk crown fork
    const rootPos = trunkTopPos.clone().add(new THREE.Vector3(0, 0.25, 0));
    const rootBlossomR =
      leafCount === 1
        ? 0.22
        : Math.min(0.56, 0.28 + Math.log2(leafCount + 1) * 0.08);
    registerNode(rootId, rootRole, rootPos, rootBlossomR, rootLabel);

    // Child blossoms distributed cleanly across the real outer branch tips
    const childIds = tree.ids.filter((id) => id !== rootId);
    if (childIds.length > 0) {
      // Pick well-spread tips across the canopy
      const tips =
        terminalTips.length > 0
          ? terminalTips
          : [rootPos.clone().add(new THREE.Vector3(0, 1.5, 0))];
      const step = Math.max(1, Math.floor(tips.length / childIds.length));
      childIds.forEach((cid, k) => {
        const n = forest.nodes[cid];
        const baseTip = tips[(k * step + k) % tips.length];
        const jitterAngle = (k / childIds.length) * Math.PI * 2;
        const pos = baseTip
          .clone()
          .add(new THREE.Vector3(Math.cos(jitterAngle) * 0.25, 0.22, Math.sin(jitterAngle) * 0.25));
        const r = n.role === "derivative" ? 0.3 : 0.25;
        registerNode(cid, n.role, pos, r, n.m.modelId);
      });
    }

    placedTrees.push({
      treeIdx,
      tree,
      origin,
      height: Math.max(estimatedHeight, maxY),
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
    branchMatrices,
    branchTreeIds,
    leafMatrices,
    leafTreeIds,
    leafColors,
    leafRandoms,
    leafWobbleX,
    leafWobbleY,
    leafSwayPhase,
    maxRadius,
  };
}

export default function CatalogTree({ rows }: { rows: Row[] }) {
  const [params] = useSearchParams();
  const [webglOk] = useState(detectWebGL);
  const { resolved: siteTheme } = useTheme();
  const modeParam = params.get("mode")?.toLowerCase();
  const [manualMode, setManualMode] = useState<"day" | "night" | null>(() =>
    modeParam === "day" || modeParam === "light"
      ? "day"
      : modeParam === "night" || modeParam === "dark"
        ? "night"
        : null,
  );
  // Reset local override if the user switches the global site/OS theme
  const prevSiteThemeRef = useRef(siteTheme);
  useEffect(() => {
    if (prevSiteThemeRef.current !== siteTheme) {
      prevSiteThemeRef.current = siteTheme;
      setManualMode(null);
    }
  }, [siteTheme]);
  const daylight = manualMode ? manualMode === "day" : siteTheme === "light";
  const toggleForestLighting = () => {
    setManualMode(daylight ? "night" : "day");
  };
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

  const data = useMemo(
    () => buildBotanicalForest(forest, seederMap, familiesOnly),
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
    if (!term) return data.trees;
    return data.trees.filter(
      (pt) =>
        pt.rootLabel.toLowerCase().includes(term) ||
        pt.tree.ids.some((id) => matchedForestIds?.has(id)),
    );
  }, [data.trees, term, matchedForestIds]);

  const selectedPlacedNode = useMemo(() => {
    if (!selectedHash) return null;
    const targetHash = selectedHash.toLowerCase();
    return (
      data.nodes.find(
        (pn) =>
          pn.id >= 0 && forest.nodes[pn.id].m.infoHashHex.toLowerCase() === targetHash,
      ) ?? null
    );
  }, [selectedHash, data.nodes, forest.nodes]);

  const selectedTree = useMemo(() => {
    if (!selectedPlacedNode) return null;
    return data.trees[selectedPlacedNode.treeIdx] ?? null;
  }, [selectedPlacedNode, data.trees]);

  const containerRef = useRef<HTMLDivElement>(null);
  const flyTargetRef = useRef<THREE.Vector3 | null>(null);
  const flyCamPosRef = useRef<THREE.Vector3 | null>(null);
  const windOnRef = useRef(windOn);
  windOnRef.current = windOn;
  const selectedTreeIdxRef = useRef<number | null>(selectedTree?.treeIdx ?? null);
  selectedTreeIdxRef.current = selectedTree?.treeIdx ?? null;
  const selectedPlacedIdxRef = useRef<number | null>(
    selectedPlacedNode ? data.nodes.indexOf(selectedPlacedNode) : null,
  );
  selectedPlacedIdxRef.current = selectedPlacedNode
    ? data.nodes.indexOf(selectedPlacedNode)
    : null;
  const matchedTreeIdxSetRef = useRef<Set<number> | null>(null);
  matchedTreeIdxSetRef.current = term
    ? new Set(matchedTrees.map((t) => t.treeIdx))
    : null;

  const flyToTree = useCallback(
    (pt: PlacedTree, focusNode?: PlacedNode) => {
      const targetPos = focusNode
        ? focusNode.pos.clone()
        : new THREE.Vector3(pt.origin.x, pt.height * 0.52, pt.origin.z);
      flyTargetRef.current = targetPos;

      const outward = new THREE.Vector3(pt.origin.x, 0, pt.origin.z);
      if (outward.lengthSq() < 0.01) outward.set(0.3, 0, 1);
      outward.normalize();
      const side = new THREE.Vector3(-outward.z, 0, outward.x);
      const dist = focusNode
        ? Math.max(7.0, pt.canopyRadius * 1.4)
        : Math.max(11.5, pt.height * 1.25 + pt.canopyRadius * 0.9);

      flyCamPosRef.current = targetPos
        .clone()
        .addScaledVector(outward, dist * 0.9)
        .addScaledVector(side, dist * 0.34)
        .add(new THREE.Vector3(0, Math.max(3.5, pt.height * 0.28), 0));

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

  // Autopilot Cinematic Tour across top ancient trees
  useEffect(() => {
    if (!tourActive || data.trees.length === 0) return;
    const pool = data.trees.slice(0, Math.min(20, data.trees.length));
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
  }, [tourActive, data.trees]);

  // Global keyboard shortcuts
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

  // Main Three.js Botanical Forest Scene
  useEffect(() => {
    if (!webglOk || !containerRef.current || data.trees.length === 0) return;
    const container = containerRef.current;
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);
    const disposables: { dispose: () => void }[] = [];

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(
      daylight ? 0xcce3ef : 0x051116,
      daylight ? 0.0042 : 0.0068,
    );

    // Sky dome gradient (Sunlit clear sky vs deep Pandora indigo night)
    const skyGeo = new THREE.SphereGeometry(520, 32, 16);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: {
        topColor: { value: new THREE.Color(daylight ? 0x5c9fd1 : 0x020512) },
        bottomColor: { value: new THREE.Color(daylight ? 0xddeeff : 0x0a1a2e) },
      },
      vertexShader: `
        varying vec3 vWorldPosition;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPosition = worldPos.xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPosition;
        void main() {
          float h = normalize(vWorldPosition).y;
          gl_FragColor = vec4(mix(bottomColor, topColor, pow(max(h, 0.0), 0.6)), 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));
    disposables.push(skyGeo, skyMat);

    const camera = new THREE.PerspectiveCamera(52, width / height, 0.2, 1200);
    camera.position.copy(DEFAULT_CAM_POS);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    const isTouchOnly =
      typeof window !== "undefined" &&
      "ontouchstart" in window &&
      !window.matchMedia("(pointer: fine)").matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isTouchOnly ? 1.25 : 1.75));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = daylight ? 1.35 : 1.08;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    // Selective UnrealBloomPass ONLY in Pandora Night Mode so glowing nodes & woodsprites radiate
    let composer: EffectComposer | null = null;
    if (!daylight) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      composer.addPass(
        new UnrealBloomPass(new THREE.Vector2(width, height), 0.72, 0.65, 0.56),
      );
      composer.addPass(new OutputPass());
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(DEFAULT_CAM_TARGET);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.enablePan = true;
    controls.screenSpacePanning = false;
    controls.panSpeed = 1.15;
    controls.rotateSpeed = 0.72;
    controls.minDistance = 2.0;
    controls.maxDistance = Math.max(160, data.maxRadius * 1.45);
    controls.minPolarAngle = 0.1;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();

    const onControlStart = () => {
      flyTargetRef.current = null;
      flyCamPosRef.current = null;
      setTourActive(false);
    };
    controls.addEventListener("start", onControlStart);

    // Lighting — Sunlit golden daylight OR cool moonlit twilight
    const sunDir = new THREE.Vector3(0.5, 1.0, 0.3).normalize();
    scene.add(new THREE.AmbientLight(daylight ? 0xffffff : 0x528090, daylight ? 0.85 : 0.7));
    scene.add(
      new THREE.HemisphereLight(
        daylight ? 0xaaddff : 0x1e404d,
        daylight ? 0x6f9458 : 0x091c18,
        daylight ? 0.55 : 0.6,
      ),
    );
    const sun = new THREE.DirectionalLight(
      daylight ? 0xfff8e7 : 0x8be9d4,
      daylight ? 1.9 : 1.15,
    );
    sun.position.set(55, 110, 42);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 300;
    const shadowExtent = Math.min(180, Math.max(85, data.maxRadius * 0.95));
    sun.shadow.camera.left = -shadowExtent;
    sun.shadow.camera.right = shadowExtent;
    sun.shadow.camera.top = shadowExtent;
    sun.shadow.camera.bottom = -shadowExtent;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.025;
    scene.add(sun);

    // Meadow ground
    const groundRadius = Math.max(240, data.maxRadius * 1.9);
    const groundGeo = new THREE.CircleGeometry(groundRadius, 72);
    const groundMat = new THREE.MeshStandardMaterial({
      color: daylight ? 0x567c4b : 0x0b1f1c,
      roughness: 0.94,
      metalness: 0.02,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    disposables.push(groundGeo, groundMat);

    // Procedural textures
    const leafTexture = createLeafTexture();
    const barkTexture = createBarkTexture();
    disposables.push(leafTexture, barkTexture);

    // 1. BARK INSTANCED MESH (procedural grain + vertex-shader flaring roots + distance green tint)
    const barkGeo = new THREE.CylinderGeometry(0.76, 1.0, 1, 8, 1);
    const barkMat = new THREE.ShaderMaterial({
      uniforms: {
        barkTexture: { value: barkTexture },
        barkColor: { value: new THREE.Color(0.24, 0.16, 0.09) },
        leafTintColor: {
          value: new THREE.Color(
            daylight ? 0.29 : 0.11,
            daylight ? 0.52 : 0.34,
            daylight ? 0.27 : 0.26,
          ),
        },
        sunDirection: { value: sunDir },
        fogColor: { value: new THREE.Color(daylight ? 0xcce3ef : 0x051116) },
        fogDensity: { value: daylight ? 0.0042 : 0.0068 },
        ambientFactor: { value: daylight ? 0.38 : 0.26 },
        leafFadeStart: { value: LOD_FADE_START },
        maxLeafDistance: { value: LOD_MAX_DISTANCE },
      },
      vertexShader: `
        uniform float leafFadeStart;
        uniform float maxLeafDistance;
        varying vec3 vNormal;
        varying vec3 vWorldPosition;
        varying float vLeafTint;
        varying vec2 vUv;
        varying float vTreeRand;
        varying float vFogDepth;

        void main() {
          vec4 worldPos = instanceMatrix * vec4(position, 1.0);
          vec4 instanceCenter = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);

          float treeRand1 = fract(sin(instanceCenter.x * 12.9898 + instanceCenter.z * 78.233) * 43758.5453);
          float treeRand2 = fract(sin(instanceCenter.x * 63.7264 + instanceCenter.z * 10.873) * 43758.5453);
          float treeRand3 = fract(sin(instanceCenter.x * 36.1734 + instanceCenter.z * 91.147) * 43758.5453);

          float rootSpread = mix(0.22, 0.62, treeRand1);
          float rootHeight = mix(0.32, 0.68, treeRand2);
          float rootBumps = floor(mix(2.0, 6.0, treeRand3));

          // Organic flaring surface roots where trunk meets meadow
          if (worldPos.y < rootHeight) {
            float rootFactor = clamp(1.0 - (worldPos.y / rootHeight), 0.0, 1.0);
            rootFactor = rootFactor * rootFactor;
            vec2 outwardDir = worldPos.xz - instanceCenter.xz;
            float outwardLen = length(outwardDir);
            outwardDir = outwardLen > 0.001 ? outwardDir / outwardLen : vec2(1.0, 0.0);
            float angle = atan(worldPos.z - instanceCenter.z, worldPos.x - instanceCenter.x);
            float treeSeed = treeRand1 * 6.28318;
            float bumpiness = 1.0 + 0.7 * sin(angle * rootBumps + treeSeed);
            worldPos.xz += outwardDir * (rootFactor * rootSpread * bumpiness * outwardLen * 2.8);
            worldPos.y -= rootFactor * 0.14;
          }

          vWorldPosition = worldPos.xyz;
          vec3 toVertex = worldPos.xyz - instanceCenter.xyz;
          vec3 approxNormal = normalize(vec3(toVertex.x, 0.001, toVertex.z));
          if (abs(normal.y) > 0.9) approxNormal = vec3(0.0, sign(normal.y), 0.0);
          vNormal = approxNormal;

          float dist = length(cameraPosition - vWorldPosition);
          vFogDepth = dist;
          vLeafTint = smoothstep(min(leafFadeStart, maxLeafDistance - 1.0), maxLeafDistance, dist);

          float uvAngle = atan(worldPos.z - instanceCenter.z, worldPos.x - instanceCenter.x);
          vUv = vec2(uvAngle * 1.5, worldPos.y * 0.5);
          vTreeRand = treeRand1;

          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D barkTexture;
        uniform vec3 barkColor;
        uniform vec3 leafTintColor;
        uniform vec3 sunDirection;
        uniform vec3 fogColor;
        uniform float fogDensity;
        uniform float ambientFactor;

        varying vec3 vNormal;
        varying vec3 vWorldPosition;
        varying float vLeafTint;
        varying vec2 vUv;
        varying float vTreeRand;
        varying float vFogDepth;

        void main() {
          vec3 N = normalize(vNormal);
          float NdotL = max(dot(N, normalize(sunDirection)), 0.0);
          vec3 texColor = texture2D(barkTexture, fract(vUv)).rgb;
          float brightness = 0.85 + vTreeRand * 0.3;
          vec3 baseColor = mix(barkColor, texColor, 0.7) * 1.75 * brightness;
          baseColor *= vec3(1.0 + (vTreeRand - 0.5) * 0.1, 1.0, 1.0 - (vTreeRand - 0.5) * 0.1);
          baseColor = mix(baseColor, leafTintColor, vLeafTint * 0.72);
          vec3 litColor = baseColor * (ambientFactor + NdotL * 0.68);
          float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          gl_FragColor = vec4(mix(litColor, fogColor, clamp(fogFactor, 0.0, 1.0)), 1.0);
        }
      `,
    });

    const barkMesh = new THREE.InstancedMesh(
      barkGeo,
      barkMat,
      Math.max(1, data.branchMatrices.length),
    );
    barkMesh.castShadow = true;
    barkMesh.receiveShadow = true;
    for (let i = 0; i < data.branchMatrices.length; i++) {
      barkMesh.setMatrixAt(i, data.branchMatrices[i]);
    }
    barkMesh.instanceMatrix.needsUpdate = true;
    scene.add(barkMesh);
    disposables.push(barkGeo, barkMat);

    // 2. BOTANICAL LEAVES INSTANCED MESH (GPU wind sway + subsurface scattering + LOD culling)
    const leafGeo = new THREE.PlaneGeometry(1, 1);
    leafGeo.setAttribute(
      "instanceColorAttr",
      new THREE.InstancedBufferAttribute(new Float32Array(data.leafColors), 3),
    );
    leafGeo.setAttribute(
      "instanceRandom",
      new THREE.InstancedBufferAttribute(new Float32Array(data.leafRandoms), 1),
    );
    leafGeo.setAttribute(
      "instanceWobbleX",
      new THREE.InstancedBufferAttribute(new Float32Array(data.leafWobbleX), 1),
    );
    leafGeo.setAttribute(
      "instanceWobbleY",
      new THREE.InstancedBufferAttribute(new Float32Array(data.leafWobbleY), 1),
    );
    leafGeo.setAttribute(
      "instanceSwayPhase",
      new THREE.InstancedBufferAttribute(new Float32Array(data.leafSwayPhase), 1),
    );

    const leafMat = new THREE.ShaderMaterial({
      uniforms: {
        leafTexture: { value: leafTexture },
        sunDirection: { value: sunDir },
        sunColor: { value: new THREE.Color(daylight ? 0xfff8e7 : 0x56c8f5) },
        ambientLight: {
          value: new THREE.Color(
            daylight ? 0.64 : 0.14,
            daylight ? 0.70 : 0.24,
            daylight ? 0.60 : 0.34,
          ),
        },
        fogColor: { value: new THREE.Color(daylight ? 0xcce3ef : 0x051116) },
        fogDensity: { value: daylight ? 0.0042 : 0.0068 },
        nightGlow: { value: daylight ? 0.0 : 1.0 },
        time: { value: 0.0 },
        maxLeafDistance: { value: LOD_MAX_DISTANCE },
        leafFadeStart: { value: LOD_FADE_START },
      },
      vertexShader: `
        attribute vec3 instanceColorAttr;
        attribute float instanceRandom;
        attribute float instanceWobbleX;
        attribute float instanceWobbleY;
        attribute float instanceSwayPhase;
        uniform float time;
        uniform float maxLeafDistance;
        uniform float leafFadeStart;

        varying vec2 vUv;
        varying vec3 vColor;
        varying vec3 vWorldPosition;
        varying vec3 vNormal;
        varying float vRandom;
        varying float vFogDepth;

        void main() {
          vec3 instancePos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float dist = length(cameraPosition - instancePos);
          vFogDepth = dist;

          // Zero-cost GPU LOD culling beyond maxLeafDistance
          if (dist > maxLeafDistance) {
            gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
            return;
          }

          float safeFadeStart = min(leafFadeStart, maxLeafDistance - 1.0);
          float lodScale = 1.0 - smoothstep(safeFadeStart, maxLeafDistance, dist) * 0.5;

          vUv = uv;
          vColor = instanceColorAttr;
          vRandom = instanceRandom;

          vec3 pos = position * lodScale;
          float edgeDist = max(abs(pos.x), abs(pos.y)) * 2.0;
          pos.x += instanceWobbleX * edgeDist;
          pos.y += instanceWobbleY * edgeDist;
          pos.x += pos.y * 0.08 * instanceWobbleX;
          pos *= 0.94 + instanceRandom * 0.12;

          // GPU breeze sway for nearby canopies
          if (dist < ${LOD_SWAY_DISTANCE.toFixed(1)}) {
            float swayFactor = clamp(1.0 - (dist - ${LOD_SWAY_FADE_START.toFixed(1)}) / ${(LOD_SWAY_DISTANCE - LOD_SWAY_FADE_START).toFixed(1)}, 0.0, 1.0);
            float s = sin(time * 1.35 + instanceSwayPhase);
            pos.x += s * 0.085 * swayFactor;
            pos.z += s * 0.055 * swayFactor;
          }

          vec4 worldPos = instanceMatrix * vec4(pos, 1.0);
          vWorldPosition = worldPos.xyz;
          vNormal = normalize((instanceMatrix * vec4(normal, 0.0)).xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        precision mediump float;
        uniform sampler2D leafTexture;
        uniform vec3 sunDirection;
        uniform vec3 sunColor;
        uniform vec3 ambientLight;
        uniform vec3 fogColor;
        uniform float fogDensity;
        uniform float nightGlow;

        varying vec2 vUv;
        varying vec3 vColor;
        varying vec3 vWorldPosition;
        varying vec3 vNormal;
        varying float vRandom;
        varying float vFogDepth;

        void main() {
          vec4 texColor = texture2D(leafTexture, vUv);
          if (texColor.a < 0.48) discard;

          vec3 N = normalize(vNormal);
          vec3 L = normalize(sunDirection);
          vec3 V = normalize(cameraPosition - vWorldPosition);
          if (!gl_FrontFacing) N = -N;

          float NdotL = max(dot(N, L), 0.0);
          float leafShadow = smoothstep(0.0, 1.0, dot(N, L) * 0.5 + 0.5);
          float diffuse = NdotL * 0.8 * leafShadow;
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.12;
          float sss = pow(max(dot(-N, L), 0.0), 2.0) * 0.38;

          vec3 baseColor = vColor * texColor.rgb * (0.92 + vRandom * 0.16);
          float ao = exp(-vWorldPosition.y * 0.09);
          baseColor *= 0.84 + 0.16 * ao;

          vec3 fresnelTint = mix(vec3(0.7, 0.85, 0.65), vec3(0.28, 0.92, 1.05) * 2.2, nightGlow);
          vec3 litColor = baseColor * (ambientLight + sunColor * (diffuse + sss)) + fresnel * fresnelTint;
          float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          gl_FragColor = vec4(mix(litColor, fogColor, clamp(fogFactor, 0.0, 1.0)), 1.0);
        }
      `,
      side: THREE.DoubleSide,
    });

    const leafDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: leafTexture,
      alphaTest: 0.48,
    });
    const leafMesh = new THREE.InstancedMesh(
      leafGeo,
      leafMat,
      Math.max(1, data.leafMatrices.length),
    );
    leafMesh.customDepthMaterial = leafDepthMat;
    leafMesh.castShadow = true;
    for (let i = 0; i < data.leafMatrices.length; i++) {
      leafMesh.setMatrixAt(i, data.leafMatrices[i]);
    }
    leafMesh.instanceMatrix.needsUpdate = true;
    scene.add(leafMesh);
    disposables.push(leafGeo, leafMat, leafDepthMat);

    // 3. INTERACTIVE LINEAGE BLOSSOMS (Daylight crystals -> Pandora glowing Avatar spirit lights at night!)
    const activeRolePalette = daylight ? ROLE_COLOR : PANDORA_COLOR;
    const blossomGeo = new THREE.IcosahedronGeometry(1, 1);
    const blossomMat = daylight
      ? new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0x111111,
          emissiveIntensity: 0.32,
          roughness: 0.3,
          metalness: 0.15,
        })
      : new THREE.MeshBasicMaterial({
          color: 0xffffff,
          toneMapped: false, // HDR luminance pushes cleanly into UnrealBloomPass!
        });
    const blossomMesh = new THREE.InstancedMesh(
      blossomGeo,
      blossomMat,
      Math.max(1, data.nodes.length),
    );
    const dummy = new THREE.Object3D();
    const colorTmp = new THREE.Color();
    data.nodes.forEach((pn, idx) => {
      dummy.position.copy(pn.pos);
      dummy.scale.setScalar(daylight ? pn.radius : pn.radius * 1.12);
      dummy.updateMatrix();
      blossomMesh.setMatrixAt(idx, dummy.matrix);
      colorTmp.setHex(activeRolePalette[pn.role]);
      if (!daylight) colorTmp.multiplyScalar(1.45);
      blossomMesh.setColorAt(idx, colorTmp);
    });
    blossomMesh.instanceMatrix.needsUpdate = true;
    if (blossomMesh.instanceColor) blossomMesh.instanceColor.needsUpdate = true;
    scene.add(blossomMesh);
    disposables.push(blossomGeo, blossomMat);

    // 3b. PANDORA NIGHT BIOLUMINESCENCE (glowing node halos, hanging Tree-of-Souls tendrils,
    //     starry sky, glowing root mycelium puddles, and drifting Atokirina' woodsprites!)
    let haloMat: THREE.ShaderMaterial | null = null;
    let tendrilMat: THREE.ShaderMaterial | null = null;
    let spriteMat: THREE.ShaderMaterial | null = null;
    let haloGeo: THREE.BufferGeometry | null = null;

    if (!daylight) {
      // Soft breathing radial glow halo around EVERY archive spirit node
      const nodeCount = data.nodes.length;
      const haloPos = new Float32Array(nodeCount * 3);
      const haloCol = new Float32Array(nodeCount * 3);
      const haloSize = new Float32Array(nodeCount);
      const haloPhase = new Float32Array(nodeCount);
      data.nodes.forEach((pn, idx) => {
        haloPos[idx * 3] = pn.pos.x;
        haloPos[idx * 3 + 1] = pn.pos.y;
        haloPos[idx * 3 + 2] = pn.pos.z;
        colorTmp.setHex(PANDORA_COLOR[pn.role]);
        haloCol[idx * 3] = colorTmp.r;
        haloCol[idx * 3 + 1] = colorTmp.g;
        haloCol[idx * 3 + 2] = colorTmp.b;
        const treeBoost = data.trees[pn.treeIdx]?.leafCount > 1 ? 1.35 : 0.9;
        haloSize[idx] = pn.radius * 14.5 * treeBoost;
        haloPhase[idx] = (idx * 1.6180339) % (Math.PI * 2);
      });
      haloGeo = new THREE.BufferGeometry();
      haloGeo.setAttribute("position", new THREE.BufferAttribute(haloPos, 3));
      haloGeo.setAttribute("aColor", new THREE.BufferAttribute(haloCol, 3));
      haloGeo.setAttribute("aSize", new THREE.BufferAttribute(haloSize, 1));
      haloGeo.setAttribute("aPhase", new THREE.BufferAttribute(haloPhase, 1));
      haloMat = new THREE.ShaderMaterial({
        uniforms: {
          time: { value: 0.0 },
          pixelRatio: { value: renderer.getPixelRatio() },
        },
        vertexShader: `
          attribute vec3 aColor;
          attribute float aSize;
          attribute float aPhase;
          uniform float time;
          uniform float pixelRatio;
          varying vec3 vColor;
          varying float vPulse;
          void main() {
            vColor = aColor;
            vPulse = 0.78 + 0.22 * sin(time * 2.1 + aPhase);
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            float dist = max(2.5, -mvPosition.z);
            gl_PointSize = clamp((aSize * vPulse * pixelRatio * 34.0) / dist, 3.0, 96.0);
          }
        `,
        fragmentShader: `
          precision mediump float;
          varying vec3 vColor;
          varying float vPulse;
          void main() {
            vec2 uv = gl_PointCoord - 0.5;
            float r = length(uv) * 2.0;
            if (r > 1.0) discard;
            float core = exp(-r * r * 7.5);
            float aura = pow(max(0.0, 1.0 - r), 2.4) * 0.72;
            vec3 col = mix(vColor, vec3(1.0), core * 0.65) * (core + aura) * vPulse;
            gl_FragColor = vec4(col, (core + aura) * 0.95);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      scene.add(new THREE.Points(haloGeo, haloMat));
      disposables.push(haloGeo, haloMat);

      // Hanging glowing willow tendrils draping from multi-leaf Pandora trees
      const tendrilPositions: number[] = [];
      const tendrilColors: number[] = [];
      const tendrilAlphas: number[] = [];
      const tendrilPhases: number[] = [];
      const tRand = mulberry32(77177);
      for (const pt of data.trees) {
        if (pt.leafCount < 2) continue;
        for (const pIdx of pt.nodeIndices) {
          const pn = data.nodes[pIdx];
          colorTmp.setHex(PANDORA_COLOR[pn.role]);
          const strands = pt.leafCount >= 6 ? 5 : 3;
          for (let s = 0; s < strands; s++) {
            const ang = (s / strands) * Math.PI * 2 + tRand() * 1.2;
            const ox = Math.cos(ang) * pn.radius * 0.65;
            const oz = Math.sin(ang) * pn.radius * 0.65;
            const drop = Math.min(pn.pos.y - 0.35, 1.85 + tRand() * 2.1);
            if (drop < 0.45) continue;
            const ph = tRand() * Math.PI * 2;
            // Top anchor (bright) -> Bottom tip (soft fade)
            tendrilPositions.push(pn.pos.x + ox, pn.pos.y, pn.pos.z + oz);
            tendrilPositions.push(pn.pos.x + ox * 1.4, pn.pos.y - drop, pn.pos.z + oz * 1.4);
            tendrilColors.push(colorTmp.r, colorTmp.g, colorTmp.b, colorTmp.r, colorTmp.g, colorTmp.b);
            tendrilAlphas.push(0.9, 0.02);
            tendrilPhases.push(ph, ph);
          }
        }
      }
      if (tendrilPositions.length > 0) {
        const tendrilGeo = new THREE.BufferGeometry();
        tendrilGeo.setAttribute("position", new THREE.Float32BufferAttribute(tendrilPositions, 3));
        tendrilGeo.setAttribute("aColor", new THREE.Float32BufferAttribute(tendrilColors, 3));
        tendrilGeo.setAttribute("aAlpha", new THREE.Float32BufferAttribute(tendrilAlphas, 1));
        tendrilGeo.setAttribute("aPhase", new THREE.Float32BufferAttribute(tendrilPhases, 1));
        tendrilMat = new THREE.ShaderMaterial({
          uniforms: { time: { value: 0.0 } },
          vertexShader: `
            attribute vec3 aColor;
            attribute float aAlpha;
            attribute float aPhase;
            uniform float time;
            varying vec3 vColor;
            varying float vAlpha;
            void main() {
              vColor = aColor;
              vAlpha = aAlpha;
              vec3 pos = position;
              float tipWeight = 1.0 - aAlpha;
              pos.x += sin(time * 1.3 + aPhase) * 0.22 * tipWeight;
              pos.z += cos(time * 1.05 + aPhase) * 0.16 * tipWeight;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
            }
          `,
          fragmentShader: `
            precision mediump float;
            varying vec3 vColor;
            varying float vAlpha;
            void main() {
              gl_FragColor = vec4(vColor * 1.35, vAlpha);
            }
          `,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        scene.add(new THREE.LineSegments(tendrilGeo, tendrilMat));
        disposables.push(tendrilGeo, tendrilMat);
      }

      // Bioluminescent root mycelium puddles glowing under multi-leaf trees
      const bigTrees = data.trees.filter((t) => t.leafCount >= 2);
      if (bigTrees.length > 0) {
        const puddleGeo = new THREE.CircleGeometry(1, 24);
        puddleGeo.rotateX(-Math.PI / 2);
        const puddleMat = new THREE.ShaderMaterial({
          vertexShader: `
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: `
            precision mediump float;
            varying vec2 vUv;
            void main() {
              float r = length(vUv - 0.5) * 2.0;
              if (r > 1.0) discard;
              float moss = pow(max(0.0, 1.0 - r), 2.8) * 0.24;
              float ring = exp(-pow((r - 0.62) * 7.0, 2.0)) * 0.11;
              vec3 col = mix(vec3(0.08, 0.55, 0.62), vec3(0.32, 0.16, 0.68), r);
              gl_FragColor = vec4(col, moss + ring);
            }
          `,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const puddleMesh = new THREE.InstancedMesh(puddleGeo, puddleMat, bigTrees.length);
        bigTrees.forEach((pt, idx) => {
          dummy.position.set(pt.origin.x, 0.05, pt.origin.z);
          const rad = pt.canopyRadius * 1.05;
          dummy.scale.set(rad, 1, rad);
          dummy.updateMatrix();
          puddleMesh.setMatrixAt(idx, dummy.matrix);
        });
        puddleMesh.instanceMatrix.needsUpdate = true;
        scene.add(puddleMesh);
        disposables.push(puddleGeo, puddleMat);
      }

      // Starry Pandora sky dome
      const starRand = mulberry32(314159);
      const starCount = 750;
      const starPos = new Float32Array(starCount * 3);
      for (let i = 0; i < starCount; i++) {
        const theta = starRand() * Math.PI * 2;
        const phi = Math.acos(0.12 + starRand() * 0.88);
        const r = 240 + starRand() * 140;
        starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        starPos[i * 3 + 1] = r * Math.cos(phi);
        starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
      const starMat = new THREE.PointsMaterial({
        color: 0xc7f9ff,
        size: 1.1,
        transparent: true,
        opacity: 0.65,
        sizeAttenuation: true,
      });
      scene.add(new THREE.Points(starGeo, starMat));
      disposables.push(starGeo, starMat);

      // 360 Drifting Pandora Woodsprites (Atokirina' glowing spirit seeds)
      const wsRand = mulberry32(271828);
      const wsCount = 360;
      const wsPos = new Float32Array(wsCount * 3);
      const wsCol = new Float32Array(wsCount * 3);
      const wsSeed = new Float32Array(wsCount * 3); // speed, phase, maxH
      const wsSpread = Math.min(110, data.maxRadius * 0.92);
      const wsPalette = [0xffffff, 0x7ef9ff, 0x6ee7b7, 0xe879f9];
      for (let i = 0; i < wsCount; i++) {
        const a = wsRand() * Math.PI * 2;
        const r = Math.sqrt(wsRand()) * wsSpread;
        wsPos[i * 3] = Math.cos(a) * r;
        wsPos[i * 3 + 1] = 0.6;
        wsPos[i * 3 + 2] = Math.sin(a) * r;
        colorTmp.setHex(wsPalette[i % wsPalette.length]);
        wsCol[i * 3] = colorTmp.r;
        wsCol[i * 3 + 1] = colorTmp.g;
        wsCol[i * 3 + 2] = colorTmp.b;
        wsSeed[i * 3] = 0.28 + wsRand() * 0.42;
        wsSeed[i * 3 + 1] = wsRand() * Math.PI * 2;
        wsSeed[i * 3 + 2] = 6.0 + wsRand() * 18.0;
      }
      const wsGeo = new THREE.BufferGeometry();
      wsGeo.setAttribute("position", new THREE.BufferAttribute(wsPos, 3));
      wsGeo.setAttribute("aColor", new THREE.BufferAttribute(wsCol, 3));
      wsGeo.setAttribute("aSeed", new THREE.BufferAttribute(wsSeed, 3));
      spriteMat = new THREE.ShaderMaterial({
        uniforms: {
          time: { value: 0.0 },
          pixelRatio: { value: renderer.getPixelRatio() },
        },
        vertexShader: `
          attribute vec3 aColor;
          attribute vec3 aSeed;
          uniform float time;
          uniform float pixelRatio;
          varying vec3 vColor;
          varying float vFade;
          void main() {
            vColor = aColor;
            float speed = aSeed.x;
            float phase = aSeed.y;
            float maxH = aSeed.z;
            float cycle = fract((time * speed + phase) / maxH);
            vec3 pos = position;
            pos.x += sin(time * 0.55 + phase) * 1.4;
            pos.z += cos(time * 0.48 + phase * 1.3) * 1.4;
            pos.y = 0.5 + cycle * maxH;
            vFade = sin(cycle * 3.14159);
            vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            gl_PointSize = clamp((180.0 * pixelRatio) / max(3.0, -mvPosition.z), 2.5, 22.0);
          }
        `,
        fragmentShader: `
          precision mediump float;
          varying vec3 vColor;
          varying float vFade;
          void main() {
            float r = length(gl_PointCoord - 0.5) * 2.0;
            if (r > 1.0) discard;
            float soft = pow(1.0 - r, 2.2);
            gl_FragColor = vec4(vColor * 1.5, soft * vFade * 0.9);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      scene.add(new THREE.Points(wsGeo, spriteMat));
      disposables.push(wsGeo, spriteMat);
    }

    // 4. Landmark 3D floating signposts above the biggest flagship trees
    const signpostEntries: { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; anchor: THREE.Vector3 }[] = [];
    const landmarkTrees = data.trees.filter((t) => t.leafCount >= 2).slice(0, TOP_SIGNPOST_TREES);
    for (const pt of landmarkTrees) {
      const sub = `${pt.leafCount} archive${pt.leafCount === 1 ? "" : "s"}${pt.totalSeeders > 0 ? ` · ${pt.totalSeeders} S` : ""}`;
      const { sprite, tex, mat } = makeLabelSprite(
        pt.rootLabel,
        pt.tree.external ? ROLE_HEX.external : ROLE_HEX.base,
        sub,
        daylight,
        1.0,
      );
      const anchor = new THREE.Vector3(pt.origin.x, pt.height + 1.6, pt.origin.z);
      sprite.position.copy(anchor);
      scene.add(sprite);
      signpostEntries.push({ sprite, mat, anchor });
      disposables.push(tex, mat);
    }

    // 5. Selection ring around focused tree trunk + blossom reticle
    const beaconGeo = new THREE.RingGeometry(0.92, 1.08, 48);
    beaconGeo.rotateX(-Math.PI / 2);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: daylight ? 0x059669 : 0x34d399,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const beaconRing = new THREE.Mesh(beaconGeo, beaconMat);
    beaconRing.visible = false;
    scene.add(beaconRing);
    disposables.push(beaconGeo, beaconMat);

    const reticleGeo = new THREE.RingGeometry(1.4, 1.72, 32);
    const reticleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
    });
    const reticle = new THREE.Mesh(reticleGeo, reticleMat);
    reticle.visible = false;
    scene.add(reticle);
    disposables.push(reticleGeo, reticleMat);

    // Focused tree's individual branch/blossom labels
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
      const pt = data.trees[treeIdx];
      if (!pt) return;
      for (const pIdx of pt.nodeIndices.slice(0, 16)) {
        const pn = data.nodes[pIdx];
        const { sprite, tex, mat } = makeLabelSprite(
          pn.label,
          ROLE_HEX[pn.role],
          undefined,
          daylight,
          0.74,
        );
        sprite.position.copy(pn.pos).add(new THREE.Vector3(0, pn.radius + 0.75, 0));
        focusedLabelsGroup.add(sprite);
        focusedLabelDisposables.push(tex, mat);
      }
    };

    // Raycasting: click blossom, bark trunk, OR leaves to swoop straight into any tree!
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

      const blossomHits = raycaster.intersectObject(blossomMesh, false);
      if (blossomHits.length > 0 && blossomHits[0].instanceId !== undefined) {
        return blossomHits[0].instanceId;
      }
      const barkHits = raycaster.intersectObject(barkMesh, false);
      if (barkHits.length > 0 && barkHits[0].instanceId !== undefined) {
        const treeIdx = data.branchTreeIds[barkHits[0].instanceId];
        if (treeIdx !== undefined) return data.trees[treeIdx]?.nodeIndices[0] ?? -1;
      }
      const leafHits = raycaster.intersectObject(leafMesh, false);
      if (leafHits.length > 0 && leafHits[0].instanceId !== undefined) {
        const treeIdx = data.leafTreeIds[leafHits[0].instanceId];
        if (treeIdx !== undefined) return data.trees[treeIdx]?.nodeIndices[0] ?? -1;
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
        const pn = data.nodes[idx];
        const pt = data.trees[pn.treeIdx];
        lastHoverIdx = idx;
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
        const pn = data.nodes[idx];
        const pt = data.trees[pn.treeIdx];
        setTourActive(false);
        flyToTree(pt, pn);
      }
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    // WASD / Arrow smooth meadow sweeping
    const keysDown = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (["w", "a", "s", "d", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        keysDown.add(e.key.toLowerCase());
      }
    };
    const onKeyUp = (e: KeyboardEvent) => keysDown.delete(e.key.toLowerCase());
    const onBlur = () => keysDown.clear();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    const ro = new ResizeObserver(() => {
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 320);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer?.setSize(w, h);
    });
    ro.observe(container);

    // Render loop — GPU does all 35,000+ leaf sway calculations via a single float uniform!
    let rafId = 0;
    let windTime = 0;
    let lastTs = performance.now();
    const upVec = new THREE.Vector3(0, 1, 0);
    const forwardVec = new THREE.Vector3();
    const rightVec = new THREE.Vector3();
    const moveVec = new THREE.Vector3();
    let prevSearchKey = "";

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      if (windOnRef.current) {
        windTime += dt;
        leafMat.uniforms.time.value = windTime;
        if (haloMat) haloMat.uniforms.time.value = windTime;
        if (tendrilMat) tendrilMat.uniforms.time.value = windTime;
        if (spriteMat) spriteMat.uniforms.time.value = windTime;
      }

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

      // Highlight matching search trees & focused tree blossoms
      const matchSet = matchedTreeIdxSetRef.current;
      const selT = selectedTreeIdxRef.current;
      const searchKey = matchSet ? `${matchSet.size}:${selT ?? -1}` : `all:${selT ?? -1}`;
      if (searchKey !== prevSearchKey) {
        prevSearchKey = searchKey;
        const haloColAttr = haloGeo?.getAttribute("aColor") as THREE.BufferAttribute | undefined;
        data.nodes.forEach((pn, idx) => {
          const isMatch = matchSet !== null && matchSet.has(pn.treeIdx);
          const isSelected = selT === pn.treeIdx;
          colorTmp.setHex(activeRolePalette[pn.role]);
          if (matchSet !== null && !isMatch) colorTmp.multiplyScalar(0.18);
          else if (isSelected || isMatch) colorTmp.lerp(new THREE.Color(0xffffff), 0.25);
          if (!daylight && (matchSet === null || isMatch)) colorTmp.multiplyScalar(1.45);
          blossomMesh.setColorAt(idx, colorTmp);

          if (haloColAttr) {
            colorTmp.setHex(PANDORA_COLOR[pn.role]);
            if (matchSet !== null && !isMatch) colorTmp.multiplyScalar(0.12);
            else if (isSelected || isMatch) colorTmp.lerp(new THREE.Color(0xffffff), 0.3);
            haloColAttr.setXYZ(idx, colorTmp.r, colorTmp.g, colorTmp.b);
          }

          const baseScale = daylight ? pn.radius : pn.radius * 1.12;
          dummy.position.copy(pn.pos);
          dummy.scale.setScalar(
            isSelected ? baseScale * 1.35 : isMatch ? baseScale * 1.45 : baseScale,
          );
          dummy.updateMatrix();
          blossomMesh.setMatrixAt(idx, dummy.matrix);
        });
        blossomMesh.instanceMatrix.needsUpdate = true;
        if (blossomMesh.instanceColor) blossomMesh.instanceColor.needsUpdate = true;
        if (haloColAttr) haloColAttr.needsUpdate = true;
      }

      // Distance-fade landmark tree signposts
      for (const sp of signpostEntries) {
        const d = camera.position.distanceTo(sp.anchor);
        const fade = THREE.MathUtils.clamp(1.32 - d / 120, 0.12, 0.94);
        sp.mat.opacity = selT !== null ? fade * 0.42 : fade;
      }

      // Focused tree beacon + reticle + branch labels
      rebuildFocusedLabels(selT);
      if (selT !== null && data.trees[selT]) {
        const pt = data.trees[selT];
        beaconRing.visible = true;
        beaconRing.position.set(pt.origin.x, 0.08, pt.origin.z);
        const pulse = 1 + Math.sin(windTime * 3.0) * 0.05;
        beaconRing.scale.setScalar((pt.canopyRadius * 0.75 + 0.9) * pulse);
      } else {
        beaconRing.visible = false;
      }

      const selNodeIdx = selectedPlacedIdxRef.current;
      if (selNodeIdx !== null && data.nodes[selNodeIdx]) {
        const pn = data.nodes[selNodeIdx];
        reticle.visible = true;
        reticle.position.copy(pn.pos);
        reticle.scale.setScalar(pn.radius * (1.2 + Math.sin(windTime * 4) * 0.08));
        reticle.lookAt(camera.position);
      } else {
        reticle.visible = false;
      }

      // Smooth cinematic fly-to camera lerp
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
      if (composer) composer.render();
      else renderer.render(scene, camera);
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
      composer?.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
    };
  }, [webglOk, data, daylight, flyToTree]);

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

  const hudBg = daylight
    ? "bg-[#0d1f1a]/82 border-white/20 text-slate-100"
    : "bg-[#05131b]/82 border-white/15 text-slate-100";

  return (
    <section className="relative flex-1 min-h-0 w-full overflow-hidden bg-[#0b1915] text-slate-100 select-none">
      {/* Full-bleed WebGL Procedural Botanical Forest */}
      <div ref={containerRef} className="absolute inset-0 touch-none" />

      {/* Zen Mode Floating Exit Pill */}
      {zenMode && (
        <button
          type="button"
          onClick={() => setZenMode(false)}
          className={`absolute top-3 right-3 z-30 inline-flex items-center gap-1.5 rounded border backdrop-blur-md px-3 py-1.5 font-mono text-xs hover:border-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer ${hudBg}`}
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
            <div className={`inline-flex items-center gap-2 rounded border backdrop-blur-md px-2.5 py-1.5 font-mono text-[11px] tabular-nums ${hudBg}`}>
              <Trees className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span className="text-emerald-300 font-semibold">{multiNodeCount}</span>
              <span className="text-slate-300">family trees</span>
              <span className="text-white/20">·</span>
              <span className="text-white">{data.trees.length}</span>
              <span className="text-slate-300">planted</span>
              <span className="hidden md:inline text-white/20">·</span>
              <span className="hidden md:inline text-slate-300">
                {data.leafMatrices.length.toLocaleString()} leaves
              </span>
            </div>

            <div className={`inline-flex rounded border backdrop-blur-md p-0.5 font-mono text-[11px] ${hudBg}`}>
              <button
                type="button"
                onClick={() => setFamiliesOnly(false)}
                className={`rounded px-2 py-1 transition-colors cursor-pointer ${
                  !familiesOnly
                    ? "bg-emerald-500/25 text-emerald-200 font-semibold"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                Full Forest
              </button>
              <button
                type="button"
                onClick={() => setFamiliesOnly(true)}
                className={`rounded px-2 py-1 transition-colors cursor-pointer ${
                  familiesOnly
                    ? "bg-emerald-500/25 text-emerald-200 font-semibold"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                Families ({multiNodeCount})
              </button>
            </div>

            <div className={`hidden xl:inline-flex items-center gap-2.5 rounded border backdrop-blur-md px-2.5 py-1.5 font-mono text-[10px] ${hudBg}`}>
              <span style={{ color: ROLE_HEX.base }}>● base</span>
              <span style={{ color: ROLE_HEX.derivative }}>● derivative</span>
              <span style={{ color: ROLE_HEX.quant }}>● quant</span>
            </div>
          </div>

          {/* Right: Search & Fly-To + Lighting/Tour/Wind/Camera Controls */}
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
                className="w-3.5 h-3.5 text-slate-300 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Fly to tree (deepseek, qwen…)"
                aria-label="Search and fly to a tree"
                className={`w-48 sm:w-56 rounded border backdrop-blur-md pl-8 pr-3 py-1.5 font-mono text-xs placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none ${hudBg}`}
              />
              {term && matchedTrees.length > 0 && (
                <span className="absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[10px] text-emerald-300 pointer-events-none">
                  {matchedTrees.length}
                </span>
              )}
            </form>

            <button
              type="button"
              onClick={toggleForestLighting}
              className={`inline-flex items-center gap-1 rounded border backdrop-blur-md px-2.5 py-1.5 font-mono text-[11px] hover:border-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer ${hudBg}`}
              title="Switch between Sunlit Meadow and Pandora Bioluminescent Night (syncs with site theme)"
            >
              {daylight ? <Sun className="w-3 h-3 text-amber-300" /> : <Moon className="w-3 h-3 text-cyan-300" />}
              <span className="hidden sm:inline">{daylight ? "Sunlit" : "Pandora Night"}</span>
            </button>

            <button
              type="button"
              onClick={() => setTourActive((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-2.5 py-1.5 font-mono text-[11px] backdrop-blur-md transition-colors cursor-pointer ${
                tourActive
                  ? "border-emerald-400 bg-emerald-600/35 text-emerald-200"
                  : `${hudBg} hover:border-emerald-400 hover:text-emerald-300`
              }`}
              title="Autopilot sweep across flagship trees (T)"
            >
              {tourActive ? <Pause className="w-3 h-3" /> : <Compass className="w-3 h-3" />}
              <span className="hidden sm:inline">{tourActive ? "Stop" : "Tour"}</span>
            </button>

            <button
              type="button"
              onClick={() => setWindOn((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-2.5 py-1.5 font-mono text-[11px] backdrop-blur-md transition-colors cursor-pointer ${
                windOn
                  ? `${hudBg} hover:border-emerald-400 hover:text-emerald-300`
                  : "border-amber-400/60 bg-amber-900/60 text-amber-200"
              }`}
              title="Toggle forest wind sway"
            >
              {windOn ? <Wind className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span className="hidden md:inline">{windOn ? "Wind" : "Paused"}</span>
            </button>

            <button
              type="button"
              onClick={resetCamera}
              className={`inline-flex items-center gap-1 rounded border backdrop-blur-md px-2.5 py-1.5 font-mono text-[11px] hover:border-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer ${hudBg}`}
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
                  ? "border-emerald-400/80 bg-emerald-700/40 text-emerald-100"
                  : `${hudBg} hover:border-emerald-400`
              }`}
              title="Toggle Largest Trees directory"
            >
              <List className="w-3 h-3" />
              <span className="hidden sm:inline">Groves</span>
            </button>

            <button
              type="button"
              onClick={() => setZenMode(true)}
              className={`inline-flex items-center rounded border backdrop-blur-md p-1.5 hover:border-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer ${hudBg}`}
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
        <div className={`pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-10 hidden sm:flex items-center gap-2 rounded-full border backdrop-blur-md px-3.5 py-1 font-mono text-[10px] whitespace-nowrap ${hudBg}`}>
          <Sparkles className="w-3 h-3 text-emerald-400" aria-hidden="true" />
          Drag to orbit · Right-drag or WASD to sweep forest · Scroll to dive under canopies · Click any tree or blossom
        </div>
      )}

      {/* Hover Tooltip */}
      {hovered && !zenMode && (
        <div
          className="pointer-events-none fixed z-30 rounded border border-emerald-400/60 bg-[#0a1b16]/94 px-3 py-2 shadow-2xl backdrop-blur-md max-w-xs"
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
              {hovered.tree.leafCount} {hovered.tree.leafCount === 1 ? "archive" : "archives"} in tree
            </span>
          </div>
          <div className="font-mono text-xs font-semibold text-white truncate mt-0.5">
            {hovered.node.label}
          </div>
          {hovered.node.id >= 0 && (
            <div className="font-mono text-[10px] text-slate-300">
              {humanSize(forest.nodes[hovered.node.id].m.totalSize)} · click to swoop into tree
            </div>
          )}
        </div>
      )}

      {/* Selected Tree & Blossom Inspector (Bottom Left) */}
      {selectedTree && selectedForestNode && !zenMode && (
        <aside className="absolute left-3 right-3 sm:right-auto bottom-3 sm:w-[400px] z-20 rounded border border-emerald-400/50 bg-[#0a1b16]/92 p-4 shadow-2xl backdrop-blur-md space-y-3 select-text">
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
              className="rounded border border-white/15 bg-white/5 p-1 text-slate-300 hover:text-white cursor-pointer shrink-0"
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
            <div className="rounded border border-amber-400/40 bg-amber-500/15 px-2.5 py-1.5 font-mono text-[11px] text-amber-200 flex items-center justify-between gap-2">
              <span className="truncate">Base: {selectedTree.tree.external}</span>
              <Link
                to={`/archive?repo=${encodeURIComponent(selectedTree.tree.external)}`}
                className="shrink-0 text-amber-300 underline hover:text-white"
              >
                Archive
              </Link>
            </div>
          )}

          {selectedTree.nodeIndices.length > 1 && (
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] uppercase tracking-widest text-slate-300">
                Branches &amp; Leaves ({selectedTree.nodeIndices.length})
              </div>
              <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                {selectedTree.nodeIndices.map((pIdx) => {
                  const pn = data.nodes[pIdx];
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
                          ? "border-emerald-400/75 bg-emerald-500/20 text-white"
                          : "border-white/10 bg-white/5 text-slate-200 hover:border-emerald-400/60 hover:text-white"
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

          <button
            type="button"
            onClick={() => copyText("pull", downloadCommandFor(selectedForestNode.m, true))}
            className="w-full flex items-center justify-between gap-2 rounded border border-white/15 bg-black/35 px-2.5 py-1.5 font-mono text-[11px] text-slate-100 hover:border-emerald-400 transition-colors cursor-pointer text-left"
          >
            <span className="truncate">
              <span className="text-emerald-400 mr-1.5">$</span>
              {downloadCommandFor(selectedForestNode.m, true)}
            </span>
            {copied === "pull" ? (
              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-300 shrink-0" />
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
            <span className="font-mono text-[10px] text-slate-300">
              btih:{selectedForestNode.m.infoHashHex.slice(0, 10)}…
            </span>
          </div>
        </aside>
      )}

      {/* Collapsible Largest Trees Directory (Bottom Right) */}
      {grovesOpen && !zenMode && (
        <aside className="absolute right-3 bottom-3 z-20 flex w-[min(calc(100%-1.5rem),20rem)] max-h-[52dvh] flex-col overflow-hidden rounded border border-white/20 bg-[#0a1b16]/88 shadow-2xl backdrop-blur-md">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3.5 py-2.5">
            <div>
              <div className="font-mono text-xs font-bold text-white">
                {term ? `Matches (${matchedTrees.length})` : "Largest Trees"}
              </div>
              <div className="font-mono text-[10px] text-slate-300">
                Click any tree to swoop into its canopy
              </div>
            </div>
            <button
              type="button"
              onClick={() => setGrovesOpen(false)}
              className="rounded border border-white/15 bg-white/5 p-1 text-slate-300 hover:text-white cursor-pointer"
              aria-label="Hide groves list"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-y-auto divide-y divide-white/10">
            {matchedTrees.slice(0, 60).map((pt) => {
              const active = selectedTree?.treeIdx === pt.treeIdx;
              const barPct = Math.min(
                100,
                Math.round((pt.leafCount / Math.max(1, data.trees[0]?.leafCount || 1)) * 100),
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
                    active ? "bg-emerald-500/20 text-white" : "hover:bg-white/5 text-slate-200"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="truncate font-semibold">{shortModelName(pt.rootLabel, 24)}</span>
                    <span className="shrink-0 text-emerald-300 tabular-nums">
                      {pt.leafCount} {pt.leafCount === 1 ? "node" : "nodes"}
                    </span>
                  </div>
                  <div className="mt-1 h-1 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-lime-300"
                      style={{ width: `${Math.max(8, barPct)}%` }}
                    />
                  </div>
                </button>
              );
            })}
            {matchedTrees.length === 0 && (
              <div className="px-3.5 py-6 text-center font-mono text-xs text-slate-300">
                No matching trees in forest.
              </div>
            )}
          </div>
        </aside>
      )}
    </section>
  );
}
