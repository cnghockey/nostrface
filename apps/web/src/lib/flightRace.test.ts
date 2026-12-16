import { describe, expect, it } from "vitest";
import {
  createFlightRace,
  GROUND_Y,
  nextRaceControls,
  PLAYER_RADIUS,
  RACE_STORAGE_KEY,
  type RaceCanopy,
  type RaceControlsHandoff,
  type RaceInput,
  type Vec3,
} from "./flightRace";

/* ------------------------- fakes ------------------------- */

function makeMemoryStorage(seed?: Record<string, string>): Storage {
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

const NO_INPUT: RaceInput = { thrust: { x: 0, y: 0, z: 0 }, lift: 0 };

function thrustInput(x: number, z: number, lift = 0): RaceInput {
  return { thrust: { x, y: 0, z }, lift };
}

function canopy(id: string, x: number, y: number, z: number, radius = 5): RaceCanopy {
  return { id, x, y, z, radius };
}

function vec(x = 0, y = GROUND_Y, z = 0): Vec3 {
  return { x, y, z };
}

/** Fly straight for `frames` frames of `dtMs` each; returns final snapshot. */
function flyFor(
  race: ReturnType<typeof createFlightRace>,
  cameraPos: Vec3,
  input: RaceInput,
  frames: number,
  dtMs = 16,
) {
  let snap = null;
  for (let i = 0; i < frames; i += 1) {
    const s = race.update(dtMs, cameraPos, input);
    if (s) snap = s;
  }
  return snap;
}

/* ------------------------- tests ------------------------- */

describe("flightRace — §3.5 飞行竞速", () => {
  it("未启用时零干扰：idle 状态 update 返回 null 且不改相机", () => {
    const race = createFlightRace({ storage: makeMemoryStorage() });
    expect(race.active()).toBe(false);
    expect(race.phase()).toBe("idle");

    const cam = vec(10, 30, 40);
    const before = { ...cam };
    for (let i = 0; i < 120; i += 1) {
      expect(race.update(16, cam, thrustInput(1, 1, 1))).toBeNull();
    }
    expect(cam).toEqual(before); // 普通 WASD/OrbitControls 飞行不受影响
    race.dispose();
  });

  it("开启与退出：start 进入 racing，stop 退出并持久化一次 run", () => {
    const storage = makeMemoryStorage();
    const race = createFlightRace({ storage });
    race.start([canopy("c1", 0, 6, 0)], vec(0, 8, 18));
    expect(race.active()).toBe(true);
    expect(race.phase()).toBe("racing");

    const cam = vec(0, 8, 18);
    flyFor(race, cam, NO_INPUT, 30); // 悬停 0.5s
    race.stop();
    expect(race.active()).toBe(false);
    expect(race.phase()).toBe("idle");
    expect(race.update(16, cam, thrustInput(1, 0))).toBeNull();

    const stats = race.stats();
    expect(stats.runs).toBe(1);
    expect(stats.bestElapsedMs).toBeGreaterThan(0);
    const persisted = JSON.parse(storage.getItem(RACE_STORAGE_KEY)!);
    expect(persisted).toEqual({ v: 1, runs: 1, bestElapsedMs: stats.bestElapsedMs });
    race.dispose();
  });

  it("撞冠掉落反馈：进入树冠触发一次 onCanopyImpact 并转入 falling", () => {
    const storage = makeMemoryStorage();
    const impacts: string[] = [];
    const race = createFlightRace({
      storage,
      onImpact: (i) => impacts.push(i.canopyId),
    });
       // 树冠在 (0,6,0) 半径 5；出生点 (0,8,18) 朝 -z 飞行必撞。
    race.start([canopy("crown-a", 0, 6, 0, 5)], vec(0, 8, 18));
    const cam = vec(0, 8, 18);

    let hit = false;
    for (let i = 0; i < 240 && !hit; i += 1) {
      const snap = race.update(16, cam, thrustInput(0, -1));
      if (snap?.phase === "falling") hit = true;
    }
    expect(hit).toBe(true);
    expect(impacts).toHaveLength(1); // 每次进入只触发一次
    const snap = race.snapshot();
    expect(snap.lastImpact?.canopyId).toBe("crown-a");
    expect(snap.lastImpact?.point).toBeDefined();
    expect(snap.velocity.y).toBeLessThan(0); // 被向下击落
    race.dispose();
  });

  it("落地转 recovered，稳定期后恢复控制回到 racing", () => {
    const storage = makeMemoryStorage();
    let landed = false;
    let recovered = 0;
    const race = createFlightRace({
      storage,
      onLand: () => (landed = true),
      onRecovered: () => (recovered += 1),
    });
    race.start([canopy("crown-a", 0, 6, 0, 5)], vec(0, 8, 18));
    const cam = vec(0, 8, 18);

       // 撞到掉落并落地。
    let phase = race.phase();
    for (let i = 0; i < 900 && phase !== "recovered"; i += 1) {
      const snap = race.update(16, cam, thrustInput(0, -1));
      if (snap) phase = snap.phase;
    }
    expect(phase).toBe("recovered");
    expect(landed).toBe(true);
    expect(cam.y).toBeCloseTo(GROUND_Y, 5);

    // 稳定期内 thrust 被忽略（控制未恢复）。
    const held = race.update(16, cam, thrustInput(1, 0, 1));
    expect(held?.phase).toBe("recovered");
    expect(held?.velocity.x).toBe(0);

    // 稳定期结束 → 控制恢复。
    phase = held?.phase ?? phase;
    for (let i = 0; i < 120 && phase === "recovered"; i += 1) {
      const snap = race.update(16, cam, NO_INPUT);
      if (snap) phase = snap.phase;
    }
    expect(phase).toBe("racing");
    expect(recovered).toBe(1);
    race.dispose();
  });

  it("无树冠时自由飞行不产生碰撞；穿冠计入 passedCanopies", () => {
    const storage = makeMemoryStorage();
    const race = createFlightRace({ storage });
    const cam = vec(0, 8, 18);
    race.start([], cam);
    const free = flyFor(race, cam, thrustInput(0, -1), 300);
    expect(free?.phase).toBe("racing");
    expect(free?.canopyHits).toBe(0);

    // 从树冠下方低空穿过（不进球体碰撞范围）→ 计入 passedCanopies 一次。
    // 树冠 (0,6,0) r=4：dy=5 > sqrt(4.6²-…) 不触发碰撞，但水平盘内计数。
    const cam2 = vec(0, 1, 12);
    race.start([canopy("c1", 0, 6, 0, 4)], cam2);
    const pass = flyFor(race, cam2, thrustInput(0, -1), 240);
    expect(pass?.phase).toBe("racing");
    expect(pass?.canopyHits).toBe(0); // 未撞冠
    expect(pass?.passedCanopies).toBe(1); // 穿冠计数
    race.dispose();
  });

  it("刷新恢复：stats 从 openweights:flightRace 读取，无效 JSON 回退默认", () => {
    const storage = makeMemoryStorage({
      [RACE_STORAGE_KEY]: JSON.stringify({ v: 1, runs: 7, bestElapsedMs: 12345 }),
    });
    const restored = createFlightRace({ storage });
    expect(restored.stats()).toEqual({ runs: 7, bestElapsedMs: 12345 });
    restored.dispose();

    const broken = createFlightRace({ storage: makeMemoryStorage({ [RACE_STORAGE_KEY]: "{not json" }) });
    expect(broken.stats()).toEqual({ runs: 0, bestElapsedMs: null });
    broken.dispose();
  });

  it("碰撞球半径与 PLAYER_RADIUS 一致（球 vs sphere 近似）", () => {
       // 恰好距离 radius+PLAYER_RADIUS 内侧一点必撞。
    const c = canopy("edge", 0, 6, 0, 5);
    const race = createFlightRace({ storage: null });
    race.start([c]);
    const cam = vec(c.x, c.y, c.z + c.radius + PLAYER_RADIUS - 0.05);
    race.start([c], cam);
    const snap = race.update(16, cam, NO_INPUT);
    expect(snap?.phase).toBe("falling");
    race.dispose();
  });

  it("dispose 后 release：active=false，update 恒 null", () => {
    const race = createFlightRace({ storage: null });
    race.start([canopy("c", 0, 6, 0)]);
    race.dispose();
    expect(race.active()).toBe(false);
    expect(race.update(16, vec(), NO_INPUT)).toBeNull();
    race.dispose(); // 幂等
  });
});

describe("OrbitControls handoff after race exit", () => {
  it("disables controls while the race is active", () => {
    const handoff: RaceControlsHandoff = { owned: false };
    expect(nextRaceControls(handoff, true, false)).toBe(false);
    expect(handoff.owned).toBe(true);
  });

  it("hands controls back when the race ends via an external HUD stop()", () => {
    const handoff: RaceControlsHandoff = { owned: false };
 // Frame 1..N: race active, controls disabled.
    expect(nextRaceControls(handoff, true, false)).toBe(false);
 // The HUD 退出竞速 button called controller.stop outside animate:
 // the very next frame must restore OrbitControls.
    expect(nextRaceControls(handoff, false, false)).toBe(true);
    expect(handoff.owned).toBe(false);
  });

  it("honors an active forest drag lock when handing back", () => {
    const handoff: RaceControlsHandoff = { owned: false };
    nextRaceControls(handoff, true, false);
    expect(nextRaceControls(handoff, false, true)).toBe(false);
 // After the handoff frame the race no longer owns the camera, so the
 // pointer handlers stay in charge (no more race-driven changes).
    expect(nextRaceControls(handoff, false, false)).toBeNull();
  });

  it("leaves controls untouched when the race never ran", () => {
    const handoff: RaceControlsHandoff = { owned: false };
    expect(nextRaceControls(handoff, false, false)).toBeNull();
    expect(handoff.owned).toBe(false);
  });

  it("external stop after an in-loop landing does not double-restore", () => {
    const handoff: RaceControlsHandoff = { owned: false };
    nextRaceControls(handoff, true, false);
 // Landing inside update: first inactive frame restores once…
    expect(nextRaceControls(handoff, false, false)).toBe(true);
 // …subsequent idle frames are no-ops.
    expect(nextRaceControls(handoff, false, false)).toBeNull();
  });
});
