/**
 * PublisherBadge — renders an uploader/user's avatar, resolved Nostr name
 * (falling back to an Iris-style deterministic `coolName` when unnamed), and
 * `SocialDistanceBadge` checkmark, linking to `/p/:npub`.
 */
import { Link } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import SocialDistanceBadge, { localizedRelationDescription } from "./SocialDistanceBadge";
import UserAvatar from "./UserAvatar";
import { useProfile } from "../lib/profiles";
import { coolName } from "../lib/coolName";
import { toNpub } from "../lib/format";
import { useT } from "../lib/i18n";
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
  const t = useT();
  const profile = useProfile(pubkey);
  if (!pubkey) return null;

  const npub = toNpub(pubkey);
  const explicitName = profile?.name ?? null;
  const label = explicitName || coolName(pubkey);
  const isFallback = !explicitName;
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
    explicitName ? `${explicitName} (${npub})` : `${label} · ${npub}`,
    relation
      ? localizedRelationDescription(relation)
      : followed
        ? t("shell.social.following")
        : null,
    hashesPublished === true
      ? t("shell.publisher.hashesPublished")
      : hashesPublished === false
        ? t("shell.publisher.hashesMissing")
        : null,
  ].filter(Boolean);

  return (
    <Link
      to={`/p/${npub}`}
      title={tooltipParts.join(" · ")}
      className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold transition-colors min-w-0 ${
        compact ? "max-w-[152px]" : "max-w-[196px]"
      } ${toneCls} ${className}`}
    >
      <UserAvatar
        pubkey={pubkey}
        picture={profile?.picture}
        name={label}
        size={compact ? 14 : 16}
      />
      <span className={`truncate ${isFallback ? "italic opacity-80 font-medium" : ""}`}>
        {label}
      </span>
      {relation ? (
        <SocialDistanceBadge relation={relation} size={compact ? 12 : 14} />
      ) : followed ? (
        <SocialDistanceBadge distance={1} size={compact ? 12 : 14} />
      ) : null}
      {hashesPublished === false && (
        <ShieldAlert
          className="w-3 h-3 shrink-0 text-warn"
          aria-label={t("shell.publisher.hashesMissing")}
        />
      )}
    </Link>
  );
}
