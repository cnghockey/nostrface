import { describe, expect, it } from "vitest";
import { createIdentityHudController } from "./identityHud";
import { TERRITORIES_STORAGE_KEY } from "./identityFx";
import { IdentityHud } from "../components/IdentityHud";

/* Typecheck-level guard: the React HUD overlay must stay a valid component. */
it("IdentityHud overlay component is exported", () => {
  expect(typeof IdentityHud).toBe("function");
});

/* ------------------------- fakes ------------------------- */

const VIEWER = "ab".repeat(32); // 64-hex pubkey
const HASH_A = "a".repeat(40);
const HASH_B = "b".repeat(40);

function makeStorage(seed?: Record<string, string>): Storage {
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

/* ------------------------------------------------------------------ */

describe("identityHud controller (§3.3/§3.10 HUD gating)", () => {
  it("未登录禁用: HUD disabled, label null, territory toggles rejected (§3.3 验收 1)", () => {
    const hud = createIdentityHudController({ storage: makeStorage() });
    expect(hud.enabled()).toBe(false);
    expect(hud.viewer()).toBeNull();
    expect(hud.mineTotalLabel()).toBeNull(); // button stays disabled
    expect(hud.loginHint()).toContain("Nostr");
    expect(hud.toggleTerritory(HASH_A)).toBe(false);
    expect(hud.canToggleTerritory(HASH_A)).toBe(false);
    expect(hud.setMineTotal(3, 12) === undefined).toBe(true);
    expect(hud.mineTotalLabel()).toBeNull();
  });

  it("登录启用: mine/total label renders mine/total (§3.10 验收 3)", () => {
    const hud = createIdentityHudController({ storage: makeStorage() });
    hud.setViewer(VIEWER);
    expect(hud.enabled()).toBe(true);
    hud.setMineTotal(3, 12);
    expect(hud.mineTotalLabel()).toBe("Contributions 3/12");
    // clamping: mine ≤ total, non-finite/negative → 0
    hud.setMineTotal(20, 12);
    expect(hud.mineTotalLabel()).toBe("Contributions 12/12");
    hud.setMineTotal(-5, 12);
    expect(hud.mineTotalLabel()).toBe("Contributions 0/12");
    hud.setMineTotal(3, 0);
    expect(hud.mineTotalLabel()).toBe("Contributions 0/0");
  });

  it("invalid pubkey is treated as logged out", () => {
    const hud = createIdentityHudController({ storage: makeStorage() });
    hud.setViewer("not-a-pubkey");
    expect(hud.enabled()).toBe(false);
    hud.setViewer(null);
    expect(hud.enabled()).toBe(false);
  });

  it("领地 toggle persists under openweights:territories and restores on remount", () => {
    const storage = makeStorage();
    const hud = createIdentityHudController({ storage });
    hud.setViewer(VIEWER);
    expect(hud.toggleTerritory(HASH_A)).toBe(true);
    expect(hud.isTerritory(HASH_A)).toBe(true);
    expect(JSON.parse(storage.getItem(TERRITORIES_STORAGE_KEY)!)).toEqual([HASH_A]);

    // toggle off
    expect(hud.toggleTerritory(HASH_A)).toBe(true);
    expect(hud.isTerritory(HASH_A)).toBe(false);
    expect(JSON.parse(storage.getItem(TERRITORIES_STORAGE_KEY)!)).toEqual([]);

    // restore on remount
    hud.toggleTerritory(HASH_B);
    const remounted = createIdentityHudController({ storage });
    remounted.setViewer(VIEWER);
    expect(remounted.territories()).toEqual(new Set([HASH_B]));
    expect(remounted.canToggleTerritory(HASH_B)).toBe(true);
  });

  it("invalid hashes are rejected even while logged in", () => {
    const hud = createIdentityHudController({ storage: makeStorage() });
    hud.setViewer(VIEWER);
    expect(hud.toggleTerritory("zzz")).toBe(false);
    expect(hud.toggleTerritory("")).toBe(false);
    expect(hud.canToggleTerritory("ab")).toBe(false);
  });

  it("退出清理: logout disables HUD and resets mine/total, territories survive (§3.10)", () => {
    const hud = createIdentityHudController({ storage: makeStorage() });
    hud.setViewer(VIEWER);
    hud.setMineTotal(3, 12);
    hud.toggleTerritory(HASH_A);
    expect(hud.mineTotalLabel()).toBe("Contributions 3/12");

    hud.setViewer(null);
    expect(hud.enabled()).toBe(false);
    expect(hud.mineTotalLabel()).toBeNull();
    // re-login starts from zero (counts must not linger)
    hud.setViewer(VIEWER);
    expect(hud.mineTotalLabel()).toBe("Contributions 0/0");
    // the user's own territory marks are kept
    expect(hud.isTerritory(HASH_A)).toBe(true);

    hud.reset();
    expect(hud.enabled()).toBe(false);
    expect(hud.mineTotalLabel()).toBeNull();
  });
});