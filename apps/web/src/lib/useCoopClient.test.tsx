// @vitest-environment jsdom
/**
 * §3.13 co-op client lifecycle — review fix regression tests.
 *
 * Before the fix, Swarm3D created the CoopClient in a `useState` initializer
 * and CatalogTree lazily in the render body; under React 18 StrictMode the
 * render-phase creation ran twice and the dropped client leaked its relay
 * transport + 2 s presence ticker. These tests pin the new effect-based
 * lifecycle: one transport per mount attempt, every created session closed on
 * cleanup, and exactly one live ticker while mounted.
 */
import { StrictMode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { CoopTransport } from "./multiplayer";
import { acquireCoopSession, useCoopClient } from "./useCoopClient";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

/* ------------------------- fakes ------------------------- */

function makeMemoryStorage(seed?: Record<string, string>): Storage {
  let map = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => void (map = new Map()),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

/** Transport factory that records connect/close activity per created transport. */
function createTransportStats() {
  const stats = { created: 0, connects: 0, closes: 0, subscriptions: 0, subCloses: 0 };
  const makeTransport = (): CoopTransport => {
    stats.created += 1;
    return {
      connect: () => {
        stats.connects += 1;
        return Promise.resolve();
      },
      publish: () => undefined,
      subscribe: () => {
        stats.subscriptions += 1;
        return { close: () => void (stats.subCloses += 1) };
      },
      close: () => void (stats.closes += 1),
    };
  };
  return { stats, makeTransport };
}

/** Manual timer pump so presence-ticker counts are exact. */
function createTimerPump() {
  let live = 0;
  const handles = new Map<ReturnType<typeof setInterval>, () => void>();
  return {
    get live() {
      return live;
    },
    setTimer: (cb: () => void) => {
      live += 1;
      const h = (cb as unknown) as ReturnType<typeof setInterval>;
      handles.set(h, () => {
        live -= 1;
      });
      return h;
    },
    clearTimer: (h: ReturnType<typeof setInterval>) => {
      const drop = handles.get(h);
      if (drop) {
        handles.delete(h);
        drop();
      }
    },
  };
}

/* ------------------------- helpers ------------------------- */

const cleanupFns: Array<() => void> = [];
afterEach(() => {
  while (cleanupFns.length) cleanupFns.pop()!();
  document.body.innerHTML = "";
});

function mountStrictMode(Component: () => React.ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root: Root | null = createRoot(container);
  act(() => {
    root!.render(
      <StrictMode>
        <Component />
      </StrictMode>,
    );
  });
  cleanupFns.push(() => {
    act(() => root!.unmount());
    root = null;
  });
  return container;
}

/** storage with the co-op opt-in already enabled (session auto-starts on create) */
function enabledStorage(): Storage {
  return makeMemoryStorage({ "openweights:coop": JSON.stringify({ v: 1, enabled: true }) });
}

/* ------------------------- tests ------------------------- */

describe("useCoopClient lifecycle (StrictMode safety)", () => {
  it("StrictMode double-mount creates one transport per attempt and closes both — no leaked session", async () => {
    const { stats, makeTransport } = createTransportStats();
    const pump = createTimerPump();
    const options = {
      storage: enabledStorage(),
      makeTransport,
      setTimer: pump.setTimer,
      clearTimer: pump.clearTimer,
    };

    function Probe() {
      useCoopClient(options);
      return null;
    }

    mountStrictMode(Probe);
 // flush the async connect continuation so the surviving session's
 // 2 s ticker actually starts before asserting
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

 // StrictMode ran the effect twice (mount → cleanup → remount):
 // two transports created, the FIRST one already closed by cleanup.
 // (The old render-phase init also created two — but never closed the
 // dropped one, leaking its connection + ticker.)
    expect(stats.created).toBe(2);
    expect(stats.closes).toBe(1);
 // Exactly one live presence ticker while mounted.
    expect(pump.live).toBe(1);

 // Unmount closes the surviving session: nothing left running.
    cleanupFns.pop()!();
    expect(stats.closes).toBe(2);
    expect(pump.live).toBe(0);
  });

  it("acquireCoopSession dispose is idempotent and stops the session", () => {
    const { stats, makeTransport } = createTransportStats();
    const pump = createTimerPump();
    const mount = acquireCoopSession({
      storage: enabledStorage(),
      makeTransport,
      setTimer: pump.setTimer,
      clearTimer: pump.clearTimer,
    });
    mount.dispose();
    mount.dispose(); // idempotent — no double-close
    expect(stats.closes).toBe(1);
  });

  it("first render is null (no render-phase client); the client appears only after the mount effect", () => {
    const { makeTransport } = createTransportStats();
    const seen: Array<"null" | "client"> = [];
    function HookProbe() {
      const client = useCoopClient({ storage: enabledStorage(), makeTransport });
      seen.push(client === null ? "null" : "client");
      return null;
    }
    mountStrictMode(HookProbe);
    cleanupFns.pop()!();
    expect(seen[0]).toBe("null");
    expect(seen).toContain("client");
  });
});