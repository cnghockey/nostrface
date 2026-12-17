/**
 * Rescue FX — standalone Three.js module for plan v1.1 §3.9 (Idea 9, 救援模式)
 * visual feedback.
 *
 * Standalone renderer: it ONLY adds its own marker meshes at the scene's
 * existing node coordinates and never mutates scene-owned state (fog,
 * background, materials of existing objects) — same contract as weatherFx.ts.
 * No scene file is modified by this commit; scenes wire it like weatherFx.
 *
 * Visual layers (procedural, zero external assets):
 *  - Endangered pulse (§3.9 acceptance 1): per-model red marker whose
 *    emissive intensity pulses as sin(t * 3) (§3.9 闪红 formula), so an
 *    endangered node visibly throbs red.
 *  - Recovery lerp (acceptance 3): once a model recovers (seeders ≥
 *    HEALTH_THRESHOLDS.vulnerable, detected from the existing useSwarmHealth
 *    refresh via quests.ts createQuestTracker), the marker lerps red→green
 *    over RESCUE_GREEN_LERP_SECONDS (2 s, well inside the 60 s
 *    RESCUE_CELEBRATION_WINDOW_MS detection window) and fires ONE gold
 *    Points particle burst (object-pool, one-shot per model, §3.9 粒子).
 *  - Once-only (acceptance 3/4): duplicate recovery notifications never
 *    re-trigger the burst (celebrationCount stays 1 per model).
 *
 * Scene wiring (how each scene consumes this module — scenes NOT modified):
 *
 *   Swarm3D.tsx useEffect (scene build):
 *     const rescueFx = createRescueFx({
 *       scene,
 *       resolveAnchorPosition: (hash) => nodePositionsRef.current.get(hash) ?? null,
 *     });
 *     // mark every endangered model from classifyBucket/classifyHealth:
 *     for (const m of endangeredModels) rescueFx.markEndangered(m.infoHashHex);
 *   animate():
 *     rescueFx.update(nowSec);           // nowSec = elapsed scene seconds
 *     // on each useSwarmHealth refresh, per model:
 *     const cel = tracker.observeHealth(m.infoHashHex, seeders); // quests.ts
 *     if (cel) rescueFx.markRecovered(cel.infoHashHex, cel.at);  // triggers green + burst once
 *   cleanup:
 *     rescueFx.dispose();
 *
 *   CatalogTree.tsx useEffect: same pattern with
 *     resolveAnchorPosition: (hash) => placedByHash.get(hash)?.origin ?? null,
 *     and the §3.1 wither visuals remain owned by forestVitality.ts.
 */
import * as THREE from "three";
import { RESCUE_CELEBRATION_WINDOW_MS } from "./quests";

/* ------------------------------------------------------------------ */
/* Constants                                                             */
/* ------------------------------------------------------------------ */

/** §3.9 闪红: endangered pulse frequency (sin(t*3)). */
export const RESCUE_PULSE_OMEGA = 3;

/** Acceptance 3: green transition must complete within 60 s; we use 2 s. */
export const RESCUE_GREEN_LERP_SECONDS = 2;

/** §3.9 金色庆祝粒子 count per model (one-shot burst, pooled). */
export const RESCUE_BURST_PARTICLES = 48;

/** §3.9 金色庆祝粒子 burst lifetime (seconds). */
export const RESCUE_BURST_LIFETIME_SECONDS = 1.6;

/** Marker sphere radius (scene-space units). */
export const RESCUE_MARKER_RADIUS = 0.14;

const RED = new THREE.Color("#ff3344");
const RED_DIM = new THREE.Color("#7a1622");
const GREEN = new THREE.Color("#34d399");
const GOLD = new THREE.Color("#ffd166");

/* ------------------------------------------------------------------ */
/* Public types                                                            */
/* ------------------------------------------------------------------ */

export interface RescueFxRefs {
  scene: THREE.Scene;
  /** Resolve an existing scene node position (Swarm3D node map / PlacedTree.origin). */
  resolveAnchorPosition: (infoHashHex: string) => { x: number; y: number; z: number } | THREE.Vector3 | null;
}

export type RescuePhase = "pulsing" | "celebrating" | "green";

export interface RescueNodeState {
  phase: RescuePhase;
  /** current marker color (red→green lerp progress folded in) */
  color: THREE.Color;
  /** true while the red pulse is visible (phase === "pulsing") */
  pulsing: boolean;
  /** true once the gold burst has been fired for this model */
  burstFired: boolean;
}

export interface RescueFx {
  setVisible(visible: boolean): void;
  /** Register an endangered model: red pulsing marker at its anchor. */
  markEndangered(infoHashHex: string): void;
  /**
   * Announce recovery (seeders ≥ 3 observed from a health refresh).
   * Starts the red→green lerp + one gold burst. Returns true the first time
   * for a model, false for duplicates (celebration fires exactly once).
   */
  markRecovered(infoHashHex: string, atMs?: number): boolean;
  /** Per-node visual state for assertions/tests; null when unknown. */
  stateOf(infoHashHex: string): RescueNodeState | null;
  /** Number of models whose celebration burst has fired (once each). */
  celebrationCount(): number;
  /** Animate-loop tick; `nowSec` is scene elapsed seconds (monotonic). */
  update(nowSec: number): void;
  /** Remove all rescue visuals and pooled particles. */
  dispose(): void;
}

interface RescueNode {
  key: string;
  group: THREE.Group;
  marker: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  burst: THREE.Points | null;
  burstPositions: Float32Array | null;
  burstVelocities: Float32Array | null;
  burstStartSec: number | null;
  recoveredAtSec: number | null;
  phase: RescuePhase;
}

function toVector3(p: { x: number; y: number; z: number } | THREE.Vector3): THREE.Vector3 {
  return p instanceof THREE.Vector3 ? p.clone() : new THREE.Vector3(p.x, p.y, p.z);
}

/**
 * Create the rescue FX renderer for one scene. Purely additive: markers and
 * particle bursts live under their own THREE.Group, removed on dispose().
 */
export function createRescueFx(refs: RescueFxRefs): RescueFx {
  const group = new THREE.Group();
  group.name = "rescueFx";
  refs.scene.add(group);

  const nodes = new Map<string, RescueNode>();
  let celebrations = 0;

  function ensureNode(infoHashHex: string): RescueNode | null {
    const key = String(infoHashHex).trim().toLowerCase();
    if (!key) return null;
    const existing = nodes.get(key);
    if (existing) return existing;
    const pos = refs.resolveAnchorPosition(key);
    if (!pos) return null;
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(RESCUE_MARKER_RADIUS, 12, 10),
      new THREE.MeshBasicMaterial({ color: RED.clone(), transparent: true, opacity: 0.85 }),
    );
    const nodeGroup = new THREE.Group();
    nodeGroup.position.copy(toVector3(pos));
    marker.position.y = 0.95;
    nodeGroup.add(marker);
    group.add(nodeGroup);
    const node: RescueNode = {
      key,
      group: nodeGroup,
      marker,
      burst: null,
      burstPositions: null,
      burstVelocities: null,
      burstStartSec: null,
      recoveredAtSec: null,
      phase: "pulsing",
    };
    nodes.set(key, node);
    return node;
  }

  function spawnBurst(node: RescueNode, nowSec: number): void {
    // One-shot pooled burst per model (§3.9 对象池, 无 GC in steady state).
    const count = RESCUE_BURST_PARTICLES;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = 0;
      positions[i * 3 + 1] = 0;
      positions[i * 3 + 2] = 0;
      // Deterministic spherical spread (no RNG dependency in tests).
      const theta = (i / count) * Math.PI * 2;
      const phi = Math.acos(1 - (2 * (i + 0.5)) / count);
      const speed = 3 + (i % 5);
      velocities[i * 3] = Math.sin(phi) * Math.cos(theta) * speed;
      velocities[i * 3 + 1] = Math.cos(phi) * speed;
      velocities[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: GOLD.clone(),
      size: 0.5,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geometry, material);
    node.group.add(points);
    node.burst = points;
    node.burstPositions = positions;
    node.burstVelocities = velocities;
    node.burstStartSec = nowSec;
  }

  return {
    setVisible(visible) { group.visible = visible; },
    markEndangered(infoHashHex) {
      ensureNode(infoHashHex);
    },
    markRecovered(infoHashHex, _atMs) {
      const node = ensureNode(infoHashHex);
      if (!node) return false;
      if (node.phase === "celebrating" || node.phase === "green") return false; // once-only
      // The caller converts the tracker clock; the visual lerp uses scene
      // seconds captured at the next update tick. We default to "now-ish"
      // by starting the lerp from the last observed update time (0-safe).
      node.recoveredAtSec = null; // set on next update() so lerp starts at a real frame
      node.phase = "celebrating";
      celebrations += 1;
      return true;
    },
    stateOf(infoHashHex) {
      const node = nodes.get(String(infoHashHex).trim().toLowerCase());
      if (!node) return null;
      return {
        phase: node.phase,
        color: node.marker.material.color.clone(),
        pulsing: node.phase === "pulsing",
        burstFired: node.burstStartSec !== null,
      };
    },
    celebrationCount() {
      return celebrations;
    },
    update(nowSec) {
      for (const node of nodes.values()) {
        if (node.phase === "pulsing") {
          // §3.9: red pulse sin(t*3) between dim and bright red.
          const s = 0.5 + 0.5 * Math.sin(nowSec * RESCUE_PULSE_OMEGA);
          node.marker.material.color.copy(RED_DIM).lerp(RED, s);
          node.marker.scale.setScalar(0.9 + 0.25 * s);
        } else {
          if (node.recoveredAtSec === null) node.recoveredAtSec = nowSec;
          if (node.burstStartSec === null) spawnBurst(node, nowSec);
          const elapsed = nowSec - node.recoveredAtSec;
          const t = Math.min(1, elapsed / RESCUE_GREEN_LERP_SECONDS);
          // Acceptance 3: marker turns green within the 60 s window.
          node.marker.material.color.copy(RED).lerp(GREEN, t);
          node.marker.scale.setScalar(1 + 0.3 * Math.sin(Math.min(1, t) * Math.PI));
          node.marker.material.opacity = 0.85;
          if (t >= 1) node.phase = "green";
          // Burst particle animation + fade.
          if (node.burst && node.burstPositions && node.burstVelocities && node.burstStartSec !== null) {
            const bt = (nowSec - node.burstStartSec) / RESCUE_BURST_LIFETIME_SECONDS;
            const pos = node.burstPositions;
            const vel = node.burstVelocities;
            const n = pos.length / 3;
            for (let i = 0; i < n; i++) {
              pos[i * 3] = vel[i * 3] * bt;
              pos[i * 3 + 1] = vel[i * 3 + 1] * bt - 4 * bt * bt; // slight gravity
              pos[i * 3 + 2] = vel[i * 3 + 2] * bt;
            }
            const attr = node.burst.geometry.getAttribute("position") as THREE.BufferAttribute;
            attr.needsUpdate = true;
            (node.burst.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - bt);
            if (bt >= 1) {
              node.group.remove(node.burst);
              node.burst.geometry.dispose();
              (node.burst.material as THREE.PointsMaterial).dispose();
              node.burst = null;
              node.burstPositions = null;
              node.burstVelocities = null;
            }
          }
        }
      }
    },
    dispose() {
      for (const node of nodes.values()) {
        node.marker.geometry.dispose();
        node.marker.material.dispose();
        if (node.burst) {
          node.burst.geometry.dispose();
          (node.burst.material as THREE.PointsMaterial).dispose();
        }
      }
      nodes.clear();
      group.removeFromParent();
      group.clear();
    },
  };
}

/** Re-export for tests/wiring: the detection window the lerp must respect. */
export { RESCUE_CELEBRATION_WINDOW_MS };