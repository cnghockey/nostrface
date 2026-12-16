/**
 * Identity HUD controller — plan v1.1 §3.3 / §3.10 HUD layer.
 *
 * Pure, offline-testable state machine behind the <IdentityHud /> overlay:
 *  - 未登录禁用 (§3.3 验收 1 / §3.10 验收 1): `enabled()` is false until a
 *    valid viewer pubkey is set; `mineTotalLabel()` returns null (button
 *    disabled) and `toggleTerritory()` returns false while logged out.
 *  - mine/total (§3.10 验收 3): `setMineTotal(mine, total)` feeds the counts
 *    from computeContributionStats; the label renders "贡献 mine/total".
 *  - 领地 (§3.3 领地标记): territory toggles persist client-side under the
 *    shared `openweights:territories` key (localStorage), never relayed.
 *  - 退出清理: `setViewer(null)` resets contribution counts and disables the
 *    HUD; territory state is untouched (it is the user's own marks).
 *
 * Privacy: no network access here either — this module only reads/writes the
 * injected Storage and never publishes events or viewer location.
 */
import { TERRITORIES_STORAGE_KEY } from "./identityFx";
import { t } from "./i18n";

const HEX64 = /^[0-9a-f]{64}$/;
const VALID_HASH = /^([0-9a-f]{40}|[0-9a-f]{64})$/;

/** Login hint (§3.3 验收 1); resolved at call time so locale switches apply. */
export function identityLoginHint(): string {
  return t("identity.loginHint");
}

export interface IdentityHudControllerOptions {
  /** Territory persistence (defaults to localStorage when available). */
  storage?: Storage | null;
}

export interface IdentityHudController {
  /** null (未登录) disables the HUD (§3.3 验收 1). */
  setViewer(pubkey: string | null): void;
  viewer(): string | null;
  enabled(): boolean;
  /** Feed mine/total from computeContributionStats contributions. */
  setMineTotal(mine: number, total: number): void;
  /** "贡献 3/12" when logged in, null (disabled button) while logged out. */
  mineTotalLabel(): string | null;
  /** Login prompt shown while logged out (§3.3 验收 1 HUD 提示登录). */
  loginHint(): string;
  /** True only while logged in and the hash is a valid infohash. */
  canToggleTerritory(infoHashHex: string): boolean;
  /** Toggle a territory badge; returns false while logged out or invalid. */
  toggleTerritory(infoHashHex: string): boolean;
  isTerritory(infoHashHex: string): boolean;
  territories(): ReadonlySet<string>;
  /** 退出清理: reset mine/total; HUD becomes disabled. */
  reset(): void;
}

export function createIdentityHudController(
  options: IdentityHudControllerOptions = {},
): IdentityHudController {
  const storage =
    options.storage !== undefined
      ? options.storage
      : (globalThis.localStorage ?? null);

  let viewer: string | null = null;
  let mine = 0;
  let total = 0;
  let territories = new Set<string>();

  // Restore persisted territory marks (client-side only, §3.3 隐私).
  if (storage) {
    try {
      const raw = storage.getItem(TERRITORIES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          territories = new Set(
            parsed.filter(
              (h): h is string => typeof h === "string" && VALID_HASH.test(h),
            ),
          );
        }
      }
    } catch {
      /* corrupt entry — start empty */
    }
  }

  function persist(): void {
    if (!storage) return;
    try {
      storage.setItem(TERRITORIES_STORAGE_KEY, JSON.stringify([...territories]));
    } catch {
      /* unavailable — session-only marks */
    }
  }

  const hud: IdentityHudController = {
    setViewer(pubkey) {
      const next = pubkey && pubkey.trim() ? pubkey.trim().toLowerCase() : null;
      viewer = next && HEX64.test(next) ? next : null;
      if (!viewer) {
        // 退出清理: contribution counts must not linger after logout.
        mine = 0;
        total = 0;
      }
    },
    viewer() {
      return viewer;
    },
    enabled() {
      return viewer !== null;
    },
    setMineTotal(mineCount, totalCount) {
      if (!viewer) return; // logged out: counts ignored (§3.10 验收 1)
      const safeTotal =
        Number.isFinite(totalCount) && totalCount > 0 ? Math.floor(totalCount) : 0;
      const safeMine =
        Number.isFinite(mineCount) && mineCount > 0
          ? Math.min(Math.floor(mineCount), safeTotal)
          : 0;
      mine = safeMine;
      total = safeTotal;
    },
    mineTotalLabel() {
      if (!viewer) return null; // disabled while logged out
      return t("identity.contributions", { mine, total });
    },
    loginHint() {
      return identityLoginHint();
    },
    canToggleTerritory(infoHashHex) {
      return viewer !== null && VALID_HASH.test(infoHashHex.toLowerCase());
    },
    toggleTerritory(infoHashHex) {
      if (!viewer) return false; // 未登录禁用
      const hash = infoHashHex.toLowerCase();
      if (!VALID_HASH.test(hash)) return false;
      if (territories.has(hash)) territories.delete(hash);
      else territories.add(hash);
      persist();
      return true;
    },
    isTerritory(infoHashHex) {
      return territories.has(infoHashHex.toLowerCase());
    },
    territories() {
      return new Set(territories);
    },
    reset() {
      viewer = null;
      mine = 0;
      total = 0;
    },
  };

  return hud;
}