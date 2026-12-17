/** Swarm-health, item-type, and trust badges — OpenWeights v2 Terminal Archive. */
import { ShieldCheck, ShieldAlert, Network, HelpCircle } from "lucide-react";
import type { ModelType } from "@nostrface/core";
import type { ModelHealth } from "../lib/health";
import { useT } from "../lib/i18n";
import type { SocialRelation } from "../lib/socialGraph";
import { localizedRelationDescription } from "./SocialDistanceBadge";

function healthLabel(t: (key: string) => string, health: string): string {
  if (health === "immortal" || health === "vulnerable" || health === "endangered") {
    return t(`shell.health.${health}`);
  }
  return health;
}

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
  const t = useT();
  if (h.source === "none" || !h.health) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel-elevated px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-faint whitespace-nowrap"
        title={t("shell.health.noReport")}
      >
        <HelpCircle className="w-3 h-3" aria-hidden="true" />
        {compact ? t("shell.health.unknown") : t("shell.health.noData")}
      </span>
    );
  }
  const s = CLASS_STYLES[h.health];
  const label = healthLabel(t, h.health);
  if (h.source === "trusted") {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap ${s.solid}`}
        title={t("shell.health.trustedTitle", { seeders: h.seeders, leechers: h.leechers })}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
        {label}
        {!compact && <span className="opacity-80">· {h.seeders}</span>}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border border-dashed px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap ${s.outline}`}
      title={t("shell.health.claimedTitle")}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
      {label}
      {!compact && <span className="opacity-80">· {h.seeders}</span>}
      <span className="text-[9px] text-ink-faint">{t("shell.health.claimed")}</span>
    </span>
  );
}

export function TypeBadge({ type }: { type: ModelType }) {
  const t = useT();
  return type === "dataset" ? (
    <span className="inline-flex items-center rounded border border-info/50 bg-info-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-info whitespace-nowrap">
      {t("shell.type.dataset")}
    </span>
  ) : (
    <span className="inline-flex items-center rounded border border-edge-strong bg-panel-subtle px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-dim whitespace-nowrap">
      {t("shell.type.model")}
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
  const t = useT();
  const relationLabel = relation ? localizedRelationDescription(relation) : null;
  const isOvermuted = Boolean(relation?.isOvermuted);
  const isDirect = Boolean(
    followed || relation?.isFollowed || (relation?.distance !== null && relation?.distance !== undefined && relation.distance <= 1),
  );
  const isSecondHop = !isDirect && relation?.distance === 2;

  if (isOvermuted) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-danger/50 bg-danger-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-danger whitespace-nowrap"
        title={relationLabel ?? t("shell.trust.overmutedFallback")}
      >
        <ShieldAlert className="w-3 h-3" aria-hidden="true" />
        {t("shell.trust.overmuted")}
      </span>
    );
  }
  if (isDirect && hashesPublished) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded border border-ok/50 bg-ok-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ok whitespace-nowrap ${
          publisherName ? "" : "uppercase tracking-wider"
        }`}
        title={t("shell.trust.followedHashes", {
          description: relationLabel ?? t("shell.trust.followedPublisher"),
        })}
      >
        <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
        {publisherName || t("shell.trust.following")}
      </span>
    );
  }
  if (isDirect) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-info/50 bg-info-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-info whitespace-nowrap"
        title={relationLabel ?? t("shell.trust.wotTitle")}
      >
        <Network className="w-3 h-3" aria-hidden="true" />
        {t("shell.trust.wot")}
      </span>
    );
  }
  if (isSecondHop && hashesPublished) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-ok/45 bg-ok-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ok whitespace-nowrap"
        title={t("shell.trust.secondHashes", {
          description: relationLabel ?? t("shell.social.secondDegree"),
        })}
      >
        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
        {t("shell.trust.wot2nd")}
      </span>
    );
  }
  if (isSecondHop) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-info/45 bg-info-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-info whitespace-nowrap"
        title={relationLabel ?? t("shell.social.secondDegree")}
      >
        <Network className="w-3 h-3" aria-hidden="true" />
        {t("shell.social.tagSecond")}
      </span>
    );
  }
  if (hashesPublished) {
    const title =
      relation && relation.distance !== null
        ? t("shell.trust.hashesWithGraph", { description: localizedRelationDescription(relation) })
        : t("shell.trust.hashesUnfollowed");
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-ok/40 bg-ok-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ok whitespace-nowrap"
        title={title}
      >
        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
        sha-256
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 rounded border border-warn/50 bg-warn-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-warn whitespace-nowrap"
      title={t("shell.trust.missing")}
    >
      <ShieldAlert className="w-3 h-3" aria-hidden="true" />
      {t("shell.trust.unverified")}
    </span>
  );
}
