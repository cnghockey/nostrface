import { describe, it, expect, beforeEach } from "vitest";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type EventTemplate,
} from "nostr-tools";
import {
  __resetProfilesForTest,
  extractProfileName,
  getCachedProfileName,
  observeProfileEvent,
  rememberProfileName,
} from "./profiles";

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe("kind:0 profile name cache", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      value: makeMemoryStorage(),
      configurable: true,
      writable: true,
    });
    __resetProfilesForTest();
  });

  it("extracts display_name over name, normalizes whitespace, and handles invalid JSON", () => {
    expect(
      extractProfileName(JSON.stringify({ name: "alice", display_name: "Alice  Wonder" })),
    ).toBe("Alice Wonder");
    expect(extractProfileName(JSON.stringify({ displayName: "Bob", name: "bob" }))).toBe("Bob");
    expect(extractProfileName(JSON.stringify({ name: "  satoshi\n" }))).toBe("satoshi");
    expect(extractProfileName(JSON.stringify({ name: "   " }))).toBeNull();
    expect(extractProfileName("not-json")).toBeNull();
    expect(extractProfileName("[]")).toBeNull();
  });

  it("ingests verified kind:0 events, respects recency, and rejects tampered signatures", () => {
    const sk = generateSecretKey();
    const pk = getPublicKey(sk);

    const older = finalizeEvent(
      {
        kind: 0,
        created_at: 1_750_000_100,
        tags: [],
        content: JSON.stringify({ name: "old-name" }),
      } as EventTemplate,
      sk,
    );
    const newer = finalizeEvent(
      {
        kind: 0,
        created_at: 1_750_000_200,
        tags: [],
        content: JSON.stringify({ display_name: "NostrFace Indexer", name: "indexer" }),
      } as EventTemplate,
      sk,
    );
    const tampered = JSON.parse(
      JSON.stringify({
        ...newer,
        created_at: 1_750_000_900,
        content: JSON.stringify({ display_name: "Evil Spoof" }),
      }),
    );

    expect(observeProfileEvent(newer)).toBe(true);
    expect(getCachedProfileName(pk)).toBe("NostrFace Indexer");

    // Older kind:0 must not overwrite newer
    expect(observeProfileEvent(older)).toBe(false);
    expect(getCachedProfileName(pk)).toBe("NostrFace Indexer");

    // Tampered signature must be rejected
    expect(observeProfileEvent(tampered)).toBe(false);
    expect(getCachedProfileName(pk)).toBe("NostrFace Indexer");
  });

  it("remembers profile names and hydrates them from localStorage", async () => {
    const pk = "a".repeat(64);
    rememberProfileName(pk, "Martti Malmi", 1_750_000_300);
    expect(getCachedProfileName(pk)).toBe("Martti Malmi");

    // Wait for debounced localStorage persistence (800ms)
    await new Promise((r) => setTimeout(r, 860));
    const stored = globalThis.localStorage.getItem("openweights:profiles:v1");
    expect(stored).toContain("Martti Malmi");

    // Reset memory cache only and confirm localStorage hydration restores it
    __resetProfilesForTest();
    expect(getCachedProfileName(pk)).toBe("Martti Malmi");
  });
});
