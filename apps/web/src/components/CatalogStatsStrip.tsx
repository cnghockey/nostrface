/**
 * Shared 6-tile live catalog KPI strip (Models, Datasets, Indexed, Live Seeders,
 * Leechers, Swarm Availability). Used on both Home (`/`) and Discover (`/discover`).
 */
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowDownToLine,
  Box,
  Database,
  HardDrive,
  TrendingUp,
} from "lucide-react";
import type { ParsedModelEvent } from "@nostrface/core";
import { healthBucket, type ModelHealth } from "../lib/health";
import { humanSize } from "../lib/format";
import { useT } from "../lib/i18n";
import { Panel, StatTile } from "./ui";

export interface CatalogKpiRow {
  m: ParsedModelEvent;
  health: ModelHealth;
}

export interface CatalogKpi {
  total: number;
  modelsCount: number;
  datasetsCount: number;
  modelBars: number[];
  model7d: number;
  datasetBars: number[];
  dataset7d: number;
  bytes: number;
  verifiedCount: number;
  seeders: number;
  leechers: number;
  trustedHealth: number;
  survival: { immortal: number; vulnerable: number; endangered: number; unknown: number };
  endangeredP2p: number;
  p2pLive: number;
  webseedReady: number;
  offline: number;
  p2pPct: number;
  webseedPct: number;
  offlinePct: number;
}

/** Bucket events into 6 daily bars ending today (real event timestamps only). */
function recentDailyBars(items: ParsedModelEvent[], days = 6): { bars: number[]; total7d: number } {
  const nowSec = Math.floor(Date.now() / 1000);
  const daySec = 86400;
  const bars = new Array(days).fill(0);
  let total7d = 0;
  for (const m of items) {
    const ageDays = Math.floor((nowSec - m.event.created_at) / daySec);
    if (ageDays >= 0 && ageDays < 7) total7d += 1;
    if (ageDays >= 0 && ageDays < days) {
      bars[days - 1 - ageDays] += 1;
    }
  }
  return { bars, total7d };
}

export function computeCatalogKpi(rows: CatalogKpiRow[]): CatalogKpi {
  const seen = new Set<string>();
  const modelItems: ParsedModelEvent[] = [];
  const datasetItems: ParsedModelEvent[] = [];
  let bytes = 0;
  let verifiedCount = 0;
  let seeders = 0;
  let leechers = 0;
  let trustedHealth = 0;
  const survival = { immortal: 0, vulnerable: 0, endangered: 0, unknown: 0 };
  let endangeredP2p = 0;
  let p2pLive = 0;
  let webseedReady = 0;
  let offline = 0;

  for (const r of rows) {
    const k = r.m.infoHashHex.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    if (r.m.type === "dataset") datasetItems.push(r.m);
    else modelItems.push(r.m);
    bytes += r.m.totalSize;
    if (r.m.files.length > 0 && r.m.files.every((f) => Boolean(f.sha256))) verifiedCount += 1;
    seeders += r.health.seeders;
    leechers += r.health.leechers;
    if (r.health.source === "trusted") trustedHealth += 1;
    survival[healthBucket(r.health)] += 1;
    if (r.health.seeders >= 1 && r.health.seeders < 3) endangeredP2p += 1;
    if (r.health.seeders > 0) {
      p2pLive += 1;
    } else if (
      r.m.webSeeds.length > 0 ||
      Boolean(r.m.upstream) ||
      /^[^/\s]+\/[^/\s]+$/.test(r.m.modelId)
    ) {
      webseedReady += 1;
    } else {
      offline += 1;
    }
  }

  const total = seen.size;
  const modelBars = recentDailyBars(modelItems);
  const datasetBars = recentDailyBars(datasetItems);
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

  return {
    total,
    modelsCount: modelItems.length,
    datasetsCount: datasetItems.length,
    modelBars: modelBars.bars,
    model7d: modelBars.total7d,
    datasetBars: datasetBars.bars,
    dataset7d: datasetBars.total7d,
    bytes,
    verifiedCount,
    seeders,
    leechers,
    trustedHealth,
    survival,
    endangeredP2p,
    p2pLive,
    webseedReady,
    offline,
    p2pPct: pct(p2pLive),
    webseedPct: pct(webseedReady),
    offlinePct: pct(offline),
  };
}

export default function CatalogStatsStrip({ kpi }: { kpi: CatalogKpi }) {
  const t = useT();
  const ratioLabel =
    kpi.leechers > 0 ? `${(kpi.seeders / kpi.leechers).toFixed(1)}:1` : kpi.seeders > 0 ? "∞" : "—";

  return (
    <section
      aria-label={t("shell.stats.aria")}
      className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3"
    >
      <StatTile
        label={t("shell.stats.models")}
        value={kpi.modelsCount.toLocaleString()}
        icon={<Box className="w-3.5 h-3.5 text-primary" aria-hidden="true" />}
        bars={kpi.modelBars}
        barTone="bg-primary"
        sub={kpi.model7d > 0 ? t("shell.stats.week", { count: kpi.model7d }) : "kind:2003"}
      />
      <StatTile
        label={t("shell.stats.datasets")}
        value={kpi.datasetsCount.toLocaleString()}
        icon={<Database className="w-3.5 h-3.5 text-info" aria-hidden="true" />}
        bars={kpi.datasetBars}
        barTone="bg-info"
        sub={kpi.dataset7d > 0 ? t("shell.stats.week", { count: kpi.dataset7d }) : t("shell.stats.parquet")}
      />
      <StatTile
        label={t("shell.stats.indexed")}
        value={humanSize(kpi.bytes)}
        icon={<HardDrive className="w-3.5 h-3.5 text-primary" aria-hidden="true" />}
        sub={t("shell.stats.verified", { verified: kpi.verifiedCount, total: kpi.total })}
      />
      <StatTile
        label={t("shell.stats.liveSeeders")}
        value={kpi.seeders.toLocaleString()}
        tone="text-ok"
        icon={<Activity className="w-3.5 h-3.5 text-ok" aria-hidden="true" />}
        sub={t("shell.stats.trusted", { count: kpi.trustedHealth })}
      />
      <StatTile
        label={t("shell.stats.leechers")}
        value={kpi.leechers.toLocaleString()}
        tone="text-warn"
        icon={<ArrowDownToLine className="w-3.5 h-3.5 text-warn" aria-hidden="true" />}
        sub={t("shell.stats.ratio", { ratio: ratioLabel })}
      />
      <Panel className="p-3.5 flex flex-col justify-between gap-2 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-ink-faint truncate">
            {t("shell.stats.availability")}
          </span>
          <Link
            to="/swarm"
            className="text-primary hover:underline font-mono text-[10px]"
            aria-label={t("shell.stats.openAria")}
          >
            <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
        <div
          className="h-2.5 w-full rounded-full overflow-hidden flex border border-edge bg-panel-subtle"
          role="img"
          title={t("shell.stats.barTitle", {
            live: kpi.p2pLive,
            immortal: kpi.survival.immortal,
            vulnerable: kpi.survival.vulnerable,
            webseeds: kpi.webseedReady,
          })}
          aria-label={
            kpi.offline > 0
              ? t("shell.stats.barAriaOffline", {
                  p2p: kpi.p2pPct,
                  webseed: kpi.webseedPct,
                  offline: kpi.offlinePct,
                })
              : t("shell.stats.barAria", { p2p: kpi.p2pPct, webseed: kpi.webseedPct })
          }
        >
          {kpi.total > 0 && kpi.p2pLive > 0 && (
            <div
              className="h-full bg-ok"
              style={{ width: `${(kpi.p2pLive / kpi.total) * 100}%` }}
            />
          )}
          {kpi.total > 0 && kpi.webseedReady > 0 && (
            <div
              className="h-full bg-info/80"
              style={{ width: `${(kpi.webseedReady / kpi.total) * 100}%` }}
            />
          )}
          {kpi.total > 0 && kpi.offline > 0 && (
            <div
              className="h-full bg-danger"
              style={{ width: `${(kpi.offline / kpi.total) * 100}%` }}
            />
          )}
        </div>
        <div className="flex items-center justify-between gap-1.5 font-mono text-[10px] tabular-nums whitespace-nowrap">
          <span className="text-ok">{t("shell.stats.p2p", { pct: kpi.p2pPct })}</span>
          <span className="text-info">{t("shell.stats.webseed", { pct: kpi.webseedPct })}</span>
          {kpi.offline > 0 && (
            <span className="text-danger">{t("shell.stats.off", { pct: kpi.offlinePct })}</span>
          )}
        </div>
      </Panel>
    </section>
  );
}
