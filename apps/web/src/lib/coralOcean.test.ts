import { Scene, Vector3, Mesh } from "three";
import { expect, it, vi } from "vitest";
import { createCoralOcean } from "./coralOcean";

it("keeps the wave sheet overhead and reuses the same geometry across dives", () => {
  const scene = new Scene();
  const ocean = createCoralOcean(scene, 240);
  const group = scene.getObjectByName("coral-ocean")!;
  const surface = group.children[0] as Mesh;
  const dispose = vi.spyOn(surface.geometry, "dispose");
  for (let i = 0; i < 10; i++) {
    ocean.setVisible(false);
    expect(group.visible).toBe(false);
    ocean.setVisible(true);
    const camera = new Vector3(i, i * 10, -i);
    ocean.update(i, camera);
    expect(surface.position.y).toBeGreaterThan(camera.y);
    expect(group.children).toHaveLength(3);
    expect(group.children[0]).toBe(surface);
  }
  ocean.dispose();
  expect(dispose).toHaveBeenCalledOnce();
  expect(scene.children).toHaveLength(0);
});
