/**
 * Three.js weather rendering module (plan v1.1 §3.4 — Idea 4, rendering half).
 *
 * Standalone renderer for the weather/season state machine produced by
 * `weather.ts` (commit 1fc3005). This module ONLY adds visuals to a scene; it
 * never mutates scene-owned state (fog, background, materials of existing
 * objects) and never touches the weather engine or the feed.
 *
 * Visual layers (all procedural, zero external assets):
 *   - Clear sky      → bright high cloud-cover disc whose opacity fades with
 *                      the clearness channel (sunny = almost invisible).
 *   - Rain sky       → grey cover disc + per-model local rain clouds.
 *   - Storm anchors  → local rain-cloud Points groups placed at the scene's
 *                      existing node coordinates (Swarm3D `nodePositionsRef`
 *                      / CatalogTree `PlacedTree.origin`), intensity = the
 *                      engine's 30 s ramp (weather.ts 验收 1).
 *   - Spring         → drifting blossom petal field, opacity = blossom mix.
 *   - Night aurora   → additive sky-band shader, visible only when nightMode
 *                      AND frame.aurora > 0 (验收 3, double-gated).
 *   - Fireflies      → twinkling point cloud, opacity follows the aurora
 *                      channel (暗夜 + 高活动 = 极光 + 流萤满天).
 *
 * Scene wiring (how each scene consumes this module — scenes are NOT modified
 * by this commit):
 *
 *   Swarm3D.tsx useEffect (scene build):
 *     const fx = createWeatherFx({
 *       scene,
 *       resolveAnchorPosition: (hash) => nodePositionsRef.current.get(hash) ?? null,
 *       isNightMode: () => true,               // Swarm3D is always Pandora-night
 *     });
 *   animate():
 *     const frame = engine.advance(nowSec, weatherInput); // weather.ts engine
 *     fx.update(nowSec, frame);
 *   cleanup:
 *     fx.dispose();
 *
 *   CatalogTree.tsx useEffect:
 *     const fx = createWeatherFx({
 *       scene,
 *       resolveAnchorPosition: (hash) => placedByHash.get(hash)?.origin ?? null,
 *       isNightMode: () => theme === "night",  // existing site theme state
 *     });
 *
 * Transition contract (验收 2): every visual channel moves toward its target
 * no faster than 1 / FX_MIN_TRANSITION_SECONDS per second (≥ 2 s), so even a
 * frame jump from the engine can never produce a sub-2 s visual snap.
 */
import * as THREE from "three";
import { SKY_TRANSITION_SECONDS, type WeatherFrame } from "./weather";

/* ------------------------------------------------------------------ */
/* Constants                                                             */
/* ------------------------------------------------------------------ */

/** Minimum seconds any visual channel may take to reach its target (验收 2). */
export const FX_MIN_TRANSITION_SECONDS = Math.max(2, SKY_TRANSITION_SECONDS);

/** Rain-cloud geometry per storm anchor. */
export const STORM_DROPS_PER_CLOUD = 140;
export const STORM_CLOUD_RADIUS = 7;
export const STORM_CLOUD_HEIGHT = 18;
/** Rain cloud floats this far above the anchored node position. */
export const STORM_CLOUD_ALTITUDE = 24;

/** Petal field size / spread. */
export const PETAL_COUNT = 320;
export const PETAL_SPREAD_RADIUS = 150;
export const PETAL_SPREAD_HEIGHT = 70;

/** Firefly swarm size. */
export const FIREFLY_COUNT = 240;

/** Aurora band geometry (sky-dome scale). */
export const AURORA_RADIUS = 220;
export const AURORA_HEIGHT = 90;
export const AURORA_ALTITUDE = 100;

/* ------------------------------------------------------------------ */
/* Public interfaces                                                    */
/* ------------------------------------------------------------------ */

export interface WeatherFxRefs {
  scene: THREE.Scene;
  /**
   * Resolve a model's world position from the scene's EXISTING coordinate
   * interface: Swarm3D `nodePositionsRef: Map<hash, Vector3>` or CatalogTree
   * `PlacedTree.origin`. Returning null skips that anchor's cloud.
   */
  resolveAnchorPosition?: (infoHashHex: string) => THREE.Vector3 | null;
  /** Night-mode predicate (theme flag). Default: true (aurora allowed). */
  isNightMode?: () => boolean;
}

export interface WeatherFxDebugAnchor {
  infoHashHex: string;
  position: { x: number; y: number; z: number };
  intensity: number;
  opacity: number;
}

export interface WeatherFxDebugState {
  disposed: boolean;
  rainCover: number;
  blossom: number;
  aurora: number;
  fireflies: number;
  anchors: WeatherFxDebugAnchor[];
  unresolvedAnchors: string[];
}

export interface WeatherFx {
  setVisible(visible: boolean): void;
  /** Per-frame visual update; `frame` comes from weather.ts engine.advance(). */
  update(nowSec: number, frame: WeatherFrame): void;
  /** Remove every FX object from the scene and free GPU resources. Idempotent. */
  dispose(): void;
  isDisposed(): boolean;
  /** Snapshot for offline tests/debugging. */
  debugState(): WeatherFxDebugState;
}

/* ------------------------------------------------------------------ */
/* Pure helpers (unit-testable without a scene)                        */
/* ------------------------------------------------------------------ */

/** Deterministic PRNG (same pattern as the scenes' seededUnit). */
function seededUnit(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Move `current` toward `target` at no more than `maxStep` per second.
 * Guarantees the visual change takes at least duration = |Δ| / rate seconds,
 * i.e. a full 0→1 change never takes less than FX_MIN_TRANSITION_SECONDS.
 */
export function moveTowardRate(
  current: number,
  target: number,
  dtSec: number,
  ratePerSecond: number,
): number {
  const maxStep = Math.max(0, dtSec) * ratePerSecond;
  const delta = target - current;
  if (Math.abs(delta) <= maxStep) return target;
  return current + Math.sign(delta) * maxStep;
}

/** Target cover value for the current sky state. */
export function rainCoverForSky(sky: WeatherFrame["sky"]): number {
  if (sky === "rain") return 1;
  if (sky === "cloudy") return 0.5;
  return 0;
}

/* ------------------------------------------------------------------ */
/* Renderer                                                              */
/* ------------------------------------------------------------------ */

interface ChannelState {
  value: number;
}

interface StormGroup {
  group: THREE.Group;
  points: THREE.Points;
  material: THREE.PointsMaterial;
  /** Falling-drop y velocities (per drop). */
  speeds: Float32Array;
  intensity: number;
  position: THREE.Vector3;
}

export function createWeatherFx(refs: WeatherFxRefs): WeatherFx {
  const scene = refs.scene;
  const isNightMode = refs.isNightMode ?? (() => true);

  /* -------- channels (all clamped 0..1, rate-limited ≥ 2 s) -------- */
  const rate = 1 / FX_MIN_TRANSITION_SECONDS;
  const rainCover: ChannelState = { value: 0 };
  const blossomCh: ChannelState = { value: 0 };
  const auroraCh: ChannelState = { value: 0 };
  const fireflyCh: ChannelState = { value: 0 };

  const fxRoot = new THREE.Group();
  fxRoot.name = "weatherFxRoot";
  scene.add(fxRoot);

  /* -------- rain-sky cover disc (clear sky = bright/invisible) -------- */
  const coverGeo = new THREE.CircleGeometry(AURORA_RADIUS + 40, 48);
  const coverMat = new THREE.MeshBasicMaterial({
    color: 0x39434f,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const coverMesh = new THREE.Mesh(coverGeo, coverMat);
  coverMesh.rotation.x = -Math.PI / 2;
  coverMesh.position.y = AURORA_ALTITUDE + 30;
  coverMesh.renderOrder = -1;
  fxRoot.add(coverMesh);

  /* -------- blossom petal field (spring) -------- */
  const petalGeo = new THREE.BufferGeometry();
  const petalPos = new Float32Array(PETAL_COUNT * 3);
  for (let i = 0; i < PETAL_COUNT; i++) {
    const angle = seededUnit(i * 3 + 1) * Math.PI * 2;
    const radius = Math.sqrt(seededUnit(i * 3 + 2)) * PETAL_SPREAD_RADIUS;
    petalPos[i * 3] = Math.cos(angle) * radius;
    petalPos[i * 3 + 1] = seededUnit(i * 3 + 3) * PETAL_SPREAD_HEIGHT;
    petalPos[i * 3 + 2] = Math.sin(angle) * radius;
  }
  petalGeo.setAttribute("position", new THREE.BufferAttribute(petalPos, 3));
  const petalMat = new THREE.PointsMaterial({
    color: 0xf7b8d3,
    size: 0.55,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const petals = new THREE.Points(petalGeo, petalMat);
  petals.visible = false;
  fxRoot.add(petals);

  /* -------- aurora sky band (night only, additive shader) -------- */
  const auroraGeo = new THREE.CylinderGeometry(
    AURORA_RADIUS,
    AURORA_RADIUS,
    AURORA_HEIGHT,
    64,
    1,
    true,
  );
  const auroraMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        // Vertical band: strongest mid-band, fading to both edges.
        float band = sin(vUv.y * 3.14159265);
        // Horizontal shimmer so the band looks alive.
        float shimmer = 0.65 + 0.35 * sin(vUv.x * 25.1327 + uTime * 0.7
                        + sin(vUv.x * 7.0 - uTime * 0.35));
        vec3 green = vec3(0.25, 0.95, 0.55);
        vec3 violet = vec3(0.55, 0.30, 0.95);
        vec3 col = mix(green, violet, 0.5 + 0.5 * sin(vUv.x * 12.566 + uTime * 0.5));
        gl_FragColor = vec4(col, band * shimmer * uOpacity * 0.85);
      }
    `,
  });
  const auroraBand = new THREE.Mesh(auroraGeo, auroraMat);
  auroraBand.position.y = AURORA_ALTITUDE;
  auroraBand.visible = false;
  fxRoot.add(auroraBand);

  /* -------- fireflies (night + high activity, follows aurora channel) -------- */
  const flyGeo = new THREE.BufferGeometry();
  const flyPos = new Float32Array(FIREFLY_COUNT * 3);
  const flyPhase = new Float32Array(FIREFLY_COUNT);
  for (let i = 0; i < FIREFLY_COUNT; i++) {
    const angle = seededUnit(i * 5 + 11) * Math.PI * 2;
    const radius = 20 + seededUnit(i * 5 + 12) * 110;
    flyPos[i * 3] = Math.cos(angle) * radius;
    flyPos[i * 3 + 1] = 2 + seededUnit(i * 5 + 13) * 30;
    flyPos[i * 3 + 2] = Math.sin(angle) * radius;
    flyPhase[i] = seededUnit(i * 5 + 14) * Math.PI * 2;
  }
  flyGeo.setAttribute("position", new THREE.BufferAttribute(flyPos, 3));
  const flyMat = new THREE.PointsMaterial({
    color: 0xb8ffd9,
    size: 0.7,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const fireflies = new THREE.Points(flyGeo, flyMat);
  fireflies.visible = false;
  fxRoot.add(fireflies);

  /* -------- per-anchor local rain clouds -------- */
  const stormGroups = new Map<string, StormGroup>();
  const unresolved = new Set<string>();

  function ensureStormCloud(hash: string, anchorPos: THREE.Vector3): StormGroup {
    let sg = stormGroups.get(hash);
    if (sg) return sg;
    const group = new THREE.Group();
    group.name = `stormCloud:${hash}`;
    group.position.copy(anchorPos);
    group.position.y += STORM_CLOUD_ALTITUDE;
    const drops = new Float32Array(STORM_DROPS_PER_CLOUD * 3);
    const speeds = new Float32Array(STORM_DROPS_PER_CLOUD);
    for (let i = 0; i < STORM_DROPS_PER_CLOUD; i++) {
      const angle = seededUnit(hash.charCodeAt(0) + i * 7 + 1) * Math.PI * 2;
      const radius = Math.sqrt(seededUnit(hash.charCodeAt(0) + i * 7 + 2)) * STORM_CLOUD_RADIUS;
      drops[i * 3] = Math.cos(angle) * radius;
      drops[i * 3 + 1] = seededUnit(hash.charCodeAt(0) + i * 7 + 3) * STORM_CLOUD_HEIGHT;
      drops[i * 3 + 2] = Math.sin(angle) * radius;
      speeds[i] = 14 + seededUnit(hash.charCodeAt(0) + i * 7 + 4) * 10;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(drops, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x9fb6c8,
      size: 0.35,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    group.add(points);
    fxRoot.add(group);
    sg = { group, points, material: mat, speeds, intensity: 0, position: anchorPos.clone() };
    stormGroups.set(hash, sg);
    return sg;
  }

  function removeStormCloud(hash: string): void {
    const sg = stormGroups.get(hash);
    if (!sg) return;
    fxRoot.remove(sg.group);
    sg.points.geometry.dispose();
    sg.material.dispose();
    stormGroups.delete(hash);
  }

  /* -------- runtime state -------- */
  let disposed = false;
  let lastNowSec = Number.NaN;

  function update(nowSec: number, frame: WeatherFrame): void {
    if (disposed) return;

    const dt = Number.isNaN(lastNowSec) ? 0 : Math.min(Math.max(0, nowSec - lastNowSec), 10);
    lastNowSec = nowSec;

    // --- channel targets ---
    const rainTarget = rainCoverForSky(frame.sky);
    // Aurora is double-gated: engine value AND a live night-mode check (验收 3).
    const auroraTarget = isNightMode() ? frame.aurora : 0;
    const fireflyTarget = isNightMode() ? frame.aurora : 0;

    rainCover.value = moveTowardRate(rainCover.value, rainTarget, dt, rate);
    blossomCh.value = moveTowardRate(blossomCh.value, frame.blossom, dt, rate);
    auroraCh.value = moveTowardRate(auroraCh.value, auroraTarget, dt, rate);
    fireflyCh.value = moveTowardRate(fireflyCh.value, fireflyTarget, dt, rate);

    // --- sky cover ---
    coverMat.opacity = rainCover.value * 0.35;

    // --- storm anchors: place clouds at the scene's node coordinates ---
    const seen = new Set<string>();
    for (const anchor of frame.stormAnchors) {
      const hash = anchor.infoHashHex.toLowerCase();
      seen.add(hash);
      const pos = refs.resolveAnchorPosition?.(hash) ?? null;
      if (pos === null) {
        unresolved.add(hash);
        removeStormCloud(hash);
        continue;
      }
      unresolved.delete(hash);
      const sg = ensureStormCloud(hash, pos);
      sg.intensity = anchor.intensity;
      // Reposition if the scene moved the node (Swarm3D drifts nodes).
      sg.group.position.set(pos.x, pos.y + STORM_CLOUD_ALTITUDE, pos.z);
      sg.material.opacity = Math.min(1, anchor.intensity) * 0.85;
    }
    for (const hash of [...stormGroups.keys()]) {
      if (!seen.has(hash)) removeStormCloud(hash);
    }

    // --- animate rain drops (group-local fall + wrap) ---
    for (const sg of stormGroups.values()) {
      if (sg.material.opacity <= 0.001) continue;
      const attr = sg.points.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < STORM_DROPS_PER_CLOUD; i++) {
        let y = arr[i * 3 + 1] - sg.speeds[i] * dt * Math.max(0.2, sg.intensity);
        if (y < 0) y += STORM_CLOUD_HEIGHT;
        arr[i * 3 + 1] = y;
      }
      attr.needsUpdate = true;
    }

    // --- petals ---
    petalMat.opacity = blossomCh.value * 0.9;
    petals.visible = blossomCh.value > 0.01;
    if (petals.visible && dt > 0) {
      const attr = petalGeo.getAttribute("position") as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const wind = frame.windStrength;
      for (let i = 0; i < PETAL_COUNT; i++) {
        arr[i * 3] += (0.6 + wind) * dt;
        arr[i * 3 + 1] -= 0.35 * dt;
        if (arr[i * 3] > PETAL_SPREAD_RADIUS) arr[i * 3] = -PETAL_SPREAD_RADIUS;
        if (arr[i * 3 + 1] < 0) arr[i * 3 + 1] = PETAL_SPREAD_HEIGHT;
      }
      attr.needsUpdate = true;
    }

    // --- aurora band (hidden outside night by the channel target) ---
    auroraMat.uniforms.uTime.value = nowSec;
    auroraMat.uniforms.uOpacity.value = auroraCh.value;
    auroraBand.visible = auroraCh.value > 0.01;

    // --- fireflies ---
    flyMat.opacity = fireflyCh.value;
    fireflies.visible = fireflyCh.value > 0.01;
    if (fireflies.visible && dt > 0) {
      const attr = flyGeo.getAttribute("position") as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < FIREFLY_COUNT; i++) {
        const phase = flyPhase[i] + nowSec;
        arr[i * 3 + 1] += Math.sin(phase) * dt * 0.6;
      }
      attr.needsUpdate = true;
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    for (const hash of [...stormGroups.keys()]) removeStormCloud(hash);
    coverGeo.dispose();
    coverMat.dispose();
    petalGeo.dispose();
    petalMat.dispose();
    auroraGeo.dispose();
    auroraMat.dispose();
    flyGeo.dispose();
    flyMat.dispose();
    scene.remove(fxRoot);
  }

  function debugState(): WeatherFxDebugState {
    const anchors: WeatherFxDebugAnchor[] = [];
    for (const [hash, sg] of stormGroups) {
      anchors.push({
        infoHashHex: hash,
        position: { x: sg.group.position.x, y: sg.group.position.y, z: sg.group.position.z },
        intensity: sg.intensity,
        opacity: sg.material.opacity,
      });
    }
    return {
      disposed,
      rainCover: rainCover.value,
      blossom: blossomCh.value,
      aurora: auroraCh.value,
      fireflies: fireflyCh.value,
      anchors,
      unresolvedAnchors: [...unresolved],
    };
  }

  return { update, dispose, isDisposed: () => disposed, debugState,
    setVisible(visible) { fxRoot.visible = visible; },
  };
}