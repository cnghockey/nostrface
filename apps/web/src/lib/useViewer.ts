/**
 * Viewer identity + personal contribution data (plan v1.1 §3.3 & §3.10).
 *
 * §3.3 (Nostr 玩家身份): `useViewer()` exposes the connected viewer pubkey by
 * reusing the existing Nostr login state (`setSocialGraphViewer` → socialGraph
 * snapshot `stats.viewerPubkey`); no new state library, no new store.
 *
 * §3.10 (个人贡献可视化): `buildContributionIndex` filters kind-2005 "I'm
 * seeding" statuses and kind-2003 model events down to `author == viewer`
 * and maps them to `Set<infoHashHex>` (mine/seeded/published), plus
 * `computeContributionStats` (mine/total) and `filterMine` for the
 * "我的森林/我的星系" filtered views. Zap badges (§3.3 金币粒子) are computed
 * by `computeZapBadges` from already-fetched kind-9735 receipts via the
 * checked `tallyZapReceipts` path in zap.ts.
 *
 * Privacy (§3.3 验收 4 / §3.10): contributions are strictly read-only relay
 * queries — this module never publishes events and never broadcasts viewer
 * location. Territory/badge state stays client-side (openweights:* keys) in
 * the scene layer, not here.
 *
 * Testability: every rule lives in pure functions; `useViewerContributions`
 * and `loadViewerContributions` go through an injectable relay port so the
 * offline suite never opens a socket.
 */
import { useEffect, useMemo, useState } from "react";
import type { Event } from "nostr-tools";
import {
  RelayPool,
  SEEDING_STATUS_KIND,
  TRACKER_SCRAPE_SOURCE,
  verifySignedEvent,
  type ParsedModelEvent,
} from "@nostrface/core";
import { loadRelays } from "./store";
import { tallyZapReceipts, fetchZapEndpoint } from "./zap";
import { fetchPublisherLightning } from "./feed";
import { useSocialGraph } from "./socialGraph";

export type ViewerStatus = "idle" | "connecting" | "open" | "error";

const HEX64 = /^[0-9a-f]{64}$/;

// ---------------------------------------------------------------------------
// §3.3 — viewer identity (derived from the existing Nostr login state)
// ---------------------------------------------------------------------------

export interface ViewerIdentity {
   /** Connected NIP-07 / local-key pubkey, or null when not logged in. */
  viewerPubkey: string | null;
  loggedIn: boolean;
}

/**
 * Reactive viewer identity. Reads the socialGraph viewer state that
 * `setSocialGraphViewer(pk, source)` maintains, so login/logout switches
 * propagate through the same subscription as the rest of the app.
 */
export function useViewer(): ViewerIdentity {
  const { stats } = useSocialGraph();
  const viewerPubkey = stats.viewerPubkey;
  return useMemo(
    () => ({ viewerPubkey, loggedIn: viewerPubkey !== null }),
    [viewerPubkey],
  );
}

// ---------------------------------------------------------------------------
// §3.10 — contribution index (pure, offline-testable)
// ---------------------------------------------------------------------------

export interface ContributionEntry {
  infoHashHex: string;
  /** Viewer signed a kind-2005 "I'm seeding this" status for it. */
  seeded: boolean;
  /** Viewer is the kind-2003 publisher of the model event. */
  published: boolean;
  /** Newest created_at among the viewer's events for this infohash. */
  latestCreatedAt: number;
}

export interface ViewerContributions {
  /** Union of seeded + published infohashes (lowercase hex). */
  mine: ReadonlySet<string>;
  seeded: ReadonlySet<string>;
  published: ReadonlySet<string>;
  entries: ReadonlyMap<string, ContributionEntry>;
}

export function emptyContributions(): ViewerContributions {
  return {
    mine: new Set(),
    seeded: new Set(),
    published: new Set(),
    entries: new Map(),
  };
}

function infoHashTag(event: Event): string | null {
  const raw = event.tags.find((t) => t[0] === "x")?.[1];
  if (!raw) return null;
  const hash = raw.trim().toLowerCase();
   // 40-hex (v1) or 64-hex (v2) infohash; anything else is not a model.
  if (!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(hash)) return null;
  return hash;
}

function isTrackerScrape(event: Event): boolean {
  return event.tags.some(
    (t) => t[0] === "source" && t[1] === TRACKER_SCRAPE_SOURCE,
  );
}

/**
 * Build the viewer's contribution sets from raw relay events.
 *
 * Rules:
 *  - Only events whose `pubkey` equals the viewer count — anyone else's
 *    events are isolated out (§3.10 验收 2: contributions only contain the
 *    viewer's own pubkeys' events).
 *  - kind 2005 seeding statuses signed by the viewer count, except
 *    tracker-scrape reports (same kind, machine-generated source tag).
 *  - kind 2003 model events authored by the viewer count as published.
 *  - A null/invalid viewer yields the empty index (未登录 ⇒ no contributions).
 */
export function buildContributionIndex(
  events: readonly Event[],
  viewerPubkey: string | null,
): ViewerContributions {
  const viewer = viewerPubkey?.trim().toLowerCase() ?? "";
  if (!HEX64.test(viewer)) return emptyContributions();

  const seeded = new Set<string>();
  const published = new Set<string>();
  const entries = new Map<string, ContributionEntry>();

  for (const event of events) {
    if (!event || event.pubkey.toLowerCase() !== viewer) continue;
    if (!verifySignedEvent(event)) continue;
    const infoHashHex = infoHashTag(event);
    if (!infoHashHex) continue;

    let kind: "seeded" | "published" | null = null;
    if (event.kind === SEEDING_STATUS_KIND) {
      // kind 2005 doubles as tracker-scrape health reports — those are not
      // personal seeding claims (see feed.ts useSwarmHealth).
      if (isTrackerScrape(event)) continue;
      kind = "seeded";
    } else if (event.kind === 2003) {
      kind = "published";
    } else {
      continue;
    }

    if (kind === "seeded") seeded.add(infoHashHex);
    else published.add(infoHashHex);

    const prev = entries.get(infoHashHex);
    if (!prev) {
      entries.set(infoHashHex, {
        infoHashHex,
        seeded: kind === "seeded",
        published: kind === "published",
        latestCreatedAt: event.created_at,
      });
    } else {
      prev.seeded = prev.seeded || kind === "seeded";
      prev.published = prev.published || kind === "published";
      if (event.created_at > prev.latestCreatedAt) {
        prev.latestCreatedAt = event.created_at;
      }
    }
  }

  const mine = new Set<string>([...seeded, ...published]);
  return { mine, seeded, published, entries };
}

/** mine/total counts for the "我的森林/我的星系" HUD (§3.10 验收 3). */
export interface ContributionStats {
  mine: number;
  total: number;
}

export function computeContributionStats(
  contributions: ViewerContributions,
  total: number,
): ContributionStats {
  const safeTotal = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  const mine = Math.min(contributions.mine.size, safeTotal);
  return { mine, total: safeTotal };
}

/** Keep only models the viewer contributed to (mine-only filtered view). */
export function filterMine(
  models: readonly ParsedModelEvent[],
  mine: ReadonlySet<string>,
): ParsedModelEvent[] {
  return models.filter((m) => mine.has(m.infoHashHex.toLowerCase()));
}

// ---------------------------------------------------------------------------
// Injectable relay port — offline tests and the real hook share one path
// ---------------------------------------------------------------------------

/** Read-only relay port. Deliberately has no publish method (§3.3 隐私). */
export interface ViewerRelayPort {
  query(filter: Record<string, unknown>): Promise<Event[]>;
  close(): void;
}

const CONTRIBUTIONS_LIMIT = 2000;

/**
 * Fetch the viewer's seeding statuses + published model events and build the
 * contribution index. Read-only: exactly one query filter, no publishing.
 */
export async function loadViewerContributions(
  port: ViewerRelayPort,
  viewerPubkey: string | null,
): Promise<ViewerContributions> {
  if (!viewerPubkey) return emptyContributions();
  try {
    const events = await port.query({
      kinds: [2003, SEEDING_STATUS_KIND],
      authors: [viewerPubkey.toLowerCase()],
      limit: CONTRIBUTIONS_LIMIT,
    });
    return buildContributionIndex(events, viewerPubkey);
  } finally {
    port.close();
  }
}

// ---------------------------------------------------------------------------
// §3.3 — Zap badges (金币粒子 data source), pure over fetched receipts
// ---------------------------------------------------------------------------

export interface ZapBadge {
  infoHashHex: string;
  eventId: string;
   /** Checked sats total (kind-9735 receipts that pass checkZapReceipt). */
  sats: number;
  count: number;
}

function receiptEventId(receipt: Event): string | null {
  return receipt.tags.find((t) => t[0] === "e")?.[1] ?? null;
}

/**
 * Map each zapped model to its checked zap tally. Receipts are verified by
 * `tallyZapReceipts` (server signature, embedded zap request, bolt11 amount).
 * `trustedServerPubkeys` maps a kind-2003 event id to the LNURL server pubkey
 * that signs its receipts (from `fetchZapEndpoint` / the publisher's lud16);
 * receipts signed by anyone else are rejected, so a spoofed signer cannot
 * fabricate a badge. Models without a trusted server or passing receipts get
 * no badge.
 */
export function computeZapBadges(
  models: readonly ParsedModelEvent[],
  receipts: readonly Event[],
  trustedServerPubkeys: ReadonlyMap<string, string>,
): Map<string, ZapBadge> {
  const badges = new Map<string, ZapBadge>();
  const receiptsByEvent = new Map<string, Event[]>();
  for (const r of receipts) {
    const e = receiptEventId(r);
    if (!e) continue;
    const bucket = receiptsByEvent.get(e);
    if (bucket) bucket.push(r);
    else receiptsByEvent.set(e, [r]);
  }
  for (const model of models) {
    const serverPubkey = trustedServerPubkeys.get(model.event.id);
    if (!serverPubkey) continue;
    const bucket = receiptsByEvent.get(model.event.id);
    if (!bucket || bucket.length === 0) continue;
    const recipientPubkey = model.event.pubkey.toLowerCase();
    const tally = tallyZapReceipts(
      bucket,
      model.event.id,
      recipientPubkey,
      serverPubkey,
    );
    if (tally.sats > 0) {
      badges.set(model.infoHashHex.toLowerCase(), {
        infoHashHex: model.infoHashHex.toLowerCase(),
        eventId: model.event.id,
        sats: tally.sats,
        count: tally.count,
      });
    }
  }
  return badges;
}

/** Fetch kind-9735 receipts for the models' events and compute the badges. */
export async function loadZapBadges(
  port: ViewerRelayPort,
  models: readonly ParsedModelEvent[],
  trustedServerPubkeys: ReadonlyMap<string, string>,
): Promise<Map<string, ZapBadge>> {
  if (models.length === 0) return new Map();
  try {
    const receipts = await port.query({
      kinds: [9735],
      "#e": models.map((m) => m.event.id),
    });
    return computeZapBadges(models, receipts, trustedServerPubkeys);
  } finally {
    port.close();
  }
}

// ---------------------------------------------------------------------------
// React hooks (thin wrappers over the pure logic above)
// ---------------------------------------------------------------------------

export interface UseViewerContributionsResult {
  contributions: ViewerContributions;
  status: ViewerStatus;
}

/**
 * Live contribution index for the connected viewer.
 *
 * Login switch: re-queries when `viewerPubkey` changes and discards results
 * from a stale query, so only the current viewer's events ever commit.
 * Logout cleanup: when the viewer disconnects the index resets to empty and
 * no relay query runs.
 */
export function useViewerContributions(): UseViewerContributionsResult {
  const { viewerPubkey } = useViewer();
  const [contributions, setContributions] =
    useState<ViewerContributions>(emptyContributions());
  const [status, setStatus] = useState<ViewerStatus>("idle");

  useEffect(() => {
    if (!viewerPubkey) {
 // 退出清理: no contributions and no relay traffic while logged out.
      setContributions(emptyContributions());
      setStatus("idle");
      return;
    }
 // on identity switch the PREVIOUS viewer's
 // contributions must be dropped immediately — never re-displayed while
 // the new query is pending, and never restored if it fails (the failure
 // path below only sets status="error"; contributions stay empty).
    setContributions(emptyContributions());
    let cancelled = false;
    const relays = loadRelays();
    const pool = new RelayPool(relays, { timeoutMs: 8000 });
    setStatus("connecting");
    (async () => {
      try {
        try {
          await pool.connect();
        } catch {
          /* partial connect ok */
        }
        if (cancelled) {
          pool.close();
          return;
        }
        if (pool.connectedRelays.length === 0) {
          setStatus("error");
          pool.close();
          return;
        }
        const events = await pool.query({
          kinds: [2003, SEEDING_STATUS_KIND],
          authors: [viewerPubkey],
          limit: CONTRIBUTIONS_LIMIT,
        });
        pool.close();
        if (cancelled) return; // viewer switched or unmounted mid-query
        setContributions(buildContributionIndex(events, viewerPubkey));
        setStatus("open");
      } catch {
        if (!cancelled) setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
      pool.close();
    };
  }, [viewerPubkey]);

  return { contributions, status };
}

/** mine/total stats for the currently loaded contributions (§3.10 验收 3). */
export function useContributionStats(total: number): ContributionStats {
  const { contributions } = useViewerContributions();
  return useMemo(
    () => computeContributionStats(contributions, total),
    [contributions, total],
  );
}
/**
 * §3.3 验收 3 — live zap-badge map for the scene gold-coin FX.
 *
 * Queries kind-9735 receipts for the given models and resolves each
 * publisher's LNURL server pubkey (lud16 → fetchZapEndpoint), so only
 * receipts signed by the publisher's own zap server pass
 * `computeZapBadges` trust checks. Models without any receipt skip the
 * endpoint lookup entirely (bounded network work). Purely read-only:
 * never publishes, never broadcasts viewer location.
 */
export function useZapBadges(
  models: readonly ParsedModelEvent[],
): Map<string, ZapBadge> {
  const [badges, setBadges] = useState<Map<string, ZapBadge>>(() => new Map());

  useEffect(() => {
    if (models.length === 0) {
      setBadges(new Map());
      return;
    }
    let cancelled = false;
    const relays = loadRelays();
    const pool = new RelayPool(relays, { timeoutMs: 8000 });
    (async () => {
      try {
        try {
          await pool.connect();
        } catch {
          /* partial connect ok */
        }
        if (cancelled) {
          pool.close();
          return;
        }
        const receipts = await pool.query({
          kinds: [9735],
          "#e": models.map((m) => m.event.id),
        });
        pool.close();
        if (cancelled) return;
 // Only models with at least one receipt need a trusted-server lookup.
        const receiptEventIds = new Set<string>();
        for (const r of receipts) {
          const e = r.tags.find((t) => t[0] === "e")?.[1];
          if (e) receiptEventIds.add(e);
        }
        const trustedServerPubkeys = new Map<string, string>();
        const candidates = models.filter((m) => receiptEventIds.has(m.event.id));
        await Promise.all(
          candidates.map(async (m) => {
            try {
              const lightning = await fetchPublisherLightning(m.event.pubkey);
              if (!lightning?.lud16) return;
              const endpoint = await fetchZapEndpoint(lightning.lud16);
              if (endpoint) trustedServerPubkeys.set(m.event.id, endpoint.nostrPubkey);
            } catch {
 /* unreachable publisher endpoint — model simply gets no badge */
            }
          }),
        );
        if (cancelled) return;
        setBadges(computeZapBadges(models, receipts, trustedServerPubkeys));
      } catch {
 /* offline / relay down: no badges, coin FX simply stays hidden */
      }
    })();
    return () => {
      cancelled = true;
      pool.close();
    };
  }, [models]);

  return badges;
}
