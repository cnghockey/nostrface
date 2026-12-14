/**
 * Swarm — OpenWeights v2 Terminal Archive.
 * Real-time catalog survival from signed kind-2005 tracker-scrape events.
 * Includes: Trusted+claimed / Trusted only toggle, 5 real KPI tiles,
 * survival breakdown stacked bar + 4 clickable bucket tiles, most-endangered table,
 * catalog-by-format breakdown (real data), and interactive Pledge Disk calculator.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  Box,
  Check,
  Copy,
  Database,
  HardDrive,
  Radio,
  ShieldCheck,
} from "lucide-react";
import { HEALTH_THRESHOLDS } from "@nostrface/core";
import { useModelFeed, useSwarmHealth } from "../lib/feed";
import { shouldHideAuthor, useSocialGraph } from "../lib/socialGraph";
import { resolveHealth } from "../lib/health";
import { GIB } from "../lib/facets";
import {
  Badge,
  CopyCommand,
  LoadingLine,
  Panel,
  Segmented,
  StatTile,
} from "../components/ui";
import { TypeBadge } from "../components/HealthBadge";
import { downloadCommandFor, humanSize, relativeTime, truncHex } from "../lib/format";

type Scope = "all" | "trusted";

const PLEDGE_PRESETS_GB = [50, 100, 500, 1024, 2048];

type SwarmBucket = "immortal" | "vulnerable" | "endangered" | "webseed";

function classifySwarmBucket(seeders: number): SwarmBucket {
  if (seeders >= HEALTH_THRESHOLDS.immortal) return "immortal";
  if (seeders >= HEALTH_THRESHOLDS.vulnerable) return "vulnerable";
  if (seeders >= 1) return "endangered";
  return "webseed";
}

const BUCKET_META: Record<
  SwarmBucket,
  { dot: string; bar: string; text: string; label: string; rule: string; filter: string }
> = {
  immortal: {
    dot: "bg-ok",
    bar: "bg-ok",
    text: "text-ok",
    label: "Immortal",
    rule: `>= ${HEALTH_THRESHOLDS.immortal} seeders`,
    filter: "immortal",
  },
  vulnerable: {
    dot: "bg-warn",
    bar: "bg-warn",
    text: "text-warn",
    label: "Vulnerable",
    rule: `${HEALTH_THRESHOLDS.vulnerable}–${HEALTH_THRESHOLDS.immortal - 1} seeders`,
    filter: "vulnerable",
  },
  endangered: {
    dot: "bg-danger",
    bar: "bg-danger",
    text: "text-danger",
    label: "Endangered",
    rule: "1–2 seeders",
    filter: "endangered",
  },
  webseed: {
    dot: "bg-info",
    bar: "bg-info/80",
    text: "text-info",
    label: "WebSeed Only",
    rule: "0 P2P · HTTPS",
    filter: "endangered",
  },
};

const BUCKETS: SwarmBucket[] = ["immortal", "vulnerable", "endangered", "webseed"];

export default function Swarm() {
  const { models, status, error } = useModelFeed();
  const { index, status: healthStatus } = useSwarmHealth();
  const [scope, setScope] = useState<Scope>("all");
  const [pledgeGb, setPledgeGb] = useState<number>(500);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const sg = useSocialGraph();
  const followSet = sg.trustedAuthorities;

  const rows = useMemo(() => {
    const seen = new Set<string>();
    const out = [];
    for (const m of models) {
      if (shouldHideAuthor(m.event.pubkey)) continue;
      const k = m.infoHashHex.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      let health = resolveHealth(m, index);
      if (scope === "trusted" && health.source !== "trusted") {
        health = {
          ...health,
          source: "none",
          health: null,
          seeders: 0,
          leechers: 0,
        };
      }
      out.push({ m, health, bucket: classifySwarmBucket(health.seeders) });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [models, index, sg.version, scope]);

  const stats = useMemo(() => {
    const counts: Record<SwarmBucket, number> = {
      immortal: 0,
      vulnerable: 0,
      endangered: 0,
      webseed: 0,
    };
    const formats = new Map<string, { count: number; bytes: number }>();
    const reporters = new Set<string>();
    let bytes = 0;
    let seeders = 0;
    let leechers = 0;
    let trusted = 0;
    let claimed = 0;
    let modelsCount = 0;
    let datasetsCount = 0;
    let latestScrape = 0;

    for (const r of rows) {
      counts[r.bucket] += 1;
      bytes += r.m.totalSize;
      seeders += r.health.seeders;
      leechers += r.health.leechers;
      if (r.health.source === "trusted") trusted += 1;
      if (r.health.source === "claimed") claimed += 1;
      if (r.health.reporter && r.health.scrapedAt) reporters.add(r.health.reporter);
      if (r.health.scrapedAt && r.health.scrapedAt > latestScrape) {
        latestScrape = r.health.scrapedAt;
      }
      if (r.m.type === "dataset") datasetsCount += 1;
      else modelsCount += 1;
      const fmts = r.m.formats.length > 0 ? r.m.formats : ["other"];
      for (const f of fmts) {
        const cur = formats.get(f) ?? { count: 0, bytes: 0 };
        cur.count += 1;
        cur.bytes += r.m.totalSize;
        formats.set(f, cur);
      }
    }

    const formatList = [...formats.entries()]
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    return {
      counts,
      bytes,
      seeders,
      leechers,
      trusted,
      claimed,
      modelsCount,
      datasetsCount,
      scrapers: reporters.size,
      latestScrape,
      formatList,
    };
  }, [rows]);

  // Most endangered: active 1-2 seeder swarms first (closest to dying), then WebSeed-only archives
  const endangeredAll = useMemo(
    () =>
      rows
        .filter((r) => r.bucket === "endangered" || r.bucket === "webseed")
        .sort(
          (a, b) =>
            Number(a.bucket === "webseed") - Number(b.bucket === "webseed") ||
            a.health.seeders - b.health.seeders ||
            b.m.totalSize - a.m.totalSize,
        ),
    [rows],
  );

  const endangeredTop = endangeredAll.slice(0, 10);

  // Client-side Pledge Disk simulator: greedily selects endangered/unknown items that fit budget
  const pledged = useMemo(() => {
    const budgetBytes = pledgeGb * GIB;
    let used = 0;
    const picked: typeof endangeredAll = [];
    for (const r of endangeredAll) {
      const sz = Math.max(0, r.m.totalSize);
      if (used + sz <= budgetBytes) {
        picked.push(r);
        used += sz;
      }
    }
    return { picked, used, budgetBytes };
  }, [endangeredAll, pledgeGb]);

  const pledgeCmd = useMemo(() => {
    const budget =
      pledgeGb >= 1024
        ? `${(pledgeGb / 1024).toFixed(pledgeGb % 1024 === 0 ? 0 : 1)}T`
        : `${pledgeGb}G`;
    return `nf pledge --disk ${budget} --upload-limit 5M`;
  }, [pledgeGb]);

  const copySeed = async (id: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    } catch {
      /* denied */
    }
  };

  const total = rows.length;
  const ratioLabel =
    stats.leechers > 0
      ? `${(stats.seeders / stats.leechers).toFixed(2)}:1 ratio`
      : stats.seeders > 0
        ? "all seeding"
        : "no peers";

  return (
    <main className="mx-auto max-w-[1440px] px-4 sm:px-6 py-6 space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
              Swarm Health
            </h1>
            <Badge tone="verified">Live Telemetry</Badge>
          </div>
          <p className="font-mono text-xs text-ink-dim">
            BitTorrent swarm survival from signed kind-2005 tracker-scrape reports. Trusted counts come from reporters you follow.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Link
            to="/swarm/3d"
            className="ow-btn-secondary inline-flex items-center gap-1.5 rounded border border-primary/50 bg-primary/10 px-3 py-1.5 font-mono text-xs font-semibold text-primary hover:bg-primary hover:text-on-primary transition-colors"
            title="Launch interactive WebGL 3D orbital swarm map"
          >
            <Box className="w-3.5 h-3.5" aria-hidden="true" />
            3D Galaxy View
          </Link>
          <Segmented<Scope>
            ariaLabel="Health trust filter"
            value={scope}
            onChange={setScope}
            options={[
              { value: "all", label: "Trusted + claimed" },
              { value: "trusted", label: "Trusted only" },
            ]}
          />
        </div>
      </div>

      {(status === "connecting" || healthStatus === "connecting") && models.length === 0 && (
        <Panel className="p-4">
          <LoadingLine text="querying relays for catalog & kind-2005 scrape reports…" />
        </Panel>
      )}
      {error && (
        <Panel className="p-4 border-danger/50 bg-danger-tint font-mono text-xs text-danger break-all">
          {error}
        </Panel>
      )}

      {/* 5 KPI tiles */}
      <section aria-label="Swarm KPIs" className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        <StatTile
          label="Items Indexed"
          value={total.toLocaleString()}
          icon={<Database className="w-3.5 h-3.5 text-ink-dim" aria-hidden="true" />}
          sub={`${stats.modelsCount} models · ${stats.datasetsCount} datasets`}
        />
        <StatTile
          label="Total Bytes"
          value={humanSize(stats.bytes)}
          icon={<HardDrive className="w-3.5 h-3.5 text-ink-dim" aria-hidden="true" />}
          sub="deduplicated by btih"
        />
        <StatTile
          label="Live Seeders"
          value={stats.seeders.toLocaleString()}
          tone="text-ok"
          icon={<Activity className="w-3.5 h-3.5 text-ok" aria-hidden="true" />}
          sub={`${stats.trusted} trusted · ${stats.claimed} claimed`}
        />
        <StatTile
          label="Live Leechers"
          value={stats.leechers.toLocaleString()}
          tone="text-warn"
          icon={<ArrowDownToLine className="w-3.5 h-3.5 text-warn" aria-hidden="true" />}
          sub={ratioLabel}
        />
        <StatTile
          label="Active Scrapers"
          value={String(stats.scrapers)}
          icon={<Radio className="w-3.5 h-3.5 text-primary" aria-hidden="true" />}
          sub={`${index.reports} scrape event${index.reports === 1 ? "" : "s"}`}
        />
      </section>

      {/* Survival Breakdown */}
      <Panel className="p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-baseline gap-2.5">
            <h2 className="font-display text-base font-bold text-ink">Survival Breakdown</h2>
            <span className="font-mono text-[11px] uppercase tracking-wider text-ink-faint">
              {total} archive{total === 1 ? "" : "s"}
            </span>
          </div>
          <span className="font-mono text-[11px] text-ink-faint">
            {stats.latestScrape
              ? `Latest scrape: ${relativeTime(stats.latestScrape)}`
              : "No tracker scrapes recorded yet"}
          </span>
        </div>

        <div
          className="h-3 w-full rounded-full overflow-hidden flex border border-edge bg-panel-subtle"
          role="img"
          aria-label={BUCKETS.map((b) => `${stats.counts[b]} ${BUCKET_META[b].label}`).join(", ")}
        >
          {total > 0 &&
            BUCKETS.map((b) =>
              stats.counts[b] > 0 ? (
                <div
                  key={b}
                  className={`h-full ${BUCKET_META[b].bar}`}
                  style={{ width: `${(stats.counts[b] / total) * 100}%` }}
                  title={`${BUCKET_META[b].label}: ${stats.counts[b]} (${((stats.counts[b] / total) * 100).toFixed(1)}%)`}
                />
              ) : null,
            )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {BUCKETS.map((b) => {
            const meta = BUCKET_META[b];
            const pct = total > 0 ? ((stats.counts[b] / total) * 100).toFixed(1) : "0.0";
            return (
              <Link
                key={b}
                to={`/search?health=${meta.filter}`}
                className="rounded border border-edge bg-panel-subtle p-4 hover:border-primary transition-colors block space-y-2"
              >
                <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                    <span className={`w-2 h-2 rounded-[1px] ${meta.dot}`} aria-hidden="true" />
                    {meta.label}
                  </span>
                  <span className="text-ink-faint text-[10px]">{meta.rule}</span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className={`font-display text-3xl font-bold tabular-nums ${meta.text}`}>
                    {stats.counts[b]}
                  </span>
                  <span className="font-mono text-xs text-ink-faint tabular-nums">{pct}%</span>
                </div>
                <div className={`font-mono text-[11px] ${meta.text}`}>View all →</div>
              </Link>
            );
          })}
        </div>
      </Panel>

      {/* Lower Grid: Most Endangered table + Format distribution & Pledge Disk */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-5 items-start">
        {/* Most endangered */}
        <Panel className="p-4 sm:p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-danger" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-ink">Most endangered</h2>
              <Badge tone="danger">Priority Seed</Badge>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
              Sorted by seeders asc
            </span>
          </div>

          {endangeredTop.length === 0 ? (
            <p className="font-mono text-xs text-ink-dim py-6 text-center">
              {total === 0
                ? "No artifacts indexed on the relays yet."
                : "Nothing endangered — every indexed archive has >= 3 seeders."}
            </p>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="Most endangered archives"
              className="table-wrapper rounded border border-edge"
            >
              <table className="w-full text-left border-collapse min-w-[640px]">
                <thead>
                  <tr className="border-b border-edge bg-panel-subtle font-mono text-[10px] font-semibold uppercase tracking-widest text-ink-faint">
                    <th scope="col" className="py-2 px-3">Name</th>
                    <th scope="col" className="py-2 px-2">Type</th>
                    <th scope="col" className="py-2 px-2 text-right">Size</th>
                    <th scope="col" className="py-2 px-2 text-right">Seeders</th>
                    <th scope="col" className="py-2 px-2 text-right">Leechers</th>
                    <th scope="col" className="py-2 px-2">Scraped</th>
                    <th scope="col" className="py-2 px-2">Trust</th>
                    <th scope="col" className="py-2 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-edge/70 text-xs">
                  {endangeredTop.map((r) => {
                    const cmd = downloadCommandFor(r.m, true);
                    const isFollowed = r.health.reporter ? followSet.has(r.health.reporter) : false;
                    return (
                      <tr key={r.m.infoHashHex} className="hover:bg-panel-elevated/60">
                        <th scope="row" className="py-2.5 px-3 font-normal max-w-[230px]">
                          <Link
                            to={`/model/${r.m.infoHashHex}`}
                            className="font-display font-semibold text-ink hover:text-primary block truncate"
                            title={r.m.title}
                          >
                            {r.m.title}
                          </Link>
                          <div className="font-mono text-[10px] text-ink-faint truncate">
                            btih:{truncHex(r.m.infoHashHex, 8, 5)}
                          </div>
                        </th>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          <TypeBadge type={r.m.type} />
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                          {humanSize(r.m.totalSize)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-[11px] font-semibold text-danger tabular-nums">
                          {r.health.source === "none" ? "—" : r.health.seeders}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-[11px] text-warn tabular-nums">
                          {r.health.source === "none" ? "—" : r.health.leechers}
                        </td>
                        <td className="py-2.5 px-2 font-mono text-[11px] text-ink-faint whitespace-nowrap">
                          {r.health.scrapedAt ? relativeTime(r.health.scrapedAt) : "—"}
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          {r.health.source === "trusted" || isFollowed ? (
                            <Badge tone="verified">Trusted</Badge>
                          ) : r.health.source === "claimed" ? (
                            <Badge tone="claimed">Claimed</Badge>
                          ) : (
                            <Badge tone="info">None</Badge>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => copySeed(r.m.infoHashHex, cmd)}
                            className="ow-btn-primary inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover cursor-pointer"
                            title={`Copy: ${cmd}`}
                          >
                            {copiedId === r.m.infoHashHex ? (
                              <Check className="w-3 h-3" aria-hidden="true" />
                            ) : (
                              <Copy className="w-3 h-3" aria-hidden="true" />
                            )}
                            {copiedId === r.m.infoHashHex ? "Copied" : "Seed"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        {/* Right column: Zero-disk Cross-seed + Pledge disk + Format breakdown */}
        <div className="space-y-4 min-w-0">
          {/* Zero-disk cross-seeding across HF / Ollama / LM Studio / ModelScope / NAS */}
          <Panel className="p-4 sm:p-5 border-primary/40 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-primary" aria-hidden="true" />
                <h2 className="font-display text-base font-bold text-ink">
                  Cross-seed local weights
                </h2>
              </div>
              <Badge tone="verified">0 extra disk</Badge>
            </div>
            <p className="font-mono text-[11px] text-ink-dim leading-relaxed">
              Already have models in <code className="text-ink">Hugging Face</code>,{" "}
              <code className="text-ink">Ollama</code>, <code className="text-ink">LM Studio</code>, or a{" "}
              <code className="text-ink">NAS</code>? Match by SHA-256 and seed via 0-byte symlinks with a strict upload cap:
            </p>
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                Native CLI (macOS / Linux)
              </div>
              <CopyCommand command="nf cross-seed --auto --daemon --upload-limit 5M" compact />
              <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                Docker (Homelab / NAS — zero Node setup)
              </div>
              <CopyCommand
                command="docker run -d --name nostrface-seeder -p 51413:51413/tcp -p 51413:51413/udp -v ~/.cache/huggingface:/models/hf:ro ghcr.io/nostrface/nf"
                compact
              />
            </div>
          </Panel>

          {/* Pledge disk simulator */}
          <Panel className="p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-ink">Pledge disk</h2>
              <Badge tone="verified">{pledgeGb >= 1024 ? `${(pledgeGb / 1024).toFixed(1)} TB` : `${pledgeGb} GB`}</Badge>
            </div>

            <div className="space-y-2">
              <input
                type="range"
                min={50}
                max={2048}
                step={50}
                value={pledgeGb}
                onChange={(e) => setPledgeGb(Number(e.target.value))}
                aria-label="Disk space to pledge in gigabytes"
                className="w-full accent-primary cursor-pointer"
              />
              <div className="flex items-center justify-between gap-1 font-mono text-[10px] text-ink-faint">
                {PLEDGE_PRESETS_GB.map((gb) => (
                  <button
                    key={gb}
                    type="button"
                    onClick={() => setPledgeGb(gb)}
                    className={`rounded px-1.5 py-0.5 cursor-pointer transition-colors ${
                      pledgeGb === gb
                        ? "bg-primary-tint text-primary font-semibold"
                        : "hover:text-ink"
                    }`}
                  >
                    {gb >= 1024 ? `${gb / 1024} TB` : `${gb} GB`}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                <span>Archives adopted within budget</span>
                <span className="text-ink-dim">
                  {pledged.picked.length} · {humanSize(pledged.used)}
                </span>
              </div>
              {pledged.picked.length === 0 ? (
                <p className="font-mono text-[11px] text-ink-faint py-3">
                  No endangered archives fit inside {pledgeGb} GB.
                </p>
              ) : (
                <ul className="divide-y divide-edge/70 rounded border border-edge bg-panel-subtle px-3">
                  {pledged.picked.slice(0, 5).map((r) => (
                    <li
                      key={r.m.infoHashHex}
                      className="py-2 flex items-center justify-between gap-2 font-mono text-[11px]"
                    >
                      <Link
                        to={`/model/${r.m.infoHashHex}`}
                        className="text-ink hover:text-primary truncate"
                      >
                        {r.m.modelId}
                      </Link>
                      <span className="shrink-0 tabular-nums text-ink-dim">
                        {humanSize(r.m.totalSize)}{" "}
                        <span className="text-danger font-semibold ml-1">
                          {r.health.source === "none" ? "?" : `${r.health.seeders}s`}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <CopyCommand command={pledgeCmd} compact />
          </Panel>

          {/* Real format distribution (replaces static mock chart with live data) */}
          <Panel className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                <h2 className="font-display text-sm font-bold text-ink">Indexed by format</h2>
              </div>
              <span className="font-mono text-[10px] uppercase tracking-wider text-ink-faint">
                {total} total
              </span>
            </div>
            {stats.formatList.length === 0 ? (
              <p className="font-mono text-xs text-ink-faint">No artifacts indexed yet.</p>
            ) : (
              <div className="space-y-2.5">
                {stats.formatList.map((f) => {
                  const pct = Math.round((f.count / Math.max(1, total)) * 100);
                  return (
                    <div key={f.name} className="space-y-1 font-mono text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="uppercase text-ink font-semibold">{f.name}</span>
                        <span className="text-ink-faint tabular-nums">
                          {f.count} · {humanSize(f.bytes)}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-[1px] bg-panel-elevated overflow-hidden border border-edge">
                        <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </main>
  );
}
