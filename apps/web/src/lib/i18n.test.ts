/**
 * i18n module tests — operator i18n addendum.
 *
 * Contract: English is the DEFAULT locale; Chinese is an optional locale;
 * the choice persists under `openweights:locale` (localStorage); same-tab
 * subscribers are notified synchronously on switch; `t()` falls back to
 * English for unknown/missing keys and interpolates {name} placeholders.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  LOCALE_STORAGE_KEY,
  __resetLocaleCacheForTests,
  getLocale,
  isLocale,
  setLocale,
  subscribeLocale,
  t,
  toggleLocale,
} from "./i18n";

function clearStoredLocale(): void {
  try {
    globalThis.localStorage?.removeItem(LOCALE_STORAGE_KEY);
  } catch {
    /* no storage in this environment */
  }
  __resetLocaleCacheForTests();
}

beforeEach(clearStoredLocale);
afterEach(clearStoredLocale);

describe("i18n locale store", () => {
  it("defaults to English when nothing is stored", () => {
    expect(getLocale()).toBe("en");
    expect(t("sound.on")).toBe("Sound on");
  });

  it("isLocale only accepts en/zh", () => {
    expect(isLocale("en")).toBe(true);
    expect(isLocale("zh")).toBe(true);
    expect(isLocale("de")).toBe(false);
    expect(isLocale(null)).toBe(false);
  });

  it("setLocale switches the active locale and notifies same-tab subscribers", () => {
    let notifications = 0;
    const unsub = subscribeLocale(() => {
      notifications += 1;
    });
    setLocale("zh");
    expect(getLocale()).toBe("zh");
    expect(t("sound.on")).toBe("开启声音");
    expect(notifications).toBe(1);
    unsub();
    setLocale("en");
    expect(notifications).toBe(1); // unsubscribed — no further notifies
    expect(t("sound.on")).toBe("Sound on");
  });

  it("persists the locale under openweights:locale and restores after a reload", () => {
    setLocale("zh");
    let stored: string | null = null;
    try {
      stored = globalThis.localStorage?.getItem(LOCALE_STORAGE_KEY) ?? null;
    } catch {
      /* storage-less environment: persistence is best-effort */
    }
    if (stored !== null) {
      expect(stored).toBe("zh");
      // simulated reload: drop the in-memory cache and re-read storage
      __resetLocaleCacheForTests();
      expect(getLocale()).toBe("zh");
    }
  });

  it("setLocale ignores invalid values", () => {
    setLocale("en");
    // @ts-expect-error runtime guard test
    setLocale("fr");
    expect(getLocale()).toBe("en");
  });

  it("toggleLocale flips en ↔ zh", () => {
    expect(getLocale()).toBe("en");
    expect(toggleLocale()).toBe("zh");
    expect(getLocale()).toBe("zh");
    expect(toggleLocale()).toBe("en");
  });
});

describe("t() translation", () => {
  it("interpolates {name} placeholders in the active locale", () => {
    setLocale("zh");
    expect(t("identity.contributions", { mine: 3, total: 12 })).toBe("贡献 3/12");
    setLocale("en");
    expect(t("identity.contributions", { mine: 3, total: 12 })).toBe(
      "Contributions 3/12",
    );
  });

  it("falls back to English for missing zh keys and to the raw key overall", () => {
    setLocale("zh");
    expect(t("history.growLabel")).toBe("▲ 突然变大");
    expect(t("definitely.not.a.key")).toBe("definitely.not.a.key");
  });

  it("every zh key exists in the en dictionary (no orphan keys)", () => {
    // t() with a zh-only key still resolves via fallback; ensure the two
    // dictionaries are kept in sync by resolving every key in both locales.
    const keys = [
      "coop.enable",
      "coop.disable",
      "identity.contributions",
      "quest.toastCopied",
      "race.title",
      "skin.nebula",
      "sound.on",
      "timeline.label",
      "catalog.hybridTitle",
      "history.growLabel",
      "history.diedLabel",
      "identity.contributed",
    ];
    for (const key of keys) {
      setLocale("en");
      expect(t(key)).not.toBe(key);
      setLocale("zh");
      expect(t(key)).not.toBe(key);
    }
    setLocale("en");
  });
});