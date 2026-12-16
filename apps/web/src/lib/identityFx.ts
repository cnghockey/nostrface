/**
 * Identity FX — standalone Three.js module for plan v1.1 §3.3 (Nostr 玩家身份,
 * 萤火虫化身) and §3.10 (个人贡献可视化).
 *
 * Standalone renderer: it ONLY adds its own meshes at the scene's existing
 * node coordinates and never mutates scene-owned state (fog, background,
 * materials of existing objects) — same contract as weatherFx.ts /
 * rescueFx.ts. No scene file is modified by this commit; scenes wire it like
 * rescueFx.
 *
 * Visual layers (procedural, zero external assets):
 *  - Firefly avatar (§3.3): a glowing Sprite + Points tail trail. Velocity
 *    with damping ("简单 velocity + damping"), steered by scene input
 *    (WASD pan); the trail is a fixed-capacity ring of past positions.
 *  - Contribution highlight (§3.3 acceptance 2 / §3.10): viewer's own model
 *    hashes (from useViewer contributions, mine set) get a ground Ring halo
 *    (additive blend); the avatar's proximity check lights the nearest mine
 *    anchor within HIGHLIGHT_RADIUS and exposes the "你贡献过" label state.
 *  - Territory badges (§3.3 领地标记): gold badge marker above the anchor,
 *    persisted client-side under `openweights:territories` (localStorage);
 *    never published to a relay (§3.3 隐私: 纯客户端).
 *  - Zap gold coins (§3.3 acceptance 3 / §3.10): zapped models get orbiting
 *    gold coin particles from the useViewer ZapBadge data.
 *  - Galaxy trajectory (§3.10): contributed nodes connected by golden
 *    LineSegments ordered by event.created_at (one-shot rebuild, small data).
 *
 * Privacy (§3.3 acceptance 4 / §3.10): this module performs ZERO network
 * I/O — it has no relay port, no publish method, and `update()` never writes
 * to storage; the avatar position is never broadcast.
 *
 * Scene wiring (how each scene consumes this module — scenes NOT modified):
 *
 *   Swarm3D.tsx useEffect (scene build):
 *     const identityFx = createIdentityFx({
 *       scene,
 *       storage,
 *       resolveAnchorPosition: (hash) => nodePositionsRef.current.get(hash) ?? null,
 *     });
 *     identityFx.setViewer(useViewer().viewerPubkey);   // null → 未登录禁用
 *     identityFx.setMine(contributions.mine);          // useViewerContributions
 *     identityFx.setZapCoins(zapBadges);               // useViewer zap badges
 *     identityFx.setTrajectory(trajectoryPoints);      // mine nodes sorted by created_at
 *   animate():
 *     identityFx.update(dtSec);                       // scene elapsed delta
 *     const near = identityFx.highlight();           // null | mine infohash
 *   HUD: <IdentityHud /> renders mine/total + territory buttons; the "我的森林"
 *   view uses filterMine (useViewer.ts) with computeContributionStats.
 *   cleanup: identityFx.dispose();
 *
 *   CatalogTree.tsx useEffect: same pattern with
 *     resolveAnchorPosition: (hash) => placedByHash.get(hash)?.origin ?? null.
 */
import * as THREE from "three";
import { t } from "./i18n";

/* ------------------------------------------------------------------ */
/* Constants                                                             */
/* ------------------------------------------------------------------ */

export const IDENTITY_FX_ROOT_NAME = "identityFx";

/** §3.3 领地标记 — client-side only, never a relay event. */
export const TERRITORIES_STORAGE_KEY = "openweights:territories";

/** §3.3 acceptance 2: highlight threshold when the avatar approaches a mine tree. */
export const HIGHLIGHT_RADIUS = 8;

/** Firefly trail ring capacity (points). */
export const TRAIL_CAPACITY = 48;

/** §3.3 acceptance 3: coin particles per zapped model (capped). */
export const ZAP_COIN_PARTICLES = 12;

/** Velocity damping factor per second for the avatar ("velocity + damping"). */
export const AVATAR_DAMPING = 0.12;

/** Steer acceleration applied per input unit. */
export const AVATAR_ACCELERATION = 24;

const VALID_HASH = /^([0-9a-f]{40}|[0-9a-f]{64})$/;

const GOLD = new THREE.Color("#ffd166");
const VIEWER_ACCENT = new THREE.Color("#7dd3fc");

/* ------------------------------------------------------------------ */
/* Public types                                                            */
/* ------------------------------------------------------------------ */

export interface ZapBadgeInfo {
  sats: number;
  count: number;
}

export interface TrajectoryPoint {
  position: { x: number; y: number; z: number } | THREE.Vector3;
  /** kind-2003 / kind-2005 event created_at (seconds). */
  createdAt: number;
}

export interface IdentityFxRefs {
  scene: THREE.Scene;
  /** Resolve an existing scene node position (Swarm3D node map / PlacedTree.origin). */
  resolveAnchorPosition: (infoHashHex: string) =>
    | { x: number; y: number; z: number }
    | THREE.Vector3
    | null;
  /** Territory persistence (defaults to localStorage when available). */
  storage?: Storage | null;
}

export interface IdentityFx {
  /** null (未登录) hides the avatar and every contribution visual (§3.3 验收 1). */
  setViewer(pubkey: string | null): void;
  viewerPubkey(): string | null;

  /** Viewer's own mine hash set (§3.10): only these get halos/highlights. */
  setMine(hashes: Iterable<string>): void;

  /** Gold coin particles for zapped models (§3.3 验收 3). */
  setZapCoins(badges: ReadonlyMap<string, ZapBadgeInfo>): void;

  /** §3.10 galaxy trajectory: gold LineSegments sorted by created_at. */
  setTrajectory(points: readonly TrajectoryPoint[]): void;

  /** §3.3 领地标记: toggle a client-side badge (persisted, no relay). */
  markTerritory(infoHashHex: string): boolean;
  unmarkTerritory(infoHashHex: string): boolean;
  territories(): ReadonlySet<string>;

  /** Scene input hook: WASD/mouse steering force (dx/dz horizontal, dy vertical). */
  steer(dx: number, dy: number, dz: number): void;

  avatarVisible(): boolean;
  avatarPosition(): { x: number; y: number; z: number };

  /** Nearest mine anchor within HIGHLIGHT_RADIUS, else null (§3.3 验收 2). */
  highlight(): string | null;
  /** "你贡献过" label state for the highlighted anchor. */
  highlightLabel(): string | null;

  /** Animate-loop tick; dtSec is the frame delta (monotonic non-negative). */
  update(dtSec: number): void;

  /** Teardown all identity visuals and free GPU resources (§3.3 退出清理). */
  dispose(): void;
}

/* ------------------------------------------------------------------ */
/* Procedural glow texture (DOM-free DataTexture, offline-safe)        */
/* ------------------------------------------------------------------ */

function makeGlowTexture(): THREE.DataTexture {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  const half = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - half + 0.5;
      const dy = y - half + 0.5;
      const d = Math.sqrt(dx * dx + dy * dy) / half; // 0 center → 1 edge
      const falloff = Math.max(0, 1 - d);
      const i = (y * size + x) * 4;
      data[i] = 255; // R (gold #ffd166-ish core fading out)
      data[i + 1] = Math.round(209 * falloff + 46 * (1 - falloff));
      data[i + 2] = Math.round(102 * falloff);
      data[i + 3] = Math.round(255 * falloff * falloff);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

function toVec3(p: { x: number; y: number; z: number } | THREE.Vector3): THREE.Vector3 {
  return p instanceof THREE.Vector3 ? p.clone() : new THREE.Vector3(p.x, p.y, p.z);
}

/* ------------------------------------------------------------------ */
/* Factory                                                              */
/* ------------------------------------------------------------------ */

export function createIdentityFx(refs: IdentityFxRefs): IdentityFx {
  const { scene, resolveAnchorPosition } = refs;
  const storage =
    refs.storage !== undefined ? refs.storage : (globalThis.localStorage ?? null);

  const root = new THREE.Group();
  root.name = IDENTITY_FX_ROOT_NAME;
  scene.add(root);

   // ---- firefly avatar (§3.3) -------------------------------------------
  const glowTex = makeGlowTexture();
  const avatarSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: GOLD,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  avatarSprite.scale.setScalar(1.6);
  avatarSprite.visible = false;

  const trailPositions = new Float32Array(TRAIL_CAPACITY * 3);
  const trailGeom = new THREE.BufferGeometry();
  trailGeom.setAttribute("position", new THREE.BufferAttribute(trailPositions, 3));
  const trail = new THREE.Points(
    trailGeom,
    new THREE.PointsMaterial({
      color: GOLD,
      size: 0.18,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  trail.visible = false;

  root.add(avatarSprite, trail);

  let viewerPubkey: string | null = null;
  const avatarPos = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  let trailFilled = 0;
  let clockSec = 0;

   // ---- contribution visuals (§3.10) -------------------------------------
  interface MineNode {
    halo: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
    badge: THREE.Group | null;
  }
  const mineNodes = new Map<string, MineNode>();
  let mineHashes = new Set<string>();
  let zapHashes = new Map<string, ZapBadgeInfo>();
  const coinGroups = new Map<string, THREE.Points>();
  let trajectory: THREE.LineSegments | null = null;
  let territories = new Set<string>();

  function anchorOf(hash: string): THREE.Vector3 | null {
    const p = resolveAnchorPosition(hash);
    return p ? toVec3(p) : null;
  }

  function ensureMineNode(hash: string): MineNode | null {
    const anchor = anchorOf(hash);
    if (!anchor) return null;
    let node = mineNodes.get(hash);
    if (!node) {
      const halo = new THREE.Mesh(
        new THREE.RingGeometry(1.4, 1.8, 32),
        new THREE.MeshBasicMaterial({
          color: VIEWER_ACCENT,
          transparent: true,
          opacity: 0.35,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.copy(anchor).setY(anchor.y + 0.05);
      root.add(halo);
      node = { halo, badge: null };
      mineNodes.set(hash, node);
    }
    return node;
  }

  function dropMineNode(hash: string): void {
    const node = mineNodes.get(hash);
    if (!node) return;
    root.remove(node.halo);
    node.halo.geometry.dispose();
    node.halo.material.dispose();
    if (node.badge) {
      root.remove(node.badge);
      node.badge.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose?.();
        (mesh.material as THREE.Material | undefined)?.dispose?.();
      });
    }
    mineNodes.delete(hash);
  }

  function ensureCoins(hash: string, info: ZapBadgeInfo): void {
    if (coinGroups.has(hash)) return;
    const anchor = anchorOf(hash);
    if (!anchor) return;
    const count = Math.max(1, Math.min(ZAP_COIN_PARTICLES, info.count || 1));
    const positions = new Float32Array(count * 3);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const coins = new THREE.Points(
      geom,
      new THREE.PointsMaterial({
        color: GOLD,
        size: 0.22,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    coins.position.copy(anchor);
    coins.userData.count = count;
    root.add(coins);
    coinGroups.set(hash, coins);
  }

  function clearCoins(): void {
    for (const coins of coinGroups.values()) {
      root.remove(coins);
      coins.geometry.dispose();
      (coins.material as THREE.Material).dispose();
    }
    coinGroups.clear();
  }

  function clearTrajectory(): void {
    if (!trajectory) return;
    root.remove(trajectory);
    trajectory.geometry.dispose();
    (trajectory.material as THREE.Material).dispose();
    trajectory = null;
  }

  function refreshCoinsPositions(): void {
    for (const [hash, coins] of coinGroups) {
      const count = coins.userData.count as number;
      const pos = coins.geometry.getAttribute("position") as THREE.BufferAttribute;
      const sats = zapHashes.get(hash)?.sats ?? 0;
      const radius = 1.2 + (sats > 1000 ? 0.4 : 0);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + clockSec * 1.4;
        pos.setXYZ(
          i,
          Math.cos(a) * radius,
          0.6 + Math.sin(a * 2 + clockSec) * 0.25,
          Math.sin(a) * radius,
        );
      }
      pos.needsUpdate = true;
    }
  }

  function persistTerritories(): void {
    if (!storage) return;
    try {
      storage.setItem(TERRITORIES_STORAGE_KEY, JSON.stringify([...territories]));
    } catch {
           /* storage full/unavailable — badges stay session-only */
    }
  }

  function loadTerritories(): void {
    if (!storage) return;
    try {
      const raw = storage.getItem(TERRITORIES_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        territories = new Set(
          parsed.filter((h): h is string => typeof h === "string" && VALID_HASH.test(h)),
        );
      }
    } catch {
           /* corrupt entry — start empty */
    }
  }
  loadTerritories();

  function ensureBadge(hash: string): void {
    const node = mineNodes.get(hash);
    const anchor = anchorOf(hash);
    if (!node || !anchor || node.badge) return;
    const badge = new THREE.Group();
    const flag = new THREE.Mesh(
      new THREE.ConeGeometry(0.35, 0.9, 6),
      new THREE.MeshBasicMaterial({ color: GOLD }),
    );
    flag.position.set(0.45, 0, 0);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 1.4, 6),
      new THREE.MeshBasicMaterial({ color: "#f8fafc" }),
    );
    badge.add(pole, flag);
    badge.position.copy(anchor).setY(anchor.y + 2.2);
    root.add(badge);
    node.badge = badge;
  }

  function clearAvatarVisuals(): void {
    avatarSprite.visible = false;
    trail.visible = false;
    trailFilled = 0;
    trailGeom.setDrawRange(0, 0);
    velocity.set(0, 0, 0);
    avatarPos.set(0, 0, 0);
  }

  function clearAllMineVisuals(): void {
    for (const hash of [...mineNodes.keys()]) dropMineNode(hash);
    clearCoins();
    clearTrajectory();
  }

   /* ------------------------- interface ------------------------- */

  const fx: IdentityFx = {
    setViewer(pubkey) {
      const next = pubkey && pubkey.trim() ? pubkey.trim().toLowerCase() : null;
      if (next === viewerPubkey) return;
      const previous = viewerPubkey;
      viewerPubkey = next;
      if (!viewerPubkey) {
        // 未登录 / 退出: no avatar, no contribution visuals (§3.3 验收 1, 退出清理).
        clearAvatarVisuals();
        clearAllMineVisuals();
        mineHashes = new Set();
        zapHashes = new Map();
      } else {
        if (previous) {
          // Direct account switch (A → B without a logout): A's contribution
          // state must not linger — halos, coins and trajectory are dropped
          // and mine/zap sets reset, so B never sees A's "你贡献过" hints
          // (). Persisted territory badges are kept and re-restored.
          clearAvatarVisuals();
          clearCoins();
          clearTrajectory();
          for (const hash of [...mineNodes.keys()]) {
            if (!territories.has(hash)) dropMineNode(hash);
          }
          mineHashes = new Set();
          zapHashes = new Map();
        }
        avatarSprite.visible = true;
        trail.visible = true;
      }
    },
    viewerPubkey() {
      return viewerPubkey;
    },
    setMine(hashes) {
      if (!viewerPubkey) return; // 未登录: contributions ignored entirely
      mineHashes = new Set(
        [...hashes].map((h) => h.toLowerCase()).filter((h) => VALID_HASH.test(h)),
      );
      // Rebuild halos for the new mine set (stale ones dropped).
      for (const hash of [...mineNodes.keys()]) {
        if (!mineHashes.has(hash) && !territories.has(hash)) dropMineNode(hash);
      }
      for (const hash of mineHashes) ensureMineNode(hash);
      // Restore territory nodes WITH their badge, not just the halo —
      // otherwise badges vanish after a refresh ().
      for (const hash of territories) {
        ensureMineNode(hash);
        ensureBadge(hash);
      }
    },
    setZapCoins(badges) {
      if (!viewerPubkey) return;
      clearCoins();
      zapHashes = new Map(badges);
      for (const [hash, info] of badges) ensureCoins(hash, info);
      refreshCoinsPositions();
    },
    setTrajectory(points) {
      if (!viewerPubkey) return;
      clearTrajectory();
      if (points.length < 2) return;
      const sorted = [...points].sort((a, b) => a.createdAt - b.createdAt);
      const verts: number[] = [];
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = toVec3(sorted[i].position);
        const b = toVec3(sorted[i + 1].position);
        verts.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
      trajectory = new THREE.LineSegments(
        geom,
        new THREE.LineBasicMaterial({
          color: GOLD,
          transparent: true,
          opacity: 0.6,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      root.add(trajectory);
    },
    markTerritory(infoHashHex) {
      if (!viewerPubkey) return false; // disabled while logged out
      const hash = infoHashHex.toLowerCase();
      if (!VALID_HASH.test(hash)) return false;
      territories.add(hash);
      ensureMineNode(hash);
      ensureBadge(hash);
      persistTerritories();
      return true;
    },
    unmarkTerritory(infoHashHex) {
      if (!viewerPubkey) return false;
      const hash = infoHashHex.toLowerCase();
      if (!territories.has(hash)) return false;
      territories.delete(hash);
      const node = mineNodes.get(hash);
      if (node && !mineHashes.has(hash)) dropMineNode(hash);
      else if (node && node.badge) {
        root.remove(node.badge);
        node.badge.traverse((o) => {
          const mesh = o as THREE.Mesh;
          mesh.geometry?.dispose?.();
          (mesh.material as THREE.Material | undefined)?.dispose?.();
        });
        node.badge = null;
      }
      persistTerritories();
      return true;
    },
    territories() {
      return new Set(territories);
    },
    steer(dx, dy, dz) {
      if (!viewerPubkey) return;
      velocity.x += dx * AVATAR_ACCELERATION;
      velocity.y += dy * AVATAR_ACCELERATION;
      velocity.z += dz * AVATAR_ACCELERATION;
    },
    avatarVisible() {
      return viewerPubkey !== null;
    },
    avatarPosition() {
      return { x: avatarPos.x, y: avatarPos.y, z: avatarPos.z };
    },
    highlight() {
      if (!viewerPubkey) return null;
      let best: string | null = null;
      let bestDist = HIGHLIGHT_RADIUS;
      for (const hash of mineHashes) {
        const anchor = anchorOf(hash);
        if (!anchor) continue;
        const d = anchor.distanceTo(avatarPos);
        if (d <= bestDist) {
          bestDist = d;
          best = hash;
        }
      }
      return best;
    },
    highlightLabel() {
      return fx.highlight() ? t("identity.contributed") : null;
    },
    update(dtSec) {
      const dt = Math.max(0, dtSec);
      clockSec += dt;
      if (!viewerPubkey) return;

      // velocity + damping flight (§3.3 技术选型)
      const damp = Math.pow(AVATAR_DAMPING, dt);
      velocity.multiplyScalar(damp);
      avatarPos.addScaledVector(velocity, dt);
      avatarSprite.position.copy(avatarPos);

      // trail ring
      trailPositions.copyWithin(3, 0, (TRAIL_CAPACITY - 1) * 3);
      trailPositions[0] = avatarPos.x;
      trailPositions[1] = avatarPos.y;
      trailPositions[2] = avatarPos.z;
      trailFilled = Math.min(TRAIL_CAPACITY, trailFilled + 1);
      trailGeom.setDrawRange(0, trailFilled);
      (trailGeom.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;

           // highlight pulse on mine halos
      const near = fx.highlight();
      for (const [hash, node] of mineNodes) {
        node.halo.material.opacity =
          hash === near ? 0.55 + Math.sin(clockSec * 4) * 0.25 : 0.25;
      }

      refreshCoinsPositions();
    },
    dispose() {
      clearAllMineVisuals();
      root.remove(avatarSprite, trail);
      avatarSprite.material.dispose();
      avatarSprite.material.map?.dispose();
      trailGeom.dispose();
      (trail.material as THREE.Material).dispose();
      scene.remove(root);
      territories = new Set();
      mineHashes = new Set();
      zapHashes = new Map();
      viewerPubkey = null;
      avatarPos.set(0, 0, 0);
      velocity.set(0, 0, 0);
      trailFilled = 0;
    },
  };

  return fx;
}