/**
 * CatalogDirectory — viewport-bounded, virtualized model catalog for /discover/3d.
 *
 * Operator UX feedback (2026-12-16): the model directory used to render the
 * full archive catalog (~2000+ entries) as one flat, unbounded list. This
 * component replaces it with:
 *   1. a fixed-viewport scroll container that only renders the visible rows
 *      (hand-rolled windowing, react-window style — no new dependency),
 *   2. a top search box with fuzzy (substring + subsequence) matching on
 *      modelId,
 *   3. family/role grouping with collapsible group headers,
 *   4. default top-N (50) with a "Show more" paging button,
 * while keeping the existing Tailwind glassmorphic HUD style and the
 * click-to-fly-to behaviour of the parent scene.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ChevronDown, ChevronRight, Search, X } from "lucide-react";
import { tCount, useT } from "../lib/i18n";

/** Rows rendered per page before the user clicks "Show more". */
export const DEFAULT_PAGE_SIZE = 50;
/** Fixed row height in px — required for O(1) windowed rendering. */
export const ROW_HEIGHT_PX = 44;
/** Extra rows rendered above/below the viewport to avoid blank flashes. */
export const OVERSCAN_ROWS = 6;

export interface CatalogDirectoryEntry {
  /** Stable key (tree index) used by the parent to resolve fly-to targets. */
  key: string;
  /** Full modelId — the search target. */
  modelId: string;
  /** Display label (may be shortened). */
  label: string;
  /** Lineage role badge text. */
  role: string;
  /** Number of archives aggregated by this tree. */
  leafCount: number;
}

/**
 * Fuzzy match on modelId: case-insensitive substring first, then an ordered
 * subsequence fallback so "qw3vl" still matches "Qwen3-VL-8B-Instruct".
 */
export function fuzzyMatch(modelId: string, term: string): boolean {
  const t = term.trim().toLowerCase();
  if (!t) return true;
  const id = modelId.toLowerCase();
  if (id.includes(t)) return true;
  let ti = 0;
  for (let i = 0; i < id.length && ti < t.length; i += 1) {
    if (id[i] === t[ti]) ti += 1;
  }
  return ti === t.length;
}

/**
 * Family key for grouping: the leading identifier segment before the first
 * '-', '_' or '/' (e.g. "Qwen3-VL-8B" → "qwen3", "org/model" → "org").
 * Falls back to the whole id, then "other".
 */
export function familyOf(modelId: string): string {
  const clean = modelId.replace(/^\/+/, "");
  const seg = clean.split(/[-_\/]/)[0];
  return (seg || "other").toLowerCase();
}

export interface VisibleWindow {
  start: number;
  end: number;
  padTop: number;
  padBottom: number;
}

/**
 * Pure windowing math: given the scroll offset and viewport height, return
 * the [start, end) row range plus spacer heights. Exposed for unit tests.
 */
export function computeVisibleWindow(
  scrollTop: number,
  viewportHeight: number,
  count: number,
  rowHeight = ROW_HEIGHT_PX,
  overscan = OVERSCAN_ROWS,
): VisibleWindow {
  const first = Math.max(0, Math.floor(Math.max(0, scrollTop) / rowHeight) - overscan);
  const visible = Math.ceil(Math.max(0, viewportHeight) / rowHeight) + overscan * 2;
  const last = Math.min(count, first + visible);
  return {
    start: first,
    end: last,
    padTop: first * rowHeight,
    padBottom: Math.max(0, (count - last) * rowHeight),
  };
}

type RowModel =
  | { kind: "group"; family: string; count: number; collapsed: boolean }
  | { kind: "entry"; entry: CatalogDirectoryEntry };

interface CatalogDirectoryProps {
  entries: readonly CatalogDirectoryEntry[];
  /** Invoked when a row is clicked — parent performs the fly-to. */
  onSelect: (entry: CatalogDirectoryEntry) => void;
  onClose: () => void;
  className?: string;
}

export function CatalogDirectory({
  entries,
  onSelect,
  onClose,
  className = "",
}: CatalogDirectoryProps) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(DEFAULT_PAGE_SIZE);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(320);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Measure the scroll viewport once mounted (and on resize) so the
  // virtualization window tracks the real container size.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setViewportHeight(el.clientHeight || 320);
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const filtered = useMemo(
    () => entries.filter((e) => fuzzyMatch(e.modelId, query)),
    [entries, query],
  );

  // Reset paging whenever the query changes so "top-N" always applies.
  useEffect(() => {
    setVisibleCount(DEFAULT_PAGE_SIZE);
    setScrollTop(0);
    const el = scrollRef.current;
    if (el) el.scrollTop = 0;
  }, [query]);

  const groups = useMemo(() => {
    const map = new Map<string, CatalogDirectoryEntry[]>();
    for (const e of filtered) {
      const f = familyOf(e.modelId);
      const bucket = map.get(f);
      if (bucket) bucket.push(e);
      else map.set(f, [e]);
    }
    return [...map.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .map(([family, list]) => ({ family, list }));
  }, [filtered]);

  // Flatten expanded groups into a uniform-height row model; visibleCount
  // caps the number of *entry* rows (group headers are free).
  const { rowModel, shownEntries } = useMemo(() => {
    const rows: RowModel[] = [];
    let count = 0;
    for (const g of groups) {
      const isCollapsed = collapsed.has(g.family);
      rows.push({
        kind: "group",
        family: g.family,
        count: g.list.length,
        collapsed: isCollapsed,
      });
      if (isCollapsed) continue;
      for (const e of g.list) {
        if (count >= visibleCount) break;
        rows.push({ kind: "entry", entry: e });
        count += 1;
      }
    }
    return { rowModel: rows, shownEntries: count };
  }, [groups, collapsed, visibleCount]);

  const win = computeVisibleWindow(
    scrollTop,
    viewportHeight,
    rowModel.length,
  );

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (el) setScrollTop(el.scrollTop);
  }, []);

  const toggleGroup = useCallback((family: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(family)) next.delete(family);
      else next.add(family);
      return next;
    });
  }, []);

  const hasMore = shownEntries < filtered.length;

  return (
    <aside
      className={`flex w-[min(calc(100%-1.5rem),22rem)] max-h-[60dvh] flex-col overflow-hidden rounded border border-white/20 bg-[#0a1b16]/88 shadow-2xl backdrop-blur-md font-mono ${className}`}
      aria-label={t("browse.directory.aria")}
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="font-mono text-xs font-bold text-white">
            {query
              ? t("browse.directory.matches", { count: filtered.length })
              : t("browse.directory.title")}
          </div>
          <div className="font-mono text-[10px] text-slate-300">
            {t("browse.directory.hint")}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded border border-white/15 bg-white/5 p-1 text-slate-300 hover:text-white cursor-pointer"
          aria-label={t("browse.directory.hide")}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="border-b border-white/10 px-3 py-2">
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("browse.directory.filterPlaceholder")}
            aria-label={t("browse.directory.filterAria")}
            className="w-full rounded border border-white/15 bg-black/35 pl-8 pr-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none"
          />
        </div>
      </div>

      {/* Virtualized scroll viewport — only rows inside the window are rendered */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        data-testid="directory-scroll"
        className="overflow-y-auto"
      >
        <div style={{ height: win.padTop + rowModel.length * ROW_HEIGHT_PX + win.padBottom }}>
          <div style={{ transform: `translateY(${win.padTop}px)` }}>
            {rowModel.slice(win.start, win.end).map((row, i) => {
              const rowIndex = win.start + i;
              if (row.kind === "group") {
                return (
                  <button
                    key={`g:${row.family}:${rowIndex}`}
                    type="button"
                    onClick={() => toggleGroup(row.family)}
                    style={{ height: ROW_HEIGHT_PX }}
                    className="w-full flex items-center gap-2 px-3.5 bg-white/5 text-left font-mono text-[10px] uppercase tracking-widest text-slate-300 hover:text-white cursor-pointer"
                    aria-expanded={!row.collapsed}
                    data-testid={`group-${row.family}`}
                  >
                    {row.collapsed ? (
                      <ChevronRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-3 h-3 shrink-0" aria-hidden="true" />
                    )}
                    <span className="flex-1 truncate">{row.family}</span>
                    <span className="text-emerald-300 tabular-nums">{row.count}</span>
                  </button>
                );
              }
              const e = row.entry;
              return (
                <button
                  key={e.key}
                  type="button"
                  onClick={() => onSelect(e)}
                  style={{ height: ROW_HEIGHT_PX }}
                  className="w-full flex items-center justify-between gap-2 px-3.5 text-left font-mono text-[11px] text-slate-200 hover:bg-white/5 cursor-pointer"
                  data-testid="directory-row"
                  title={e.modelId}
                >
                  <span className="truncate">{e.label}</span>
                  <span className="shrink-0 text-emerald-300 tabular-nums text-[10px]">
                    {tCount("browse.directory.archives", e.leafCount)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        {filtered.length === 0 && (
          <div className="px-3.5 py-6 text-center font-mono text-xs text-slate-300">
            {t("browse.directory.empty")}
          </div>
        )}
      </div>

      {hasMore && (
        <button
          type="button"
          onClick={() => setVisibleCount((c) => c + DEFAULT_PAGE_SIZE)}
          className="border-t border-white/10 px-3.5 py-2 font-mono text-[11px] text-emerald-300 hover:text-white hover:bg-white/5 cursor-pointer"
          data-testid="directory-show-more"
        >
          {t("browse.directory.showMore", { shown: shownEntries, total: filtered.length })}
        </button>
      )}
    </aside>
  );
}

export default CatalogDirectory;