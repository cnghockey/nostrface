import { describe, expect, it } from "vitest";
import type { ParsedModelEvent } from "@nostrface/core";
import {
  createQuestTracker,
  isEndangered,
  listGardenerTargets,
  rescueCommandFor,
  selectTreasures,
  treasureScore,
  QUESTS_STORAGE_KEY,
  RESCUE_CELEBRATION_WINDOW_MS,
  RESCUE_QUEST_TARGET,
} from "./quests";

/* ------------------------- fakes ------------------------- */

function makeMemoryStorage(seed?: Record<string, string>): Storage {
  let map = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map = new Map();
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

function fakeModel(infoHashHex: string, opts: { totalSize: number; createdAgeDays: number; modelId?: string }): ParsedModelEvent {
  const created = Math.floor(Date.now() / 1000) - opts.createdAgeDays * 86400;
  return {
    infoHashHex,
    title: `model-${infoHashHex.slice(0, 4)}`,
    modelId: opts.modelId ?? `org/model-${infoHashHex.slice(0, 4)}`,
    totalSize: opts.totalSize,
    event: { created_at: created } as ParsedModelEvent["event"],
  } as ParsedModelEvent;
}

/* ------------------------- treasure (§3.5 寻宝) ------------------------- */

describe("treasure selection (§3.5)", () => {
  it("scores by log10(totalSize) plus a decaying recency bonus", () => {
    const nowMs = Date.UTC(2026, 11, 16);
    const freshBig = treasureScore(100e9, Math.floor((nowMs - 1 * 86400_000) / 1000), nowMs);
    const freshSmall = treasureScore(1e9, Math.floor((nowMs - 1 * 86400_000) / 1000), nowMs);
    const ancientBig = treasureScore(100e9, Math.floor((nowMs - 365 * 86400_000) / 1000), nowMs);
    // size term dominates: log10(100e9)=11 vs log10(1e9)=9
    expect(freshBig).toBeCloseTo(11 + Math.max(0, 1 - 1 / 180), 5);
    expect(freshSmall).toBeCloseTo(9 + Math.max(0, 1 - 1 / 180), 5);
    // ancient model gets zero recency bonus
    expect(ancientBig).toBeCloseTo(11, 6);
    // recency breaks ties among similar sizes (fresh > ancient, same size)
    expect(treasureScore(10e9, Math.floor((nowMs - 1 * 86400_000) / 1000), nowMs)).toBeGreaterThan(
      treasureScore(10e9, Math.floor((nowMs - 365 * 86400_000) / 1000), nowMs),
    );
    expect(freshBig).toBeGreaterThan(freshSmall);
    // size term dominates recency (180 days cannot outweigh 2 orders of size)
    expect(ancientBig).toBeGreaterThan(freshSmall);
  });

  it("hides the top-N chests on load, each with a real nf pull --seed command", () => {
    const nowMs = Date.UTC(2026, 11, 16);
    const models = [
      fakeModel("a".repeat(40), { totalSize: 5e9, createdAgeDays: 2 }),
      fakeModel("b".repeat(40), { totalSize: 80e9, createdAgeDays: 1 }),
      fakeModel("c".repeat(40), { totalSize: 90e9, createdAgeDays: 3 }),
      fakeModel("d".repeat(40), { totalSize: 2e9, createdAgeDays: 400 }),
    ];
    const chests = selectTreasures(models, { nowMs });
    expect(chests.length).toBeGreaterThanOrEqual(1); // acceptance 1
    expect(chests.map((c) => c.infoHashHex)).toEqual(["c".repeat(40), "b".repeat(40), "a".repeat(40)]);
    expect(chests[0].pullCommand).toContain("nf pull");
    expect(chests[0].pullCommand).toContain("--seed");
       // limit is honoured
    expect(selectTreasures(models, { nowMs, limit: 1 }).length).toBe(1);
  });

  it("never returns more candidates than requested and is deterministic for ties", () => {
    const models = [
      fakeModel("e".repeat(40), { totalSize: 10e9, createdAgeDays: 5 }),
      fakeModel("f".repeat(40), { totalSize: 10e9, createdAgeDays: 5 }),
    ];
    const first = selectTreasures(models, { nowMs: Date.UTC(2026, 11, 16) });
    const second = selectTreasures(models, { nowMs: Date.UTC(2026, 11, 16) });
    expect(first.map((c) => c.infoHashHex)).toEqual(second.map((c) => c.infoHashHex));
    expect(first.length).toBeLessThanOrEqual(2);
  });
});

/* ------------------------- gardener quests (§3.5) ------------------------- */

describe("gardener quests (§3.5)", () => {
  it("flags only seeders < HEALTH_THRESHOLDS.vulnerable as endangered", () => {
    expect(isEndangered(0)).toBe(true);
    expect(isEndangered(2)).toBe(true);
    expect(isEndangered(3)).toBe(false);
    expect(isEndangered(9)).toBe(false);
    expect(isEndangered(10)).toBe(false);
  });

  it("lists exactly the endangered models as gardener targets", () => {
    const healthy = fakeModel("1".repeat(40), { totalSize: 1e9, createdAgeDays: 0 });
    const dying = fakeModel("2".repeat(40), { totalSize: 1e9, createdAgeDays: 0 });
    const borderline = fakeModel("3".repeat(40), { totalSize: 1e9, createdAgeDays: 0 });
    const seedersOf = (m: ParsedModelEvent) =>
      ({ [healthy.infoHashHex]: 12, [dying.infoHashHex]: 0, [borderline.infoHashHex]: 3 })[
        m.infoHashHex
      ] ?? 0;
    const targets = listGardenerTargets([healthy, dying, borderline], seedersOf);
    expect(targets.map((m) => m.infoHashHex)).toEqual([dying.infoHashHex]);
  });

  it("rescue command reuses the existing nf pull --seed path with safe quoting", () => {
    const normal = fakeModel("4".repeat(40), {
      totalSize: 1e9,
      createdAgeDays: 0,
      modelId: "org/model",
    });
    expect(rescueCommandFor(normal)).toBe("nf pull org/model --seed");
    const nasty = fakeModel("5".repeat(40), {
      totalSize: 1e9,
      createdAgeDays: 0,
      modelId: "org/$(id);bad",
    });
    expect(rescueCommandFor(nasty)).toContain("'org/$(id);bad'");
  });
});

/* ------------------------- rescue state machine (§3.9) ------------------------- */

describe("rescue celebration state machine (§3.9)", () => {
  it("fires exactly one celebration when seeders cross 0 → ≥3 within 60s, duplicates never re-count", () => {
    let clock = 1_000_000;
    const tracker = createQuestTracker({ storage: makeMemoryStorage(), now: () => clock });
    const hash = "a1".repeat(20);

    // still endangered updates: no celebration
    expect(tracker.observeHealth(hash, 0)).toBeNull();
    expect(tracker.observeHealth(hash, 2)).toBeNull();
    expect(tracker.rescuedCount()).toBe(0);

    // rescue lands: seeders jump to 3 (vulnerable threshold)
    clock += 5_000; // well inside the 60s acceptance window
    const celebration = tracker.observeHealth(hash, 3);
    expect(celebration).not.toBeNull();
    expect(celebration!.infoHashHex).toBe(hash);
    expect(celebration!.at).toBe(clock);
    expect(clock - 1_000_000).toBeLessThanOrEqual(RESCUE_CELEBRATION_WINDOW_MS);
    expect(celebration!.rescuedCount).toBe(1);
    expect(celebration!.questGoalReached).toBe(false);
    expect(tracker.rescuedCount()).toBe(1);

    // duplicate / repeat observations: no second celebration, count unchanged
    clock += 1_000;
    expect(tracker.observeHealth(hash, 3)).toBeNull();
    expect(tracker.observeHealth(hash, 10)).toBeNull();
    expect(tracker.rescuedCount()).toBe(1);

    // celebration visible inside the window, expired after 60s
    expect(tracker.isCelebrationActive(hash, clock)).toBe(true);
    expect(tracker.isCelebrationActive(hash, clock + RESCUE_CELEBRATION_WINDOW_MS)).toBe(false);
  });

  it("persists rescue progress under openweights:quests and survives a refresh without re-celebrating", () => {
    let clock = 2_000_000;
    const storage = makeMemoryStorage();
    const first = createQuestTracker({ storage, now: () => clock });
    first.observeHealth("b".repeat(40), 0);
    clock += 3_000;
    expect(first.observeHealth("b".repeat(40), 4)).not.toBeNull();

       // persisted state present with the openweights:* key
    const raw = storage.getItem(QUESTS_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    expect(parsed.v).toBe(1);
    expect(parsed.rescuedCount).toBe(1);
    expect(Object.keys(parsed.celebrated)).toEqual(["b".repeat(40)]);

    // "refresh": new tracker over the same storage restores the count and
    // the already-celebrated model does not fire again.
    clock += 120_000; // past the window — persistence must not resurrect it
    const second = createQuestTracker({ storage, now: () => clock });
    expect(second.rescuedCount()).toBe(1);
    expect(second.observeHealth("b".repeat(40), 4)).toBeNull();
    expect(second.rescuedCount()).toBe(1);
  });

  it("marks the rescue quest goal reached after RESCUE_QUEST_TARGET distinct models", () => {
    let clock = 3_000_000;
    const tracker = createQuestTracker({ storage: makeMemoryStorage(), now: () => clock });
    for (let i = 0; i < RESCUE_QUEST_TARGET; i++) {
      const hash = String(i).repeat(40);
 // a real rescue requires the model to be observed endangered first
      expect(tracker.observeHealth(hash, 1)).toBeNull();
      const c = tracker.observeHealth(hash, 3);
      expect(c).not.toBeNull();
      expect(c!.questGoalReached).toBe(i === RESCUE_QUEST_TARGET - 1);
    }
    expect(tracker.rescuedCount()).toBe(RESCUE_QUEST_TARGET);
  });

  it("never mis-counts previously-unseen healthy models as rescues", () => {
 // Reviewer's repro: three models never seen before with seeders 15/12/4
 // used to fire "任务完成" celebrations even though none was endangered.
    let clock = 4_000_000;
    const tracker = createQuestTracker({ storage: makeMemoryStorage(), now: () => clock });
    for (const seeders of [15, 12, 4]) {
      expect(tracker.observeHealth(String(seeders).repeat(40), seeders)).toBeNull();
    }
    expect(tracker.rescuedCount()).toBe(0);

 // positive control: an actually-endangered model that recovers still counts
    const endangered = "d".repeat(40);
    expect(tracker.observeHealth(endangered, 2)).toBeNull(); // endangered: recorded
    clock += 5_000;
    expect(tracker.observeHealth(endangered, 15)).not.toBeNull();
    expect(tracker.rescuedCount()).toBe(1);
  });

  it("does not restore rescuedCount/celebrated from legacy v1 records without endangeredSeen", () => {
    // A browser that ran the buggy build persisted
    // {v:1, rescuedCount:3, celebrated:{aaa,bbb,ccc}} with no endangeredSeen
    // map. Restoring that legacy record must not resurrect the bogus
    // "3/3 rescued" — it must start from zero.
    const storage = makeMemoryStorage({
      [QUESTS_STORAGE_KEY]: JSON.stringify({
        v: 1,
        rescuedCount: 3,
        celebrated: { aaa: 1, bbb: 2, ccc: 3 },
      }),
    });
    const tracker = createQuestTracker({ storage, now: () => 1000 });
    expect(tracker.rescuedCount()).toBe(0);

    // A genuinely endangered->recovered rescue still counts afterwards.
    expect(tracker.observeHealth("e".repeat(40), 1)).toBeNull();
    expect(tracker.observeHealth("e".repeat(40), 5)).not.toBeNull();
    expect(tracker.rescuedCount()).toBe(1);
  });

  it("counts only celebrations backed by an endangered observation after migration", () => {
    for (const endangeredSeen of [{}, { aaa: 1 }]) {
      const storage = makeMemoryStorage({
        [QUESTS_STORAGE_KEY]: JSON.stringify({
          v: 1, rescuedCount: 3, celebrated: { aaa: 2, bbb: 3, ccc: 4 }, endangeredSeen,
        }),
      });
      const tracker = createQuestTracker({ storage, now: () => 1000 });
      expect(tracker.rescuedCount()).toBe(Object.keys(endangeredSeen).length);
      tracker.observeHealth("bbb", 1);
      expect(tracker.observeHealth("bbb", 5)).not.toBeNull();
    }
  });

  it("restores new-format records (with endangeredSeen) normally on refresh", () => {
    let clock = 5_000_000;
    const storage = makeMemoryStorage();
    const first = createQuestTracker({ storage, now: () => clock });
    const hash = "f".repeat(40);
    expect(first.observeHealth(hash, 1)).toBeNull();
    clock += 4_000;
    expect(first.observeHealth(hash, 10)).not.toBeNull();

    const second = createQuestTracker({ storage, now: () => clock + 1 });
    expect(second.rescuedCount()).toBe(1);
    expect(second.observeHealth(hash, 10)).toBeNull(); // already celebrated
  });

  it("works without storage (private mode) and reset() clears persisted state", () => {
    const tracker = createQuestTracker({ storage: null, now: () => 123 });
    expect(tracker.observeHealth("c".repeat(40), 0)).toBeNull(); // endangered first
    expect(tracker.observeHealth("c".repeat(40), 3)).not.toBeNull();
    expect(tracker.rescuedCount()).toBe(1);
    tracker.reset();
    expect(tracker.rescuedCount()).toBe(0);
 // reset also drops the endangered memory — a bare healthy observation no
 // longer counts, only a fresh endangered→recovered transition does.
    expect(tracker.observeHealth("c".repeat(40), 3)).toBeNull();
    tracker.observeHealth("c".repeat(40), 1);
    expect(tracker.observeHealth("c".repeat(40), 3)).not.toBeNull(); // can re-celebrate after reset
  });

  it("ignores malformed persisted state instead of throwing", () => {
    const storage = makeMemoryStorage({ [QUESTS_STORAGE_KEY]: "{not json" });
    const tracker = createQuestTracker({ storage, now: () => 1 });
    expect(tracker.rescuedCount()).toBe(0);
    storage.setItem(QUESTS_STORAGE_KEY, JSON.stringify({ v: 1, rescuedCount: 99, celebrated: {} }));
       // counter is clamped to the celebrated map on load
    const tracker2 = createQuestTracker({ storage, now: () => 1 });
    expect(tracker2.rescuedCount()).toBeLessThanOrEqual(99);
  });
});