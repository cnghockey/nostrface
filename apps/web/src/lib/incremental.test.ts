/**
 * Regression tests for the relay-flood main-thread freeze fix.
 *
 * A production relay (wss://relay.nostrface.co) can stream thousands of
 * kind-2003/2005 events at once. The feed pipeline must process them in
 * time slices (yielding between slices) instead of one long synchronous
 * task, and the 3D scene must coalesce bursty data changes into a single
 * rebuild — otherwise Chrome stops dispatching mouse/keyboard events.
 */
import { describe, expect, it, vi, afterEach } from "vitest";
import {
  createDebouncedApplier,
  runTimeSliced,
  runTimeSlicedSlices,
  yieldToMain,
} from "./incremental";

describe("runTimeSliced", () => {
  it("processes every item in input order", async () => {
    const items = Array.from({ length: 1000 }, (_, i) => i);
    const out = await runTimeSliced(items, (n) => n * 2);
    expect(out).toHaveLength(1000);
    expect(out[0]).toBe(0);
    expect(out[999]).toBe(1998);
  });

  it("yields to the main thread between slices (burst is not one long task)", async () => {
    let clock = 0;
    let yields = 0;
    const items = Array.from({ length: 40 }, (_, i) => i);
    const out = await runTimeSliced(items, (n) => n, {
      sliceBudgetMs: 8,
      sliceSize: 10_000,
      // each item "costs" 5 ms of wall clock
      nowFn: () => {
        clock += 5;
        return clock;
      },
      yieldFn: async () => {
        yields += 1;
      },
    });
    expect(out).toEqual(items);
    // 40 items × 5ms = 200ms of work split into ≥8ms slices → several yields,
    // proving the loop does not run as a single uninterrupted task.
    expect(yields).toBeGreaterThanOrEqual(3);
  });

  it("also slices by max slice size even when the budget is never exceeded", async () => {
    let yields = 0;
    const items = Array.from({ length: 600 }, (_, i) => i);
    const out = await runTimeSliced(items, (n) => n + 1, {
      sliceBudgetMs: 10_000,
      sliceSize: 128,
      yieldFn: async () => {
        yields += 1;
      },
    });
    expect(out).toHaveLength(600);
    expect(out[599]).toBe(600);
    expect(yields).toBeGreaterThanOrEqual(4); // ceil(600/128) - 1 = 4
  });

  it("handles an empty input without yielding", async () => {
    const yieldFn = vi.fn(async () => {});
    const out = await runTimeSliced([], (n: number) => n, { yieldFn });
    expect(out).toEqual([]);
    expect(yieldFn).not.toHaveBeenCalled();
  });
});

describe("runTimeSlicedSlices", () => {
  it("drops null results, batches in order and reports every slice", async () => {
    let clock = 0;
    const batches: number[][] = [];
    const items = Array.from({ length: 20 }, (_, i) => i);
    const all = await runTimeSlicedSlices(
      items,
      (n) => (n % 2 === 0 ? n : null), // drop odd numbers
      (batch) => batches.push([...batch]),
      {
        sliceSize: 4,
        sliceBudgetMs: 10_000,
        nowFn: () => {
          clock += 1;
          return clock;
        },
        yieldFn: async () => {},
      },
    );
    expect(all).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18]);
    expect(batches.flat()).toEqual(all);
    expect(batches.length).toBe(5); // 20 items / sliceSize 4
    expect(batches[0]).toEqual([0, 2]);
  });

  it("commits partial progress between slices (incremental React commits)", async () => {
    const seen: number[] = [];
    const items = Array.from({ length: 500 }, (_, i) => i);
    const all = await runTimeSlicedSlices(
      items,
      (n) => n,
      (batch) => {
        seen.push(batch.length);
      },
      { sliceSize: 100 },
    );
    expect(all).toHaveLength(500);
    expect(seen).toEqual([100, 100, 100, 100, 100]);
  });
});

describe("createDebouncedApplier", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("coalesces a burst of updates into ONE apply of the latest value", () => {
    vi.useFakeTimers();
    const applied: number[] = [];
    const applier = createDebouncedApplier((v: number) => applied.push(v), 350);
    // simulate a relay burst: 50 feed commits within a few ms
    for (let i = 1; i <= 50; i++) applier.schedule(i);
    expect(applied).toEqual([]); // nothing applied synchronously
    vi.advanceTimersByTime(350);
    expect(applied).toEqual([50]); // exactly one rebuild with the latest value
    vi.advanceTimersByTime(1000);
    expect(applied).toEqual([50]); // no extra applies afterwards
  });

  it("flush applies the pending value immediately", () => {
    vi.useFakeTimers();
    const applied: string[] = [];
    const applier = createDebouncedApplier((v: string) => applied.push(v), 500);
    applier.schedule("a");
    applier.schedule("b");
    applier.flush();
    expect(applied).toEqual(["b"]);
    vi.advanceTimersByTime(500);
    expect(applied).toEqual(["b"]); // timer did not fire again
  });

  it("cancel drops pending work", () => {
    vi.useFakeTimers();
    const applied: number[] = [];
    const applier = createDebouncedApplier((v: number) => applied.push(v), 100);
    applier.schedule(1);
    applier.cancel();
    vi.advanceTimersByTime(500);
    expect(applied).toEqual([]);
  });
});

describe("relay-flood simulation (2500-event burst)", () => {
  it("processes a production-relay-sized burst in slices without one long task", async () => {
    // Simulate the production relay burst: 2500 signed kind-2003 events.
    const events = Array.from({ length: 2500 }, (_, i) => ({
      id: `evt-${i}`,
      created_at: 1_700_000_000 + i,
    }));
    let yields = 0;
    const processed: string[] = [];
    const all = await runTimeSlicedSlices(
      events,
      (ev) => {
        processed.push(ev.id);
        return ev.id;
      },
      () => {},
      {
        sliceSize: 256,
        sliceBudgetMs: 8,
        // pretend every event costs ~0.2ms of Schnorr verification
        nowFn: (() => {
          let clock = 0;
          return () => {
            clock += 0.2;
            return clock;
          };
        })(),
        yieldFn: async () => {
          yields += 1;
        },
      },
    );
    expect(all).toHaveLength(2500);
    expect(processed).toHaveLength(2500);
    expect(processed[0]).toBe("evt-0");
    expect(processed[2499]).toBe("evt-2499");
    // The burst is spread across many main-thread slices instead of one task.
    expect(yields).toBeGreaterThanOrEqual(9); // ceil(2500/256) - 1 = 9
  });
});

describe("yieldToMain", () => {
  it("resolves via a macrotask (MessageChannel available in browser and Node)", async () => {
    await expect(yieldToMain()).resolves.toBeUndefined();
  });
});