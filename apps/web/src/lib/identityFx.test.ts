import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type Event,
  type EventTemplate,
} from "nostr-tools";
import {
  createIdentityFx,
  IDENTITY_FX_ROOT_NAME,
  HIGHLIGHT_RADIUS,
  TERRITORIES_STORAGE_KEY,
  type IdentityFx,
} from "./identityFx";
import { buildContributionIndex, computeContributionStats } from "./useViewer";

/* ------------------------- fakes / fixtures ------------------------- */

const HASH_A = "a".repeat(40);
const HASH_B = "b".repeat(40);
const HASH_OTHER = "c".repeat(40);

const viewerKey = generateSecretKey();
const VIEWER = getPublicKey(viewerKey);
const otherKey = generateSecretKey();
const OTHER = getPublicKey(otherKey);

function seedStatus(sk: Uint8Array, hash: string): Event {
  return finalizeEvent(
    {
      kind: 2005,
      created_at: 1_750_000_000,
      tags: [["x", hash], ["t", "org/model"]],
      content: "",
    } as EventTemplate,
    sk,
  );
}

function makeStorage(seed?: Record<string, string>): Storage {
  let map = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => void (map = new Map()),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

function fxWith(
  anchors: Record<string, THREE.Vector3>,
  storage: Storage = makeStorage(),
) {
  const scene = new THREE.Scene();
  const fx = createIdentityFx({
    scene,
    storage,
    resolveAnchorPosition: (hash) => anchors[hash] ?? null,
  });
  return { scene, fx, storage };
}

function rootOf(scene: THREE.Scene): THREE.Group | undefined {
  return scene.children.find((c) => c.name === IDENTITY_FX_ROOT_NAME) as
    | THREE.Group
    | undefined;
}

function pointsCount(root: THREE.Group): number {
  let n = 0;
  root.traverse((o) => {
    if (o instanceof THREE.Points) n++;
  });
  return n;
}

/* ------------------------------------------------------------------ */

describe("identityFx §3.3 firefly avatar + §3.10 contribution visuals", () => {
  it("未登录禁用: no avatar, no highlights, no territory, contributions ignored", () => {
    const { scene, fx } = fxWith({ [HASH_A]: new THREE.Vector3(2, 0, 0) });
    expect(fx.avatarVisible()).toBe(false);
    expect(fx.viewerPubkey()).toBeNull();
    expect(fx.highlight()).toBeNull();
    expect(fx.highlightLabel()).toBeNull();

    // setMine/setZapCoins/setTrajectory/steer are all no-ops while logged out
    fx.setMine([HASH_A]);
    fx.setZapCoins(new Map([[HASH_A, { sats: 100, count: 2 }]]));
    fx.setTrajectory([
      { position: new THREE.Vector3(0, 0, 0), createdAt: 1 },
      { position: new THREE.Vector3(1, 0, 0), createdAt: 2 },
    ]);
    fx.steer(1, 0, 1);
    fx.update(1 / 60);
    expect(fx.avatarVisible()).toBe(false);
    expect(fx.avatarPosition()).toEqual({ x: 0, y: 0, z: 0 });
    expect(fx.markTerritory(HASH_A)).toBe(false);
    expect(fx.unmarkTerritory(HASH_A)).toBe(false);
    // no contribution visuals were added while logged out
    const root = rootOf(scene)!;
    expect(pointsCount(root)).toBe(1); // only the (hidden) trail
    expect(root.children).toHaveLength(2); // avatar sprite + trail
    fx.dispose();
  });

  it("登录后化身出现, WASD steering flies with velocity + damping, proximity highlight fires", () => {
    const { fx } = fxWith({ [HASH_A]: new THREE.Vector3(30, 0, 0) });
    fx.setViewer(VIEWER);
    expect(fx.avatarVisible()).toBe(true);
    expect(fx.viewerPubkey()).toBe(VIEWER);

    fx.setMine([HASH_A]);
    expect(fx.highlight()).toBeNull(); // anchor at x=30, far beyond HIGHLIGHT_RADIUS

    // fly toward the mine tree: steer every frame until inside the radius
    let frames = 0;
    while (fx.highlight() === null && frames < 120) {
      fx.steer(1, 0, 0);
      fx.update(1 / 60);
      frames++;
    }
    expect(frames).toBeLessThan(120); // actually arrived
    expect(fx.highlight()).toBe(HASH_A);
    expect(fx.highlightLabel()).toBe("You contributed");

    // damping: without input the velocity decays exponentially and the
    // avatar converges to a stop (position stops changing).
    for (let i = 0; i < 600; i++) fx.update(1 / 60);
    const p1 = fx.avatarPosition();
    for (let i = 0; i < 300; i++) fx.update(1 / 60);
    const p2 = fx.avatarPosition();
    const drift =
      Math.abs(p2.x - p1.x) + Math.abs(p2.y - p1.y) + Math.abs(p2.z - p1.z);
    expect(drift).toBeLessThan(0.01); // converged: no residual drift
    fx.dispose();
  });

  it("本人事件隔离: only the viewer's signed events contribute (§3.10 验收 2)", () => {
    const mineAnchor = new THREE.Vector3(6, 0, 0);
    const otherAnchor = new THREE.Vector3(3, 0, 0); // closer than mine on purpose
    const { fx } = fxWith({
      [HASH_A]: mineAnchor,
      [HASH_OTHER]: otherAnchor,
    });

    const contributions = buildContributionIndex(
      [seedStatus(viewerKey, HASH_A), seedStatus(otherKey, HASH_OTHER)],
      VIEWER,
    );
    expect(contributions.mine.has(HASH_A)).toBe(true);
    expect(contributions.mine.has(HASH_OTHER)).toBe(false);

    fx.setViewer(VIEWER);
    fx.setMine(contributions.mine);
    // Avatar at origin is within HIGHLIGHT_RADIUS of BOTH anchors, but only
    // the viewer's own model may highlight — the other's event stays isolated.
    expect(fx.highlight()).toBe(HASH_A);
    expect(fx.highlight()).not.toBe(HASH_OTHER);
    fx.dispose();
  });

  it("zap 金币粒子: zapped models get orbiting gold coins (§3.3 验收 3)", () => {
    const { scene, fx } = fxWith({
      [HASH_A]: new THREE.Vector3(1, 0, 0),
      [HASH_B]: new THREE.Vector3(-1, 0, 0),
    });
    fx.setViewer(VIEWER);
    expect(pointsCount(rootOf(scene)!)).toBe(1); // trail only
    fx.setZapCoins(
      new Map([
        [HASH_A, { sats: 21_000, count: 5 }],
        [HASH_B, { sats: 1_000, count: 1 }],
      ]),
    );
    // trail + one Points group per zapped model
    expect(pointsCount(rootOf(scene)!)).toBe(3);
    fx.update(1 / 60); // coins orbit without error
    fx.setZapCoins(new Map());
    expect(pointsCount(rootOf(scene)!)).toBe(1); // coins cleared
    fx.dispose();
  });

  it("领地徽章 persists client-side under openweights:territories and restores", () => {
    const anchors: Record<string, THREE.Vector3> = {
      [HASH_A]: new THREE.Vector3(2, 0, 0),
    };
    const storage = makeStorage();
    const first = fxWith(anchors, storage);
    first.fx.setViewer(VIEWER);
    expect(first.fx.markTerritory(HASH_A)).toBe(true);
    expect(JSON.parse(storage.getItem(TERRITORIES_STORAGE_KEY)!)).toEqual([HASH_A]);
    expect(first.fx.territories()).toEqual(new Set([HASH_A]));

    // second mount restores the badge (刷新恢复)
    const second = fxWith(anchors, storage);
    second.fx.setViewer(VIEWER);
    expect(second.fx.territories()).toEqual(new Set([HASH_A]));
    // territory keeps its node even when the mine set is empty
    second.fx.setMine([]);
    expect(second.fx.territories()).toEqual(new Set([HASH_A]));

    expect(first.fx.unmarkTerritory(HASH_A)).toBe(true);
    expect(JSON.parse(storage.getItem(TERRITORIES_STORAGE_KEY)!)).toEqual([]);
    first.fx.dispose();
    second.fx.dispose();
  });

  it("galaxy trajectory: gold LineSegments ordered by created_at (§3.10)", () => {
    const { scene, fx } = fxWith({});
    fx.setViewer(VIEWER);
    const root = rootOf(scene)!;
    fx.setTrajectory([
      { position: new THREE.Vector3(9, 0, 9), createdAt: 300 },
      { position: new THREE.Vector3(3, 0, 3), createdAt: 100 },
      { position: new THREE.Vector3(6, 0, 6), createdAt: 200 },
    ]);
    const lines = root.children.filter((c) => c instanceof THREE.LineSegments);
    expect(lines).toHaveLength(1);
    const geom = (lines[0] as THREE.LineSegments).geometry;
    // 3 points sorted by createdAt → 2 segments → 4 vertices
    expect(geom.getAttribute("position").count).toBe(4);
    fx.dispose();
    expect(root.children.filter((c) => c instanceof THREE.LineSegments)).toHaveLength(0);
  });

  it("位置零广播: no publish/query surface and update() never touches storage (§3.3 验收 4)", () => {
    const writes: string[] = [];
    const base = makeStorage();
    const spy: Storage = {
      ...base,
      setItem: (k, v) => {
        writes.push(k);
        base.setItem(k, v);
      },
    };
    const { fx } = fxWith({ [HASH_A]: new THREE.Vector3(2, 0, 0) }, spy);

    // The module exposes no network verbs at all — location cannot be sent.
    const surface = Object.keys(fx);
    for (const forbidden of [
      "publish",
      "query",
      "send",
      "broadcast",
      "connect",
      "fetch",
    ]) {
      expect(surface).not.toContain(forbidden);
    }

    fx.setViewer(VIEWER);
    fx.setMine([HASH_A]);
    for (let i = 0; i < 200; i++) {
      fx.steer(1, 0, 0);
      fx.update(1 / 60);
    }
    // 200 frames of avatar movement produced zero storage writes: the
    // firefly position is never persisted, let alone broadcast.
    expect(writes).toEqual([]);
    fx.dispose();
  });

  it("退出清理 + dispose: logout hides everything, dispose empties the scene", () => {
    const { scene, fx } = fxWith({
      [HASH_A]: new THREE.Vector3(2, 0, 0),
    });
    fx.setViewer(VIEWER);
    fx.setMine([HASH_A]);
    fx.setZapCoins(new Map([[HASH_A, { sats: 10, count: 1 }]]));
    fx.markTerritory(HASH_A);
    expect(fx.avatarVisible()).toBe(true);

    // Logout: avatar + all contribution visuals cleared, territories kept
    fx.setViewer(null);
    expect(fx.avatarVisible()).toBe(false);
    expect(fx.highlight()).toBeNull();
    expect(fx.territories()).toEqual(new Set([HASH_A]));
    expect(pointsCount(rootOf(scene)!)).toBe(1); // trail only (coins gone)

    // Re-login + dispose: root detached from scene, everything released
    fx.setViewer(VIEWER);
    expect(fx.avatarVisible()).toBe(true);
    fx.dispose();
    expect(scene.children.filter((c) => c.name === IDENTITY_FX_ROOT_NAME)).toHaveLength(0);
    expect(fx.avatarVisible()).toBe(false);
    expect(fx.viewerPubkey()).toBeNull();
    expect(fx.highlight()).toBeNull();
    expect(fx.territories()).toEqual(new Set());
  });

  it("mine/total 统计通过 computeContributionStats (§3.10 验收 3)", () => {
    const contributions = buildContributionIndex(
      [
        seedStatus(viewerKey, HASH_A),
        seedStatus(viewerKey, HASH_B),
        seedStatus(otherKey, HASH_OTHER),
      ],
      VIEWER,
    );
    expect(contributions.mine.size).toBe(2);
    const stats = computeContributionStats(contributions, 12);
    expect(stats).toEqual({ mine: 2, total: 12 });
  });

  it("regression: direct A→B viewer switch clears A's contribution hints", () => {
    const { scene, fx } = fxWith({
      [HASH_A]: new THREE.Vector3(2, 0, 0),
      [HASH_OTHER]: new THREE.Vector3(3, 0, 0),
    });
    fx.setViewer(VIEWER);
    fx.setMine([HASH_A]);
    fx.setZapCoins(new Map([[HASH_A, { sats: 10, count: 1 }]]));
    expect(fx.highlight()).toBe(HASH_A);
    expect(pointsCount(rootOf(scene)!)).toBe(2); // trail + A's coin group

    // direct account switch without a logout in between
    fx.setViewer(OTHER);
    expect(fx.viewerPubkey()).toBe(OTHER);
    expect(fx.highlight()).toBeNull(); // A's "你贡献过" hint must be gone
    expect(pointsCount(rootOf(scene)!)).toBe(1); // A's coins cleared

    // B establishes own contributions immediately after the switch
    fx.setMine([HASH_OTHER]);
    expect(fx.highlight()).toBe(HASH_OTHER);
    expect(fx.highlightLabel()).toBe("You contributed");
    fx.dispose();
  });

  it("regression: territory badges are re-created (ensureBadge) when restoring after refresh", () => {
    const anchors: Record<string, THREE.Vector3> = {
      [HASH_A]: new THREE.Vector3(2, 0, 0),
    };
    const storage = makeStorage();
    const first = fxWith(anchors, storage);
    first.fx.setViewer(VIEWER);
    expect(first.fx.markTerritory(HASH_A)).toBe(true);

    // refresh: fresh module instance reading the same persisted territories
    const second = fxWith(anchors, storage);
    second.fx.setViewer(VIEWER);
    second.fx.setMine([]); // setMine is the restore path (territories loop)

    const root = rootOf(second.scene)!;
    let badgeFlags = 0;
    root.traverse((o) => {
      if ((o as THREE.Mesh).geometry instanceof THREE.ConeGeometry) badgeFlags++;
    });
    expect(badgeFlags).toBe(1); // the badge (cone flag) is restored, not just the halo
    first.fx.dispose();
    second.fx.dispose();
  });
});