import { describe, expect, it, vi } from "vitest";
import { finalizeEvent, generateSecretKey } from "nostr-tools";

// Each relay pool the lookup opens gets the next answer: the first finds the
// profile, a second one (fewer relays reached) finds nothing and ends later.
const pools = vi.hoisted(() => ({ opened: 0, answers: [] as unknown[][] }));

vi.mock("@nostrface/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nostrface/core")>();
  class FakePool {
    connectedRelays = ["ws://relay.test"];
    private readonly index = pools.opened++;
    async connect() {}
    async query() {
      await new Promise((r) => setTimeout(r, 10 + this.index * 20));
      return pools.answers[this.index] ?? [];
    }
    close() {}
  }
  return { ...actual, RelayPool: FakePool };
});

import { fetchPublisherLightning } from "../src/lib/feed";

describe("fetchPublisherLightning", () => {
  it("shares one lookup between concurrent callers of the same key", async () => {
    const profile = finalizeEvent(
      { kind: 0, created_at: 1_700_000_000, tags: [], content: JSON.stringify({ lud16: "seeder@ln.test" }) },
      generateSecretKey(),
    );
    pools.answers = [[profile], []];

    const [first, second] = await Promise.all([
      fetchPublisherLightning(profile.pubkey),
      fetchPublisherLightning(profile.pubkey),
    ]);

    expect(pools.opened).toBe(1);
    expect(first?.lud16).toBe("seeder@ln.test");
    expect(second?.lud16).toBe("seeder@ln.test");
    expect((await fetchPublisherLightning(profile.pubkey))?.lud16).toBe("seeder@ln.test");
  });
});
