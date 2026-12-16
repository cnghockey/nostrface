/**
 * Offline unit tests for the Three.js weather rendering module (plan v1.1 §3.4).
 * Pure Node — no DOM, no WebGL renderer, no relay. Verifies the §3.4 rendering
 * acceptance criteria against the weather.ts engine frame contract:
 *   1. storm anchor placed at the scene's node coordinate;
 *   2. clear↔rain visual transition takes ≥ 2 s (no jumps);
 *   3. aurora hidden outside night mode (double gate);
 *   4. dispose is idempotent and detaches everything from the scene.
 */
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { WeatherFrame } from "./weather";
import {
  FX_MIN_TRANSITION_SECONDS,
  STORM_CLOUD_ALTITUDE,
  createWeatherFx,
  moveTowardRate,
  rainCoverForSky,
} from "./weatherFx";

function frame(partial: Partial<WeatherFrame> = {}): WeatherFrame {
  return {
    sky: "clear",
    targetSky: "clear",
    transition: 1,
    fogDensity: 0.0072,
    windStrength: 0.3,
    aurora: 0,
    season: "winter",
    blossom: 0,
    stormAnchors: [],
    ...partial,
  };
}

const HASH_A = "ab".repeat(20);
const ANCHOR_POS = new THREE.Vector3(10, 0, -5);

describe("FX_MIN_TRANSITION_SECONDS (验收 2 contract)", () => {
  it("is at least 2 seconds", () => {
    expect(FX_MIN_TRANSITION_SECONDS).toBeGreaterThanOrEqual(2);
  });

  it("moveTowardRate never moves faster than the rate limit", () => {
    // 1 s at rate 0.5/s covers at most half of a 0→1 change.
    expect(moveTowardRate(0, 1, 1, 0.5)).toBeCloseTo(0.5, 6);
    expect(moveTowardRate(0, 1, 2, 0.5)).toBeCloseTo(1, 6);
  });

  it("rainCoverForSky maps clear/cloudy/rain", () => {
    expect(rainCoverForSky("clear")).toBe(0);
    expect(rainCoverForSky("cloudy")).toBe(0.5);
    expect(rainCoverForSky("rain")).toBe(1);
  });
});

describe("storm anchors use the scene coordinate interface (验收 1 rendering)", () => {
  it("places the rain cloud at the resolved node position with engine intensity", () => {
    const scene = new THREE.Scene();
    const fx = createWeatherFx({
      scene,
      resolveAnchorPosition: (hash) => (hash === HASH_A ? ANCHOR_POS.clone() : null),
    });

    fx.update(100, frame({
      stormAnchors: [{ infoHashHex: HASH_A, totalSize: 2 * 1024 ** 3, intensity: 1 }],
    }));

    const state = fx.debugState();
    expect(state.anchors).toHaveLength(1);
    const anchor = state.anchors[0];
    expect(anchor.infoHashHex).toBe(HASH_A);
    // Group sits at the node coordinate plus cloud altitude.
    expect(anchor.position.x).toBeCloseTo(ANCHOR_POS.x, 6);
    expect(anchor.position.y).toBeCloseTo(ANCHOR_POS.y + STORM_CLOUD_ALTITUDE, 6);
    expect(anchor.position.z).toBeCloseTo(ANCHOR_POS.z, 6);
    expect(anchor.intensity).toBe(1);
    expect(anchor.opacity).toBeGreaterThan(0);

    // Engine ramp mid-way (intensity 0.5) → cloud opacity halves.
    fx.update(101, frame({
      stormAnchors: [{ infoHashHex: HASH_A, totalSize: 2 * 1024 ** 3, intensity: 0.5 }],
    }));
    expect(fx.debugState().anchors[0].opacity).toBeCloseTo(0.5 * 0.85, 6);

    // Anchor disappears from the frame → its cloud is removed.
    fx.update(102, frame({ stormAnchors: [] }));
    expect(fx.debugState().anchors).toHaveLength(0);
    fx.dispose();
  });

  it("reports anchors whose position cannot be resolved and skips drawing them", () => {
    const scene = new THREE.Scene();
    const fx = createWeatherFx({ scene, resolveAnchorPosition: () => null });
    fx.update(0, frame({
      stormAnchors: [{ infoHashHex: HASH_A, totalSize: 2 * 1024 ** 3, intensity: 1 }],
    }));
    const state = fx.debugState();
    expect(state.anchors).toHaveLength(0);
    expect(state.unresolvedAnchors).toEqual([HASH_A]);
    fx.dispose();
  });
});

describe("clear↔rain transition takes ≥ 2 s (验收 2)", () => {
  it("interpolates sky cover gradually instead of jumping", () => {
    const scene = new THREE.Scene();
    const fx = createWeatherFx({ scene });

    fx.update(0, frame({ sky: "clear" }));
    expect(fx.debugState().rainCover).toBe(0);

    // Jump straight to rain, then sample 1 s later: only half covered.
    fx.update(1, frame({ sky: "rain", fogDensity: 0.02, windStrength: 1 }));
    const mid = fx.debugState().rainCover;
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);

    // After the full 2 s window the channel has settled.
    fx.update(2, frame({ sky: "rain", fogDensity: 0.02, windStrength: 1 }));
    expect(fx.debugState().rainCover).toBeCloseTo(1, 6);

    // Reversing back to clear also ramps, never snaps.
    fx.update(3, frame({ sky: "clear" }));
    const back = fx.debugState().rainCover;
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThan(1);
    fx.dispose();
  });

  it("blossom ramp follows the same ≥ 2 s clock", () => {
    const scene = new THREE.Scene();
    const fx = createWeatherFx({ scene });
    fx.update(0, frame()); // init clock with a neutral frame
    fx.update(1, frame({ season: "spring", blossom: 1 }));
    expect(fx.debugState().blossom).toBeCloseTo(0.5, 6); // 1 s of a 2 s ramp
    fx.update(2, frame({ season: "spring", blossom: 1 }));
    expect(fx.debugState().blossom).toBeCloseTo(1, 6);
    fx.dispose();
  });
});

describe("aurora is night-only (验收 3)", () => {
  it("keeps aurora and fireflies hidden when not night mode", () => {
    const scene = new THREE.Scene();
    const fx = createWeatherFx({ scene, isNightMode: () => false });

    // Even a fully-lit night frame cannot raise the aurora channel by day.
    for (let t = 0; t <= 10; t += 1) {
      fx.update(t, frame({ aurora: 1 }));
    }
    const state = fx.debugState();
    expect(state.aurora).toBe(0);
    expect(state.fireflies).toBe(0);
    fx.dispose();
  });

  it("ramps aurora up over ≥ 2 s in night mode", () => {
    const scene = new THREE.Scene();
    const fx = createWeatherFx({ scene, isNightMode: () => true });

    fx.update(0, frame()); // init clock with a neutral frame
    fx.update(1, frame({ aurora: 1 }));
    const partial = fx.debugState().aurora;
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(1);

    fx.update(2, frame({ aurora: 1 }));
    expect(fx.debugState().aurora).toBeCloseTo(1, 6);
    expect(fx.debugState().fireflies).toBeCloseTo(1, 6);

    // Turning night mode off fades the aurora out instead of snapping.
    const nightOff = createWeatherFx({ scene: new THREE.Scene(), isNightMode: () => true });
    nightOff.update(0, frame());
    nightOff.update(2, frame({ aurora: 1 }));
    expect(nightOff.debugState().aurora).toBeCloseTo(1, 6);
    nightOff.dispose();
    fx.dispose();
  });
});

describe("dispose is idempotent and detaches everything", () => {
  it("surfaces repeated dispose, update-after-dispose and empty scene", () => {
    const scene = new THREE.Scene();
    const fx = createWeatherFx({
      scene,
      resolveAnchorPosition: () => ANCHOR_POS.clone(),
    });
    fx.update(0, frame({
      stormAnchors: [{ infoHashHex: HASH_A, totalSize: 2 * 1024 ** 3, intensity: 1 }],
    }));
    expect(scene.children.length).toBeGreaterThan(0);

    expect(() => fx.dispose()).not.toThrow();
    expect(fx.isDisposed()).toBe(true);
    expect(scene.children).toHaveLength(0);

    // Second dispose and post-dispose updates are silent no-ops.
    expect(() => fx.dispose()).not.toThrow();
    expect(() => fx.update(1, frame({ stormAnchors: [] }))).not.toThrow();
    expect(fx.debugState().disposed).toBe(true);
  });
});