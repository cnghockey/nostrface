/**
 * Offline unit tests for the Swarm3D dedicated logic module
 * (plan v1.1 §5 P0 palette extraction, §3.1 breathing glow tiers,
 * §3.8 ?focus deep-link helpers). No DOM, no relay, no WebGL.
 */
import { describe, expect, it } from "vitest";
import { HEALTH_THRESHOLDS } from "@nostrface/core";
import {
  DEFAULT_SWARM3D_PALETTE,
  FOCUS_FLY_DURATION_MS,
  GLOW_TIER_SPECS,
  breathGlow,
  focusFlyEase,
  glowTierForBucket,
  glowTierForSeeders,
  matchFocusIndex,
  normalizeFocusHash,
} from "./swarm3d";

const HEX40 = "ab".repeat(20); // exactly 40 hex chars (v1 SHA-1)
const HEX40UP = HEX40.toUpperCase();
const HEX64 = "cd".repeat(32); // exactly 64 hex chars (v2 SHA-256)

describe("DEFAULT_SWARM3D_PALETTE (§5 P0 palette extraction)", () => {
  it("keeps the legacy hardcoded values byte-for-byte (no-focus regression)", () => {
    // Values previously hardcoded in Swarm3D.tsx before extraction.
    expect(DEFAULT_SWARM3D_PALETTE.bg).toBe(0x040706);
    expect(DEFAULT_SWARM3D_PALETTE.fog.color).toBe(0x040706);
    expect(DEFAULT_SWARM3D_PALETTE.fog.density).toBe(0.0072);
    expect(DEFAULT_SWARM3D_PALETTE.ambient.color).toBe(0xd8f5e6);
    expect(DEFAULT_SWARM3D_PALETTE.ambient.intensity).toBe(0.55);
    expect(DEFAULT_SWARM3D_PALETTE.core.wire).toBe(0x4ade80);
    expect(DEFAULT_SWARM3D_PALETTE.core.inner).toBe(0x86efac);
    expect(DEFAULT_SWARM3D_PALETTE.core.halo).toBe(0x22c55e);
    expect(DEFAULT_SWARM3D_PALETTE.rim.color).toBe(0x38bdf8);
    expect(DEFAULT_SWARM3D_PALETTE.rim.intensity).toBe(0.85);
    expect(DEFAULT_SWARM3D_PALETTE.bloom.strength).toBe(0.34);
    expect(DEFAULT_SWARM3D_PALETTE.bloom.radius).toBe(0.38);
    expect(DEFAULT_SWARM3D_PALETTE.bloom.threshold).toBe(0.52);
    expect(DEFAULT_SWARM3D_PALETTE.nodes.immortal).toBe(0x22c55e);
    expect(DEFAULT_SWARM3D_PALETTE.nodes.vulnerable).toBe(0xf59e0b);
    expect(DEFAULT_SWARM3D_PALETTE.nodes.endangered).toBe(0xef4444);
    expect(DEFAULT_SWARM3D_PALETTE.nodes.webseed).toBe(0x38bdf8);
  });
});

describe("§3.1 health breathing glow tiers (亮度分档)", () => {
  it("maps seeders to tiers exactly at HEALTH_THRESHOLDS boundaries", () => {
    expect(glowTierForSeeders(0)).toBe("webseed");
    expect(glowTierForSeeders(1)).toBe("endangered");
    expect(glowTierForSeeders(HEALTH_THRESHOLDS.vulnerable - 1)).toBe("endangered");
    expect(glowTierForSeeders(HEALTH_THRESHOLDS.vulnerable)).toBe("vulnerable");
    expect(glowTierForSeeders(HEALTH_THRESHOLDS.immortal - 1)).toBe("vulnerable");
    expect(glowTierForSeeders(HEALTH_THRESHOLDS.immortal)).toBe("immortal");
    expect(glowTierForSeeders(999)).toBe("immortal");
  });

  it("glowTierForBucket agrees with classifyBucket boundaries via HEALTH_THRESHOLDS", () => {
    expect(glowTierForBucket("immortal")).toBe("immortal");
    expect(glowTierForBucket("webseed")).toBe("webseed");
    expect(HEALTH_THRESHOLDS.vulnerable).toBe(3);
    expect(HEALTH_THRESHOLDS.immortal).toBe(10);
  });

  it("brightness strictly increases across tiers", () => {
    const bases = (["webseed", "endangered", "vulnerable", "immortal"] as const).map(
      (t) => GLOW_TIER_SPECS[t].baseEmissive,
    );
    for (let i = 1; i < bases.length; i++) {
      expect(bases[i]).toBeGreaterThan(bases[i - 1]);
    }
  });

  it("breathGlow stays within [base-amp, base+amp] for sampled times", () => {
    for (const spec of Object.values(GLOW_TIER_SPECS)) {
      for (let t = 0; t <= 12; t += 0.137) {
        const v = breathGlow(spec, t);
        expect(v).toBeGreaterThanOrEqual(spec.baseEmissive - spec.breatheAmp - 1e-12);
        expect(v).toBeLessThanOrEqual(spec.baseEmissive + spec.breatheAmp + 1e-12);
      }
      // Deterministic: same time → same value
      expect(breathGlow(spec, 1.5)).toBe(breathGlow(spec, 1.5));
    }
  });
});

describe("§3.8 ?focus deep-link helpers", () => {
  it("FOCUS_FLY_DURATION_MS is a 3-second arrival window", () => {
    expect(FOCUS_FLY_DURATION_MS).toBe(3000);
  });

  it("normalizes valid v1/v2 infohashes, lowercased and trimmed", () => {
    expect(normalizeFocusHash(HEX40UP)).toBe(HEX40);
    expect(normalizeFocusHash(`  ${HEX40}  `)).toBe(HEX40);
    expect(normalizeFocusHash(HEX64)).toBe(HEX64);
  });

  it("rejects invalid focus values (no-param regression stays default)", () => {
    expect(normalizeFocusHash(null)).toBeNull();
    expect(normalizeFocusHash(undefined)).toBeNull();
    expect(normalizeFocusHash("")).toBeNull();
    expect(normalizeFocusHash("   ")).toBeNull();
    expect(normalizeFocusHash("not-a-hash")).toBeNull();
    expect(normalizeFocusHash("z".repeat(40))).toBeNull(); // non-hex
    expect(normalizeFocusHash("a".repeat(39))).toBeNull(); // 39 hex, below v1 minimum
    expect(normalizeFocusHash("ab".repeat(33))).toBeNull(); // 66 hex, above v2 maximum
    expect(normalizeFocusHash("ab".repeat(21))).toBe(HEX40 + "ab"); // repo convention accepts 40–64 hex
  });

  it("matchFocusIndex is case-insensitive and returns -1 on miss", () => {
    const candidates = [{ infoHashHex: HEX40UP }];
    expect(matchFocusIndex(candidates, HEX40)).toBe(0);
    expect(matchFocusIndex(candidates, null)).toBe(-1);
    expect(matchFocusIndex(candidates, HEX64)).toBe(-1);
    expect(matchFocusIndex([], HEX40)).toBe(-1);
  });
});

describe("focusFlyEase (flight feel: smoothstep ease-in-out)", () => {
  it("anchors endpoints and the midpoint", () => {
    expect(focusFlyEase(0)).toBe(0);
    expect(focusFlyEase(1)).toBe(1);
    expect(focusFlyEase(0.5)).toBeCloseTo(0.5, 12);
  });

  it("is monotone and clamped to [0,1] outside the domain", () => {
    expect(focusFlyEase(-3)).toBe(0);
    expect(focusFlyEase(9)).toBe(1);
    let prev = -1;
    for (let u = 0; u <= 1.0001; u += 0.01) {
      const v = focusFlyEase(u);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = v;
    }
  });
});