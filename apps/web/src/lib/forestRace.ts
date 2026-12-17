import { createFlightRace, type RaceCanopy, type RaceInput, type Vec3 } from "./flightRace";

export const GATE_RADIUS = 3.6;
export const HIT_MS = 2000;

// A northbound slalom. Raise both ends of each leg above intersecting crowns.
export function forestCourse(trees: readonly RaceCanopy[]) {
  const points = [22, 22, 16, 25, 32, 23, 15, 22, 22].map((x, i) =>
    ({ x, y: 7, z: 72 - 18 * i }));
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dx = b.x - a.x, dz = b.z - a.z;
    for (const tree of trees) {
      const t = Math.min(1, Math.max(0, ((tree.x-a.x)*dx + (tree.z-a.z)*dz) / (dx*dx + dz*dz)));
      if (Math.hypot(tree.x-a.x-t*dx, tree.z-a.z-t*dz) < tree.radius + 1.5) {
        const clearance = tree.y + tree.radius + 1.5;
        a.y = Math.max(a.y, clearance);
        b.y = Math.max(b.y, clearance);
      }
    }
  }
  // Limit the climb to what the craft can handle at boost speed.
  for (let i = 1; i < points.length; i++) points[i].y = Math.max(points[i].y, points[i-1].y - 4);
  for (let i = points.length-2; i >= 0; i--) points[i].y = Math.max(points[i].y, points[i+1].y - 4);
  return points;
}

export function deriveRaceInput(
  keys: ReadonlySet<string>,
  forward: { x: number; y: number; z: number },
  right: { x: number; y: number; z: number },
): RaceInput {
  let fx = 0;
  let fz = 0;
  if (keys.has("w") || keys.has("arrowup")) fz += 1;
  if (keys.has("s") || keys.has("arrowdown")) fz -= 1;
  if (keys.has("d")) fx += 1;
  if (keys.has("a")) fx -= 1;
  const thrust = {
    x: forward.x * fz + right.x * fx,
    y: 0,
    z: forward.z * fz + right.z * fx,
  };
  const lift = keys.has(" ") ? 1 : keys.has("shift") ? -1 : 0;
  return { thrust, lift };
}

export class ForestRace {
  private physics = createFlightRace({ storage: null, onImpact: () => { this.hits++; this.boost = 0; } });
  private trees: readonly RaceCanopy[] = [];
  private key = "";
  private running = false;
  private noticeUntil = 0;
  private manualLift = false;
  points: Vec3[] = [];
  position = { x: 0, y: 0, z: 0 };
  yaw = 0;
  private lookOffset = 0;
  private pitch = 0;
  private looking = false;
  get cameraYaw() { return this.yaw + this.lookOffset; }
  get elevation() { return 0.367 + this.pitch; }

  dragCamera(dx: number, dy: number, freeLook: boolean) {
    if (!this.running || this.finished) return;
    this.looking = true;
    if (freeLook) this.lookOffset += dx * 0.005;
    else this.yaw += dx * 0.005;
    this.pitch = Math.max(-0.65, Math.min(0.85, this.pitch + dy * 0.004));
  }

  releaseCamera() {
    this.looking = false;
    // Follow the shorter arc back, even after a full orbit.
    this.lookOffset = Math.atan2(Math.sin(this.lookOffset), Math.cos(this.lookOffset));
  }

  speed = 0;
  next = 1;
  hits = 0;
  elapsed = 0;
  countdown = 0;
  boost = 0;
  finished = false;
  scores: number[] = [];
  record = false;
  active() { return this.running; }
  get falling() { return this.physics.phase() === "falling"; }
  get missed() { return this.elapsed < this.noticeUntil; }
  get time() { return Math.round(this.elapsed + this.hits * HIT_MS); }

  start(trees: readonly RaceCanopy[]) {
    this.trees = trees;
    this.points = forestCourse(trees);
    this.key = "openweights:slalom:v1:" + this.points.map(p => p.y.toFixed(1)).join(",");
    this.scores = [];
    try {
      const saved = JSON.parse(localStorage.getItem(this.key) ?? "[]");
      if (Array.isArray(saved)) this.scores = saved.filter(n => Number.isFinite(n) && n > 0)
        .sort((a,b) => a-b).slice(0,5);
    } catch { /* Private browsing may disable storage. */ }
    this.running = true;
    this.finished = this.record = false;
    this.next = 1;
    this.hits = this.elapsed = this.noticeUntil = 0;
    this.countdown = 3000;
    this.respawn();
  }

  private respawn() {
    this.manualLift = false;
    this.looking = false;
    this.lookOffset = this.pitch = 0;
    this.position = { ...this.points[this.next - 1] };
    this.physics.start(this.trees, this.position);
    this.speed = this.yaw = this.boost = 0;
  }

  stop() {
    this.running = false;
    this.physics.stop();
  }

  update(ms: number, keys: ReadonlySet<string>) {
    if (!this.running || this.finished) return;
    // Keep steering and collision checks consistent on slower GPUs.
    if (ms > 50) {
      let remaining = Math.min(ms, 250);
      if (ms > remaining) {
        const wait = Math.min(this.countdown, ms - remaining);
        this.countdown -= wait;
        this.elapsed += ms - remaining - wait;
      }
      while (remaining > 0) {
        const step = Math.min(50, remaining);
        this.update(step, keys);
        remaining -= step;
      }
      return;
    }
    if (!this.looking && ms > 0) {
      const follow = Math.exp(-ms / 150);
      this.lookOffset *= follow;
      this.pitch *= follow;
    }
    if (this.countdown > 0) {
      const wait = Math.min(ms, this.countdown);
      this.countdown -= wait;
      ms -= wait;
    }
    if (ms <= 0) return;
    this.elapsed += ms;
    this.boost = Math.max(0, this.boost - ms);
    const held = (k: string) => Number(keys.has(k));
    const turn = held("arrowright") - held("arrowleft");
    this.yaw += turn * 1.65 * Math.min(ms,100) / 1000;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const input = deriveRaceInput(keys, {x:s,y:0,z:-c}, {x:c,y:0,z:s});
    const gate = this.points[this.next];
    // Arrow-only play follows the course elevation. Manual lift takes over for this leg.
    if (input.lift) this.manualLift = true;
    if (!this.manualLift) {
      const vy = this.physics.snapshot().velocity.y;
      input.lift = Math.max(-1, Math.min(1, (gate.y - this.position.y)*0.55 - vy*0.22));
    }
    const power = (this.boost ? 1.65 : 1) / Math.max(1, Math.hypot(input.thrust.x,input.thrust.z));
    input.thrust.x *= power;
    input.thrust.z *= power;
    const before = { ...this.position };
    const snap = this.physics.update(ms, this.position, input)!;
    this.speed = snap.speed;
    if (snap.phase === "falling") return;
    if (snap.phase === "recovered") {
      this.respawn();
      return;
    }
    if (before.z <= gate.z || this.position.z > gate.z) return;
    const t = (before.z - gate.z) / (before.z - this.position.z);
    const x = before.x + t * (this.position.x - before.x);
    const y = before.y + t * (this.position.y - before.y);
    if (Math.hypot(x - gate.x, y - gate.y) > GATE_RADIUS) {
      this.noticeUntil = this.elapsed + 1200;
      this.respawn();
      return;
    }
    this.next++;
    this.manualLift = false;
    if (this.next < this.points.length) {
      this.boost = 1100;
      return;
    }
    this.finished = true;
    this.record = !this.scores.length || this.time < this.scores[0];
    this.scores = [...this.scores, this.time].sort((a,b) => a-b).slice(0,5);
    try { localStorage.setItem(this.key, JSON.stringify(this.scores)); } catch { /* Session only. */ }
  }
}
