import { describe, expect, it } from "vitest";
import type { ParsedModelEvent } from "@nostrface/core";
import { createQuestHudController, createQuestHudFor, GARDENER_STORAGE_KEY } from "./questHud";
import { QUESTS_STORAGE_KEY, RESCUE_QUEST_TARGET } from "./quests";

/* ------------------------- fakes ------------------------- */

function makeMemoryStorage(seed?: Record<string, string>): Storage {
  let map = new Map<string, string>(Object.entries(seed ?? {}));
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

function fakeModel(infoHashHex: string, modelId = `org/model-${infoHashHex.slice(0, 4)}`): ParsedModelEvent {
  return {
    infoHashHex,
    title: `model-${infoHashHex.slice(0, 4)}`,
    modelId,
    totalSize: 10e9,
    event: { created_at: 1_765_000_000 } as ParsedModelEvent["event"],
  } as ParsedModelEvent;
}

function controllableClock(startMs = 1_000_000) {
  let t = startMs;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

/* ------------------------------------------------------------------ */

describe("TreasureHud controller (§3.5 acceptance 1)", () => {
  it("exposes ≥1 chest on load; revealing yields the real nf pull --seed command", () => {
    const models = [
      fakeModel("a".repeat(40)),
      fakeModel("b".repeat(40), "org/bigger-model"),
      fakeModel("c".repeat(40)),
    ];
    const controller = createQuestHudFor(models, {
      storage: makeMemoryStorage(),
      now: controllableClock().now,
      nowMs: Date.UTC(2026, 11, 16),
    });
    expect(controller.treasures().length).toBeGreaterThanOrEqual(1);

       // Reveal the top chest → real model + pull command (downloadCommandFor path)
    const revealed = controller.revealTreasure(0);
    expect(revealed).not.toBeNull();
    expect(revealed!.pullCommand).toMatch(/^nf pull /);
    expect(revealed!.pullCommand).toContain("--seed");
    expect(controller.revealedHashes()).toContain(revealed!.infoHashHex);
    expect(controller.toast()).toContain("Chest opened");

       // invalid index → null, no toast change
    expect(controller.revealTreasure(99)).toBeNull();
  });

  it("revealed state survives refresh (openweights:gardener persistence)", () => {
    const storage = makeMemoryStorage();
    const models = [fakeModel("d".repeat(40))];
    const first = createQuestHudFor(models, { storage, nowMs: Date.UTC(2026, 11, 16) });
    const revealed = first.revealTreasure(0)!;
       // Simulate a refresh: new controller over the same storage
    const second = createQuestHudFor(models, { storage, nowMs: Date.UTC(2026, 11, 16) });
    expect(second.revealedHashes()).toContain(revealed.infoHashHex);
    expect(storage.getItem(GARDENER_STORAGE_KEY)).toContain(revealed.infoHashHex);
  });
});

describe("GardenerHud controller (§3.5 acceptance 2)", () => {
  const models = {
    endangered0: fakeModel("1".repeat(40)),
    endangered2: fakeModel("2".repeat(40)),
    vulnerable3: fakeModel("3".repeat(40)),
    immortal10: fakeModel("4".repeat(40)),
  };
  const seeders = {
    [models.endangered0.infoHashHex]: 0,
    [models.endangered2.infoHashHex]: 2,
    [models.vulnerable3.infoHashHex]: 3,
    [models.immortal10.infoHashHex]: 10,
  };
  const all = Object.values(models);

  it("gardener target list contains ONLY endangered models", () => {
    const controller = createQuestHudController({ storage: makeMemoryStorage() });
    const targets = controller.gardenerTargets(all, (m) => seeders[m.infoHashHex] ?? 0);
    expect(targets.map((m) => m.infoHashHex).sort()).toEqual(
      [models.endangered0.infoHashHex, models.endangered2.infoHashHex].sort(),
    );
       // every target really is endangered (seeders < 3)
    for (const t of targets) expect(seeders[t.infoHashHex]).toBeLessThan(3);
  });

  it("watering copies the real rescue command, toasts, and persists completion across refresh", async () => {
    const storage = makeMemoryStorage();
    const clock = controllableClock();
    const clipboard: string[] = [];
    const controller = createQuestHudController({
      storage,
      now: clock.now,
      writeClipboard: (text) => void clipboard.push(text),
    });
    const target = models.endangered0;
    const ok = await controller.water(target);
    expect(ok).toBe(true);
    expect(clipboard).toEqual([`nf pull ${target.modelId} --seed`]);
    expect(controller.toast()).toContain("Rescue command copied");
    expect(controller.isWatered(target.infoHashHex)).toBe(true);

       // refresh → completion state survives (§3.5 acceptance 2)
    const afterRefresh = createQuestHudController({ storage, now: clock.now });
    expect(afterRefresh.isWatered(target.infoHashHex)).toBe(true);
  });

  it("clipboard failure degrades to a manual-copy toast, not a silent no-op", async () => {
    const controller = createQuestHudController({
      storage: makeMemoryStorage(),
      writeClipboard: () => {
        throw new Error("clipboard denied");
      },
    });
    const ok = await controller.copyRescueCommand(models.endangered2);
    expect(ok).toBe(false);
    expect(controller.toast()).toContain("Copy failed");
  });
});

describe("RescueHud controller (§3.9 acceptance 3/4)", () => {
  const HASH = "e".repeat(40);

  it("celebrates exactly once when seeders recover to ≥3, then never re-counts", () => {
    const storage = makeMemoryStorage();
    const clock = controllableClock();
    const celebrations: string[] = [];
    const controller = createQuestHudController({
      storage,
      now: clock.now,
      onCelebration: (c) => celebrations.push(c.infoHashHex),
    });

    expect(controller.observeHealth(HASH, 0)).toBeNull(); // still endangered
    clock.advance(10_000);
    const celebration = controller.observeHealth(HASH, 3); // crossed to vulnerable
    expect(celebration).not.toBeNull();
    expect(celebration!.rescuedCount).toBe(1);
    expect(celebrations).toEqual([HASH]);
    expect(controller.toast()).toContain("Rescue success");

       // duplicate health events must not re-count (§3.9)
    expect(controller.observeHealth(HASH, 5)).toBeNull();
    expect(controller.observeHealth(HASH, 3)).toBeNull();
    expect(celebrations).toHaveLength(1);
    expect(controller.rescuedCount()).toBe(1);
  });

  it("rescue count persists across refresh (openweights:quests)", () => {
    const storage = makeMemoryStorage();
    const first = createQuestHudController({ storage, now: controllableClock(5_000).now });
    first.observeHealth(HASH, 1); // observed endangered → recovery below counts
    first.observeHealth(HASH, 3);
    expect(first.rescuedCount()).toBe(1);

    const afterRefresh = createQuestHudController({ storage, now: controllableClock(99_000).now });
    expect(afterRefresh.rescuedCount()).toBe(1);
    expect(storage.getItem(QUESTS_STORAGE_KEY)).toContain(HASH);
 // and does not re-celebrate after refresh
    expect(afterRefresh.observeHealth(HASH, 4)).toBeNull();
  });

  it("quest chain goal reaches RESCUE_QUEST_TARGET across distinct models", () => {
    const controller = createQuestHudController({ storage: makeMemoryStorage() });
    for (const h of ["a", "b", "c"]) {
      controller.observeHealth(h.repeat(40), 1); // observed endangered first
    }
    controller.observeHealth("a".repeat(40), 3);
    controller.observeHealth("b".repeat(40), 3);
    const third = controller.observeHealth("c".repeat(40), 3);
    expect(third).not.toBeNull();
    expect(third!.rescuedCount).toBe(RESCUE_QUEST_TARGET);
    expect(third!.questGoalReached).toBe(true);
  });

  it("reset clears both quest and gardener state", async () => {
    const storage = makeMemoryStorage();
    const clipboard: string[] = [];
    const controller = createQuestHudController({
      storage,
      writeClipboard: (t) => void clipboard.push(t),
    });
    controller.observeHealth("d".repeat(40), 1); // observed endangered first
    controller.observeHealth("d".repeat(40), 3);
    await controller.water(fakeModel("f".repeat(40)));
    controller.reset();
    expect(controller.rescuedCount()).toBe(0);
    expect(controller.isWatered("f".repeat(40))).toBe(false);
    expect(JSON.parse(storage.getItem(QUESTS_STORAGE_KEY)!).rescuedCount).toBe(0);
    expect(storage.getItem(GARDENER_STORAGE_KEY)).not.toContain("f".repeat(40));
  });
});