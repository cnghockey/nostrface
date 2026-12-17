/**
 * Client-side pager over the cached feed; "Load older from relays" pulls the next relay page
 * using an `until` cursor. Matches the Search Stitch footer layout.
 */
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { PAGE_SIZES } from "../lib/facets";
import { useT } from "../lib/i18n";

export default function Pager({
  page,
  pages,
  per,
  total,
  hasMore,
  loadingOlder,
  onPage,
  onPer,
  onLoadOlder,
}: {
  page: number;
  pages: number;
  per: number;
  total: number;
  hasMore: boolean;
  loadingOlder: boolean;
  onPage: (p: number) => void;
  onPer?: (n: number) => void;
  onLoadOlder: () => void;
}) {
  const t = useT();
  const last = page >= pages;
  const from = total === 0 ? 0 : (page - 1) * per + 1;
  const to = Math.min(total, page * per);

  // Compact page window (up to 5 numbered buttons around current page)
  const pageNums: number[] = [];
  const start = Math.max(1, page - 2);
  const end = Math.min(pages, start + 4);
  for (let i = Math.max(1, end - 4); i <= end; i += 1) pageNums.push(i);

  const btn =
    "inline-flex items-center justify-center gap-1 rounded border border-edge-strong bg-panel-subtle px-2.5 py-1.5 font-mono text-[11px] font-semibold text-ink-dim hover:border-primary hover:text-primary disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer";

  return (
    <nav
      className="flex items-center justify-between gap-3 flex-wrap rounded border border-edge bg-panel px-3.5 py-2.5"
      aria-label={t("shell.pager.aria")}
    >
      {/* Left: Per page selector + range */}
      <div className="flex items-center gap-3 flex-wrap">
        {onPer && (
          <div className="flex items-center gap-1 font-mono text-[11px]">
            <span className="text-ink-faint uppercase tracking-wider mr-1">{t("shell.pager.perPage")}</span>
            {PAGE_SIZES.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => onPer(n)}
                aria-pressed={per === n}
                className={`rounded px-2 py-1 font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                  per === n
                    ? "bg-primary text-on-primary"
                    : "text-ink-dim hover:bg-panel-elevated hover:text-ink"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        )}
        <span className="font-mono text-[11px] text-ink-faint tabular-nums">
          {t("shell.pager.range", { from, to, total })}
          {hasMore ? "+" : ""}
        </span>
      </div>

      {/* Center: Page buttons */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={btn}
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          aria-label={t("shell.pager.prev")}
        >
          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        {pageNums.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onPage(n)}
            aria-current={n === page ? "page" : undefined}
            className={`min-w-[28px] rounded px-2 py-1.5 font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
              n === page
                ? "bg-primary text-on-primary"
                : "border border-edge bg-panel-subtle text-ink-dim hover:border-edge-strong hover:text-ink"
            }`}
          >
            {n}
          </button>
        ))}
        <button
          type="button"
          className={btn}
          disabled={last}
          onClick={() => onPage(page + 1)}
          aria-label={t("shell.pager.next")}
        >
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Right: Load older from relays */}
      <div>
        {hasMore ? (
          <button
            type="button"
            className={btn}
            disabled={loadingOlder}
            onClick={onLoadOlder}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingOlder ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            {loadingOlder ? t("shell.pager.fetching") : t("shell.pager.loadOlder")}
          </button>
        ) : (
          <span className="font-mono text-[10px] uppercase tracking-wider text-ink-faint">
            {t("shell.pager.end")}
          </span>
        )}
      </div>
    </nav>
  );
}
