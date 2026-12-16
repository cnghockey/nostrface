/**
 * Main-thread friendly processing helpers (relay-flood freeze fix).
 *
 * When a production relay (wss://relay.nostrface.co) streams a large burst of
 * kind-2003/2005 events, the previous synchronous pipelines (feed parsing with
 * Schnorr verification, health index rebuild, scene rebuild) ran as one long
 * task per arrival, starving input events and freezing mouse/keyboard. These
 * helpers process large arrays in time slices, yielding to the browser between
 * slices so pointer/keyboard events and rendering stay responsive.
 *
 * All functions are pure/injectable and offline-testable (no DOM required —
 * the default yield uses MessageChannel which also exists in Node).
 */

/** Yield to the browser main event loop (macrotask) via MessageChannel. */
export function yieldToMain(): Promise<void> {
  return new Promise<void>((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      ch.port2.close();
      resolve();
    };
    ch.port2.postMessage(null);
  });
}

export interface SliceOptions {
  /** Target wall-clock budget per slice in ms (default 8 — keeps every task well under the 50ms long-task threshold). */
  sliceBudgetMs?: number;
  /** Maximum items processed per slice even if the budget is not exceeded (default 256). */
  sliceSize?: number;
  /** Yield mechanism between slices (injectable for tests). */
  yieldFn?: () => Promise<void>;
  /** Wall clock in ms (injectable for tests). */
  nowFn?: () => number;
}

function defaultNow(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

/**
 * Run `process` over every item in input order, in time slices.
 * Returns the collected results. The loop yields to the main thread between
 * slices so input events can be dispatched while large arrays are processed.
 */
export async function runTimeSliced<T, R>(
  items: readonly T[],
  process: (item: T) => R,
  options: SliceOptions = {},
): Promise<R[]> {
  const sliceBudgetMs = options.sliceBudgetMs ?? 8;
  const sliceSize = options.sliceSize ?? 256;
  const yieldFn = options.yieldFn ?? yieldToMain;
  const nowFn = options.nowFn ?? defaultNow;
  const out: R[] = [];
  let i = 0;
  while (i < items.length) {
    const sliceEnd = Math.min(items.length, i + sliceSize);
    const sliceStart = nowFn();
    while (i < sliceEnd) {
      out.push(process(items[i]));
      i += 1;
      if (nowFn() - sliceStart >= sliceBudgetMs && i < items.length) break;
    }
    if (i < items.length) await yieldFn();
  }
  return out;
}

/**
 * Same as {@link runTimeSliced}, but `process` may return `null` to drop an
 * item, and every finished slice is pushed to `onBatch` (after a yield when
 * more items remain). This lets React commit partial progress between slices
 * instead of one giant render at the end.
 */
export async function runTimeSlicedSlices<T, R>(
  items: readonly T[],
  process: (item: T) => R | null,
  onBatch: (results: R[], sliceIndex: number) => void,
  options: SliceOptions = {},
): Promise<R[]> {
  const sliceBudgetMs = options.sliceBudgetMs ?? 8;
  const sliceSize = options.sliceSize ?? 256;
  const yieldFn = options.yieldFn ?? yieldToMain;
  const nowFn = options.nowFn ?? defaultNow;
  const all: R[] = [];
  let i = 0;
  let sliceIndex = 0;
  while (i < items.length) {
    const sliceEnd = Math.min(items.length, i + sliceSize);
    const sliceStart = nowFn();
    const batch: R[] = [];
    while (i < sliceEnd) {
      const r = process(items[i]);
      i += 1;
      if (r !== null && r !== undefined) batch.push(r);
      if (nowFn() - sliceStart >= sliceBudgetMs && i < items.length) break;
    }
    if (batch.length > 0) onBatch(batch, sliceIndex);
    sliceIndex += 1;
    all.push(...batch);
    if (i < items.length) await yieldFn();
  }
  return all;
}

export interface DebouncedApplier<T> {
  /** Schedule `value` to be applied after `delayMs` of quiet; bursts coalesce into ONE apply. */
  schedule(value: T): void;
  /** Apply the pending value immediately (no wait). */
  flush(): void;
  /** Drop any pending value and cancel the timer. */
  cancel(): void;
}

/**
 * Coalesce a burst of updates into a single application of the latest value.
 * Used to debounce scene-rebuilding feed commits so a flood of relay events
 * cannot trigger repeated WebGL scene teardown/rebuild (the main-thread
 * freeze behind the "fountain" packet burst).
 */
export function createDebouncedApplier<T>(apply: (value: T) => void, delayMs = 350): DebouncedApplier<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: T | null = null;
  let hasPending = false;
  const run = () => {
    timer = null;
    if (!hasPending) return;
    const value = pending as T;
    pending = null;
    hasPending = false;
    apply(value);
  };
  return {
    schedule(value: T) {
      pending = value;
      hasPending = true;
      if (timer === null) timer = setTimeout(run, delayMs);
    },
    flush() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      run();
    },
    cancel() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      pending = null;
      hasPending = false;
    },
  };
}