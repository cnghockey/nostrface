/**
 * Offline unit tests for the weather & season state machine
 * (plan v1.1 §3.4 acceptance criteria). Controllable clock, no DOM,
 * no relay, no WebGL, no network.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AURORA_MIN_ACTIVITY_PER_HOUR,
  BLOSSOM_MIN_ACTIVITY_PER_HOUR,
  CLEAR_MIN_BYTES,
  CLEAR_MIN_SEEDERS,
  CLOUDY_MIN_BYTES,
  CLOUDY_MIN_SEEDERS,
  SKY_TRANSITION_SECONDS,
  STORM_APPEAR_SECONDS,
  STORM_MIN_TOTAL_SIZE,
  auroraVisible,
  createWeatherEngine,
  globalSkyFor,
  seasonFor,
  type WeatherEngineInput,
} from "./weather";

const BIG_HASH = "a".repeat(40);
const SMALL_HASH = "b".repeat(40);
const GIB = 1024 * 1024 * 1024;

function input(
  seeders: Record<string, number>,
  nightMode = false,
  activityPerHour = 0,
): WeatherEngineInput {
  return {
    models: [
      { infoHashHex: BIG_HASH, totalSize: 4 * GIB },
      { infoHashHex: SMALL_HASH, totalSize: 100 * 1024 * 1024 },
    ],
    seedersByHash: new Map(Object.entries(seeders)),
    nightMode,
    newModelsPerHour: activityPerHour,
  };
}

/* 验收 1: 某大模型 seeders 置 0 → 30s 内出现局部雨 */
describe("§3.4 验收 1 — local storm within 30 s of zero seeding", () => {
  it("ramps the big-model storm anchor to full intensity in ≤ 30 s", () => {
    const engine = createWeatherEngine();
    engine.advance(0, input({ [BIG_HASH]: 5, [SMALL_HASH]: 5 }));
    engine.advance(10, input({ [BIG_HASH]: 0, [SMALL_HASH]: 0 })); // drop at t=10
    const at25 = engine.advance(25, input({ [BIG_HASH]: 0, [SMALL_HASH]: 0 }));
    const at30 = engine.advance(30, input({ [BIG_HASH]: 0, [SMALL_HASH]: 0 })); // t = drop + 20 s
    const at40 = engine.advance(40, input({ [BIG_HASH]: 0, [SMALL_HASH]: 0 })); // t = drop + 30 s

    expect(at25.stormAnchors.map((a) => a.infoHashHex)).toEqual([BIG_HASH]);
    expect(at25.stormAnchors[0].intensity).toBeCloseTo(15 / STORM_APPEAR_SECONDS);
    expect(at30.stormAnchors[0].intensity).toBeCloseTo(20 / STORM_APPEAR_SECONDS);
    expect(at40.stormAnchors[0].intensity).toBe(1); // full local rain by drop + 30 s
  });

  it("ignores small models and models that never seeded", () => {
    const engine = createWeatherEngine();
    const frame = engine.advance(0, input({ [SMALL_HASH]: 0 }));
    expect(frame.stormAnchors).toEqual([]); // small model + no baseline → no storm
  });

  it("clears the storm when seeding resumes", () => {
    const engine = createWeatherEngine();
    engine.advance(0, input({ [BIG_HASH]: 5 }));
    engine.advance(10, input({ [BIG_HASH]: 0 }));
    const mid = engine.advance(20, input({ [BIG_HASH]: 0 }));
    expect(mid.stormAnchors[0].intensity).toBeGreaterThan(0);
    const recovered = engine.advance(30, input({ [BIG_HASH]: 3 }));
    expect(recovered.stormAnchors).toEqual([]);
  });
});

/* 验收 2: 晴/雨切换 ≥ 2 s 平滑过渡，无跳变 */
describe("§3.4 验收 2 — ≥ 2 s smooth sky transitions", () => {
  it("interpolates fog/wind strictly between the two skies over 2 s", () => {
    const engine = createWeatherEngine();
    const clear = engine.advance(0, input({ x1: 100, x2: 100 }));
    expect(clear.sky).toBe("clear");
    expect(clear.fogDensity).toBeCloseTo(0.0072);

    const dropped = input({ x1: 0, x2: 0 }); // target sky = rain
    const t10 = engine.advance(10, dropped);
    expect(t10.targetSky).toBe("rain");
    expect(t10.sky).toBe("clear"); // still showing clear at transition start
    expect(t10.fogDensity).toBeCloseTo(0.0072);

    const t11 = engine.advance(11, dropped); // midpoint
    expect(t11.fogDensity).toBeGreaterThan(0.0072);
    expect(t11.fogDensity).toBeLessThan(0.02);
    expect(t11.windStrength).toBeGreaterThan(0.3);
    expect(t11.windStrength).toBeLessThan(1);
    expect(t11.transition).toBeCloseTo(0.5);

    const t12 = engine.advance(12, dropped); // transition complete: ≥ 2 s elapsed
    expect(t12.transition).toBe(1);
    expect(t12.sky).toBe("rain");
    expect(t12.fogDensity).toBeCloseTo(0.02);
    expect(t12.windStrength).toBeCloseTo(1);
  });

  it("never jumps: sampled fog is monotonic across the transition", () => {
    const engine = createWeatherEngine();
    engine.advance(0, input({ x1: 100 }));
    const dropped = input({ x1: 0 });
    const samples: number[] = [];
    for (let t = 1; t <= 20; t += 0.5) samples.push(engine.advance(t, dropped).fogDensity);
    for (let i = 1; i < samples.length; i++) expect(samples[i]).toBeGreaterThanOrEqual(samples[i - 1]);
  });
});

/* 验收 3: aurora 仅暗夜 + 高活动可见 */
describe("§3.4 验收 3 — aurora only at night with high activity", () => {
  it("is visible (and ramps) in night mode with high activity", () => {
    const engine = createWeatherEngine();
    const night = input({ x1: 50 }, true, AURORA_MIN_ACTIVITY_PER_HOUR);
    const first = engine.advance(0, night);
    expect(first.aurora).toBe(0); // ramps from first observation
    const second = engine.advance(1, night);
    expect(second.aurora).toBeCloseTo(0.5);
    const settled = engine.advance(2, night);
    expect(settled.aurora).toBe(1);
  });

  it("stays 0 in daytime even with very high activity", () => {
    const engine = createWeatherEngine();
    const day = input({ x1: 50 }, false, 100);
    engine.advance(0, day);
    const frame = engine.advance(10, day);
    expect(frame.aurora).toBe(0);
    expect(auroraVisible(false, 100)).toBe(false);
  });

  it("stays 0 at night with low activity", () => {
    expect(auroraVisible(true, AURORA_MIN_ACTIVITY_PER_HOUR - 1)).toBe(false);
    expect(auroraVisible(true, AURORA_MIN_ACTIVITY_PER_HOUR)).toBe(true);
  });
});

/* 验收 4: no relay requests — module is pure/derived, zero network imports */
describe("§3.4 验收 4 — weather derives from existing data, no relay", () => {
  it("weather.ts has no network/relay/nostr imports", () => {
    const src = readFileSync(new URL("./weather.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/nostr-tools/);
    expect(src).not.toMatch(/RelayPool/);
    expect(src).not.toMatch(/fetch\(/);
    expect(src).not.toMatch(/WebSocket/);
    expect(src).not.toMatch(/wss?:\/\//);
  });

  it("engine consumes plain data only (no subscriptions needed)", () => {
    const engine = createWeatherEngine();
    const frame = engine.advance(0, input({ [BIG_HASH]: 50 }));
    expect(typeof frame.fogDensity).toBe("number");
    expect(typeof frame.windStrength).toBe("number");
    expect(typeof frame.aurora).toBe("number");
  });
});

/* §3.4 mappings: weather = f(seeders, bytes), bloom = f(new events/h) */
describe("§3.4 global weather + season mappings", () => {
  it("globalSkyFor: high traffic → clear, low traffic → rain", () => {
    expect(globalSkyFor(CLEAR_MIN_SEEDERS, 0)).toBe("clear");
    expect(globalSkyFor(CLEAR_MIN_SEEDERS - 1, 0)).toBe("cloudy");
    expect(globalSkyFor(CLOUDY_MIN_SEEDERS, 0)).toBe("cloudy");
    expect(globalSkyFor(CLOUDY_MIN_SEEDERS - 1, 0)).toBe("rain");
    expect(globalSkyFor(0, CLEAR_MIN_BYTES)).toBe("clear");
    expect(globalSkyFor(0, CLOUDY_MIN_BYTES)).toBe("cloudy");
    expect(globalSkyFor(0, CLOUDY_MIN_BYTES - 1)).toBe("rain");
  });

  it("seasonFor: many new models per hour → spring blossoms", () => {
    expect(seasonFor(BLOSSOM_MIN_ACTIVITY_PER_HOUR)).toBe("spring");
    expect(seasonFor(BLOSSOM_MIN_ACTIVITY_PER_HOUR - 1)).not.toBe("spring");
    expect(seasonFor(0)).toBe("winter");
    const engine = createWeatherEngine();
    engine.advance(0, input({ x1: 50 }, false, 0));
    const bloomed = engine.advance(5, input({ x1: 50 }, false, 20));
    expect(bloomed.season).toBe("spring");
    expect(bloomed.blossom).toBe(1); // ramps over the ≥ 2 s transition clock
  });

  it("storm anchors only for models >= STORM_MIN_TOTAL_SIZE", () => {
    const engine = createWeatherEngine();
    const tiny = engine.advance(0, {
      models: [{ infoHashHex: BIG_HASH, totalSize: STORM_MIN_TOTAL_SIZE - 1 }],
      seedersByHash: new Map([[BIG_HASH, 0]]),
      nightMode: false,
      newModelsPerHour: 0,
    });
    expect(tiny.stormAnchors).toEqual([]);
  });
});