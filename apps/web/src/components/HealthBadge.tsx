/** Swarm-health, item-type, and trust badges — OpenWeights v2 Terminal Archive. */
import { ShieldCheck, ShieldAlert, Network, HelpCircle } from "lucide-react";
import type { ModelType } from "@nostrface/core";
import type { ModelHealth } from "../lib/health";
import type { SocialRelation } from "../lib/socialGraph";

const CLASS_STYLES: Record<string, { solid: string; outline: string; dot: string }> = {
  immortal: {
    solid: "border-ok/60 bg-ok-tint text-ok",
    outline: "border-ok/40 bg-transparent text-ok",
    dot: "bg-ok",
  },
  vulnerable: {
    solid: "border-warn/60 bg-warn-tint text-warn",
    outline: "border-warn/40 bg-transparent text-warn",
    dot: "bg-warn",
  },
  endangered: {
    solid: "border-danger/60 bg-danger-tint text-danger",
    outline: "border-danger/40 bg-transparent text-danger",
    dot: "bg-danger",
  },
};

export function HealthBadge({ h, compact = false }: { h: ModelHealth; compact?: boolean }) {
  if (h.source === "none" || !h.health) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel-elevated px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-faint whitespace-nowrap"
        title="No tracker-scrape report seen on the configured relays"
      >
        <HelpCircle className="w-3 h-3" aria-hidden="true" />
        {compact ? "unknown" : "no swarm data"}
      </span>
    );
  }
  const s = CLASS_STYLES[h.health];
  if (h.source === "trusted") {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap ${s.solid}`}
        title={`Trusted tracker scrape (followed reporter): ${h.seeders} seeders / ${h.leechers} leechers`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
        {h.health}
        {!compact && <span className="opacity-80">· {h.seeders}</span>}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border border-dashed px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap ${s.outline}`}
      title="Claimed: reported by an unfollowed pubkey or self-reported by the publisher. Follow a scraper in Settings to mark reports as trusted."
    >
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
      {h.health}
      {!compact && <span className="opacity-80">· {h.seeders}</span>}
      <span className="text-[9px] text-ink-faint">claimed</span>
    </span>
  );
}

export function TypeBadge({ type }: { type: ModelType }) {
  return type === "dataset" ? (
    <span className="inline-flex items-center rounded border border-info/50 bg-info-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-info whitespace-nowrap">
      dataset
    </span>
  ) : (
    <span className="inline-flex items-center rounded border border-edge-strong bg-panel-subtle px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-dim whitespace-nowrap">
      model
    </span>
  );
}

export function TrustBadge({
  hashesPublished,
  followed,
  relation,
  publisherName,
}: {
  hashesPublished: boolean;
  followed?: boolean;
  relation?: SocialRelation | null;
  publisherName?: string | null;
}) {
  const isOvermuted = Boolean(relation?.isOvermuted);
  const isDirect = Boolean(
    followed || relation?.isFollowed || (relation?.distance !== null && relation?.distance !== undefined && relation.distance <= 1),
  );
  const isSecondHop = !isDirect && relation?.distance === 2;

  if (isOvermuted) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-danger/50 bg-danger-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-danger whitespace-nowrap"
        title={relation?.description ?? "Publisher has more mutes than follows in the social graph"}
      >
        <ShieldAlert className="w-3 h-3" aria-hidden="true" />
        overmuted
      </span>
    );
  }
  if (isDirect && hashesPublished) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded border border-ok/50 bg-ok-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ok whitespace-nowrap ${
          publisherName ? "" : "uppercase tracking-wider"
        }`}
        title={`${relation?.description ?? "Followed publisher"} · SHA-256 hashes published for every file`}
      >
        <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
        {publisherName || "following"}
      </span>
    );
  }
  if (isDirect) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-info/50 bg-info-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-info whitespace-nowrap"
        title={relation?.description ?? "Publisher is in your Web-of-Trust follow list"}
      >
        <Network className="w-3 h-3" aria-hidden="true" />
        web-of-trust
      </span>
    );
  }
  if (isSecondHop && hashesPublished) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-ok/45 bg-ok-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ok whitespace-nowrap"
        title={`${relation?.description ?? "2nd degree in social graph"} · SHA-256 hashes published`}
      >
        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
        wot · 2nd
      </span>
    );
  }
  if (isSecondHop) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-info/45 bg-info-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-info whitespace-nowrap"
        title={relation?.description ?? "2nd degree in social graph"}
      >
        <Network className="w-3 h-3" aria-hidden="true" />
        2nd deg
      </span>
    );
  }
  if (hashesPublished) {
    const graphNote =
      relation && relation.distance !== null ? ` · ${relation.description}` : " (publisher not yet followed)";
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-ok/40 bg-ok-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ok whitespace-nowrap"
        title={`SHA-256 hashes published for every file${graphNote}`}
      >
        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
        sha-256
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 rounded border border-warn/50 bg-warn-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-warn whitespace-nowrap"
      title="Missing per-file SHA-256 hashes"
    >
      <ShieldAlert className="w-3 h-3" aria-hidden="true" />
      unverified
    </span>
  );
}
