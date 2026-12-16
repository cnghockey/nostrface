/**
 * Lightweight i18n — technical plan v1.1 addendum (operator hint: 3D scene
 * UI must not hardcode Chinese; English is the default locale, Chinese is an
 * optional locale).
 *
 * Design (no heavy state library, no new dependency):
 *  - Two flat message dictionaries (`en` / `zh`) keyed by dotted names.
 *  - `getLocale()` / `setLocale()` with localStorage persistence under the
 *    shared `openweights:*` prefix (`openweights:locale`); default is "en".
 *  - `t(key, vars?)` resolves the current locale, falls back to English,
 *    then to the raw key; `{name}` placeholders are interpolated.
 *  - `subscribeLocale()` + `useLocale()` (useSyncExternalStore) let React
 *    HUD overlays re-render live when the locale switches in the same tab;
 *    cross-tab switches arrive via the `storage` event.
 *  - Headless controllers (lib/identityHud.ts, lib/questHud.ts, lib/history.ts)
 *    call `t()` directly — no React needed.
 *
 * The demo guide doc (docs/本地演示指南.md) intentionally stays Chinese; only
 * UI code must go through this module.
 */

import { useSyncExternalStore } from "react";

export type Locale = "en" | "zh";

export const LOCALE_STORAGE_KEY = "openweights:locale";

const EN: Record<string, string> = {
  // CoopHud (§3.13 co-explore)
  "coop.enable": "Start co-op",
  "coop.disable": "Stop co-op",
  "coop.enableTitle": "Start co-op (broadcast anonymous light points)",
  "coop.disableTitle": "Stop co-op (stop broadcasting)",
  "coop.peerCountTitle": "Nearby co-op peer light points",
  "coop.markInteresting": "Mark interesting model",
  "coop.markInterestingTitle":
    "Mark the currently focused model as interesting (ephemeral broadcast to co-op peers)",
  "coop.needTree": "Select a tree in the scene first",
  "coop.interesting": "Interesting",
  "coop.squadTitle": "Squad {id}… members {count}",
  "coop.squadCount": "{count} in squad",
  "coop.rally": "Rally",
  "coop.rallyAria": "Rally to squad centroid",
  "coop.rallyTitle": "Move camera to the squad centroid",
  "coop.leave": "Leave",
  "coop.leaveAria": "Leave squad",
  "coop.createSquad": "Form squad",
  "coop.createSquadAria": "Create rescue squad",
  "coop.createSquadTitle": "Temporarily form a rescue squad (random 64-bit group id)",
  "coop.joinPlaceholder": "Squad group id",
  "coop.joinInputAria": "Join squad group id",
  "coop.join": "Join",
  "coop.joinAria": "Join squad",
  "coop.joinTitle": "Enter a group id to join an existing rescue squad",

  // IdentityHud (§3.3 / §3.10)
  "identity.contributions": "Contributions {mine}/{total}",
  "identity.contributionsAria": "My contributions {mine}/{total}",
  "identity.viewToggleTitle": "Switch My Forest / My Galaxy view",
  "identity.claimTerritory": "Claim territory",
  "identity.releaseTerritory": "Release territory",
  "identity.territoryTitleActive": "Remove this tree's territory badge",
  "identity.territoryTitleIdle":
    "Mark your territory badge on this tree (persisted locally only)",
  "identity.loginHint":
    "Log in with Nostr to enable the firefly avatar and contribution halo",
  "identity.contributed": "You contributed",

  // Quest HUD (§3.5 / §3.9)
  "quest.treasureTitle": "Treasure hunt",
  "quest.chest": "Chest #{index}",
  "quest.chestRevealTitle": "Click to reveal the chest model",
  "quest.copy": "Copy {command}",
  "quest.gardenerTitle": "Gardener quests",
  "quest.wateredTitle": "Watered (rescue command copied)",
  "quest.waterTitle": "Water = copy rescue command nf pull --seed",
  "quest.rescueTitle": "Rescue mode — {count} endangered models saved",
  "quest.rescueButton": "Rescue {title} (copy rescue command)",
  "quest.rescueCommandTitle": "Copy rescue command: nf pull {modelId} --seed",
  "quest.toastCopied": "Rescue command copied: {command}",
  "quest.toastCopyFailed": "Copy failed, run manually: {command}",
  "quest.toastChestOpened": "Chest opened: {title} — run {command}",
  "quest.toastRescued": "Rescue success! {count} endangered models saved",

  // RaceHud (§3.5 flight race)
  "race.title": "Flight race",
  "race.best": "(best {time} · {runs} runs)",
  "race.startTitle":
    "Fly between canopies; hitting leaves drops you (pure fun, no scene data impact)",
  "race.falling": "Hit a canopy — falling",
  "race.recovered": "Landed, stabilizing…",
  "race.speed": "Speed {value} m/s",
  "race.altitude": "Altitude {value} m",
  "race.time": "Time {value}",
  "race.passed": "Canopies {value}",
  "race.hits": "Hits {value}",
  "race.exit": "Exit race",

  // Skin picker (§3.6 / §3.12)
  "skin.groupLabel": "Scene skin",
  "skin.sunlit-forest": "Sunlit Forest",
  "skin.pandora-night": "Pandora Night",
  "skin.cyber-mech-forest": "Cyber Mech Forest",
  "skin.abyss-coral-forest": "Abyss Coral Forest",
  "skin.orbital-dark": "Orbital Dark",
  "skin.nebula": "Nebula",
  "skin.swarm-hive": "Swarm Hive",
  "skin.circuit-board": "Circuit Board",

  // Sound toggle (§3.7)
  "sound.on": "Sound on",
  "sound.off": "Sound off",
  "sound.onTitle": "Sound on (M)",
  "sound.offTitle": "Sound off (M)",

  // TimelineHud (§3.11)
  "timeline.groupLabel": "Timeline replay",
  "timeline.label": "Timeline",
  "timeline.scrubAria": "Drag to review history snapshots",

  // CatalogTree hybrid popup (§3.2)
  "catalog.hybridAria": "Hybrid tree parents",
  "catalog.hybridTitle": "Hybrid · {id}",

  // history.ts mutation labels (§3.11)
  "history.growLabel": "▲ Sudden growth",
  "history.diedLabel": "✖ swarm death",
};

const ZH: Record<string, string> = {
  "coop.enable": "开启共游",
  "coop.disable": "关闭共游",
  "coop.enableTitle": "开启共游（广播匿名光点）",
  "coop.disableTitle": "关闭共游（停止广播）",
  "coop.peerCountTitle": "附近共游者光点数量",
  "coop.markInteresting": "标记有趣模型",
  "coop.markInterestingTitle": "把当前聚焦的模型标记为有趣（临时广播给共游 peer）",
  "coop.needTree": "先在场景里选中一棵树",
  "coop.interesting": "有趣",
  "coop.squadTitle": "小队 {id}… 成员 {count}",
  "coop.squadCount": "{count} 人",
  "coop.rally": "集合",
  "coop.rallyAria": "集合到小队质心",
  "coop.rallyTitle": "相机集合到小队成员质心",
  "coop.leave": "退出",
  "coop.leaveAria": "退出小队",
  "coop.createSquad": "组队",
  "coop.createSquadAria": "创建救援小队",
  "coop.createSquadTitle": "临时组成救援小队（随机 64bit group id）",
  "coop.joinPlaceholder": "小队 group id",
  "coop.joinInputAria": "加入小队 group id",
  "coop.join": "加入",
  "coop.joinAria": "加入小队",
  "coop.joinTitle": "输入 group id 加入既有救援小队",

  "identity.contributions": "贡献 {mine}/{total}",
  "identity.contributionsAria": "我的贡献 {mine}/{total}",
  "identity.viewToggleTitle": "切换 我的森林/我的星系 视图",
  "identity.claimTerritory": "标记领地",
  "identity.releaseTerritory": "取消领地",
  "identity.territoryTitleActive": "移除该树的领地徽章",
  "identity.territoryTitleIdle": "在这棵树上标记你的领地徽章（仅本地持久化）",
  "identity.loginHint": "登录 Nostr 后启用萤火虫化身与贡献光环",
  "identity.contributed": "你贡献过",

  "quest.treasureTitle": "寻宝",
  "quest.chest": "宝箱 #{index}",
  "quest.chestRevealTitle": "点击揭示宝箱模型",
  "quest.copy": "复制 {command}",
  "quest.gardenerTitle": "园丁任务",
  "quest.wateredTitle": "已浇水（已复制救援命令）",
  "quest.waterTitle": "浇水 = 复制救援命令 nf pull --seed",
  "quest.rescueTitle": "救援模式 — 已救回 {count} 个濒危模型",
  "quest.rescueButton": "救援 {title}（复制救援命令）",
  "quest.rescueCommandTitle": "复制救援命令：nf pull {modelId} --seed",
  "quest.toastCopied": "已复制救援命令：{command}",
  "quest.toastCopyFailed": "复制失败，请手动执行：{command}",
  "quest.toastChestOpened": "宝箱开启：{title} — 执行 {command}",
  "quest.toastRescued": "救援成功！已救回 {count} 个濒危模型",

  "race.title": "飞行竞速",
  "race.best": "（最佳 {time} · {runs} 局）",
  "race.startTitle": "在树冠之间飞行，撞到叶子会掉下来（纯娱乐，不影响主场景数据）",
  "race.falling": "撞到树冠 — 掉落中",
  "race.recovered": "已着陆，稳定中…",
  "race.speed": "速度 {value} m/s",
  "race.altitude": "高度 {value} m",
  "race.time": "时间 {value}",
  "race.passed": "穿冠 {value}",
  "race.hits": "撞击 {value}",
  "race.exit": "退出竞速",

  "skin.groupLabel": "场景皮肤",
  "skin.sunlit-forest": "阳光森林",
  "skin.pandora-night": "潘多拉暗夜",
  "skin.cyber-mech-forest": "赛博机械林",
  "skin.abyss-coral-forest": "深海珊瑚林",
  "skin.orbital-dark": "轨道暗域",
  "skin.nebula": "太空星云",
  "skin.swarm-hive": "虫群",
  "skin.circuit-board": "电路板",

  "sound.on": "开启声音",
  "sound.off": "关闭声音",
  "sound.onTitle": "开启声音 (M)",
  "sound.offTitle": "关闭声音 (M)",

  "timeline.groupLabel": "时间轴回放",
  "timeline.label": "时间轴",
  "timeline.scrubAria": "拖动回看历史快照",

  "catalog.hybridAria": "杂交树 parents",
  "catalog.hybridTitle": "杂交树 · {id}",

  "history.growLabel": "▲ 突然变大",
  "history.diedLabel": "✖ swarm 死亡",
};

const DICTS: Record<Locale, Record<string, string>> = { en: EN, zh: ZH };

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "zh";
}

function readStoredLocale(): Locale {
  try {
    const raw = globalThis.localStorage?.getItem(LOCALE_STORAGE_KEY);
    return isLocale(raw) ? raw : "en";
  } catch {
    return "en";
  }
}

let currentLocale: Locale | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of [...listeners]) fn();
}

export function getLocale(): Locale {
  if (currentLocale === null) currentLocale = readStoredLocale();
  return currentLocale;
}

/**
 * Switch the active locale, persist it under `openweights:locale` and notify
 * same-tab subscribers (cross-tab via the `storage` event in subscribeLocale).
 */
export function setLocale(locale: Locale): void {
  if (!isLocale(locale)) return;
  currentLocale = locale;
  try {
    globalThis.localStorage?.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    /* storage unavailable — session-only switch */
  }
  notify();
}

/** Toggle between English and Chinese. */
export function toggleLocale(): Locale {
  const next: Locale = getLocale() === "en" ? "zh" : "en";
  setLocale(next);
  return next;
}

/**
 * Translate `key` in the active locale with English fallback, then the raw
 * key. `{name}` placeholders are replaced from `vars`.
 */
export function t(key: string, vars?: Record<string, string | number>): string {
  const locale = getLocale();
  const template = DICTS[locale][key] ?? EN[key] ?? key;
  if (!vars) return template;
  let out = template;
  for (const [name, value] of Object.entries(vars)) {
    out = out.split(`{${name}}`).join(String(value));
  }
  return out;
}

/**
 * Subscribe to locale changes from BOTH sources: cross-tab `storage` events
 * and same-tab `setLocale()` calls (the storage event only fires in other
 * tabs, so same-tab subscribers must be notified directly).
 */
export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  const handler = (e: StorageEvent) => {
    if (e.key === LOCALE_STORAGE_KEY) {
      currentLocale = readStoredLocale();
      listener();
    }
  };
  globalThis.addEventListener?.("storage", handler);
  return () => {
    listeners.delete(listener);
    globalThis.removeEventListener?.("storage", handler);
  };
}

/** React hook: current locale, re-renders on locale switches. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, getLocale);
}

/** Test helper: reset the in-memory locale cache (does not touch storage). */
export function __resetLocaleCacheForTests(): void {
  currentLocale = null;
}