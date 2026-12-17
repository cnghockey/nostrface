import { expect, it, vi } from "vitest";
import * as THREE from "three";
import { createMeadow, createNightGarden, createServerForest } from "./forestScenery";

it("keeps ground layers bounded across skin changes and releases their resources", () => {
  const scene = new THREE.Scene();
  const sites = Array.from({ length: 392 }, (_, i) => ({
    origin: new THREE.Vector3(i, 0, i), height: 6, trunkRadius: 0.25,
  }));
  const layers = [
    createMeadow(scene, sites, () => 0.5),
    createNightGarden(scene, sites, () => 0.5),
    createServerForest(scene, sites, 240, [[sites[0].origin, sites[1].origin]]),
  ];
  const meshes = scene.children.flatMap(group => group.children) as THREE.Mesh[];
  expect(meshes.filter(m => m instanceof THREE.InstancedMesh).map(m => m.count))
    .toEqual([9200, 1800, 600, 3000, 392]);
  expect(meshes[6].geometry.getAttribute("travel").count).toBe(8);
  const releases = meshes.map(m => vi.spyOn(m.geometry, "dispose"));
  for (let i = 0; i < 12; i++) {
    layers.forEach((layer, j) => layer.setVisible(j === i % 3));
    layers[i % 3].update(i);
    expect(scene.children.filter(group => group.visible)).toHaveLength(1);
  }
  layers.forEach(layer => layer.dispose());
  expect(scene.children).toHaveLength(0);
  releases.forEach(release => expect(release).toHaveBeenCalledTimes(1));
});
