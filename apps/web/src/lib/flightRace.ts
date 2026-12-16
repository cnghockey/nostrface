/**
 * Flight racing module — technical plan v1.1 §3.5 (Idea 5, 迷你游戏化探索):
 * "飞行竞速：在树冠之间飞，撞到叶子会掉下来（纯娱乐）".
 *
 * Headless, DOM-free, pure-TS module (same DI pattern as quests.ts /
 * questHud.ts / audio.ts): the CatalogTree scene only feeds it the camera
 * position + a keyboard-derived thrust vector each animate() frame, and
 * renders the returned snapshot. No physics engine, no new state library,
 * no scene/shared-module modification required.
 *
 * Reuses the existing interfaces (§3.5 对接点):
 *  - Canopy coordinates: `PlacedTree.canopyRadius` + `origin`/`height` are
 *    mapped 1:1 onto `RaceCanopy { x, y, z, radius }` by the scene
 *    (y = tree height, radius = canopyRadius). Collision is the simple
 *    sphere-vs-sphere test the plan prescribes ("简单球体 vs sphere 碰撞，
 *    无物理引擎依赖").
 *  - Camera interface: the scene passes `camera.position` (a plain {x,y,z}
 *    structurally matches THREE.Vector3) each frame and re-enables
 *    OrbitControls after `stop()`; while idle this module never touches
 *    anything, so normal WASD/OrbitControls flight is untouched (§3.5
 *    acceptance 3: "不影响主场景数据").
 *
 * Behaviour (per §3.5 acceptance 3 + plan 技术选型 "飞行手感可在此阶段
 * 进一步打磨惯性"):
 *  - start(canopies) enters "racing": inertial thrust (accel + drag),
 *    altitude clamps, canopy pass counting.
 *  - Entering a canopy sphere fires `onCanopyImpact` exactly once per entry
 *    (撞冠掉落反馈) and locks controls into "falling": gravity pulls the
 *    avatar down until the ground.
 *  - Landing switches to "recovered" for RECOVERY_STABILIZE_MS, then
 *    control is restored ("恢复控制") back to racing.
 *  - stop() exits the mode, persists run stats under
 *    `openweights:flightRace` (openweights:* prefix), and leaves the camera
 *    where it is so the scene can hand control back to OrbitControls.
 */

/** localStorage key for persisted race stats (openweights:* convention). */
export const RACE_STORAGE_KEY = "openweights:flightRace";

/** Player collision sphere radius (scene units). */
export const PLAYER_RADIUS = 0.6;
/** Ground plane the avatar lands on. */
export const GROUND_Y = 0.35;
/** Hard altitude ceiling inside the race. */
export const MAX_ALTITUDE = 90;

/* ------------------------- tuning constants ------------------------- */

const THRUST_ACCEL = 26; // horizontal acceleration, units/s²
const LIFT_ACCEL = 18; // vertical (up/down) acceleration, units/s²
const DRAG = 1.6; // flight drag while racing (per second)
const MAX_SPEED = 24; // speed clamp, units/s
const FALL_GRAVITY = 30; // downward acceleration while falling
const KNOCKDOWN_VELOCITY = 8; // extra downward kick on canopy impact
const FALL_DRAG = 2.4; // stronger horizontal damping while falling
const RECOVERY_STABILIZE_MS = 700; // "recovered" hold before control returns
const MAX_DT_MS = 100; // clamp per-frame delta (tab switches etc.)

/* ------------------------------ types ------------------------------ */

/** Minimal vector interface (structurally satisfied by THREE.Vector3). */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * One tree canopy the avatar can fly through, mapped from the scene's
 * `PlacedTree`: { x: origin.x, y: height, z: origin.z, radius: canopyRadius }.
 */
export interface RaceCanopy {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
}

/** Per-frame input produced by the scene's key handler. */
export interface RaceInput {
  /** World-space horizontal thrust direction (scene derives it from the
   *  camera forward/right axes + WASD), magnitude clamped to 0..1. */
  thrust: Vec3;
  /** Vertical intent: -1 descend, 0 hover, +1 ascend. */
  lift: number;
}

export type RacePhase = "idle" | "racing" | "falling" | "recovered";

/** One canopy-impact event (撞冠掉落反馈 payload for particles/HUD flash). */
export interface RaceImpact {
  canopyId: string;
  /** Contact point on the canopy sphere surface. */
  point: Vec3;
  /** Player position at impact. */
  at: Vec3;
}

/** Per-frame snapshot consumed by the animate loop + HUD. */
export interface RaceSnapshot {
  phase: RacePhase;
  position: Vec3;
  velocity: Vec3;
  /** Horizontal+vertical speed, units/s. */
  speed: number;
  /** Height above the ground plane. */
  altitude: number;
  /** Racing time accumulated this run (ms). */
  elapsedMs: number;
  /** Canopy impacts this run. */
  canopyHits: number;
  /** Distinct canopies flown through this run. */
  passedCanopies: number;
  /** Most recent impact (null until the first one). */
  lastImpact: RaceImpact | null;
}

/** Persisted run stats (openweights:flightRace). */
export interface RaceStats {
  runs: number;
  /** Fastest completed run in ms (null until the first stop). */
  bestElapsedMs: number | null;
}

export interface FlightRaceDeps {
  /** Persistence for openweights:flightRace (null = in-memory only). */
  storage?: Storage | null;
  /** Fired exactly once per canopy entry while racing. */
  onImpact?: (impact: RaceImpact) => void;
  /** Fired when the avatar reaches the ground after a fall. */
  onLand?: (position: Vec3) => void;
  /** Fired when control is restored after the recovery hold. */
  onRecovered?: () => void;
}

export interface FlightRaceController {
  /** Enter racing mode: lock in the canopy list + spawn point. */
  start(canopies: readonly RaceCanopy[], spawn?: Vec3): void;
  /** Exit racing mode; persists run stats; scene re-enables OrbitControls. */
  stop(): void;
  active(): boolean;
  phase(): RacePhase;
  /**
   * Advance one frame. `dtMs` is the frame delta, `cameraPos` is the live
   * THREE.Vector3 (mutated in place while active), `input` is the key-derived
   * thrust. Returns null while idle/disposed — the animate loop then skips
   * all race handling, so normal flight is never disturbed.
   */
  update(dtMs: number, cameraPos: Vec3, input: RaceInput): RaceSnapshot | null;
  /** Latest snapshot (valid even when idle — phase "idle"). */
  snapshot(): RaceSnapshot;
  /** Persisted stats (runs + best elapsed), restored across refresh. */
  stats(): RaceStats;
  /** Drop persisted + in-memory stats. */
  reset(): void;
  /** Release callbacks and force idle (scene unmount). */
  dispose(): void;
}

/* ------------------------- persistence ------------------------- */

interface RaceStatsPersisted {
  v: 1;
  runs: number;
  bestElapsedMs: number | null;
}

function defaultStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function parseStats(raw: string | null): RaceStats {
  if (!raw) return { runs: 0, bestElapsedMs: null };
  try {
    const obj = JSON.parse(raw) as Partial<RaceStatsPersisted>;
    const runs = typeof obj?.runs === "number" && Number.isFinite(obj.runs) && obj.runs >= 0 ? obj.runs : 0;
    const best =
      typeof obj?.bestElapsedMs === "number" && Number.isFinite(obj.bestElapsedMs) && obj.bestElapsedMs >= 0
        ? obj.bestElapsedMs
        : null;
    return { runs, bestElapsedMs: best };
  } catch {
    return { runs: 0, bestElapsedMs: null };
  }
}

function safely<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

/* ------------------------- helpers ------------------------- */

function cloneVec(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}

function clampMagnitude(x: number, y: number, z: number, max: number): [number, number, number] {
  const len = Math.hypot(x, y, z);
  if (len > max && len > 0) {
    const s = max / len;
    return [x * s, y * s, z * s];
  }
  return [x, y, z];
}

/** Contact point on the canopy sphere surface facing the player. */
function contactPoint(canopy: RaceCanopy, player: Vec3): Vec3 {
  const dx = player.x - canopy.x;
  const dy = player.y - canopy.y;
  const dz = player.z - canopy.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return { x: canopy.x, y: canopy.y, z: canopy.z };
  const s = canopy.radius / len;
  return { x: canopy.x + dx * s, y: canopy.y + dy * s, z: canopy.z + dz * s };
}

const DEFAULT_SPAWN: Vec3 = { x: 0, y: 8, z: 18 };
const NO_IMPACT: RaceImpact | null = null;

/* ------------------------- controller ------------------------- */

/**
 * Create the flight-race controller. Pure logic + injected clock-free
 * integration: the scene supplies dt each frame, so tests can step with
 * arbitrary deltas. `cameraPos` passed to update() is integrated in place —
 * the scene keeps its real THREE.Vector3 as the single source of truth.
 */
export function createFlightRace(deps: FlightRaceDeps = {}): FlightRaceController {
  const storage = deps.storage === undefined ? defaultStorage() : deps.storage;
  let disposed = false;

  let phase: RacePhase = "idle";
  let canopies: RaceCanopy[] = [];
  const position: Vec3 = cloneVec(DEFAULT_SPAWN);
  const velocity: Vec3 = { x: 0, y: 0, z: 0 };
  let elapsedMs = 0;
  let canopyHits = 0;
  let lastImpact: RaceImpact | null = NO_IMPACT;
  const passed = new Set<string>();
   /** Canopy currently overlapping the player (re-arm bookkeeping). */
  let insideCanopyId: string | null = null;
  let recoveryMs = 0;

  let stats = parseStats(safely(() => storage?.getItem(RACE_STORAGE_KEY) ?? null));

  function persistStats(): void {
    const payload: RaceStatsPersisted = { v: 1, runs: stats.runs, bestElapsedMs: stats.bestElapsedMs };
    safely(() => storage?.setItem(RACE_STORAGE_KEY, JSON.stringify(payload)));
  }

  function buildSnapshot(): RaceSnapshot {
    return {
      phase,
      position: cloneVec(position),
      velocity: cloneVec(velocity),
      speed: Math.hypot(velocity.x, velocity.y, velocity.z),
      altitude: Math.max(0, position.y - GROUND_Y),
      elapsedMs,
      canopyHits,
      passedCanopies: passed.size,
      lastImpact,
    };
  }

   /** Sphere-vs-sphere canopy test; fires at most one impact per entry. */
  function checkCanopies(): RaceImpact | null {
    let overlapping: RaceCanopy | null = null;
    for (const c of canopies) {
      const dx = position.x - c.x;
      const dy = position.y - c.y;
      const dz = position.z - c.z;
      const r = c.radius + PLAYER_RADIUS;
      if (dx * dx + dy * dy + dz * dz <= r * r) {
        overlapping = c;
        break;
      }
    }

    if (!overlapping) {
      insideCanopyId = null;
      return null;
    }
    if (overlapping.id === insideCanopyId) return null; // already hit this entry

    insideCanopyId = overlapping.id;
    canopyHits += 1;
    const impact: RaceImpact = {
      canopyId: overlapping.id,
      point: contactPoint(overlapping, position),
      at: cloneVec(position),
    };
    lastImpact = impact;
       // 撞冠掉落反馈: knock the avatar down, lock controls into falling.
    velocity.y = Math.min(velocity.y, 0) - FALL_GRAVITY * 0.25 - 2;
    velocity.x *= 0.4;
    velocity.z *= 0.4;
    phase = "falling";
    deps.onImpact?.(impact);
    return impact;
  }

   /** Count canopies flown through (avatar inside the horizontal disc under the crown). */
  function countPassed(): void {
    for (const c of canopies) {
      if (passed.has(c.id)) continue;
      const dx = position.x - c.x;
      const dz = position.z - c.z;
      if (dx * dx + dz * dz <= c.radius * c.radius && Math.abs(position.y - c.y) <= c.radius + 1.5) {
        passed.add(c.id);
      }
    }
  }

  function integrate(dt: number, input: RaceInput): void {
    const dtClamped = Math.min(Math.max(dt, 0), MAX_DT_MS / 1000);
    if (dtClamped <= 0) return;

    if (phase === "racing") {
      elapsedMs += dtClamped * 1000;
      velocity.x += input.thrust.x * THRUST_ACCEL * dtClamped;
      velocity.z += input.thrust.z * THRUST_ACCEL * dtClamped;
      const lift = Math.max(-1, Math.min(1, input.lift));
      velocity.y += lift * LIFT_ACCEL * dtClamped;
           // Hover drag + speed clamp → inertial flight feel (§3.5 技术选型).
      const damp = 1 / (1 + DRAG * dtClamped);
      velocity.x *= damp;
      velocity.y *= damp;
      velocity.z *= damp;
      [velocity.x, velocity.y, velocity.z] = clampMagnitude(velocity.x, velocity.y, velocity.z, MAX_SPEED);

      position.x += velocity.x * dtClamped;
      position.y += velocity.y * dtClamped;
      position.z += velocity.z * dtClamped;
      position.y = Math.min(MAX_ALTITUDE, Math.max(GROUND_Y, position.y));

      countPassed();
      checkCanopies();
    } else if (phase === "falling") {
      velocity.y -= FALL_GRAVITY * dtClamped;
      const damp = 1 / (1 + FALL_DRAG * dtClamped);
      velocity.x *= damp;
      velocity.z *= damp;
      position.x += velocity.x * dtClamped;
      position.y += velocity.y * dtClamped;
      position.z += velocity.z * dtClamped;
      if (position.y <= GROUND_Y) {
        position.y = GROUND_Y;
        velocity.x = 0;
        velocity.y = 0;
        velocity.z = 0;
        phase = "recovered";
        recoveryMs = 0;
        deps.onLand?.(cloneVec(position));
      }
    } else if (phase === "recovered") {
      recoveryMs += dtClamped * 1000;
      if (recoveryMs >= RECOVERY_STABILIZE_MS) {
        phase = "racing"; // 恢复控制
        deps.onRecovered?.();
      }
    }
  }

   /** Copy the integrated position back into the caller's camera vector. */
  function syncToCamera(cameraPos: Vec3): void {
    cameraPos.x = position.x;
    cameraPos.y = position.y;
    cameraPos.z = position.z;
  }

  return {
    start(nextCanopies: readonly RaceCanopy[], spawn?: Vec3): void {
      if (disposed) return;
      canopies = nextCanopies.map((c) => ({ ...c }));
      position.x = spawn?.x ?? DEFAULT_SPAWN.x;
      position.y = spawn?.y ?? DEFAULT_SPAWN.y;
      position.z = spawn?.z ?? DEFAULT_SPAWN.z;
      velocity.x = 0;
      velocity.y = 0;
      velocity.z = 0;
      elapsedMs = 0;
      canopyHits = 0;
      lastImpact = NO_IMPACT;
      passed.clear();
      insideCanopyId = null;
      recoveryMs = 0;
      phase = "racing";
    },

    stop(): void {
      if (disposed) return;
      if (phase !== "idle") {
        stats = {
          runs: stats.runs + 1,
          bestElapsedMs:
            stats.bestElapsedMs === null
              ? Math.round(elapsedMs)
              : Math.min(stats.bestElapsedMs, Math.round(elapsedMs)),
        };
        persistStats();
      }
      phase = "idle";
      velocity.x = 0;
      velocity.y = 0;
      velocity.z = 0;
    },

    active(): boolean {
      return !disposed && phase !== "idle";
    },

    phase(): RacePhase {
      return phase;
    },

    update(dtMs: number, cameraPos: Vec3, input: RaceInput): RaceSnapshot | null {
      if (disposed || phase === "idle") return null; // 未启用时零干扰
      integrate(dtMs, input);
      syncToCamera(cameraPos);
      return buildSnapshot();
    },

    snapshot(): RaceSnapshot {
      return buildSnapshot();
    },

    stats(): RaceStats {
      return { ...stats };
    },

    reset(): void {
      stats = { runs: 0, bestElapsedMs: null };
      safely(() => storage?.removeItem(RACE_STORAGE_KEY));
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      phase = "idle";
      canopies = [];
    },
  };
}
/* ------------------------------------------------------------------ */
/* OrbitControls handoff (§3.5 + review fix) */
/* ------------------------------------------------------------------ */

/**
 * Per-frame handoff state between the flight race and the free-roam
 * OrbitControls. `owned` is true from the first frame the race is active
 * until the frame after it becomes inactive.
 */
export interface RaceControlsHandoff {
  owned: boolean;
}

/**
 * Compute the OrbitControls `enabled` value for the current frame.
 *
 * While the race is active the controls must stay disabled (the race owns
 * the camera). On the first frame where the race is inactive but the race
 * still owns the handoff, the controls are handed back — honoring an active
 * forest drag lock — which covers BOTH race endings: landing inside
 * update and an external stop from the HUD 退出竞速 button (the latter
 * used to leave OrbitControls disabled forever because the animate loop
 * only restored controls inside the active-race branch).
 *
 * Returns `null` when the race neither owns nor just released the camera
 * (controls state must stay untouched — e.g. forest drag lock handling).
 */
export function nextRaceControls(
  handoff: RaceControlsHandoff,
  raceActive: boolean,
  forestDragLocked: boolean,
): boolean | null {
  if (raceActive) {
    handoff.owned = true;
    return false;
  }
  if (handoff.owned) {
    handoff.owned = false;
    return !forestDragLocked;
  }
  return null;
}
