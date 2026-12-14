/**
 * Publisher Profile (`/p/:id`) — Accepts npub1..., 64-hex pubkey, or a verified
 * @nostrface.co NIP-05 handle (e.g. `/p/nostrface`, `/p/indexer`, `/p/qwen`).
 * Displays kind:0 metadata, verified NIP-05 badge, nostr-social-graph distance
 * badge, known followers ("Followed by N friends"), following/follower counts,
 * 1-click WoT Follow / Mute, Lightning Zap, aggregate swarm stats, and every
 * kind:2003 archive signed by this publisher.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { nip19 } from "nostr-tools";
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Network,
  UserCheck,
  UserPlus,
  Users,
  VolumeX,
  Zap,
} from "lucide-react";
import {
  fetchProfileNames,
  fetchPublisherLightning,
  useModelFeed,
  useSwarmHealth,
  type PublisherLightning,
} from "../lib/feed";
import { resolveHealth } from "../lib/health";
import {
  fetchProfileSocial,
  getSocialRelation,
  toggleLocalFollow,
  toggleLocalMute,
  useSocialGraph,
} from "../lib/socialGraph";
import { humanSize, toNpub, truncHex, truncPubkey } from "../lib/format";
import { useProfileName } from "../lib/profiles";
import { Badge, Button, LoadingLine, Panel } from "../components/ui";
import ModelCard from "../components/ModelCard";
import SocialDistanceBadge, { SocialDistanceTag } from "../components/SocialDistanceBadge";

function decodeStaticPubkey(id: string): string | null {
  const clean = id.trim();
  if (/^[0-9a-f]{64}$/i.test(clean)) return clean.toLowerCase();
  if (/^npub1[0-9a-z]+$/i.test(clean)) {
    try {
      const dec = nip19.decode(clean);
      if (dec.type === "npub" && typeof dec.data === "string") {
        return dec.data.toLowerCase();
      }
    } catch {
      return null;
    }
  }
  return null;
}

export default function Profile() {
  const { id = "" } = useParams();
  const [pubkey, setPubkey] = useState<string | null>(() => decodeStaticPubkey(id));
  const [resolvingHandle, setResolvingHandle] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [profile, setProfile] = useState<PublisherLightning | null>(null);
  const [friendNames, setFriendNames] = useState<Map<string, string>>(new Map());
  const [copied, setCopied] = useState(false);
  const sg = useSocialGraph();
  const cachedProfileName = useProfileName(pubkey);

  // Resolve npub / hex / @nostrface.co NIP-05 handle
  useEffect(() => {
    const direct = decodeStaticPubkey(id);
    if (direct) {
      setPubkey(direct);
      setResolveError(null);
      setResolvingHandle(false);
      return;
    }
    const handle = id.trim().toLowerCase().replace(/@nostrface\.co$/, "");
    if (!handle || !/^[a-z0-9._-]+$/.test(handle)) {
      setPubkey(null);
      setResolveError(`Unknown publisher identifier: ${id}`);
      return;
    }
    let cancelled = false;
    setResolvingHandle(true);
    setResolveError(null);
    fetch(`/.well-known/nostr.json?name=${encodeURIComponent(handle)}`, {
      headers: { Accept: "application/json" },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { names?: Record<string, string> } | null) => {
        if (cancelled) return;
        const found = data?.names?.[handle];
        if (found && /^[0-9a-f]{64}$/i.test(found)) {
          setPubkey(found.toLowerCase());
        } else {
          setPubkey(null);
          setResolveError(`No verified @nostrface.co handle found for "${handle}"`);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPubkey(null);
          setResolveError(`Failed to resolve handle "${handle}"`);
        }
      })
      .finally(() => {
        if (!cancelled) setResolvingHandle(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Fetch kind:0 profile + NIP-05 verification + live kind:3 social graph data
  useEffect(() => {
    if (!pubkey) {
      setProfile(null);
      return;
    }
    let cancelled = false;
    fetchPublisherLightning(pubkey).then((p) => {
      if (!cancelled) setProfile(p);
    });
    void fetchProfileSocial(pubkey);
    return () => {
      cancelled = true;
    };
  }, [pubkey]);

  const relation = useMemo(
    () => (pubkey ? getSocialRelation(pubkey) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pubkey, sg.version],
  );

  // Resolve kind:0 names for known friends following this profile
  const topFriendKey = relation ? relation.followedByFriends.slice(0, 8).join(",") : "";
  useEffect(() => {
    if (!topFriendKey) {
      setFriendNames(new Map());
      return;
    }
    let cancelled = false;
    const keys = topFriendKey.split(",").filter(Boolean);
    fetchProfileNames(keys).then((names) => {
      if (!cancelled) setFriendNames(names);
    });
    return () => {
      cancelled = true;
    };
  }, [topFriendKey]);

  const { models, status } = useModelFeed();
  const { index } = useSwarmHealth();

  const published = useMemo(() => {
    if (!pubkey) return [];
    const seen = new Set<string>();
    const out = [];
    for (const m of models) {
      if (m.event.pubkey.toLowerCase() !== pubkey) continue;
      const h = m.infoHashHex.toLowerCase();
      if (seen.has(h)) continue;
      seen.add(h);
      out.push({ m, health: resolveHealth(m, index) });
    }
    return out.sort(
      (a, b) =>
        b.health.seeders - a.health.seeders || b.m.event.created_at - a.m.event.created_at,
    );
  }, [models, index, pubkey]);

  const stats = useMemo(() => {
    let modelsCount = 0;
    let datasetsCount = 0;
    let totalBytes = 0;
    let totalSeeders = 0;
    for (const r of published) {
      if (r.m.type === "dataset") datasetsCount += 1;
      else modelsCount += 1;
      totalBytes += r.m.totalSize;
      totalSeeders += r.health.seeders;
    }
    return { modelsCount, datasetsCount, totalBytes, totalSeeders };
  }, [published]);

  const isLocalFollowed = Boolean(relation?.isLocalFollow);
  const isGraphFollowed = Boolean(relation?.isGraphFollow);
  const isFollowed = Boolean(relation?.isFollowed);
  const isMuted = Boolean(relation?.isMuted);

  const onToggleFollow = () => {
    if (!pubkey) return;
    toggleLocalFollow(pubkey);
  };

  const onToggleMute = () => {
    if (!pubkey) return;
    toggleLocalMute(pubkey);
  };

  const npub = pubkey ? toNpub(pubkey) : "";
  const copyNpub = async () => {
    if (!npub) return;
    try {
      await navigator.clipboard.writeText(npub);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* denied */
    }
  };

  if (resolvingHandle) {
    return (
      <main className="mx-auto max-w-[1280px] px-4 sm:px-6 py-10">
        <Panel className="p-6">
          <LoadingLine text={`resolving @nostrface.co NIP-05 handle "${id}"…`} />
        </Panel>
      </main>
    );
  }

  if (!pubkey || resolveError) {
    return (
      <main className="mx-auto max-w-[1280px] px-4 sm:px-6 py-10 space-y-4">
        <Panel className="p-8 text-center font-mono text-xs text-ink-dim space-y-2">
          <p>{resolveError ?? "Invalid publisher identifier."}</p>
          <p className="text-ink-faint">
            Use a Nostr <code className="text-ink">npub1…</code>, 64-char hex pubkey, or verified handle like{" "}
            <Link to="/p/nostrface" className="text-primary hover:underline">
              /p/nostrface
            </Link>
            .
          </p>
        </Panel>
        <Link to="/discover" className="font-mono text-xs text-primary hover:underline inline-block">
          ← Back to Discover
        </Link>
      </main>
    );
  }

  const displayTitle =
    profile?.displayName || profile?.name || cachedProfileName || truncHex(npub, 16, 8);
  const safeWebsite =
    profile?.website && /^https?:\/\//i.test(profile.website) ? profile.website : null;

  return (
    <main className="mx-auto max-w-[1280px] px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Publisher Header Card */}
      <Panel className="p-5 sm:p-6 space-y-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-4 min-w-0">
            {profile?.picture && /^https:\/\/nostrface\.co\//.test(profile.picture) ? (
              <img
                src={profile.picture}
                alt={displayTitle}
                className="w-14 h-14 rounded border border-edge-strong shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded border border-edge-strong bg-panel-subtle flex items-center justify-center font-mono text-lg font-bold text-primary shrink-0">
                {displayTitle.slice(0, 2).toUpperCase()}
              </div>
            )}

            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
                  {displayTitle}
                </h1>
                {relation && <SocialDistanceBadge relation={relation} size={20} />}
                {profile?.nip05Verified && profile.nip05Display && (
                  <Badge tone="verified" className="normal-case tracking-normal">
                    <Check className="w-3 h-3" aria-hidden="true" />
                    {profile.nip05Display}
                  </Badge>
                )}
                {relation && <SocialDistanceTag relation={relation} />}
              </div>

              <div className="flex items-center gap-2 flex-wrap font-mono text-xs">
                <button
                  type="button"
                  onClick={copyNpub}
                  className="inline-flex items-center gap-1.5 rounded border border-edge bg-panel-subtle px-2 py-0.5 text-ink-dim hover:border-primary hover:text-ink transition-colors cursor-pointer"
                  title={`Click to copy ${npub}`}
                >
                  <span>{truncHex(npub, 18, 8)}</span>
                  {copied ? (
                    <Check className="w-3 h-3 text-ok" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3 h-3 text-ink-faint" aria-hidden="true" />
                  )}
                </button>
                {safeWebsite && (
                  <a
                    href={safeWebsite}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-primary hover:underline"
                  >
                    {safeWebsite.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                )}
                {!profile?.nip05Verified && (
                  <Link
                    to="/cli#verify"
                    className="inline-flex items-center gap-1 text-[11px] text-ink-faint hover:text-primary transition-colors"
                    title="Verify this publisher key with your domain or claim an @nostrface.co handle"
                  >
                    Verify this key (NIP-05) →
                  </Link>
                )}
              </div>

              {profile?.about && (
                <p className="text-sm text-ink-dim leading-relaxed max-w-2xl pt-1">
                  {profile.about}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant={isLocalFollowed || isGraphFollowed ? "secondary" : "primary"}
              size="sm"
              onClick={onToggleFollow}
              title={
                isGraphFollowed && !isLocalFollowed
                  ? "Already followed via your Nostr kind:3 list — click to also pin locally"
                  : undefined
              }
            >
              {isLocalFollowed || isGraphFollowed ? (
                <UserCheck className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {isLocalFollowed
                ? "Following"
                : isGraphFollowed
                  ? "Following (Nostr)"
                  : "Follow"}
            </Button>
            {profile?.lud16 && (
              <a
                href={`lightning:${profile.lud16}`}
                className="inline-flex items-center gap-1.5 rounded border border-warn/50 bg-warn-tint px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-warn hover:bg-warn hover:text-on-primary transition-colors"
                title={`Zap ${profile.lud16}`}
              >
                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                Zap
              </a>
            )}
            <a
              href={`https://app.ros.rip/nostr/p/${npub}?chrome=0`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel-subtle px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-ink hover:border-primary hover:text-primary transition-colors"
              title="View kind:1 Nostr notes & replies on ROS"
            >
              Notes on ROS
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
            <Button variant={isMuted ? "danger" : "ghost"} size="sm" onClick={onToggleMute}>
              <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
              {isMuted ? "Muted" : "Mute"}
            </Button>
          </div>
        </div>

        {/* Overmuted warning banner */}
        {relation?.isOvermuted && (
          <div className="rounded border border-warn/50 bg-warn-tint px-3.5 py-2.5 flex items-start gap-2.5 font-mono text-xs text-warn">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              More mutes than follows in the active social graph ({relation.mutedByFriendsCount} mutes by network).
              Archives from overmuted accounts are hidden in Discover &amp; Search unless you explicitly follow them.
            </span>
          </div>
        )}

        {/* Nostr Social Graph Context Bar */}
        {relation && (
          <div className="rounded border border-edge bg-panel-subtle px-4 py-3 space-y-2.5 font-mono text-xs">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 text-ink">
                <Network className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                <span className="font-semibold">{relation.description}</span>
                <span className="text-ink-faint">
                  · {relation.rootedAtViewer ? "your social graph" : "public discovery graph"}
                </span>
              </div>
              <div className="flex items-center gap-4 text-[11px] text-ink-dim tabular-nums">
                <span>
                  <strong className="text-ink">{relation.followingCount.toLocaleString()}</strong> following
                </span>
                <span>
                  <strong className="text-ink">{relation.followerCount.toLocaleString()}</strong> known followers
                </span>
                {relation.mutedByFriendsCount > 0 && (
                  <span className="text-warn">
                    <strong>{relation.mutedByFriendsCount}</strong> network mutes
                  </span>
                )}
              </div>
            </div>

            {relation.followedByFriendsCount > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap text-[11px] pt-1 border-t border-edge/70">
                <span className="inline-flex items-center gap-1 text-ink-faint mr-1">
                  <Users className="w-3 h-3" aria-hidden="true" />
                  Followed by:
                </span>
                {relation.followedByFriends.slice(0, 8).map((friendPk) => (
                  <Link
                    key={friendPk}
                    to={`/p/${toNpub(friendPk)}`}
                    className="rounded border border-edge bg-panel px-2 py-0.5 text-ink-dim hover:border-primary hover:text-primary transition-colors"
                    title={toNpub(friendPk)}
                  >
                    {friendNames.get(friendPk) ?? truncPubkey(friendPk)}
                  </Link>
                ))}
                {relation.followedByFriendsCount > 8 && (
                  <span className="text-ink-faint">
                    +{(relation.followedByFriendsCount - 8).toLocaleString()} more
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Publisher Stats Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-edge font-mono">
          <div className="rounded border border-edge bg-panel-subtle p-3">
            <div className="text-[10px] uppercase tracking-widest text-ink-faint">Models</div>
            <div className="font-display text-xl font-bold text-ink mt-0.5 tabular-nums">
              {stats.modelsCount}
            </div>
          </div>
          <div className="rounded border border-edge bg-panel-subtle p-3">
            <div className="text-[10px] uppercase tracking-widest text-ink-faint">Datasets</div>
            <div className="font-display text-xl font-bold text-info mt-0.5 tabular-nums">
              {stats.datasetsCount}
            </div>
          </div>
          <div className="rounded border border-edge bg-panel-subtle p-3">
            <div className="text-[10px] uppercase tracking-widest text-ink-faint">Indexed</div>
            <div className="font-display text-xl font-bold text-primary mt-0.5 tabular-nums">
              {humanSize(stats.totalBytes)}
            </div>
          </div>
          <div className="rounded border border-edge bg-panel-subtle p-3">
            <div className="text-[10px] uppercase tracking-widest text-ink-faint">Live Seeders</div>
            <div className="font-display text-xl font-bold text-ok mt-0.5 tabular-nums">
              {stats.totalSeeders.toLocaleString()}
            </div>
          </div>
        </div>
      </Panel>

      {/* Published Archives */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="font-display text-xl font-bold text-ink">
            Signed Archives ({published.length})
          </h2>
          <Link to="/discover" className="font-mono text-xs text-primary hover:underline">
            Explore full catalog →
          </Link>
        </div>

        {status === "connecting" && published.length === 0 ? (
          <Panel className="p-6">
            <LoadingLine text="querying relays for this publisher's kind-2003 events…" />
          </Panel>
        ) : published.length === 0 ? (
          <Panel className="p-8 text-center font-mono text-xs text-ink-dim">
            No kind-2003 model or dataset events found for this publisher on your configured relays.
          </Panel>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {published.map(({ m, health }) => (
              <ModelCard
                key={m.event.id}
                m={m}
                health={health}
                followed={isFollowed}
                relation={relation}
              />
            ))}
          </div>
        )}
      </section>

      {/* Lab / Publisher NIP-05 Verification Note */}
      <Panel className="p-4 bg-panel-subtle flex items-center justify-between gap-3 flex-wrap font-mono text-xs text-ink-dim">
        <span>
          Publishing open weights? Request a manually verified{" "}
          <code className="text-primary">yourlab@nostrface.co</code> NIP-05 handle (or verify your own domain).
        </span>
        <a
          href="https://github.com/nostrface/nostrface"
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary font-semibold hover:underline shrink-0"
        >
          Verify via GitHub →
        </a>
      </Panel>
    </main>
  );
}
