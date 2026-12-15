/**
 * SocialDistanceBadge — React port of `@iris/svelte-ui/SocialDistanceBadge.svelte`
 * powered by `nostr-social-graph`.
 *
 * Visual semantics (matching iris-social, iris-git, iris-chat, iris-market):
 *  - distance 0 (self/root) / 1 (following): blue (#0a84ff) filled checkmark
 *  - distance 2 with > 10 known friends:     gold (#d4a017) filled checkmark
 *  - distance 2 with 1–10 known friends:     neutral gray (#8e8e93) filled checkmark
 *  - muted:                                  red (#ff453a) filled mute icon
 *  - overmuted (not followed):               amber (#d68b00) filled warning icon
 */
import {
  resolveSocialBadgeState,
  type SocialBadgeState,
  type SocialRelation,
} from "../lib/socialGraph";

const BADGE_BG: Record<Exclude<SocialBadgeState, null>, string> = {
  self: "#0a84ff",
  following: "#0a84ff",
  trusted: "#d4a017",
  friend: "#8e8e93",
  muted: "#ff453a",
  warning: "#d68b00",
};

export interface SocialDistanceBadgeProps {
  relation?: SocialRelation | null;
  distance?: number | null;
  followedByFriends?: number | null;
  muted?: boolean;
  overmuted?: boolean;
  size?: number;
  title?: string;
  className?: string;
}

export default function SocialDistanceBadge({
  relation = null,
  distance,
  followedByFriends,
  muted,
  overmuted,
  size = 15,
  title,
  className = "",
}: SocialDistanceBadgeProps) {
  const effectiveDistance = distance !== undefined ? distance : (relation?.distance ?? null);
  const effectiveFriends =
    followedByFriends !== undefined
      ? (followedByFriends ?? 0)
      : (relation?.followedByFriendsCount ?? 0);
  const isMuted = muted !== undefined ? muted : Boolean(relation?.isMuted);
  const isOvermuted = overmuted !== undefined ? overmuted : Boolean(relation?.isOvermuted);

  const state: SocialBadgeState =
    relation &&
    distance === undefined &&
    followedByFriends === undefined &&
    muted === undefined &&
    overmuted === undefined
      ? relation.badgeState
      : resolveSocialBadgeState({
          distance: effectiveDistance,
          followedByFriendsCount: effectiveFriends,
          muted: isMuted,
          overmuted: isOvermuted,
        });

  if (!state) return null;

  const label =
    title ||
    relation?.description ||
    (state === "muted"
      ? "Muted"
      : state === "self"
        ? "You"
        : state === "following"
          ? "Following"
          : state === "warning"
            ? "More mutes than follows in your network"
            : effectiveFriends > 0
              ? `Followed by ${effectiveFriends} ${effectiveFriends === 1 ? "friend" : "friends"}`
              : "Followed by your network");

  const iconSize = Math.round(size * 0.72);

  return (
    <span
      data-testid="social-distance-badge"
      data-social-state={state}
      title={label}
      aria-label={label}
      className={`inline-grid shrink-0 place-items-center rounded-full text-white leading-none select-none ${className}`}
      style={{
        width: size,
        height: size,
        backgroundColor: BADGE_BG[state],
      }}
    >
      {state === "warning" ? (
        <svg
          viewBox="0 0 24 24"
          width={iconSize}
          height={iconSize}
          fill="currentColor"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M11 5h2v10h-2zM11 17h2v2h-2z" />
        </svg>
      ) : state === "muted" ? (
        <svg
          viewBox="0 0 24 24"
          width={iconSize}
          height={iconSize}
          fill="currentColor"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M3 9v6h4l5 5V4L7 9H3Zm14 3 3.2 3.2 1.4-1.4-3.2-3.2 3.2-3.2L20.2 6 17 9.2 13.8 6l-1.4 1.4 3.2 3.2-3.2 3.2 1.4 1.4L17 12Z" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          width={iconSize}
          height={iconSize}
          fill="currentColor"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M9.2 16.4 4.8 12l-1.4 1.4 5.8 5.8L21 7.4 19.6 6 9.2 16.4Z" />
        </svg>
      )}
    </span>
  );
}

/** Compact monospace label pairing SocialDistanceBadge with short graph context. */
export function SocialDistanceTag({
  relation,
  className = "",
}: {
  relation: SocialRelation;
  className?: string;
}) {
  if (relation.isMuted) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded border border-danger/50 bg-danger-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-danger whitespace-nowrap ${className}`}
        title={relation.description}
      >
        <SocialDistanceBadge relation={relation} size={13} />
        muted
      </span>
    );
  }
  if (relation.isOvermuted) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded border border-warn/60 bg-warn-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-warn whitespace-nowrap ${className}`}
        title={relation.description}
      >
        <SocialDistanceBadge relation={relation} size={13} />
        overmuted
      </span>
    );
  }
  if (relation.distance === 0) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded border border-ok/50 bg-ok-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ok whitespace-nowrap ${className}`}
        title={relation.description}
      >
        <SocialDistanceBadge relation={relation} size={13} />
        {relation.rootedAtViewer ? "you" : "root"}
      </span>
    );
  }
  if (relation.distance === 1) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded border border-ok/50 bg-ok-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ok whitespace-nowrap ${className}`}
        title={relation.description}
      >
        <SocialDistanceBadge relation={relation} size={13} />
        following
      </span>
    );
  }
  if (relation.distance === 2) {
    const friendsLabel =
      relation.followedByFriendsCount > 0 ? ` · ${relation.followedByFriendsCount}` : "";
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded border border-info/50 bg-info-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-info whitespace-nowrap ${className}`}
        title={relation.description}
      >
        <SocialDistanceBadge relation={relation} size={13} />
        2nd deg{friendsLabel}
      </span>
    );
  }
  if (relation.distance !== null && relation.distance <= 5) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel-subtle px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-dim whitespace-nowrap ${className}`}
        title={relation.description}
      >
        {relation.distance} deg
      </span>
    );
  }
  return null;
}
