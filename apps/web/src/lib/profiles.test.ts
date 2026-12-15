import { describe, it, expect, beforeEach } from "vitest";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type EventTemplate,
} from "nostr-tools";
import {
  __resetProfilesForTest,
  extractProfileMeta,
  extractProfileName,
  getCachedProfile,
  getCachedProfileName,
  observeProfileEvent,
  rememberProfile,
  rememberProfileName,
  sanitizeAvatarUrl,
} from "./profiles";
import { coolName, coolNameAdjectives, coolNameNouns } from "./coolName";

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

describe("kind:0 profile store (name + avatar) & Iris coolName", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      value: makeMemoryStorage(),
      configurable: true,
      writable: true,
    });
    __resetProfilesForTest();
  });

  it("generates deterministic Iris-style coolNames", () => {
    expect(coolNameAdjectives.length).toBeGreaterThanOrEqual(80);
    expect(coolNameNouns.length).toBeGreaterThanOrEqual(80);
    const pk = "a".repeat(64);
    expect(coolName(pk)).toBe(coolName(pk.toUpperCase()));
    expect(coolName(pk)).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
    expect(coolName("abc")).not.toBe(coolName("def"));
  });

  it("sanitizes avatar URLs strictly to public HTTPS", () => {
    expect(sanitizeAvatarUrl("https://nostr.build/i/pic.png")).toBe("https://nostr.build/i/pic.png");
    expect(sanitizeAvatarUrl("nostr.build/i/pic.png", true)).toBe("https://nostr.build/i/pic.png");
    expect(sanitizeAvatarUrl("nostr.build/i/pic.png", false)).toBeNull();
    expect(sanitizeAvatarUrl("http://example.com/pic.png")).toBeNull();
    expect(sanitizeAvatarUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeAvatarUrl("data:image/svg+xml,<svg/>")).toBeNull();
    expect(sanitizeAvatarUrl("https://localhost/avatar.png")).toBeNull();
  });

  it("extracts display_name, picture, and nip05 from kind:0 JSON", () => {
    expect(
      extractProfileName(JSON.stringify({ name: "alice", display_name: "Alice  Wonder" })),
    ).toBe("Alice Wonder");
    expect(
      extractProfileMeta(
        JSON.stringify({
          displayName: "Bob",
          image: "https://cdn.nostr.build/bob.webp",
          nip05: "bob@example.com",
        }),
      ),
    ).toEqual({
      name: "Bob",
      picture: "https://cdn.nostr.build/bob.webp",
      nip05: "bob@example.com",
    });
    expect(extractProfileName("not-json")).toBeNull();
    expect(extractProfileName("[]")).toBeNull();
  });

  it("ingests verified kind:0 events (name + picture), respects recency, and rejects tampered sigs", () => {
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
        content: JSON.stringify({
          display_name: "NostrFace Indexer",
          picture: "https://nostrface.co/avatar.png",
        }),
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
    expect(getCachedProfile(pk)).toEqual({
      name: "NostrFace Indexer",
      picture: "https://nostrface.co/avatar.png",
      nip05: null,
    });

    expect(observeProfileEvent(older)).toBe(false);
    expect(observeProfileEvent(tampered)).toBe(false);
    expect(getCachedProfileName(pk)).toBe("NostrFace Indexer");
  });

  it("persists profile name and avatar to localStorage and hydrates cleanly", async () => {
    const pk = "a".repeat(64);
    rememberProfileName(pk, "Martti Malmi", 1_750_000_300);
    rememberProfile(pk, { picture: "https://m.primal.net/mm.jpg" }, 1_750_000_301);
    expect(getCachedProfile(pk)).toEqual({
      name: "Martti Malmi",
      picture: "https://m.primal.net/mm.jpg",
      nip05: null,
    });

    await new Promise((r) => setTimeout(r, 860));
    const stored = globalThis.localStorage.getItem("openweights:profiles:v2");
    expect(stored).toContain("Martti Malmi");
    expect(stored).toContain("https://m.primal.net/mm.jpg");

    __resetProfilesForTest();
    expect(getCachedProfile(pk)).toEqual({
      name: "Martti Malmi",
      picture: "https://m.primal.net/mm.jpg",
      nip05: null,
    });
  });
});
