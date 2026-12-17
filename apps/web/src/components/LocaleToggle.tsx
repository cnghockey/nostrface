/**
 * Language menu. Automatic follows the browser until a locale is pinned under
 * `openweights:locale`. `tone="chrome"` matches the top bar; `tone="hud"`
 * matches the dark 3D overlays.
 */

import { useEffect, useId, useRef, useState } from "react";
import {
  LOCALE_IDS,
  LOCALE_META,
  detectedLocale,
  setLocalePreference,
  useLocale,
  useLocalePreference,
  useT,
} from "../lib/i18n";

export function LocaleToggle({
  className = "",
  daylight = false,
  tone = "hud",
}: {
  className?: string;
  daylight?: boolean;
  tone?: "hud" | "chrome";
}) {
  const t = useT();
  const locale = useLocale();
  const preference = useLocalePreference();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const current = LOCALE_META[locale];

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const hud = tone === "hud";
  const buttonCls = hud
    ? `inline-flex items-center gap-1 rounded border backdrop-blur-md px-2 py-1 font-mono text-[11px] hover:border-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer ${
        daylight
          ? "bg-[#0d1f1a]/82 border-white/20 text-slate-100"
          : "bg-[#05131b]/82 border-white/15 text-slate-100"
      }`
    : "inline-flex items-center gap-1 rounded border border-edge bg-panel-subtle px-2 py-1.5 font-mono text-[11px] text-ink-dim hover:border-primary hover:text-primary transition-colors cursor-pointer";
  const menuCls = hud
    ? "absolute right-0 top-full z-50 mt-1 min-w-[13rem] rounded border border-white/15 bg-[#05131b]/95 py-1 shadow-lg backdrop-blur-md"
    : "absolute right-0 top-full z-50 mt-1 min-w-[13rem] rounded border border-edge bg-panel py-1 shadow-lg";
  const optionCls = (selected: boolean) =>
    `flex w-full items-center gap-2 px-2.5 py-1.5 text-left font-mono text-[11px] cursor-pointer ${
      hud
        ? selected
          ? "bg-white/10 text-emerald-300"
          : "text-slate-100 hover:bg-white/10"
        : selected
          ? "bg-primary-tint text-primary"
          : "text-ink hover:bg-panel-elevated"
    }`;

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        data-testid="locale-toggle"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={t("locale.buttonAria", { language: current.endonym })}
        title={t("locale.button")}
        onClick={() => setOpen((value) => !value)}
        className={buttonCls}
      >
        <span aria-hidden="true">🌐</span>
        {current.short}
      </button>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t("locale.button")}
          className={menuCls}
        >
          <li>
            <button
              type="button"
              role="option"
              aria-selected={preference === "auto"}
              data-testid="locale-option-auto"
              onClick={() => {
                setLocalePreference("auto");
                setOpen(false);
              }}
              className={optionCls(preference === "auto")}
            >
              <span className="w-10 shrink-0 opacity-70">AUTO</span>
              <span>{t("locale.autoCurrent", { language: LOCALE_META[detectedLocale()].endonym })}</span>
            </button>
          </li>
          {LOCALE_IDS.map((id) => {
            const meta = LOCALE_META[id];
            const selected = preference === id;
            return (
              <li key={id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-testid={`locale-option-${id}`}
                  onClick={() => {
                    setLocalePreference(id);
                    setOpen(false);
                  }}
                  className={optionCls(selected)}
                >
                  <span className="w-10 shrink-0 opacity-70">{meta.short}</span>
                  <span>{meta.endonym}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
