/**
 * Forest social & hybrid play — technical plan v1.1 §3.2 (Idea 2, 模型社交与杂交玩法).
 *
 * Pure TypeScript module: no three.js, no DOM, no network — unit-testable offline.
 * The CatalogTree/Swarm3D scenes bake these scalars into their existing
 * instanced buffers / LineSegments systems inside their own useEffect scene
 * builders and animate() loops; this module never touches the scenes directly.
 *
 * Reuses existing data interfaces only (no new data pipelines):
 *  - `isLineageRelated` / `extractFamilyStem` (lib/lineage.ts): same-family
 *    (fork/base_model/stem) pairs become visible Bezier root bridges in the
 *    forest; the Galaxy constellation arcs already use the same predicate.
 *  - `ParsedModelEvent.files[].sha256` + `architecture` (feed.ts / nip35.ts):
 *    cross-family compatibility ("both Qwen series") drives the pollen
 *    particle flows — shared weight hashes ≥ 10 MiB, or the same family
 *    architecture (e.g. qwen3), between trees that are NOT same-family.
 *
 * Drag-to-hybrid (§3.2 杂交): a pure pointer state machine selects two real
 * model trees; dropping one onto the other spawns an ephemeral hybrid tree
 * spec (average totalSize → height, deterministic mulberry32 seed from
 * hash32(seedA+seedB), 50/50 role-color mix). Clicking the hybrid opens the
 * parent panel with links to the real `/model/:hash` pages — navigation is
 * never faked. Hybrids are ephemeral component state: they are NOT persisted
 * (acceptance: refresh makes hybrid trees disappear) and never written to any
 * relay (纯视觉, zero relay writes). Only the layer-visibility preference
 * persists, under `openweights:forest-social` (openweights:* convention,
 * same as `openweights:quests` / `openweights:audio`).
 */
import type { ParsedModelEvent } from "@nostrface/core";
import { extractFamilyStem, isLineageRelated } from "./lineage";

/* ------------------------------------------------------------------ */
/* Constants                                                             */
/* ------------------------------------------------------------------ */

/** localStorage key for the persisted social-layer preference (openweights:* prefix). */
export const SOCIAL_STORAGE_KEY = "openweights:forest-social";

/** §3.2 technical choice: pollen particle cap (instanced buffer, no GC). */
export const POLLEN_PARTICLE_BUDGET = 2000;

/** Hard cap on the number of pollen flows between tree pairs. */
export const MAX_POLLEN_PAIRS = 64;

/** §3.2 acceptance 3: hybrid tree must appear within this window of the drop. */
export const HYBRID_SPAWN_DEADLINE_MS = 1000;

/** Same 10 MiB weight-file floor as lineage.ts shared-weights matching. */
const WEIGHT_MIN_BYTES = 10 * 1024 * 1024;

const HEX64_RE = /^[0-9a-f]{64}$/i;

/* ------------------------------------------------------------------ */
/* Small deterministic helpers (local copies — CatalogTree.tsx owns its)*/
/* ------------------------------------------------------------------ */

function hash32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/* Types                                                                 */
/* ------------------------------------------------------------------ */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A same-family (fork) tree pair connected by a visible root bridge. */
export interface RootBridge {
  aInfoHashHex: string;
  bInfoHashHex: string;
  /** deterministic per-bridge shape seed (scene bakes Bezier twist) */
  seed: number;
}

/** A compatible cross-family pair the pollen particles flow between. */
export interface PollenFlow {
  fromInfoHashHex: string;
  toInfoHashHex: string;
  /** why the two trees are compatible (drives particle tint) */
  reason: "shared_weights" | "architecture";
  /** particle count assigned to this flow (total across flows ≤ budget) */
  particleCount: number;
}

export interface SocialGraph {
  bridges: RootBridge[];
  pollen: PollenFlow[];
}

/** Ephemeral hybrid-tree spec produced by a drag drop (§3.2). */
export interface HybridTreeSpec {
  /** deterministic id for the pair (sorted infohashes) */
  id: string;
  parents: {
    infoHashHex: string;
    modelId: string;
    title: string;
    /** real navigation target — clicking the hybrid links here */
    href: string;
  }[];
  /** mulberry32 seed = hash32(seedA+seedB) for the cloned procedural tree */
  seed: number;
  /** average totalSize of the parents (scene maps to canopy height) */
  baseSize: number;
  /** role colors are mixed 50/50 for trunk + canopy */
  colorMix: 0.5;
  /** clock ms the hybrid was spawned (drag-drop latency check) */
  spawnedAtMs: number;
}

export interface SocialLayerSettings {
  showRootBridges: boolean;
  showPollen: boolean;
}

export interface HybridBoardDeps {
  /** the model feed currently rendered by the scene */
  models: ParsedModelEvent[];
  /** persistence for `openweights:forest-social` (injectable; null = memory) */
  storage?: Storage | null;
  /** clock ms (injectable for offline tests) */
  now?: () => number;
}

export interface HybridBoard {
  /** current relation-filter result (bridges + pollen flows) */
  graph(): SocialGraph;
  /** persisted layer visibility (restored after refresh) */
  settings(): SocialLayerSettings;
  setSettings(patch: Partial<SocialLayerSettings>): SocialLayerSettings;
  /** pointer hover highlight; null clears */
  hover(infoHashHex: string | null): string | null;
  /** start dragging tree A; false when the hash is not a rendered model */
  beginDrag(infoHashHex: string): boolean;
  /** drag target under the pointer; returns the hash or null */
  dragOver(infoHashHex: string): string | null;
  /** end the drag by releasing the dragged tree onto the hovered target (HTML5 drop event): hybrid spec, or null */
  endDrop(): HybridTreeSpec | null;
  /** cancel the current drag (ESC / pointer release off-target) */
  cancelDrag(): void;
  /** currently dragging source hash, or null */
  draggingHash(): string | null;
  /** ephemeral hybrids — in-memory only, never persisted */
  hybrids(): HybridTreeSpec[];
}

/* ------------------------------------------------------------------ */
/* Relation filtering (§3.2 关系筛选)                                 */
/* ------------------------------------------------------------------ */

/** Real weight-file hashes ≥ 10 MiB (same floor as lineage.ts). */
function realWeightHashes(m: ParsedModelEvent): Set<string> {
  const out = new Set<string>();
  for (const f of m.files ?? []) {
    if (
      f.size >= WEIGHT_MIN_BYTES &&
      f.sha256 &&
      HEX64_RE.test(f.sha256)
    ) {
      out.add(f.sha256.toLowerCase());
    }
  }
  return out;
}

function sharedWeightCount(a: ParsedModelEvent, b: ParsedModelEvent): number {
  if (!a.files?.length || !b.files?.length) return 0;
  const bHashes = realWeightHashes(b);
  let shared = 0;
  for (const f of a.files) {
    if (
      f.size >= WEIGHT_MIN_BYTES &&
      f.sha256 &&
      HEX64_RE.test(f.sha256) &&
      bHashes.has(f.sha256.toLowerCase())
    ) {
      shared += 1;
    }
  }
  return shared;
}

function normArch(m: ParsedModelEvent): string {
  return (m.architecture ?? "").trim().toLowerCase();
}

function uniqueModels(models: ParsedModelEvent[]): ParsedModelEvent[] {
  const seen = new Set<string>();
  const out: ParsedModelEvent[] = [];
  for (const m of models) {
    if (!m || m.type !== "model") continue;
    const h = (m.infoHashHex ?? "").toLowerCase();
    if (!h || seen.has(h)) continue;
    seen.add(h);
    out.push(m);
  }
  return out;
}

/**
 * §3.2 relationship filtering over the rendered model set:
 *  - root bridges = same-family pairs (`isLineageRelated`: fork /
 *    base_model / same repo / same family stem);
 *  - pollen flows = NOT same-family but compatible (shared weight hashes
 *    ≥ 10 MiB, or the same family architecture such as Qwen/qwen3),
 *    capped at MAX_POLLEN_PAIRS with a fair share of the POLLEN_PARTICLE_BUDGET.
 */
export function computeSocialGraph(models: ParsedModelEvent[]): SocialGraph {
  const uniq = uniqueModels(models);
  const bridges: RootBridge[] = [];
  const pollenCandidates: PollenFlow[] = [];

  for (let i = 0; i < uniq.length; i++) {
    for (let j = i + 1; j < uniq.length; j++) {
      const a = uniq[i];
      const b = uniq[j];
      const aHash = a.infoHashHex.toLowerCase();
      const bHash = b.infoHashHex.toLowerCase();
      if (isLineageRelated(a, b)) {
        bridges.push({
          aInfoHashHex: aHash,
          bInfoHashHex: bHash,
          seed: hash32(`${aHash}+${bHash}`),
        });
        continue;
      }
      // Compatibility across distinct families → pollen.
      const shared = sharedWeightCount(a, b);
      if (shared > 0) {
        pollenCandidates.push({
          fromInfoHashHex: aHash,
          toInfoHashHex: bHash,
          reason: "shared_weights",
          particleCount: 0,
        });
      } else if (normArch(a) && normArch(a) === normArch(b)) {
        pollenCandidates.push({
          fromInfoHashHex: aHash,
          toInfoHashHex: bHash,
          reason: "architecture",
          particleCount: 0,
        });
      }
    }
  }

  const capped = pollenCandidates.slice(0, MAX_POLLEN_PAIRS);
  const perFlow = capped.length
    ? Math.max(1, Math.floor(POLLEN_PARTICLE_BUDGET / capped.length))
    : 0;
  const pollen = capped.map((f) => ({ ...f, particleCount: perFlow }));

  return { bridges, pollen };
}

/* ------------------------------------------------------------------ */
/* Geometry helpers used by the scene animate() loop (§3.2 技术选型)  */
/* ------------------------------------------------------------------ */

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/**
 * Point on the root-bridge Bezier between two tree base positions.
 * The curve sags below both trees (roots intertwine underground), so the
 * control point is the midpoint pushed down by `sagDepth` × span.
 */
export function rootBridgePoint(
  a: Vec3,
  b: Vec3,
  t: number,
  sagDepth = 0.35,
): Vec3 {
  const tt = clamp01(t);
  const mx = (a.x + b.x) / 2;
  const my = Math.min(a.y, b.y) - sagDepth * span(a, b);
  const mz = (a.z + b.z) / 2;
  const u = 1 - tt;
  return {
    x: u * u * a.x + 2 * u * tt * mx + tt * tt * b.x,
    y: u * u * a.y + 2 * u * tt * my + tt * tt * b.y,
    z: u * u * a.z + 2 * u * tt * mz + tt * tt * b.z,
  };
}

function span(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Point on a pollen arc from tree A to tree B at time `timeSec`:
 * the particle rides a lifted Bezier (pollen floats up between canopies) with
 * a deterministic per-particle curl-style wobble — no per-frame allocation,
 * so the scene can update its instanced Points buffer in animate() with zero
 * GC pressure (total live particles across all flows ≤ POLLEN_PARTICLE_BUDGET).
 */
export function pollenPoint(
  from: Vec3,
  to: Vec3,
  t: number,
  particleIndex: number,
  timeSec: number,
  lift = 0.6,
): Vec3 {
  const tt = clamp01(t);
  const mx = (from.x + to.x) / 2;
  const my = Math.max(from.y, to.y) + lift * span(from, to);
  const mz = (from.z + to.z) / 2;
  const u = 1 - tt;
  // wobble fades to zero at both endpoints (particle is born at the source
  // canopy and dies at the target canopy — no drift off the Bezier ends)
  const envelope = 4 * tt * (1 - tt);
  const wobble = 0.15 * envelope * Math.sin(timeSec * 1.7 + particleIndex * 2.39996);
  const wobbleZ = 0.15 * envelope * Math.cos(timeSec * 1.3 + particleIndex * 1.61803);
  return {
    x: u * u * from.x + 2 * u * tt * mx + tt * tt * to.x + wobble,
    y: u * u * from.y + 2 * u * tt * my + tt * tt * to.y,
    z: u * u * from.z + 2 * u * tt * mz + tt * tt * to.z + wobbleZ,
  };
}

/* ------------------------------------------------------------------ */
/* Hybrid tree spec (§3.2 杂交生成)                                   */
/* ------------------------------------------------------------------ */

/** Real model page for a hybrid parent — clicking never fakes navigation. */
export function modelHref(infoHashHex: string): string {
  return `/model/${infoHashHex.toLowerCase()}`;
}

/**
 * Deterministic hybrid-tree spec for a dragged pair:
 *  - height input = mean of both `totalSize` values (scene maps to canopy);
 *  - procedural shape seed = `hash32(seedA + seedB)` fed to mulberry32 so the
 *    cloned procedural tree is reproducible;
 *  - trunk/canopy role colors blended 50/50.
 */
export function hybridTreeSpec(
  a: ParsedModelEvent,
  b: ParsedModelEvent,
  nowMs: number,
): HybridTreeSpec {
  const aHash = a.infoHashHex.toLowerCase();
  const bHash = b.infoHashHex.toLowerCase();
  const [lo, hi] = aHash <= bHash ? [aHash, bHash] : [bHash, aHash];
  return {
    id: `${lo}-${hi}`,
    parents: [a, b].map((m) => ({
      infoHashHex: m.infoHashHex.toLowerCase(),
      modelId: m.modelId,
      title: m.title,
      href: modelHref(m.infoHashHex),
    })),
    seed: hash32(`${lo}+${hi}`),
    baseSize: (a.totalSize + b.totalSize) / 2,
    colorMix: 0.5,
    spawnedAtMs: nowMs,
  };
}

/* ------------------------------------------------------------------ */
/* Drag state machine + preference persistence (§3.2 交互)           */
/* ------------------------------------------------------------------ */

interface PersistedSettings {
  v: 1;
  showRootBridges: boolean;
  showPollen: boolean;
}

const DEFAULT_SETTINGS: PersistedSettings = {
  v: 1,
  showRootBridges: true,
  showPollen: true,
};

function parseSettings(raw: string | null): PersistedSettings {
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    const obj = JSON.parse(raw) as Partial<PersistedSettings>;
    if (obj?.v !== 1) return { ...DEFAULT_SETTINGS };
    return {
      v: 1,
      showRootBridges:
        typeof obj.showRootBridges === "boolean"
          ? obj.showRootBridges
          : DEFAULT_SETTINGS.showRootBridges,
      showPollen:
        typeof obj.showPollen === "boolean"
          ? obj.showPollen
          : DEFAULT_SETTINGS.showPollen,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function defaultStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Create the §3.2 drag-to-hybrid board.
 * Restores the layer-visibility preference from `openweights:forest-social`
 * (refresh keeps the toggles), while hybrid trees stay ephemeral in-memory
 * state — a refresh drops them (acceptance 4: 刷新后杂交树消失), and nothing
 * is ever written to any relay.
 */
export function createHybridBoard(deps: HybridBoardDeps): HybridBoard {
  const storage =
    deps.storage === undefined ? defaultStorage() : deps.storage;
  const now = deps.now ?? (() => Date.now());
  const graph = computeSocialGraph(deps.models);

  const byHash = new Map<string, ParsedModelEvent>();
  for (const m of uniqueModels(deps.models)) {
    byHash.set(m.infoHashHex.toLowerCase(), m);
  }

  function safely<T>(fn: () => T): T | null {
    try {
      return fn();
    } catch {
      return null;
    }
  }

  let settings = parsePersistedSafe();
  function parsePersistedSafe(): PersistedSettings {
    return parseSettings(safely(() => storage?.getItem(SOCIAL_STORAGE_KEY) ?? null));
  }

  let hovered: string | null = null;
  let dragging: string | null = null;
  let dragTarget: string | null = null;
  const hybrids: HybridTreeSpec[] = [];

  function persist(): void {
    safely(() => storage?.setItem(SOCIAL_STORAGE_KEY, JSON.stringify(settings)));
  }

  return {
    graph(): SocialGraph {
      return {
        bridges: settings.showRootBridges ? graph.bridges : [],
        pollen: settings.showPollen ? graph.pollen : [],
      };
    },
    settings(): SocialLayerSettings {
      return {
        showRootBridges: settings.showRootBridges,
        showPollen: settings.showPollen,
      };
    },
    setSettings(patch: Partial<SocialLayerSettings>): SocialLayerSettings {
      if (typeof patch.showRootBridges === "boolean") {
        settings.showRootBridges = patch.showRootBridges;
      }
      if (typeof patch.showPollen === "boolean") {
        settings.showPollen = patch.showPollen;
      }
      persist();
      return this.settings();
    },
    hover(infoHashHex: string | null): string | null {
      const h = infoHashHex?.toLowerCase() ?? null;
      hovered = h && byHash.has(h) ? h : null;
      return hovered;
    },
    beginDrag(infoHashHex: string): boolean {
      const h = infoHashHex.toLowerCase();
      if (!byHash.has(h)) return false;
      dragging = h;
      dragTarget = hovered === h ? h : null;
      return true;
    },
    dragOver(infoHashHex: string): string | null {
      if (!dragging) return null;
      const h = infoHashHex.toLowerCase();
      dragTarget = byHash.has(h) ? h : null;
      return dragTarget;
    },
    endDrop(): HybridTreeSpec | null {
      if (!dragging || !dragTarget || dragTarget === dragging) return null;
      const a = byHash.get(dragging);
      const b = byHash.get(dragTarget);
      if (!a || !b) return null;
      const hybrid = hybridTreeSpec(a, b, now());
      hybrids.push(hybrid);
      dragging = null;
      dragTarget = null;
      return hybrid;
    },
    cancelDrag(): void {
      dragging = null;
      dragTarget = null;
    },
    draggingHash(): string | null {
      return dragging;
    },
    hybrids(): HybridTreeSpec[] {
      return hybrids;
    },
  };
}

/** Deterministic per-hybrid procedural RNG (exposed for the scene builder). */
export function hybridRng(seed: number): () => number {
  return mulberry32(seed);
}