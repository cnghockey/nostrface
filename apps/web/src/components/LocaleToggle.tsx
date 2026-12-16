/**
 * Locale switcher HUD button — i18n addendum (operator hint: default English,
 * Chinese as an optional locale, switchable in-browser and persisted under
 * `openweights:locale`).
 *
 * Glassmorphic pill matching the existing HUD pattern (rounded border +
 * backdrop-blur + font-mono, see SoundHudToggle). Shows the locale you can
 * switch TO (中文 while English is active, EN while Chinese is active);
 * clicking toggles via setLocale() which persists and notifies subscribers.
 */

import { useLocale, toggleLocale } from "../lib/i18n";

export function LocaleToggle({
  className = "absolute bottom-3 left-1/2 -translate-x-1/2 z-30",
  daylight = false,
}: {
  className?: string;
  daylight?: boolean;
}) {
  const locale = useLocale();

  const hudBg = daylight
    ? "bg-[#0d1f1a]/82 border-white/20 text-slate-100"
    : "bg-[#05131b]/82 border-white/15 text-slate-100";

  return (
    <button
      type="button"
      onClick={() => toggleLocale()}
      data-testid="locale-toggle"
      aria-label={locale === "en" ? "切换到中文" : "Switch to English"}
      title={locale === "en" ? "切换到中文" : "Switch to English"}
      className={`inline-flex items-center gap-1 rounded border backdrop-blur-md px-2 py-1 font-mono text-[11px] hover:border-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer ${hudBg} ${className}`}
    >
      <span aria-hidden="true">🌐</span>
      {locale === "en" ? "中文" : "EN"}
    </button>
  );
}