/**
 * PublisherBadge — displays a publisher/user's resolved Nostr name (or short
 * npub fallback) paired with their `SocialDistanceBadge`, linking to `/p/:npub`.
 *
 * Replaces generic "verified" pills so users immediately see *who* published
 * an archive and how they connect in the Nostr Social Graph.
 */
import { Link } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import SocialDistanceBadge from "./SocialDistanceBadge";
import { useProfileName } from "../lib/profiles";
import { toNpub, truncPubkey } from "../lib/format";
import type { SocialRelation } from "../lib/socialGraph";

export interface PublisherBadgeProps {
  pubkey: string;
  relation?: SocialRelation | null;
  followed?: boolean;
  hashesPublished?: boolean;
  compact?: boolean;
  className?: string;
}

export default function PublisherBadge({
  pubkey,
  relation = null,
  followed = false,
  hashesPublished,
  compact = false,
  className = "",
}: PublisherBadgeProps) {
  const resolvedName = useProfileName(pubkey);
  if (!pubkey) return null;

  const npub = toNpub(pubkey);
  const label = resolvedName || truncPubkey(pubkey);
  const isOvermuted = Boolean(relation?.isOvermuted);
  const isMuted = Boolean(relation?.isMuted);
  const isDirect = Boolean(
    followed ||
      relation?.isFollowed ||
      (relation?.distance !== null && relation?.distance !== undefined && relation.distance <= 1),
  );
  const isSecondHop = !isDirect && relation?.distance === 2;

  const toneCls = isMuted
    ? "border-danger/50 bg-danger-tint text-danger hover:border-danger"
    : isOvermuted
      ? "border-warn/50 bg-warn-tint text-warn hover:border-warn"
      : isDirect
        ? "border-ok/45 bg-ok-tint text-ok hover:border-ok"
        : isSecondHop
          ? "border-info/45 bg-info-tint text-info hover:border-info"
          : "border-edge-strong bg-panel-subtle text-ink-dim hover:border-primary hover:text-primary";

  const tooltipParts = [
    resolvedName ? `${resolvedName} (${npub})` : npub,
    relation?.description ?? (followed ? "Following" : null),
    hashesPublished === true
      ? "SHA-256 hashes published"
      : hashesPublished === false
        ? "Missing per-file SHA-256 hashes"
        : null,
  ].filter(Boolean);

  return (
    <Link
      to={`/p/${npub}`}
      title={tooltipParts.join(" · ")}
      className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold transition-colors min-w-0 ${
        compact ? "max-w-[136px]" : "max-w-[180px]"
      } ${toneCls} ${className}`}
    >
      {relation ? (
        <SocialDistanceBadge relation={relation} size={compact ? 13 : 14} />
      ) : followed ? (
        <SocialDistanceBadge distance={1} size={compact ? 13 : 14} />
      ) : null}
      <span className="truncate">{label}</span>
      {hashesPublished === false && (
        <ShieldAlert
          className="w-3 h-3 shrink-0 text-warn"
          aria-label="Missing per-file SHA-256 hashes"
        />
      )}
    </Link>
  );
}
