/**
 * Visual How-To Guides (`/guides` & `/guides/:slug`).
 * Category filter + instant search hub, interactive client/runtime tabs,
 * copyable command blocks, theme-aware inline SVG diagrams, and Prev/Next nav.
 */
import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Info,
  Link2,
  Search as SearchIcon,
  ShieldCheck,
  Terminal,
  X,
} from "lucide-react";
import {
  findGuide,
  GUIDE_CATEGORIES,
  GUIDES,
  type GuideCategory,
  type GuideCommand,
  type GuideItem,
  type GuideTab,
} from "../lib/guides";
import GuideDiagram from "../components/GuideDiagram";
import { Badge, Button, Panel } from "../components/ui";

/** Safely render inline `code` and **bold** spans without dangerouslySetInnerHTML. */
function RichInline({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
          return (
            <code
              key={i}
              className="rounded border border-edge bg-panel-subtle px-1.5 py-0.5 font-mono text-[0.9em] text-ink"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return (
            <strong key={i} className="font-semibold text-ink">
              {part.slice(2, -2)}
            </strong>
          );
        }
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}

function CommandBlock({ cmd, note }: GuideCommand) {
  const [copied, setCopied] = useState(false);
  const isUrl = /^https?:\/\/|^ws:\/\/|^wss:\/\//.test(cmd.trim()) && !cmd.includes("\n") && !cmd.includes(" ");

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard denied */
    }
  };

  return (
    <div className="rounded border border-edge-strong bg-panel-subtle overflow-hidden">
      <div className="flex items-start justify-between gap-2 px-3.5 py-2.5">
        <pre className="flex-1 min-w-0 overflow-x-auto font-mono text-xs text-ink leading-relaxed whitespace-pre-wrap break-all">
          <code>
            {isUrl ? (
              cmd.startsWith("http") ? (
                <a
                  href={cmd}
                  target={cmd.startsWith("https://nostrface.co/") ? undefined : "_blank"}
                  rel={cmd.startsWith("https://nostrface.co/") ? undefined : "noopener noreferrer"}
                  className="text-primary hover:underline"
                >
                  {cmd}
                </a>
              ) : (
                cmd
              )
            ) : (
              cmd
            )}
          </code>
        </pre>
        <button
          type="button"
          onClick={onCopy}
          className="shrink-0 inline-flex items-center gap-1 rounded border border-edge bg-panel px-2.5 py-1 font-mono text-[11px] font-semibold text-ink-dim hover:border-primary hover:text-primary transition-colors cursor-pointer"
          title="Copy command"
        >
          {copied ? (
            <Check className="w-3 h-3 text-ok" aria-hidden="true" />
          ) : (
            <Copy className="w-3 h-3" aria-hidden="true" />
          )}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {note && (
        <div className="border-t border-edge/80 bg-panel px-3.5 py-1.5 font-mono text-[11px] text-ink-faint">
          {note}
        </div>
      )}
    </div>
  );
}

function TabGroup({ tabs }: { tabs: GuideTab[] }) {
  const [activeId, setActiveId] = useState(tabs[0]?.id ?? "");
  useEffect(() => {
    if (!tabs.some((t) => t.id === activeId)) {
      setActiveId(tabs[0]?.id ?? "");
    }
  }, [tabs, activeId]);

  const current = tabs.find((t) => t.id === activeId) ?? tabs[0];
  if (!current) return null;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5 flex-wrap" role="tablist">
        {tabs.map((tab) => {
          const active = tab.id === current.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveId(tab.id)}
              className={`rounded border px-3 py-1.5 font-mono text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? "border-primary bg-primary text-on-primary"
                  : "border-edge-strong bg-panel-subtle text-ink-dim hover:border-primary hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="space-y-2.5">
        {current.description && (
          <p className="text-xs sm:text-sm text-ink-dim leading-relaxed">
            <RichInline text={current.description} />
          </p>
        )}
        {current.commands.map((c, idx) => (
          <CommandBlock key={`${current.id}-${idx}`} cmd={c.cmd} note={c.note} />
        ))}
      </div>
    </div>
  );
}

function GuideDetailView({ guide }: { guide: GuideItem }) {
  const [copiedLink, setCopiedLink] = useState(false);

  const idx = GUIDES.findIndex((g) => g.slug === guide.slug);
  const prev = idx > 0 ? GUIDES[idx - 1] : null;
  const next = idx >= 0 && idx < GUIDES.length - 1 ? GUIDES[idx + 1] : null;

  useEffect(() => {
    document.title = `${guide.title} — NostrFace Guides`;
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [guide.slug, guide.title]);

  const copyShareUrl = async () => {
    try {
      const url = `${window.location.origin}/guides/${guide.slug}`;
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1500);
    } catch {
      /* denied */
    }
  };

  return (
    <main className="mx-auto max-w-[980px] px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Breadcrumb + Share */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <Link
          to="/guides"
          className="inline-flex items-center gap-1.5 font-mono text-xs text-primary hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          All Guides
        </Link>
        <div className="flex items-center gap-2">
          <Badge tone="verified">{guide.badge}</Badge>
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-ink-faint">
            <Clock className="w-3 h-3" aria-hidden="true" />
            {guide.readTime} read
          </span>
          <Button variant="secondary" size="sm" onClick={copyShareUrl}>
            {copiedLink ? (
              <Check className="w-3 h-3 text-ok" aria-hidden="true" />
            ) : (
              <Link2 className="w-3 h-3" aria-hidden="true" />
            )}
            {copiedLink ? "Link Copied" : "Share"}
          </Button>
        </div>
      </div>

      {/* Hero */}
      <header className="space-y-3">
        <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-ink">
          {guide.title}
        </h1>
        <p className="text-sm sm:text-base text-ink-dim leading-relaxed max-w-3xl">
          {guide.summary}
        </p>
        <div className="flex items-center gap-1.5 flex-wrap pt-1">
          {guide.highlights.map((chip) => (
            <span
              key={chip}
              className="rounded border border-edge bg-panel-subtle px-2.5 py-0.5 font-mono text-[11px] text-ink-dim"
            >
              {chip}
            </span>
          ))}
        </div>
      </header>

      {/* Architecture Diagram */}
      <GuideDiagram slug={guide.slug} caption={guide.diagramCaption} />

      {/* Steps */}
      <div className="space-y-5">
        {guide.steps.map((step, i) => (
          <Panel key={i} className="p-5 sm:p-6 space-y-4">
            <div className="space-y-1.5">
              <h2 className="font-display text-lg sm:text-xl font-bold text-ink">
                {step.title}
              </h2>
              <p className="text-sm text-ink-dim leading-relaxed">
                <RichInline text={step.body} />
              </p>
            </div>

            {step.tabs && step.tabs.length > 0 && <TabGroup tabs={step.tabs} />}

            {step.commands && step.commands.length > 0 && (
              <div className="space-y-2.5">
                {step.commands.map((c, j) => (
                  <CommandBlock key={j} cmd={c.cmd} note={c.note} />
                ))}
              </div>
            )}

            {step.callout && (
              <div
                className={`rounded border px-4 py-3 flex items-start gap-2.5 text-xs leading-relaxed ${
                  step.callout.tone === "ok"
                    ? "border-ok/40 bg-ok-tint/50 text-ink"
                    : step.callout.tone === "warn"
                      ? "border-warn/45 bg-warn-tint/60 text-ink"
                      : "border-info/40 bg-info-tint/50 text-ink"
                }`}
              >
                {step.callout.tone === "ok" ? (
                  <ShieldCheck className="w-4 h-4 text-ok shrink-0 mt-0.5" aria-hidden="true" />
                ) : step.callout.tone === "warn" ? (
                  <AlertTriangle className="w-4 h-4 text-warn shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <Info className="w-4 h-4 text-info shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <div className="space-y-0.5">
                  <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink">
                    {step.callout.title}
                  </div>
                  <p className="text-ink-dim">
                    <RichInline text={step.callout.body} />
                  </p>
                </div>
              </div>
            )}
          </Panel>
        ))}
      </div>

      {/* Quick Reference Table */}
      {guide.quickRef && guide.quickRef.length > 0 && (
        <Panel className="p-5 sm:p-6 space-y-3">
          <h2 className="font-display text-lg font-bold text-ink">
            {guide.quickRefTitle ?? "Quick Reference"}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {guide.quickRef.map((row) => (
              <div
                key={row.flag}
                className="rounded border border-edge bg-panel-subtle p-3 space-y-1"
              >
                <code className="font-mono text-xs font-semibold text-primary break-all">
                  {row.flag}
                </code>
                <p className="font-mono text-[11px] text-ink-dim leading-relaxed">
                  {row.description}
                </p>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {/* Primary Action Strip */}
      <Panel className="p-5 border-primary/40 flex items-center justify-between gap-4 flex-wrap">
        <div className="space-y-1">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-primary">
            NEXT STEP
          </div>
          <div className="font-display text-base sm:text-lg font-bold text-ink">
            Ready to try this live on NostrFace?
          </div>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <Link
            to={guide.cta.to}
            className="ow-btn-primary inline-flex items-center gap-1.5 rounded bg-primary px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover"
          >
            {guide.cta.label}
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
          <Link
            to="/cli"
            className="ow-btn-secondary inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel-subtle px-3.5 py-2 font-mono text-xs font-semibold text-ink hover:border-primary hover:text-primary"
          >
            <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
            CLI / Node Hub
          </Link>
        </div>
      </Panel>

      {/* Prev / Next Navigation */}
      <nav
        aria-label="Adjacent guides"
        className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2"
      >
        {prev ? (
          <Link
            to={`/guides/${prev.slug}`}
            className="group rounded border border-edge bg-panel p-4 hover:border-primary transition-colors space-y-1"
          >
            <div className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-widest text-ink-faint group-hover:text-primary">
              <ArrowLeft className="w-3 h-3" aria-hidden="true" />
              Previous Guide
            </div>
            <div className="font-display text-sm font-bold text-ink group-hover:text-primary">
              {prev.title}
            </div>
          </Link>
        ) : (
          <div />
        )}
        {next ? (
          <Link
            to={`/guides/${next.slug}`}
            className="group rounded border border-edge bg-panel p-4 hover:border-primary transition-colors space-y-1 sm:text-right"
          >
            <div className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-widest text-ink-faint group-hover:text-primary sm:justify-end">
              Next Guide
              <ArrowRight className="w-3 h-3" aria-hidden="true" />
            </div>
            <div className="font-display text-sm font-bold text-ink group-hover:text-primary">
              {next.title}
            </div>
          </Link>
        ) : (
          <div />
        )}
      </nav>
    </main>
  );
}

function GuidesHubView() {
  const [params, setParams] = useSearchParams();
  const catRaw = (params.get("cat") ?? "all") as GuideCategory;
  const activeCat: GuideCategory = GUIDE_CATEGORIES.some((c) => c.id === catRaw)
    ? catRaw
    : "all";
  const query = params.get("q") ?? "";

  useEffect(() => {
    document.title = "Visual Guides — NostrFace";
  }, []);

  const setFilter = (patch: { cat?: GuideCategory; q?: string }) => {
    const next = new URLSearchParams(params);
    const nextCat = patch.cat !== undefined ? patch.cat : activeCat;
    const nextQ = patch.q !== undefined ? patch.q : query;
    if (nextCat !== "all") next.set("cat", nextCat);
    else next.delete("cat");
    if (nextQ.trim()) next.set("q", nextQ);
    else next.delete("q");
    setParams(next, { replace: true });
  };

  const visibleGuides = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GUIDES.filter((g) => {
      if (activeCat !== "all" && g.category !== activeCat) return false;
      if (!q) return true;
      const haystack = [
        g.title,
        g.summary,
        g.badge,
        g.slug,
        ...g.highlights,
        ...g.steps.map((s) => `${s.title} ${s.body}`),
      ]
        .join(" ")
        .toLowerCase();
      return q.split(/\s+/).every((tok) => haystack.includes(tok));
    });
  }, [activeCat, query]);

  return (
    <main className="mx-auto max-w-[1280px] px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <header className="flex items-end justify-between gap-4 flex-wrap">
        <div className="space-y-1.5 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            NOSTRFACE // VISUAL HOW-TO GUIDES
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink">
            Step-by-Step Guides
          </h1>
          <p className="text-sm sm:text-base text-ink-dim leading-relaxed">
            Focused, copy-paste workflows for pulling open weights, dropping into Python/vLLM/Ollama, zero-copy cross-seeding, verifying Nostr signatures, and running censorship-proof infrastructure.
          </p>
        </div>
        <Link
          to="/cli"
          className="inline-flex items-center gap-1.5 font-mono text-xs text-primary hover:underline"
        >
          Interactive CLI / Node setup →
        </Link>
      </header>

      {/* Category Filter + Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap" role="tablist" aria-label="Guide categories">
          {GUIDE_CATEGORIES.map((cat) => {
            const active = activeCat === cat.id;
            const count =
              cat.id === "all"
                ? GUIDES.length
                : GUIDES.filter((g) => g.category === cat.id).length;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter({ cat: cat.id })}
                className={`rounded border px-3 py-1.5 font-mono text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? "border-primary bg-primary text-on-primary"
                    : "border-edge-strong bg-panel text-ink-dim hover:border-primary hover:text-ink"
                }`}
              >
                {cat.label}{" "}
                <span className={active ? "opacity-80" : "text-ink-faint"}>({count})</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <SearchIcon
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-faint"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setFilter({ q: e.target.value })}
            placeholder="Filter guides (vllm, gguf, tor, zap…)"
            aria-label="Filter guides"
            className="w-full rounded border border-edge-strong bg-panel pl-8 pr-8 py-1.5 font-mono text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-primary"
          />
          {query && (
            <button
              type="button"
              onClick={() => setFilter({ q: "" })}
              aria-label="Clear guide filter"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-ink-faint hover:text-ink cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Cards Grid */}
      {visibleGuides.length === 0 ? (
        <Panel className="p-8 text-center font-mono text-xs text-ink-dim space-y-3">
          <p>No guides match &ldquo;{query}&rdquo;.</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setFilter({ cat: "all", q: "" })}
          >
            Show all {GUIDES.length} guides
          </Button>
        </Panel>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleGuides.map((g) => (
            <Link
              key={g.slug}
              to={`/guides/${g.slug}`}
              className="group rounded border border-edge bg-panel p-5 flex flex-col justify-between gap-4 hover:border-primary transition-colors"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="verified">{g.badge}</Badge>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-ink-faint">
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    {g.readTime}
                  </span>
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-display text-lg font-bold text-ink group-hover:text-primary transition-colors leading-snug">
                    {g.title}
                  </h2>
                  <p className="text-xs sm:text-[13px] text-ink-dim leading-relaxed">
                    {g.summary}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  {g.highlights.map((chip) => (
                    <span
                      key={chip}
                      className="rounded border border-edge bg-panel-subtle px-2 py-0.5 font-mono text-[10px] text-ink-faint"
                    >
                      {chip}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-edge/70 flex items-center justify-between font-mono text-xs font-semibold text-primary">
                <span>Read guide</span>
                <ArrowRight
                  className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </div>
            </Link>
          ))}
        </div>
      )}

      {/* Reference Docs Banner */}
      <Panel className="p-5 bg-panel-subtle flex items-center justify-between gap-4 flex-wrap">
        <div className="space-y-1">
          <div className="font-display text-base font-bold text-ink">
            Looking for raw protocol specs or AI agent setup docs?
          </div>
          <p className="font-mono text-xs text-ink-dim">
            Read the auditable Markdown node guide, Packing Standard v1.1 interop spec, or explore live swarms in 3D.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <a
            href="https://github.com/nostrface/nostrface/blob/main/docs/node-setup.md"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel px-3 py-1.5 font-mono text-xs font-semibold text-ink hover:border-primary hover:text-primary transition-colors"
          >
            docs/node-setup.md
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
          <Link
            to="/discover/3d"
            className="inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel px-3 py-1.5 font-mono text-xs font-semibold text-ink hover:border-primary hover:text-primary transition-colors"
          >
            3D Model Forest →
          </Link>
        </div>
      </Panel>
    </main>
  );
}

export default function Guides() {
  const { slug } = useParams();
  if (!slug) {
    return <GuidesHubView />;
  }
  const guide = findGuide(slug);
  if (!guide) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center space-y-4">
        <div className="font-mono text-xs uppercase tracking-widest text-primary">
          GUIDE NOT FOUND
        </div>
        <h1 className="font-display text-2xl font-bold text-ink">
          No guide found for &ldquo;{slug}&rdquo;
        </h1>
        <p className="font-mono text-xs text-ink-dim">
          Browse all {GUIDES.length} visual NostrFace guides for pulling, inference, seeding, and Nostr verification.
        </p>
        <Link
          to="/guides"
          className="ow-btn-primary inline-flex items-center gap-1.5 rounded bg-primary px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Back to Guides
        </Link>
      </main>
    );
  }
  return <GuideDetailView guide={guide} />;
}
