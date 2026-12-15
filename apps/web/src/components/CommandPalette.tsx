/**
 * Global Command & Search Palette — opens anywhere via `/` or `Cmd+K` / `Ctrl+K`
 * (or the TopNavBar search button). Instant client-side search across all live
 * indexed models, datasets, infohashes, and NostrFace routes.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  BookOpen,
  Box,
  Compass,
  CornerDownLeft,
  Database,
  Heart,
  Orbit,
  Search as SearchIcon,
  Settings,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import { GUIDES } from "../lib/guides";
import { useModelFeed, useSwarmHealth } from "../lib/feed";
import { resolveHealth } from "../lib/health";
import { shouldHideAuthor, useSocialGraph } from "../lib/socialGraph";
import { humanSize } from "../lib/format";

export const OPEN_COMMAND_PALETTE_EVENT = "nostrface:open-palette";

export function openCommandPalette(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_COMMAND_PALETTE_EVENT));
  }
}

interface PaletteItem {
  id: string;
  group: "models" | "pages" | "search";
  title: string;
  subtitle: string;
  to: string;
  meta?: string;
  seeders?: number;
  health?: "immortal" | "vulnerable" | "endangered" | null;
  badge?: string;
  icon: ReactNode;
}

const PAGE_SHORTCUTS: {
  id: string;
  title: string;
  subtitle: string;
  to: string;
  keywords: string;
  icon: ReactNode;
}[] = [
  {
    id: "page:3d",
    title: "3D Swarm Galaxy",
    subtitle: "Interactive WebGL topology of live peer swarms",
    to: "/swarm/3d",
    keywords: "3d galaxy webgl topology map swarm orbit",
    icon: <Orbit className="w-4 h-4 text-primary" aria-hidden="true" />,
  },
  {
    id: "page:discover",
    title: "Discover Archives",
    subtitle: "Browse all indexed models and datasets",
    to: "/discover",
    keywords: "discover catalog browse models datasets",
    icon: <Compass className="w-4 h-4 text-info" aria-hidden="true" />,
  },
  {
    id: "page:swarm",
    title: "Swarm Health & Pledge",
    subtitle: "Survival breakdown, endangered swarms, pledge disk",
    to: "/swarm",
    keywords: "swarm health seeders endangered pledge",
    icon: <Activity className="w-4 h-4 text-ok" aria-hidden="true" />,
  },
  {
    id: "page:cli",
    title: "CLI, Docker & nf pledge",
    subtitle: "Install nf CLI, Docker 1-liner, autopilot seeder, relays",
    to: "/cli",
    keywords: "cli install docker pledge cross-seed relay node nip05",
    icon: <Terminal className="w-4 h-4 text-primary" aria-hidden="true" />,
  },
  {
    id: "page:guides",
    title: "Visual How-To Guides",
    subtitle: "Step-by-step guides for pulling, vLLM, Ollama, cross-seeding & Nostr",
    to: "/guides",
    keywords: "guides docs tutorial howto quickstart python vllm ollama gguf cross-seed verify seedbox nas relay tor nsite",
    icon: <BookOpen className="w-4 h-4 text-primary" aria-hidden="true" />,
  },
  ...GUIDES.map((g) => ({
    id: `guide:${g.slug}`,
    title: `Guide: ${g.title}`,
    subtitle: g.summary,
    to: `/guides/${g.slug}`,
    keywords: `guide ${g.slug} ${g.badge} ${g.category} ${g.highlights.join(" ")}`.toLowerCase(),
    icon: <BookOpen className="w-4 h-4 text-info" aria-hidden="true" />,
  })),
  {
    id: "page:publish",
    title: "Publish Signed Release",
    subtitle: "Sign and broadcast a kind:2003 model or dataset",
    to: "/publish",
    keywords: "publish upload sign nostr kind 2003",
    icon: <Upload className="w-4 h-4 text-ink-dim" aria-hidden="true" />,
  },
  {
    id: "page:donate",
    title: "Donate / Sponsor Seedboxes",
    subtitle: "Fund 24/7 seedbox storage, relays, and Tor mirrors",
    to: "/donate",
    keywords: "donate sponsor seedbox support monero bitcoin",
    icon: <Heart className="w-4 h-4 text-danger" aria-hidden="true" />,
  },
  {
    id: "page:settings",
    title: "Settings & Relays",
    subtitle: "Configure Nostr relays, NIP-07 keys, Web of Trust",
    to: "/settings",
    keywords: "settings relays keys npub nsec theme wot",
    icon: <Settings className="w-4 h-4 text-ink-dim" aria-hidden="true" />,
  },
];

function isEditableElement(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  return false;
}

export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();
  const location = useLocation();

  const { models } = useModelFeed();
  const { index } = useSwarmHealth();
  const sg = useSocialGraph();

  // Close on route change
  useEffect(() => {
    setOpen(false);
  }, [location.pathname, location.search]);

  // Global keyboard shortcuts: `/` (outside inputs) and `Cmd+K` / `Ctrl+K` (anywhere)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
        return;
      }
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !open &&
        !isEditableElement(e.target)
      ) {
        e.preventDefault();
        setOpen(true);
        return;
      }
      if (e.key === "Escape" && open) {
        e.preventDefault();
        setOpen(false);
      }
    };
    const onCustomOpen = () => setOpen(true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, onCustomOpen);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, onCustomOpen);
    };
  }, [open]);

  // Focus input & lock body scroll when open
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIdx(0);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      cancelAnimationFrame(raf);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Deduplicated catalog rows
  const catalog = useMemo(() => {
    if (!open) return [];
    const seen = new Set<string>();
    const out = [];
    for (const m of models) {
      if (shouldHideAuthor(m.event.pubkey)) continue;
      const k = m.infoHashHex.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ m, health: resolveHealth(m, index) });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, models, index, sg.version]);

  const items = useMemo<PaletteItem[]>(() => {
    if (!open) return [];
    const q = query.trim().toLowerCase();
    const tokens = q.split(/\s+/).filter(Boolean);
    const out: PaletteItem[] = [];

    if (tokens.length === 0) {
      const top = [...catalog]
        .sort((a, b) => b.health.seeders - a.health.seeders || b.m.totalSize - a.m.totalSize)
        .slice(0, 5);
      for (const { m, health } of top) {
        out.push({
          id: `m:${m.infoHashHex}`,
          group: "models",
          title: m.title,
          subtitle: m.modelId,
          to: `/model/${m.infoHashHex}`,
          meta: m.totalSize > 0 ? humanSize(m.totalSize) : undefined,
          seeders: health.seeders,
          health: health.health,
          badge: m.formats[0] ?? m.type,
          icon:
            m.type === "dataset" ? (
              <Database className="w-4 h-4 text-info shrink-0" aria-hidden="true" />
            ) : (
              <Box className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
            ),
        });
      }
      for (const p of PAGE_SHORTCUTS) {
        out.push({
          id: p.id,
          group: "pages",
          title: p.title,
          subtitle: p.subtitle,
          to: p.to,
          icon: p.icon,
        });
      }
      return out;
    }

    // Score & filter models/datasets
    const scored: { score: number; m: (typeof catalog)[number]["m"]; health: (typeof catalog)[number]["health"] }[] = [];
    for (const row of catalog) {
      const { m, health } = row;
      const idLow = m.modelId.toLowerCase();
      const titleLow = m.title.toLowerCase();
      const hashLow = m.infoHashHex.toLowerCase();
      const v2Low = (m.infoHashV2 ?? "").toLowerCase();
      const hay = `${idLow} ${titleLow} ${hashLow} ${v2Low} ${(m.architecture ?? "").toLowerCase()} ${(m.license ?? "").toLowerCase()} ${m.formats.join(" ").toLowerCase()} ${m.type}`;
      if (!tokens.every((t) => hay.includes(t))) continue;

      let score = 0;
      if (hashLow === q || v2Low === q) score += 1000;
      else if (hashLow.startsWith(q)) score += 500;
      if (idLow === q || titleLow === q) score += 400;
      else if (titleLow.startsWith(q) || idLow.startsWith(q)) score += 200;
      else if (idLow.includes(q)) score += 80;
      score += Math.min(120, health.seeders * 4);
      scored.push({ score, m, health });
    }

    scored.sort(
      (a, b) =>
        b.score - a.score ||
        b.health.seeders - a.health.seeders ||
        b.m.totalSize - a.m.totalSize,
    );

    for (const { m, health } of scored.slice(0, 8)) {
      out.push({
        id: `m:${m.infoHashHex}`,
        group: "models",
        title: m.title,
        subtitle: m.modelId,
        to: `/model/${m.infoHashHex}`,
        meta: m.totalSize > 0 ? humanSize(m.totalSize) : undefined,
        seeders: health.seeders,
        health: health.health,
        badge: m.formats[0] ?? m.type,
        icon:
          m.type === "dataset" ? (
            <Database className="w-4 h-4 text-info shrink-0" aria-hidden="true" />
          ) : (
            <Box className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
          ),
      });
    }

    // Matching page shortcuts
    for (const p of PAGE_SHORTCUTS) {
      const hay = `${p.title} ${p.subtitle} ${p.keywords}`.toLowerCase();
      if (tokens.every((t) => hay.includes(t))) {
        out.push({
          id: p.id,
          group: "pages",
          title: p.title,
          subtitle: p.subtitle,
          to: p.to,
          icon: p.icon,
        });
      }
    }

    // Always offer full faceted search for the raw query
    out.push({
      id: "action:full-search",
      group: "search",
      title: `Search all archives for "${query.trim()}"`,
      subtitle: "Open full faceted search with format, license, and health filters",
      to: `/search?q=${encodeURIComponent(query.trim())}`,
      icon: <SearchIcon className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />,
    });

    return out;
  }, [open, query, catalog]);

  // Clamp active index when result count changes
  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  // Keep active row scrolled into view
  useEffect(() => {
    if (!open) return;
    const container = listRef.current;
    const el = container?.querySelector<HTMLElement>(`[data-idx="${activeIdx}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIdx, open]);

  if (!open) return null;

  const selectItem = (item: PaletteItem | undefined) => {
    if (!item) return;
    setOpen(false);
    navigate(item.to);
  };

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || (e.ctrlKey && e.key.toLowerCase() === "n")) {
      e.preventDefault();
      if (items.length > 0) setActiveIdx((i) => (i + 1) % items.length);
    } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key.toLowerCase() === "p")) {
      e.preventDefault();
      if (items.length > 0) setActiveIdx((i) => (i - 1 + items.length) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey && query.trim()) {
        setOpen(false);
        navigate(`/search?q=${encodeURIComponent(query.trim())}`);
      } else {
        selectItem(items[activeIdx] ?? items[0]);
      }
    }
  };

  const isMac =
    typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-3 sm:px-4 pt-[10vh] sm:pt-[12vh] bg-black/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Global search palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="w-full max-w-2xl rounded-md border border-primary/45 bg-panel shadow-[0_24px_80px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col max-h-[76vh]">
        {/* Terminal input header */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-edge bg-panel-subtle">
          <span className="font-mono text-sm font-bold text-primary select-none">&gt;</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="Search models, datasets, infohashes, or jump to a page…"
            aria-label="Search models, datasets, infohashes, or pages"
            className="flex-1 min-w-0 bg-transparent font-mono text-sm text-ink placeholder:text-ink-faint focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              className="rounded px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink-faint hover:text-ink cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="inline-flex items-center justify-center rounded border border-edge bg-panel p-1 text-ink-faint hover:border-edge-strong hover:text-ink cursor-pointer"
            aria-label="Close search palette"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable results */}
        <div ref={listRef} className="overflow-y-auto divide-y divide-edge/50" role="listbox">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center font-mono text-xs text-ink-faint">
              No matching archives yet.
            </div>
          ) : (
            items.map((item, idx) => {
              const prevGroup = idx > 0 ? items[idx - 1].group : null;
              const showGroupHeader = item.group !== prevGroup;
              const groupLabel =
                item.group === "models"
                  ? query.trim()
                    ? "Matching Models & Datasets"
                    : "Top Active Swarms"
                  : item.group === "pages"
                    ? "Navigate"
                    : "Full Catalog Search";
              const active = idx === activeIdx;
              const seederTone =
                item.health === "immortal"
                  ? "text-ok"
                  : item.health === "vulnerable"
                    ? "text-warn"
                    : item.seeders && item.seeders > 0
                      ? "text-danger"
                      : "text-info";

              return (
                <div key={item.id}>
                  {showGroupHeader && (
                    <div className="px-4 py-1.5 bg-panel-subtle/70 font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                      {groupLabel}
                    </div>
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    data-idx={idx}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => selectItem(item)}
                    className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      active
                        ? "bg-primary-tint/70 text-ink"
                        : "hover:bg-panel-elevated/60 text-ink-dim"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {item.icon}
                      <div className="min-w-0">
                        <div
                          className={`font-display text-sm font-semibold truncate ${
                            active ? "text-primary" : "text-ink"
                          }`}
                        >
                          {item.title}
                        </div>
                        <div className="font-mono text-[11px] text-ink-faint truncate">
                          {item.subtitle}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] tabular-nums">
                      {item.badge && (
                        <span className="hidden sm:inline-block rounded border border-edge bg-panel-subtle px-1.5 py-0.5 text-[10px] uppercase text-ink-faint">
                          {item.badge}
                        </span>
                      )}
                      {item.meta && <span className="text-ink-dim">{item.meta}</span>}
                      {item.seeders !== undefined && (
                        <span className={`font-semibold ${seederTone}`}>
                          {item.seeders > 0 ? `${item.seeders}s` : "WS"}
                        </span>
                      )}
                      {active && (
                        <CornerDownLeft className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                      )}
                    </div>
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Footer key hints */}
        <div className="px-4 py-2 border-t border-edge bg-panel-subtle flex items-center justify-between gap-3 flex-wrap font-mono text-[10px] text-ink-faint">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-edge-strong bg-panel px-1 py-0.5 text-ink-dim">↑↓</kbd>{" "}
              navigate
            </span>
            <span>
              <kbd className="rounded border border-edge-strong bg-panel px-1 py-0.5 text-ink-dim">↵</kbd>{" "}
              open
            </span>
            <span>
              <kbd className="rounded border border-edge-strong bg-panel px-1 py-0.5 text-ink-dim">esc</kbd>{" "}
              close
            </span>
          </div>
          <span>
            <kbd className="rounded border border-edge-strong bg-panel px-1 py-0.5 text-ink-dim">/</kbd>{" "}
            or{" "}
            <kbd className="rounded border border-edge-strong bg-panel px-1 py-0.5 text-ink-dim">
              {isMac ? "⌘K" : "Ctrl+K"}
            </kbd>{" "}
            anywhere
          </span>
        </div>
      </div>
    </div>
  );
}
