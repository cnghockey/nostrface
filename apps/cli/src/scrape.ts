/**
 * ow scrape <org/model> | --all [--tracker url]... [--no-default-trackers]
 *        [--timeout 8s] [--revision sha] [--author npub]...
 *        [--publish --nsec nsec1...]
 *
 * BEP-15 (UDP) + BEP-48 (HTTP) tracker scrape of each model's swarm,
 * aggregated as the max across trackers, classified with core
 * `classifyHealth`. `--publish` signs kind-2005 `tracker-scrape` events
 * (core `createSwarmHealthEvent`) and publishes them to the relays; the web
 * client only trusts those from followed/trusted pubkeys.
 */

import {
  DEFAULT_TRACKERS,
  RelayPool,
  parseModelEvent,
  type ParsedModelEvent,
} from "@nostrface/core/node";
import {
  healthEventsFromReports,
  latestPerModel,
  scrapeModels,
} from "@nostrface/relay/scrape";

import { normalizePubkey, resolveModelEvent } from "./download.js";
import { decodeSecretKey } from "./nsec.js";
import {
  filterAndRankModelsBySocialGraph,
  loadCliSocialGraph,
  type CliSocialGraph,
  type CliSocialGraphOptions,
} from "./social-graph.js";

export interface ScrapeInput {
  modelId?: string;
  all?: boolean;
  relays: string[];
  revision?: string;
  authors?: string[];
  wot?: CliSocialGraphOptions;
  socialGraph?: CliSocialGraph | null;
  trackers?: string[];
  noDefaultTrackers?: boolean;
  timeoutMs?: number;
  publish?: boolean;
  nsec?: string;
  /** Test-only: allow scraping loopback (127.0.0.1 / ::1) trackers. Default false. */
  allowLoopback?: boolean;
}

async function allModels(
  relays: string[],
  authors?: string[],
  socialGraph?: CliSocialGraph | null,
): Promise<ParsedModelEvent[]> {
  const pool = new RelayPool(relays, { timeoutMs: 8000 });
  await pool.connect();
  let events;
  try {
    events = await pool.query({ kinds: [2003] });
  } finally {
    pool.close();
  }
  const allow = authors && authors.length > 0 ? new Set(authors.map(normalizePubkey)) : null;
  const parsed = events
    .map((e) => parseModelEvent(e))
    .filter((p): p is ParsedModelEvent => p !== null && (!allow || allow.has(p.event.pubkey.toLowerCase())));
  return latestPerModel(filterAndRankModelsBySocialGraph(parsed, allow ? null : (socialGraph ?? null)));
}

export async function runScrape(
  input: ScrapeInput,
  write: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> {
  if (!input.all && !input.modelId) throw new Error("scrape: <org/model> or --all is required");
  if (input.relays.length === 0) throw new Error("scrape: no relays configured (use --relay or --relays)");
  const sk = input.publish ? decodeSecretKey(input.nsec ?? "") : null;

  const hasExplicitAuthors = Boolean(input.authors && input.authors.length > 0);
  const socialGraph =
    input.socialGraph !== undefined
      ? input.socialGraph
      : hasExplicitAuthors
        ? null
        : await loadCliSocialGraph({ relays: input.relays, ...input.wot });

  let models: ParsedModelEvent[];
  if (input.all) {
    models = await allModels(input.relays, input.authors, socialGraph);
  } else {
    const { selected } = await resolveModelEvent({
      modelId: input.modelId!,
      relays: input.relays,
      revision: input.revision,
      authors: input.authors,
      socialGraph,
    });
    models = selected ? [selected] : [];
  }
  if (models.length === 0) {
    write(JSON.stringify({ ok: false, error: "no kind-2003 events found" + (input.modelId ? " for " + input.modelId : "") }) + "\n");
    return 1;
  }
  models = models.filter((m) => /^[0-9a-f]{40}$/i.test(m.infoHashHex));

  const reports = await scrapeModels(models, {
    extraTrackers: input.trackers,
    fallbackTrackers: input.noDefaultTrackers ? [] : DEFAULT_TRACKERS,
    timeoutMs: input.timeoutMs,
    allowLoopback:
      input.allowLoopback ?? process.env.NF_SCRAPE_ALLOW_LOOPBACK === "1",
  });

  let publish: Record<string, unknown> | undefined;
  if (sk) {
    const events = healthEventsFromReports(reports, sk);
    const pool = new RelayPool(input.relays, { timeoutMs: 8000 });
    let accepted = 0;
    const rejected: string[] = [];
    try {
      await pool.connect();
      for (const ev of events) {
        const r = await pool.publish(ev);
        if (r.accepted) accepted++;
        else rejected.push(ev.id);
      }
    } finally {
      pool.close();
    }
    publish = {
      events: events.length,
      accepted,
      ...(rejected.length > 0 ? { rejected } : {}),
      skipped: reports.length - events.length,
      ids: events.map((e) => e.id),
    };
  }

  write(
    JSON.stringify(
      {
        ok: true,
        count: reports.length,
        results: reports.map((r) => ({
          modelId: r.modelId,
          infoHash: r.infoHash,
          ...(r.infoHashV2 ? { infoHashV2: r.infoHashV2 } : {}),
          seeders: r.seeders,
          leechers: r.leechers,
          completed: r.completed,
          health: r.health,
          // all trackers down ⇒ unknown, not "0 seeders"
          known: r.respondedTrackers.length > 0,
          trackers: r.perTracker,
        })),
        ...(publish ? { publish } : {}),
      },
      null,
      2,
    ) + "\n",
  );
  return 0;
}
