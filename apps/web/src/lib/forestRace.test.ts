import { afterEach, expect, it, vi } from "vitest";
import * as THREE from "three";
import { ForestRace } from "./forestRace";
import { createRaceView } from "./forestRaceView";

afterEach(() => vi.unstubAllGlobals());

it("locks the start, turns the chase camera and keeps the craft below center", () => {
  const race = new ForestRace();
  const scene = new THREE.Scene();
  const view = createRaceView(scene);
  const camera = new THREE.PerspectiveCamera(52, 1.6, 0.2, 1200);
  const target = new THREE.Vector3();
  const keys = new Set(["arrowup", "arrowright"]);
  race.start([]);
  for (let i = 0; i < 30; i++) race.update(100, keys);
  expect(race.position).toEqual(race.points[0]);
  expect(race.yaw).toBe(0);
  for (let i = 0; i < 20; i++) {
    race.update(50, keys);
    view.draw(race, camera, target, "pandora-night", i/20);
    camera.updateMatrixWorld();
    const craft = new THREE.Vector3().copy(race.position).project(camera);
    expect(craft.x).toBeCloseTo(0);
    expect(craft.y).toBeGreaterThan(-0.85);
    expect(craft.y).toBeLessThan(0);
    expect(camera.position.distanceTo(target)).toBeGreaterThan(10);
  }
  expect(race.position.x).toBeGreaterThan(0);
  view.dispose();
  expect(scene.children).toHaveLength(0);
});

it("boosts after a pass, retries a missed gate and never ranks an abandoned run", () => {
  const race = new ForestRace();
  race.start([]);
  const keys = new Set(["w"]);
  race.update(3000, keys);
  for (let i = 0; i < 60 && race.next === 1; i++) race.update(50, keys);
  expect(race.boost).toBeGreaterThan(0);
  for (let i = 0; i < 60 && !race.missed; i++) race.update(50, keys);
  expect(race.missed).toBe(true);
  expect(race.position).toEqual(race.points[1]);
  race.stop();
  expect(race.scores).toHaveLength(0);
});

it("adds a single penalty and recovers at the last safe point", () => {
  const race = new ForestRace();
  race.start([{id:"oak", x:29, y:7, z:72, radius:2}]);
  const keys = new Set(["d"]);
  race.update(3000,keys);
  for (let i=0; i<60 && !race.hits; i++) race.update(50,keys);
  expect(race.falling).toBe(true);
  expect(race.time).toBe(race.elapsed+2000);
  for (let i=0; i<60 && race.falling; i++) race.update(50,keys);
  expect(race.position).toEqual(race.points[0]);
  expect(race.hits).toBe(1);
});

it("can finish with movement keys and persists only the five fastest finishes", () => {
  const store = new Map<string,string>();
  vi.stubGlobal("localStorage", { getItem: (k:string) => store.get(k), setItem: (k:string,v:string) => store.set(k,v) });
  const race = new ForestRace();
  const trees = [{id:"pine", x:22, y:9, z:54, radius:2}];
  for (let run=0; run<6; run++) {
    race.start(trees);
    race.update(3000, new Set());
    race.update(run*50, new Set());
    for(let i=0; i<800 && !race.finished; i++) {
      const gate = race.points[race.next];
      const keys = new Set<string>();
      const dx = gate.x - race.position.x, dy = gate.y - race.position.y;
      if (Math.abs(dx)>0.7) keys.add(dx>0 ? "d" : "a");
      if (Math.abs(dy)>0.7) keys.add(dy>0 ? " " : "shift");
      if (Math.abs(dx)<5 && Math.abs(dy)<3) keys.add("arrowup");
      race.update(40,keys);
    }
    expect(race.finished).toBe(true);
    expect(race.record).toBe(run===0);
    race.stop();
  }
  const restored = new ForestRace();
  restored.start(trees);
  expect(restored.scores).toHaveLength(5);
  expect(restored.scores[4]-restored.scores[0]).toBe(200);
});

it("can clear the slalom using only forward and steering arrows", () => {
  const race = new ForestRace();
  race.start([{id:"pine", x:22, y:10, z:54, radius:2}]);
  for (let frame=0; frame<1200 && !race.finished; frame++) {
    const gate = race.points[race.next];
    const angle = Math.atan2(gate.x-race.position.x, race.position.z-gate.z);
    const keys = new Set<string>();
    if (Math.abs(angle-race.yaw) > 0.04) keys.add(angle>race.yaw ? "arrowright" : "arrowleft");
    if (Math.abs(angle-race.yaw) < 0.5) keys.add("arrowup");
    race.update(25, keys);
  }
  expect(race.finished).toBe(true);
});
