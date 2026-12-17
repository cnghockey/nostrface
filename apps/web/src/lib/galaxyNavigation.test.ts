// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { galaxyNavigation } from "./galaxyNavigation";
import { galaxyScenery } from "./galaxyScenery";
import { SKINS, type GalaxySkinDef } from "./skins";

it("turns and flies along the view, with temporary right-drag look independent of orbit", () => {
  const canvas = document.createElement("canvas");
  canvas.setPointerCapture = vi.fn();
  canvas.hasPointerCapture = () => true;
  canvas.releasePointerCapture = vi.fn();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0,0,10);
  const controls = new OrbitControls(camera, canvas);
  const take = vi.fn();
  const nav = galaxyNavigation(canvas,camera,controls.target,take);
  const send = (type: string, x: number) => canvas.dispatchEvent(Object.assign(
    new MouseEvent(type,{button:2,clientX:x}),{pointerId:1,pointerType:"mouse"}));
  const direction = () => camera.getWorldDirection(new THREE.Vector3());
  send("pointerdown",0);
  send("pointermove",220);
  controls.update();
  nav.look(0.04);
  expect(direction().x).toBeGreaterThan(0.8);
  expect(controls.target.length()).toBe(0);
  expect(camera.position.z).toBeCloseTo(10);
  send("pointerup",220);
  expect(canvas.releasePointerCapture).toHaveBeenCalledWith(1);
  for (let i=0; i<30; i++) { controls.update(); nav.look(0.05); }
  expect(direction().x).toBeCloseTo(0);
  nav.steer(new Set(["arrowright"]),0.5);
  controls.update();
  const forward = direction();
  expect(forward.x).toBeGreaterThan(0.6);
  const from = camera.position.clone();
  nav.steer(new Set(["w"]),0.1);
  expect(camera.position.clone().sub(from).normalize().dot(forward)).toBeCloseTo(1);
  expect(controls.target.distanceTo(camera.position)).toBeCloseTo(10);
  nav.dispose();
  controls.dispose();
  take.mockClear();
  send("pointerdown",0);
  expect(take).not.toHaveBeenCalled();
});

it("swaps galaxy layers and geometry without accumulating objects or disposing shared assets", () => {
  const scene = new THREE.Scene();
  const glow = new THREE.Texture();
  const sphere = new THREE.SphereGeometry();
  const shared = [vi.spyOn(glow,"dispose"),vi.spyOn(sphere,"dispose")];
  const scenery = galaxyScenery(scene,glow,sphere);
  const layers = scene.children[0].children;
  const releases = layers.map(o => vi.spyOn((o as THREE.Mesh).geometry,"dispose"));
  for (let i=0;i<4;i++) {
    for (const [id,shape,count] of [
      ["nebula","SphereGeometry",1], ["swarm-hive","CylinderGeometry",2],
      ["circuit-board","BoxGeometry",2], ["orbital-dark","SphereGeometry",1],
    ] as const) {
      expect(scenery.apply(SKINS[id] as GalaxySkinDef).type).toBe(shape);
      scenery.update(i);
      expect(layers.filter(o=>o.visible)).toHaveLength(count);
      expect(layers).toHaveLength(6);
    }
  }
  scenery.dispose();
  expect(scene.children).toHaveLength(0);
  releases.forEach(spy=>expect(spy).toHaveBeenCalledOnce());
  shared.forEach(spy=>expect(spy).not.toHaveBeenCalled());
});
