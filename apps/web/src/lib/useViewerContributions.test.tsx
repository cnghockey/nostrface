// @vitest-environment jsdom
/**
 * §3.10 identity-switch regression — review fix .
 *
 * Bug: when the connected viewer switched identity, `useViewerContributions`
 * kept showing the PREVIOUS viewer's contribution sets while the new relay
 * query was pending — and if the new query failed, the stale data stayed on
 * screen (the effect only overwrote state on success). Fix: the effect now
 * clears the contribution index the moment the pubkey changes, so nothing
 * from the old viewer is ever re-displayed during pending or failed states.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { finalizeEvent, generateSecretKey, getPublicKey, type Event, type EventTemplate } from "nostr-tools";
import { useViewerContributions, type ViewerContributions, type ViewerStatus } from "./useViewer";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

/* ------------------------- fakes ------------------------- */

interface PoolControl {
  queryImpl: ((filter: { authors?: string[] }) => Promise<Event[]>) | null;
  queriedAuthors: string[][];
}
const poolControl: PoolControl = { queryImpl: null, queriedAuthors: [] };

vi.mock("@nostrface/core", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@nostrface/core")>();
  return {
    ...orig,
    RelayPool: class FakeRelayPool {
      connectedRelays = ["wss://fake-relay"];
      constructor(_relays: string[], _opts?: unknown) {}
      async connect(): Promise<void> {}
      close(): void {}
      async query(filter: { authors?: string[] }): Promise<Event[]> {
        if (filter.authors) poolControl.queriedAuthors.push(filter.authors);
        if (!poolControl.queryImpl) throw new Error("no queryImpl");
        return poolControl.queryImpl(filter);
      }
    },
  };
});

let currentViewerPubkey: string | null = null;
vi.mock("./socialGraph", () => ({
  useSocialGraph: () => ({ stats: { viewerPubkey: currentViewerPubkey } }),
}));

const hashA = "a".repeat(40);

const keyA = generateSecretKey();
const viewerA = getPublicKey(keyA);
const keyB = generateSecretKey();
const viewerB = getPublicKey(keyB);

function seedingStatus(sk: Uint8Array, hash: string, createdAt = 1_750_000_000): Event {
  return finalizeEvent(
    {
      kind: 2005,
      created_at: createdAt,
      tags: [["x", hash], ["t", "org/model"]],
      content: "",
    } as EventTemplate,
    sk,
  );
}

/* ------------------------- harness ------------------------- */

let latest: { contributions: ViewerContributions; status: ViewerStatus } | null = null;

function Harness({ tick }: { tick: number }) {
  void tick;
  latest = useViewerContributions();
  return null;
}

const roots: Array<() => void> = [];
afterEach(() => {
  while (roots.length) roots.pop()!();
  latest = null;
  currentViewerPubkey = null;
  poolControl.queryImpl = null;
  poolControl.queriedAuthors = [];
});

function mount(tick = 0): (next: number) => void {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(<Harness tick={tick} />);
  });
  roots.push(() => act(() => root.unmount()));
  return (next: number) => act(() => root.render(<Harness tick={next} />));
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

/* ------------------------- tests ------------------------- */

describe("useViewerContributions identity switch", () => {
  it("clears the previous viewer's contributions immediately while the new query is pending", async () => {
    currentViewerPubkey = viewerA;
    poolControl.queryImpl = async () => [seedingStatus(keyA, hashA)];
    const rerender = mount();
    await flush();

    expect(latest!.status).toBe("open");
    expect(latest!.contributions.mine.has(hashA)).toBe(true);

 // switch identity; the new query stays PENDING
    let resolveB: ((events: Event[]) => void) | null = null;
    poolControl.queryImpl = () =>
      new Promise<Event[]>((resolve) => {
        resolveB = resolve;
      });
    currentViewerPubkey = viewerB;
    rerender(1);

 // The old viewer's data must already be gone while pending
    expect(latest!.contributions.mine.size).toBe(0);
    expect(latest!.status).toBe("connecting");

 // let the pending query reach the relay layer
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
 // and the new query targets exactly the new viewer
    expect(poolControl.queriedAuthors).toContainEqual([viewerB]);

 // even if the pending query later resolves, only viewer B's events commit
    resolveB!([seedingStatus(keyB, "b".repeat(40))]);
    await flush();
    expect(latest!.status).toBe("open");
    expect(latest!.contributions.mine.has(hashA)).toBe(false);
    expect(latest!.contributions.mine.has("b".repeat(40))).toBe(true);
  });

  it("keeps the cleared state (never restores old data) when the new query FAILS", async () => {
    currentViewerPubkey = viewerA;
    poolControl.queryImpl = async () => [seedingStatus(keyA, hashA)];
    const rerender = mount();
    await flush();
    expect(latest!.contributions.mine.has(hashA)).toBe(true);

 // switch identity; the new query rejects
    poolControl.queryImpl = async () => {
      throw new Error("relay down");
    };
    currentViewerPubkey = viewerB;
    rerender(1);
    await flush();

 // failure path: status error, contributions stay empty — the previous
 // viewer's contributions are never re-installed
    expect(latest!.status).toBe("error");
    expect(latest!.contributions.mine.size).toBe(0);
  });

  it("logout clears contributions and issues no relay query", async () => {
    currentViewerPubkey = viewerA;
    poolControl.queryImpl = async () => [seedingStatus(keyA, hashA)];
    const rerender = mount();
    await flush();
    const queriesBefore = poolControl.queriedAuthors.length;

    currentViewerPubkey = null;
    rerender(1);
    await flush();

    expect(latest!.status).toBe("idle");
    expect(latest!.contributions.mine.size).toBe(0);
    expect(poolControl.queriedAuthors.length).toBe(queriesBefore); // no new query
  });
});