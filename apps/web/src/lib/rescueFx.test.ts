import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  createRescueFx,
  RESCUE_BURST_PARTICLES,
  RESCUE_GREEN_LERP_SECONDS,
  RESCUE_PULSE_OMEGA,
} from "./rescueFx";
import {
  createQuestTracker,
  RESCUE_CELEBRATION_WINDOW_MS,
} from "./quests";

/* ------------------------- helpers ------------------------- */

const HASH = "ab".repeat(20);
const ANCHOR = new THREE.Vector3(4, 2, -7);

function makeStorage(): Storage {
  let map = new Map<string, string>();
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

function fxWith(scene = new THREE.Scene()) {
  const fx = createRescueFx({ scene, resolveAnchorPosition: () => ANCHOR });
  return { scene, fx };
}

/* ------------------------------------------------------------------ */

describe("rescueFx (§3.9 red pulse → green, celebrate once)", () => {
  it("endangered marker pulses red with the sin(t*3) pattern", () => {
    const { scene, fx } = fxWith();
    fx.markEndangered(HASH);
    expect(fx.stateOf(HASH)?.phase).toBe("pulsing");

    fx.update(0);
    const atZero = fx.stateOf(HASH)!;
    expect(atZero.pulsing).toBe(true);
    fx.update(0.5); // different phase → color must move
    const atHalf = fx.stateOf(HASH)!;
    expect(atHalf.color.getHex()).not.toBe(atZero.color.getHex());

       // pulse frequency constant matches §3.9 sin(t*3)
    expect(RESCUE_PULSE_OMEGA).toBe(3);
    fx.dispose();
    expect(scene.children.filter((c) => c.name === "rescueFx")).toHaveLength(0);
  });

  it("recovery turns the marker green within the 60 s window and celebrates exactly once", () => {
    const { fx } = fxWith();
    const tracker = createQuestTracker({ storage: makeStorage(), now: (() => 1_000) as () => number });

    fx.markEndangered(HASH);
    fx.update(10); // pulsing red
    expect(fx.stateOf(HASH)!.phase).toBe("pulsing");

 // health refresh: seeders crosses 0 → 3 (vulnerable threshold); the model is
 // first observed ENDANGERED so the recovery counts as a real rescue
    expect(tracker.observeHealth(HASH, 0)).toBeNull();
    const celebration = tracker.observeHealth(HASH, 3);
    expect(celebration).not.toBeNull();
    expect(fx.markRecovered(HASH, celebration!.at)).toBe(true);

 // lerp completes RESCUE_GREEN_LERP_SECONDS after the first frame following
 // recovery — well inside the 60 s window
    expect(RESCUE_GREEN_LERP_SECONDS * 1000).toBeLessThanOrEqual(RESCUE_CELEBRATION_WINDOW_MS);
    fx.update(11); // first frame after recovery anchors the lerp start
    fx.update(11 + RESCUE_GREEN_LERP_SECONDS);
    const green = fx.stateOf(HASH)!;
    expect(green.phase).toBe("green");
    expect(green.color.getHexString()).toBe(new THREE.Color("#34d399").getHexString());
    expect(green.burstFired).toBe(true); // gold burst fired once

    // duplicate recovery never re-celebrates (§3.9: duplicates must not re-count)
    expect(fx.markRecovered(HASH, celebration!.at + 1_000)).toBe(false);
    expect(fx.celebrationCount()).toBe(1);

    // still green far inside the window boundary
    fx.update(11 + RESCUE_GREEN_LERP_SECONDS + (RESCUE_CELEBRATION_WINDOW_MS / 1000) - 1);
    expect(fx.stateOf(HASH)!.phase).toBe("green");
    fx.dispose();
  });

  it("gold celebration burst is a one-shot pooled Points group per model", () => {
    const { scene, fx } = fxWith();
    fx.markEndangered(HASH);
    expect(fx.markRecovered(HASH, 0)).toBe(true);
    fx.update(50); // burst spawns and animates
    fx.update(50 + 10); // burst lifetime elapsed → particles cleaned up
    expect(fx.stateOf(HASH)!.burstFired).toBe(true);
       // no leaked burst objects remain attached after lifetime
    let pointCount = 0;
    scene.traverse((o) => {
      if (o instanceof THREE.Points) pointCount++;
    });
    expect(pointCount).toBe(0);
    expect(RESCUE_BURST_PARTICLES).toBeGreaterThan(0);
    fx.dispose();
  });

  it("dispose removes all rescue visuals from the scene", () => {
    const { scene, fx } = fxWith();
    fx.markEndangered(HASH);
    fx.markRecovered(HASH, 0);
    fx.update(1);
    expect(scene.children.some((c) => c.name === "rescueFx")).toBe(true);
    fx.dispose();
    expect(scene.children.some((c) => c.name === "rescueFx")).toBe(false);
  });

  it("unknown anchors are skipped safely", () => {
    const fx = createRescueFx({ scene: new THREE.Scene(), resolveAnchorPosition: () => null });
    expect(fx.markRecovered(HASH, 0)).toBe(false);
    fx.markEndangered(HASH);
    expect(fx.stateOf(HASH)).toBeNull();
    fx.update(1);
    fx.dispose();
  });
});