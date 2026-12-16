/**
 * ModelDetail — OpenWeights v2 Terminal Archive.
 * Breadcrumbs, title + type/trust/WoT badges, publisher npub, metadata chip bar,
 * CLI download/seed + MAGNET/SEED/ZAP action bar, 2-col Swarm Health & Hybrid Torrent cards,
 * accessible tabs (Files | Comments | Seeding | Reports & Event), plus README + comments.
 */
import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { nip19 } from "nostr-tools";
import {
  Activity,
  Award,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Flag,
  GitBranch,
  Link2,
  Magnet,
  Network,
  Radio,
  RefreshCw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Upload,
  UserCheck,
  UserPlus,
  VolumeX,
  X,
} from "lucide-react";
import {
  classifyTrust,
  computeSliceCoverage,
  DEFAULT_IPFS_GATEWAYS,
  ipfsGatewayUrls,
  partitionModelSlices,
  REPORT_TYPES,
  type ParsedModelEvent,
} from "@nostrface/core";
import {
  getCachedModel,
  useCatalogIndex,
  useModelFeed,
  useModelPublishers,
  useComments,
  useSeedingStatus,
  useSwarmHealth,
  postComment,
  publishSeedingStatus,
  publishReport,
  fetchPublisherLightning,
  type PublisherLightning,
} from "../lib/feed";
import {
  fetchUpstreamLabClaim,
  rankModelPublishers,
  upstreamHfRepoOf,
  type UpstreamLabClaimResult,
} from "../lib/publishers";
import {
  getSocialRelation,
  shouldHideAuthor,
  toggleLocalFollow,
  toggleLocalMute,
  useSocialGraph,
} from "../lib/socialGraph";
import { magnetFor } from "../components/ModelCard";
import {
  AsciiHealthBar,
  Badge,
  Button,
  Chip,
  CopyCommand,
  MonoInput,
  Panel,
  Segmented,
  Tabs,
} from "../components/ui";
import { HealthBadge, TypeBadge } from "../components/HealthBadge";
import PublisherBadge from "../components/PublisherBadge";
import SocialDistanceBadge from "../components/SocialDistanceBadge";
import UserAvatar from "../components/UserAvatar";
import { useProfile } from "../lib/profiles";
import { coolName } from "../lib/coolName";
import {
  CodeFileViewer,
  ModelCardViewer,
  findPreviewablePythonFiles,
  isOnionBrowser,
  isPreviewableFile,
  resolvePreviewUrl,
} from "../components/FilePreview";
import ArchivePendingCard from "../components/ArchivePendingCard";
import ModelLineageGraph from "../components/ModelLineageGraph";
import { SeederZap, useZap, ZapButton } from "../components/ZapButton";
import { rankSeeders } from "../lib/seeders";
import { resolveHealth } from "../lib/health";
import { buildModelLineage } from "../lib/lineage";
import { displayWebSeedsFor } from "../lib/webseed";
import {
  downloadCommandFor,
  humanSize,
  relativeTime,
  runCommandFor,
  sliceCommandFor,
  toNpub,
  truncHex,
} from "../lib/format";

type DetailTab = "card" | "files" | "lineage" | "slices" | "comments" | "seeding" | "reports";
type DownloadTab = "cli" | "bittorrent" | "webseeds" | "ipfs";

const DETAIL_TABS = new Set<DetailTab>(["card", "files", "lineage", "slices", "comments", "seeding", "reports"]);
function detailTabFromHash(hash: string): DetailTab {
  const clean = hash.replace(/^#/, "").trim().toLowerCase();
  if (clean === "overview") return "card";
  if (clean === "graph" || clean === "family") return "lineage";
  if (clean === "swarm") return "slices";
  if (DETAIL_TABS.has(clean as DetailTab)) return clean as DetailTab;
  return "card";
}

function resolveFromCache(infoHash: string): ParsedModelEvent | null {
  if (!infoHash) return null;
  const cached = getCachedModel(infoHash);
  return cached && cached.event.sig ? cached : null;
}

export default function ModelDetail({ routeType }: { routeType?: "model" | "dataset" } = {}) {
  const { infohash = "", org = "", repo = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const targetModelId = org && repo ? `${org}/${repo}` : "";
  const routeKey = infohash ? `h:${infohash.toLowerCase()}` : `d:${routeType ?? "any"}:${targetModelId.toLowerCase()}`;

  const [copied, setCopied] = useState<string | null>(null);
  const [tab, setTabState] = useState<DetailTab>(() => detailTabFromHash(location.hash));
  const setTab = (next: DetailTab) => {
    setTabState(next);
    const nextHash = next === "card" ? "" : `#${next}`;
    if (location.hash !== nextHash) {
      navigate({ pathname: location.pathname, search: location.search, hash: nextHash }, { replace: true });
    }
  };
  useEffect(() => {
    setTabState(detailTabFromHash(location.hash));
  }, [location.hash]);
  const [downloadTab, setDownloadTab] = useState<DownloadTab>("cli");
  const [autoSeed, setAutoSeed] = useState(true);
  const [resolved, setResolved] = useState<ParsedModelEvent | null>(() =>
    resolveFromCache(infohash),
  );
  const [previewFile, setPreviewFile] = useState<{ name: string; size: number; sha256?: string } | null>(null);
  const [expandedSliceId, setExpandedSliceId] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [badgeOpen, setBadgeOpen] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const claimDialogRef = useRef<HTMLDialogElement | null>(null);
  const claimTitleId = useId();
  const [selectedPublisherKey, setSelectedPublisherKey] = useState<string | null>(null);
  const [labClaim, setLabClaim] = useState<UpstreamLabClaimResult | null>(null);
  const [hfCheck, setHfCheck] = useState<
    | { status: "idle" }
    | { status: "checking" }
    | { status: "up-to-date"; sha: string }
    | { status: "update-available"; sha: string; lastModified?: string }
    | { status: "rescued"; code: number }
    | { status: "error"; message: string }
  >({ status: "idle" });
  const previewAnchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const dialog = claimDialogRef.current;
    if (!dialog) return;
    if (claimOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [claimOpen]);

  useEffect(() => {
    const dialog = claimDialogRef.current;
    if (!dialog || typeof HTMLDialogElement === "undefined" || "closedBy" in HTMLDialogElement.prototype) {
      return;
    }
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) dialog.close();
      pressedOutside = false;
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, [claimOpen]);

  useEffect(() => {
    setHfCheck({ status: "idle" });
    setShareOpen(false);
    setClaimOpen(false);
    setSelectedPublisherKey(null);
    setLabClaim(null);
  }, [routeKey]);

  useEffect(() => {
    if (!previewFile || tab !== "files") return;
    const raf = requestAnimationFrame(() => {
      const el = previewAnchorRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.top < 68 || rect.top > window.innerHeight * 0.55) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [previewFile, tab]);

  const catalog = useCatalogIndex();
  const catalogMatch = targetModelId
    ? catalog.byModelId.get(targetModelId.toLowerCase())
    : undefined;
  const effectiveHash = infohash
    ? infohash.toLowerCase()
    : catalogMatch && (!routeType || catalogMatch.type === routeType)
      ? catalogMatch.infoHashHex.toLowerCase()
      : "";

  useEffect(() => {
    setResolved(resolveFromCache(effectiveHash));
  }, [effectiveHash]);

  useEffect(() => {
    setPreviewFile(null);
    setExpandedSliceId(null);
    setTabState(detailTabFromHash(location.hash));
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [routeKey]);

  const hasQueryTarget = Boolean(effectiveHash || targetModelId);
  const tagFilter: Record<string, string[]> | undefined = effectiveHash
    ? { x: [effectiveHash] }
    : targetModelId
      ? { d: [targetModelId] }
      : undefined;
  const feedOptions = {
    enabled: !resolved && hasQueryTarget,
    tagFilter,
  };

  const { models, status } = useModelFeed(feedOptions);
  useEffect(() => {
    if (resolved || models.length === 0) return;
    // Never accept unsigned /api/stats.json summaries or mismatched events on ModelDetail
    const signedMatches = models.filter((x) => {
      if (!x.event.sig) return false;
      if (effectiveHash) {
        return (
          x.infoHashHex.toLowerCase() === effectiveHash ||
          x.infoHashV2?.toLowerCase() === effectiveHash
        );
      }
      if (targetModelId) {
        return x.modelId.toLowerCase() === targetModelId.toLowerCase();
      }
      return true;
    });
    if (signedMatches.length === 0) return;
    const matching = routeType ? signedMatches.filter((x) => x.type === routeType) : signedMatches;
    const pool = matching.length > 0 ? matching : signedMatches;
    const ranked = rankModelPublishers(pool, {
      isTrusted: (pk) => getSocialRelation(pk).isTrustedAuthority,
    });
    if (ranked?.primary.model) setResolved(ranked.primary.model);
  }, [models, resolved, routeType, effectiveHash, targetModelId]);

  const sg = useSocialGraph();
  const [showHiddenComments, setShowHiddenComments] = useState(false);

  const relayedPublishers = useModelPublishers(
    resolved?.infoHashHex ?? effectiveHash,
    resolved?.modelId ?? targetModelId,
  );

  const labClaimRepoKey = resolved ? `${resolved.type}:${resolved.modelId}` : "";
  useEffect(() => {
    if (!resolved) return;
    let cancelled = false;
    void fetchUpstreamLabClaim(resolved).then((res) => {
      if (!cancelled) setLabClaim(res);
    });
    return () => {
      cancelled = true;
    };
  }, [labClaimRepoKey]);

  const publisherResolution = useMemo(() => {
    const candidates: ParsedModelEvent[] = [];
    if (resolved) candidates.push(resolved);
    for (const rp of relayedPublishers) {
      if (routeType && rp.type !== routeType) continue;
      candidates.push(rp);
    }
    return rankModelPublishers(candidates, {
      labPubkeys: labClaim?.pubkeys ?? [],
      isTrusted: (pk) => getSocialRelation(pk).isTrustedAuthority,
    });
  }, [resolved, relayedPublishers, routeType, labClaim, sg.version]);

  const activePublisherEntry = useMemo(() => {
    if (!publisherResolution) return null;
    if (selectedPublisherKey) {
      const hit = publisherResolution.publishers.find(
        (p) => p.model.event.pubkey.toLowerCase() === selectedPublisherKey,
      );
      if (hit) return hit;
    }
    return publisherResolution.primary;
  }, [publisherResolution, selectedPublisherKey]);

  const activeModel = activePublisherEntry?.model ?? resolved;

  const publisherRelation = activeModel ? getSocialRelation(activeModel.event.pubkey) : null;
  const followed = Boolean(publisherRelation?.isFollowed);
  const hashesPublished = activeModel
    ? activeModel.files.length > 0 && activeModel.files.every((f) => Boolean(f.sha256))
    : false;
  const trust = activeModel
    ? classifyTrust({
        event: activeModel.event,
        followed,
        followDistance: publisherRelation?.distance,
        overmuted: publisherRelation?.isOvermuted,
        hashesPublished,
      })
    : null;
  void sg.version;

  const { comments } = useComments(activeModel?.event.id ?? "");
  const { statuses } = useSeedingStatus(activeModel?.infoHashHex ?? "");
  const { index: healthIndex } = useSwarmHealth();
  const cachedPublisherProfile = useProfile(activeModel?.event.pubkey);

  const lineage = useMemo(() => {
    if (!activeModel) return null;
    return buildModelLineage(activeModel, catalog.byModelId.values());
  }, [activeModel, catalog]);

  const pyFiles = useMemo(
    () => (activeModel ? findPreviewablePythonFiles(activeModel.files) : []),
    [activeModel],
  );

  const neventStr = useMemo(() => {
    if (!activeModel) return "";
    try {
      return nip19.neventEncode({
        id: activeModel.event.id,
        author: activeModel.event.pubkey,
        relays: [
          "wss://relay.nostrface.co",
          "wss://relay2.nostrface.co",
          "wss://relay3.nostrface.co",
        ],
      });
    } catch {
      return activeModel.event.id;
    }
  }, [activeModel]);

  const variantSiblings = useMemo(() => {
    if (!lineage || lineage.totalNodes < 2) return [];
    const seen = new Set<string>();
    const all = [...lineage.base, ...lineage.derivatives, ...lineage.quants];
    return all.filter((n) => {
      const k = n.model.infoHashHex.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [lineage]);

  const [lightning, setLightning] = useState<PublisherLightning | null>(null);
  useEffect(() => {
    if (!activeModel) return;
    let cancelled = false;
    fetchPublisherLightning(activeModel.event.pubkey).then((l) => {
      if (!cancelled) setLightning(l);
    });
    return () => {
      cancelled = true;
    };
  }, [activeModel]);
  const zap = useZap(activeModel?.event, lightning?.lud16);

  const [commentText, setCommentText] = useState("");
  const [posting, setPosting] = useState(false);
  const [postMsg, setPostMsg] = useState<string | null>(null);
  const submitComment = async () => {
    if (!activeModel || !commentText.trim()) return;
    setPosting(true);
    setPostMsg(null);
    try {
      const res = await postComment({
        rootEventId: activeModel.event.id,
        modelAddress: activeModel.modelId,
        publisherPubkey: activeModel.event.pubkey,
        content: commentText.trim(),
      });
      setPostMsg(
        res.accepted
          ? "comment published"
          : "comment published — some relays rejected it",
      );
      setCommentText("");
    } catch (err) {
      setPostMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPosting(false);
    }
  };

  const [seedingMsg, setSeedingMsg] = useState<string | null>(null);
  const seedThis = async () => {
    if (!activeModel) return;
    setSeedingMsg(null);
    try {
      const res = await publishSeedingStatus({
        infoHashHex: activeModel.infoHashHex,
        modelId: activeModel.modelId,
        note: "I'm seeding this",
      });
      setSeedingMsg(
        res.accepted
          ? "seeding status published (kind 2005)"
          : "published — some relays rejected it",
      );
    } catch (err) {
      setSeedingMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const report = async (reportType: string) => {
    if (!activeModel) return;
    setActionMsg(null);
    try {
      const res = await publishReport({
        reportType,
        eventId: activeModel.event.id,
        targetPubkey: activeModel.event.pubkey,
        infoHashHex: activeModel.infoHashHex,
      });
      setActionMsg(
        res.accepted
          ? `report (${reportType}) published (kind 1984)`
          : "report published — some relays rejected it",
      );
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : String(err));
    }
  };
  const mutePublisher = () => {
    if (!activeModel) return;
    const pk = activeModel.event.pubkey;
    const nowMuted = toggleLocalMute(pk);
    setActionMsg(nowMuted ? "publisher muted locally" : "publisher unmuted");
  };
  const followPublisher = () => {
    if (!activeModel) return;
    toggleLocalFollow(activeModel.event.pubkey);
  };

  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied((cur) => (cur === label ? null : cur)), 1500);
    } catch {
      /* clipboard denied */
    }
  };

  if (!activeModel) {
    if (targetModelId && status !== "connecting" && status !== "error") {
      return (
        <main className="mx-auto max-w-[1440px] px-4 sm:px-6 py-10">
          <ArchivePendingCard modelId={targetModelId} routeType={routeType} />
        </main>
      );
    }
    return (
      <main className="mx-auto max-w-[1440px] px-4 sm:px-6 py-10 space-y-4">
        <Panel className="p-8 text-center font-mono text-xs text-ink-dim">
          {status === "connecting"
            ? `querying relays for ${targetModelId || infohash}…`
            : status === "error"
              ? "no relay reachable — open Settings and configure a relay"
              : `no kind-2003 event found for ${targetModelId || infohash}`}
        </Panel>
        <Link to="/discover" className="font-mono text-xs text-primary hover:underline inline-block">
          ← Back to Discover
        </Link>
      </main>
    );
  }

  const m = activeModel;
  const upstreamClaimRepo = upstreamHfRepoOf(m);
  const magnet = magnetFor(m);
  const shaCount = m.files.filter((f) => f.sha256).length;
  const health = resolveHealth(m, healthIndex);
  const slices = partitionModelSlices(m.files);
  const sliceCoverage = computeSliceCoverage(slices, health.seeders, statuses);
  const webSeedList = displayWebSeedsFor(m);
  const flatSeeds = webSeedList.filter((w) => w.flat);
  const bep19Seeds = webSeedList.filter((w) => !w.flat);
  const downloadCmd = downloadCommandFor(m, autoSeed);
  const httpsOnlyCmd = `${downloadCommandFor(m, false)} --no-p2p`;
  const upstreamRevUrl =
    m.upstream && m.revision && /huggingface\.co\//.test(m.upstream)
      ? `${m.upstream.replace(/\/+$/, "")}/tree/${m.revision}`
      : null;
  const publisherNpub = toNpub(m.event.pubkey);
  const explicitPublisherName =
    lightning?.displayName || lightning?.name || cachedPublisherProfile?.name || null;
  const publisherName = explicitPublisherName || coolName(m.event.pubkey);
  const publisherPicture = lightning?.picture || cachedPublisherProfile?.picture || null;
  const [orgPart, namePart] = m.modelId.includes("/")
    ? m.modelId.split("/", 2)
    : ["", m.modelId];

  const hasHfRepoId = Boolean(orgPart && namePart && !orgPart.includes(" ") && !namePart.includes(" "));
  const canonicalUrl = hasHfRepoId
    ? `https://nostrface.co/${m.type === "dataset" ? "datasets/" : ""}${orgPart}/${namePart}`
    : `https://nostrface.co/model/${m.infoHashHex.toLowerCase()}`;
  const badgePath = hasHfRepoId
    ? `/badge/${m.type === "dataset" ? "datasets" : "models"}/${encodeURIComponent(orgPart)}/${encodeURIComponent(namePart)}.svg`
    : `/badge/${encodeURIComponent(m.infoHashHex.toLowerCase())}.svg`;
  const badgeFullUrl = `https://nostrface.co${badgePath}`;
  const badgeMarkdown = `[![Archived on NostrFace](${badgeFullUrl})](${canonicalUrl})`;
  const badgeHtml = `<a href="${canonicalUrl}"><img src="${badgeFullUrl}" alt="Archived on NostrFace" height="20" /></a>`;

  const checkHfUpstream = async () => {
    if (!hasHfRepoId || isOnionBrowser()) return;
    setHfCheck({ status: "checking" });
    try {
      const prefix = m.type === "dataset" ? "datasets" : "models";
      const res = await fetch(
        `https://huggingface.co/api/${prefix}/${encodeURIComponent(orgPart)}/${encodeURIComponent(namePart)}`,
        { headers: { Accept: "application/json" } },
      );
      if (res.status === 404 || res.status === 401 || res.status === 403) {
        setHfCheck({ status: "rescued", code: res.status });
        return;
      }
      if (!res.ok) {
        setHfCheck({ status: "error", message: `HF returned HTTP ${res.status}` });
        return;
      }
      const data = (await res.json()) as { sha?: string; lastModified?: string };
      const latestSha = typeof data.sha === "string" ? data.sha.trim() : "";
      if (!latestSha) {
        setHfCheck({ status: "error", message: "Upstream commit SHA unavailable" });
        return;
      }
      if (m.revision && latestSha.toLowerCase().startsWith(m.revision.toLowerCase().slice(0, 12))) {
        setHfCheck({ status: "up-to-date", sha: latestSha });
      } else {
        setHfCheck({ status: "update-available", sha: latestSha, lastModified: data.lastModified });
      }
    } catch {
      setHfCheck({ status: "error", message: "Could not reach huggingface.co" });
    }
  };

  const openPythonAudit = () => {
    if (pyFiles.length === 0) return;
    setPreviewFile(pyFiles[0]);
    setTab("files");
  };

  return (
    <main className="mx-auto max-w-[1440px] px-4 sm:px-6 py-6 space-y-5">
      {/* Header Panel */}
      <Panel className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap font-mono text-[11px] text-ink-faint">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 flex-wrap">
            <Link to="/discover" className="hover:text-primary">
              Discover
            </Link>
            <span>/</span>
            <Link to={`/search?type=${m.type}`} className="hover:text-primary">
              {m.type === "dataset" ? "Datasets" : "Models"}
            </Link>
            {orgPart && (
              <>
                <span>/</span>
                <Link
                  to={`/search?q=${encodeURIComponent(orgPart)}`}
                  className="hover:text-primary"
                >
                  {orgPart}
                </Link>
              </>
            )}
            <span>/</span>
            <span className="text-ink-dim">{namePart}</span>
          </nav>
          <div className="flex items-center gap-2 flex-wrap">
            <span>
              NOSTR KIND {m.event.kind} · EVENT {truncHex(m.event.id, 6, 4)}
            </span>
            <button
              type="button"
              onClick={() => setShareOpen((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                shareOpen
                  ? "border-primary bg-primary-tint text-primary"
                  : "border-edge-strong bg-panel-subtle text-ink-dim hover:border-primary hover:text-primary"
              }`}
              title="Share link, Nostr nevent, or magnet URI"
            >
              <Share2 className="w-3 h-3" aria-hidden="true" />
              Share
            </button>
            <button
              type="button"
              onClick={() => setBadgeOpen((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                badgeOpen
                  ? "border-primary bg-primary-tint text-primary"
                  : "border-edge-strong bg-panel-subtle text-ink-dim hover:border-primary hover:text-primary"
              }`}
              title="Embed live NostrFace SVG badge in your README"
            >
              <Award className="w-3 h-3" aria-hidden="true" />
              README Badge
            </button>
          </div>
        </div>

        {/* Share Drawer */}
        {shareOpen && (
          <div className="rounded border border-primary/35 bg-panel-subtle p-3 space-y-2 font-mono text-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[10px] font-semibold uppercase tracking-widest text-primary">
                Share Permanent Archive Links
              </span>
              <a
                href={`https://x.com/intent/tweet?text=${encodeURIComponent(`${m.modelId} (${humanSize(m.totalSize)}) is permanently archived on @nostrface — SHA-256 verified over Nostr + BitTorrent:`)}&url=${encodeURIComponent(canonicalUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
              >
                Post on X
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => copy("share-url", canonicalUrl)}
                className="inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel px-2.5 py-1 text-[11px] text-ink hover:border-primary hover:text-primary cursor-pointer"
              >
                {copied === "share-url" ? <Check className="w-3 h-3 text-ok" /> : <Link2 className="w-3 h-3" />}
                {copied === "share-url" ? "Copied URL" : "Copy Page URL"}
              </button>
              <button
                type="button"
                onClick={() => copy("share-nevent", `nostr:${neventStr}`)}
                className="inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel px-2.5 py-1 text-[11px] text-ink hover:border-primary hover:text-primary cursor-pointer"
                title={neventStr}
              >
                {copied === "share-nevent" ? <Check className="w-3 h-3 text-ok" /> : <Radio className="w-3 h-3 text-primary" />}
                {copied === "share-nevent" ? "Copied nevent" : "Copy nostr:nevent"}
              </button>
              <button
                type="button"
                onClick={() => copy("share-magnet", magnet)}
                className="inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel px-2.5 py-1 text-[11px] text-ink hover:border-primary hover:text-primary cursor-pointer"
              >
                {copied === "share-magnet" ? <Check className="w-3 h-3 text-ok" /> : <Magnet className="w-3 h-3" />}
                {copied === "share-magnet" ? "Copied Magnet" : "Copy Magnet URI"}
              </button>
            </div>
          </div>
        )}

        {/* Live README SVG Badge Embed Box */}
        {badgeOpen && (
          <div className="rounded border border-primary/35 bg-panel-subtle p-3.5 space-y-2.5 font-mono text-xs">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="text-[10px] font-semibold uppercase tracking-widest text-primary">
                  Live README Badge
                </span>
                <img
                  src={badgePath}
                  alt={`Archived on NostrFace: ${m.modelId}`}
                  height={20}
                  loading="lazy"
                  className="h-5"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => copy("badge-md", badgeMarkdown)}
                  className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel px-2.5 py-1 text-[11px] text-ink hover:border-primary hover:text-primary cursor-pointer"
                >
                  {copied === "badge-md" ? <Check className="w-3 h-3 text-ok" /> : <Copy className="w-3 h-3" />}
                  {copied === "badge-md" ? "Copied Markdown" : "Copy Markdown"}
                </button>
                <button
                  type="button"
                  onClick={() => copy("badge-html", badgeHtml)}
                  className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel px-2.5 py-1 text-[11px] text-ink-dim hover:border-primary hover:text-primary cursor-pointer"
                >
                  {copied === "badge-html" ? <Check className="w-3 h-3 text-ok" /> : <Code2 className="w-3 h-3" />}
                  {copied === "badge-html" ? "Copied HTML" : "HTML"}
                </button>
              </div>
            </div>
            <div className="rounded border border-edge bg-panel px-3 py-1.5 text-[11px] text-ink-dim overflow-x-auto whitespace-nowrap">
              <code>{badgeMarkdown}</code>
            </div>
          </div>
        )}

        {/* Title + badges */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
              {m.title}
            </h1>
            <TypeBadge type={m.type} />
            {publisherRelation?.isOvermuted && (
              <Badge tone="danger">
                <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                overmuted
              </Badge>
            )}
            {!hashesPublished && (
              <Badge tone="unverified">
                <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                no sha-256
              </Badge>
            )}
            {trust?.signatureValid ? (
              <Badge tone="verified">
                <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                sig valid
              </Badge>
            ) : (
              <Badge tone="danger">
                <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                sig invalid
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2.5 flex-wrap font-mono text-xs">
            <span className="text-ink-faint">Publisher:</span>
            <Link
              to={`/p/${publisherNpub}`}
              className="inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-ink hover:text-primary transition-colors"
              title={`${publisherName} (${publisherNpub})`}
            >
              <UserAvatar
                pubkey={m.event.pubkey}
                picture={publisherPicture}
                name={publisherName}
                size={20}
              />
              <span className={explicitPublisherName ? "" : "italic opacity-80 font-medium"}>
                {publisherName}
              </span>
              {publisherRelation && <SocialDistanceBadge relation={publisherRelation} size={15} />}
            </Link>
            {activePublisherEntry?.labVerified && (
              <Badge
                tone="verified"
                className="border-primary/60 bg-primary-tint text-primary font-semibold"
              >
                <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                Official Lab
              </Badge>
            )}
            {lightning?.nip05Verified && lightning.nip05Display && (
              <Link to={`/p/${publisherNpub}`}>
                <Badge tone="verified" className="normal-case tracking-normal hover:border-primary">
                  <Check className="w-3 h-3" aria-hidden="true" />
                  {lightning.nip05Display}
                </Badge>
              </Link>
            )}
            {publisherResolution && publisherResolution.coSigners.length > 0 && (
              <span
                className="inline-flex items-center gap-1 rounded border border-ok/35 bg-ok-tint/60 px-1.5 py-0.5 text-[10px] font-semibold text-ok"
                title="Multiple independent Nostr pubkeys signed this exact canonical BEP-52 infohash"
              >
                <Check className="w-3 h-3" aria-hidden="true" />
                Co-signed +{publisherResolution.coSigners.length}
              </span>
            )}
            <button
              type="button"
              onClick={() => copy("pub", publisherNpub)}
              className="inline-flex items-center gap-1 rounded border border-edge bg-panel-subtle px-1.5 py-0.5 text-[11px] text-ink-dim hover:border-primary hover:text-ink transition-colors cursor-pointer"
              title={`Copy publisher npub (${publisherNpub})`}
              aria-label={`Copy publisher npub ${publisherNpub}`}
            >
              {copied === "pub" ? (
                <Check className="w-3 h-3 text-ok" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3 text-ink-faint" aria-hidden="true" />
              )}
              <span>{copied === "pub" ? "Copied" : "npub"}</span>
            </button>
            {publisherRelation && (publisherRelation.distance !== null || publisherRelation.isMuted || publisherRelation.isOvermuted) && (
              <span className={
                publisherRelation.isOvermuted || publisherRelation.isMuted ? "text-warn"
                  : (publisherRelation.distance ?? Infinity) <= 1 ? "text-ok"
                  : publisherRelation.distance === 2 ? "text-info" : "text-ink-faint"
              }>
                · {publisherRelation.description}
              </span>
            )}
            <button
              type="button"
              onClick={followPublisher}
              className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel-subtle px-2 py-0.5 text-[11px] text-ink-dim hover:border-primary hover:text-primary transition-colors cursor-pointer"
              title={
                publisherRelation?.isLocalFollow
                  ? "Remove from local Web-of-Trust follows"
                  : "Follow publisher in Web-of-Trust"
              }
            >
              {publisherRelation?.isLocalFollow || publisherRelation?.isGraphFollow ? (
                <UserCheck className="w-3 h-3 text-ok" aria-hidden="true" />
              ) : (
                <UserPlus className="w-3 h-3" aria-hidden="true" />
              )}
              {publisherRelation?.isLocalFollow
                ? "Following"
                : publisherRelation?.isGraphFollow
                  ? "Following (Nostr)"
                  : "Follow"}
            </button>
            {!activePublisherEntry?.labVerified && upstreamClaimRepo && (
              <button
                type="button"
                onClick={() => setClaimOpen((v) => !v)}
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] transition-colors cursor-pointer ${
                  claimOpen
                    ? "border-primary bg-primary-tint text-primary"
                    : "border-edge bg-panel-subtle text-ink-faint hover:border-primary hover:text-primary"
                }`}
                title={`Zero-gatekeeper cryptographic claim for ${orgPart || upstreamClaimRepo}`}
              >
                <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                {orgPart ? `Claim as ${orgPart}` : "Claim model"}
              </button>
            )}
            {trust && trust.warnings.length > 0 && (
              <span className="text-warn">· {trust.warnings.join(" · ")}</span>
            )}
          </div>

          {/* Multi-Publisher / Co-Signer Switcher */}
          {publisherResolution && publisherResolution.publishers.length > 1 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-1 font-mono text-[11px]">
              <span className="text-[10px] uppercase tracking-widest text-ink-faint mr-0.5">
                Publishers ({publisherResolution.publishers.length}):
              </span>
              {publisherResolution.publishers.map((entry) => {
                const pk = entry.model.event.pubkey.toLowerCase();
                const isActive = entry.model.event.id === m.event.id;
                const label = coolName(pk);
                const tierLabel = entry.labVerified
                  ? "OFFICIAL LAB"
                  : entry.wotTrusted
                    ? "TRUSTED"
                    : "SELF-CLAIMED";
                return (
                  <button
                    key={entry.model.event.id}
                    type="button"
                    onClick={() => setSelectedPublisherKey(pk)}
                    className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10px] transition-colors cursor-pointer ${
                      isActive
                        ? "border-primary bg-primary-tint text-primary font-semibold"
                        : "border-edge bg-panel-subtle text-ink-dim hover:border-primary hover:text-ink"
                    }`}
                    title={`View signed kind:2003 event by ${toNpub(pk)} (${tierLabel}${entry.sameInfoHash ? " · exact SHA-256 co-signer" : ""})`}
                  >
                    <span>{label}</span>
                    <span className="opacity-70">· {tierLabel}</span>
                    {entry.sameInfoHash && !isActive && (
                      <span className="text-ok">· same hash</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Metadata chip strip */}
        <div className="flex items-center gap-2 flex-wrap pt-1">
          {m.license && <Chip>license: {m.license}</Chip>}
          {m.architecture && <Chip>arch: {m.architecture}</Chip>}
          {m.quantization && <Chip tone="primary">quant: {m.quantization}</Chip>}
          {m.params && <Chip>params: {m.params}</Chip>}
          {m.totalSize > 0 && <Chip>size: {humanSize(m.totalSize)}</Chip>}
          {m.formats.map((f) => (
            <Chip key={f}>{f}</Chip>
          ))}
          {m.revision &&
            (upstreamRevUrl ? (
              <a
                href={upstreamRevUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded border border-info/40 bg-info-tint px-2 py-0.5 font-mono text-[10px] font-medium text-info hover:underline"
              >
                revision: {truncHex(m.revision, 8, 0)}
                <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
              </a>
            ) : (
              <Chip tone="info">revision: {truncHex(m.revision, 10, 0)}</Chip>
            ))}
          {m.upstream && /^https?:\/\//.test(m.upstream) && (
            <a
              href={m.upstream}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel-subtle px-2 py-0.5 font-mono text-[10px] text-ink-dim hover:border-primary hover:text-primary"
            >
              upstream
              <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
            </a>
          )}
          {lineage && (lineage.totalNodes >= 2 || lineage.externalBaseModel) && (
            <button
              type="button"
              onClick={() => setTab("lineage")}
              className="inline-flex items-center gap-1 rounded border border-primary/40 bg-primary-tint px-2 py-0.5 font-mono text-[10px] font-medium text-primary hover:border-primary transition-colors cursor-pointer"
              title="View Model Lineage Graph"
            >
              <GitBranch className="w-2.5 h-2.5" aria-hidden="true" />
              lineage: {lineage.totalMatched}
            </button>
          )}
          {pyFiles.length > 0 && (
            <button
              type="button"
              onClick={openPythonAudit}
              className="inline-flex items-center gap-1 rounded border border-warn/50 bg-warn-tint px-2 py-0.5 font-mono text-[10px] font-semibold text-warn hover:bg-warn hover:text-on-primary transition-colors cursor-pointer"
              title="Inspect custom Python files executed by --trust-remote-code"
            >
              <ShieldAlert className="w-2.5 h-2.5" aria-hidden="true" />
              Audit {pyFiles.length} .py file{pyFiles.length === 1 ? "" : "s"}
            </button>
          )}
          {hasHfRepoId && !isOnionBrowser() && (
            <button
              type="button"
              onClick={checkHfUpstream}
              disabled={hfCheck.status === "checking"}
              className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel-subtle px-2 py-0.5 font-mono text-[10px] font-medium text-ink-dim hover:border-primary hover:text-primary disabled:opacity-50 transition-colors cursor-pointer"
              title="Compare archived commit against live Hugging Face HEAD"
            >
              <RefreshCw
                className={`w-2.5 h-2.5 ${hfCheck.status === "checking" ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {hfCheck.status === "checking" ? "Checking HF…" : "Check HF Updates"}
            </button>
          )}
        </div>

        {/* Upstream HF Update Check Result */}
        {hfCheck.status !== "idle" && hfCheck.status !== "checking" && (
          <div
            className={`rounded border px-3 py-2 flex items-center justify-between gap-3 flex-wrap font-mono text-xs ${
              hfCheck.status === "up-to-date"
                ? "border-ok/40 bg-ok-tint/50 text-ok"
                : hfCheck.status === "rescued"
                  ? "border-primary/45 bg-primary-tint/50 text-primary"
                  : hfCheck.status === "update-available"
                    ? "border-warn/45 bg-warn-tint/50 text-warn"
                    : "border-edge-strong bg-panel-subtle text-ink-dim"
            }`}
          >
            <span>
              {hfCheck.status === "up-to-date" && (
                <>
                  ✓ Up to date with Hugging Face HEAD (<code>{hfCheck.sha.slice(0, 12)}</code>).
                </>
              )}
              {hfCheck.status === "rescued" && (
                <>
                  ★ Rescued Archive — upstream returned HTTP {hfCheck.code} (deleted or gated on Hugging Face), preserved permanently on NostrFace.
                </>
              )}
              {hfCheck.status === "update-available" && (
                <>
                  Newer upstream commit available on Hugging Face (<code>{hfCheck.sha.slice(0, 12)}</code>
                  {m.revision ? ` vs archived ${m.revision.slice(0, 12)}` : ""}).
                </>
              )}
              {hfCheck.status === "error" && hfCheck.message}
            </span>
            {hfCheck.status === "update-available" && (
              <Link
                to={`/archive?repo=${encodeURIComponent(m.modelId)}&type=${m.type}`}
                className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover shrink-0"
              >
                Archive Latest →
              </Link>
            )}
          </div>
        )}

        {/* Format & Family Variant Switcher (surfaced from lineage graph) */}
        {variantSiblings.length >= 2 && (
          <div className="pt-2 border-t border-edge/70 flex items-center gap-1.5 flex-wrap font-mono text-[11px]">
            <span className="text-[10px] uppercase tracking-widest text-ink-faint mr-1">
              Variants ({variantSiblings.length}):
            </span>
            {variantSiblings.slice(0, 8).map((node) => {
              const nm = node.model;
              const shortLabel = nm.modelId.includes("/")
                ? nm.modelId.split("/")[1]
                : nm.title;
              const tagHint =
                node.role === "base"
                  ? nm.formats[0] ?? "base"
                  : nm.quantization ?? nm.formats[0] ?? node.role;
              const dest = nm.modelId.includes("/")
                ? `/${nm.type === "dataset" ? "datasets/" : ""}${nm.modelId}`
                : `/model/${nm.infoHashHex}`;
              if (node.isCurrent) {
                return (
                  <span
                    key={nm.infoHashHex}
                    className="inline-flex items-center gap-1 rounded border border-primary bg-primary-tint px-2 py-0.5 text-primary font-semibold"
                  >
                    <span className="truncate max-w-[180px]">{shortLabel}</span>
                    <span className="text-[9px] uppercase opacity-80">· {tagHint}</span>
                  </span>
                );
              }
              return (
                <Link
                  key={nm.infoHashHex}
                  to={dest}
                  className="inline-flex items-center gap-1 rounded border border-edge bg-panel-subtle px-2 py-0.5 text-ink-dim hover:border-primary hover:text-primary transition-colors"
                  title={`${nm.modelId} (${humanSize(nm.totalSize)})`}
                >
                  <span className="truncate max-w-[180px]">{shortLabel}</span>
                  <span className="text-[9px] uppercase text-ink-faint">· {tagHint}</span>
                </Link>
              );
            })}
            {variantSiblings.length > 8 && (
              <button
                type="button"
                onClick={() => setTab("lineage")}
                className="text-[10px] text-primary hover:underline cursor-pointer px-1"
              >
                +{variantSiblings.length - 8} more →
              </button>
            )}
          </div>
        )}
      </Panel>

      {/* Primary 12-Col Layout: Left (8 cols) Compact Download & Use + Model Card/Tabs · Right (4 cols) Swarm Health & Torrent Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 min-w-0 space-y-4">
          {/* Compact Download & Use Card (CLI Pull | BitTorrent | WebSeeds | IPFS) */}
          {(() => {
            const activeDownloadTab: DownloadTab =
              downloadTab === "ipfs" && m.ipfsCids.length === 0 ? "cli" : downloadTab;
            const downloadOptions: { value: DownloadTab; label: string }[] = [
              { value: "cli", label: "CLI Pull" },
              { value: "bittorrent", label: "BitTorrent" },
              {
                value: "webseeds",
                label:
                  webSeedList.length > 0
                    ? `WebSeeds (${webSeedList.length})`
                    : "WebSeeds",
              },
              ...(m.ipfsCids.length > 0
                ? [
                    {
                      value: "ipfs" as const,
                      label: m.ipfsCids.length > 1 ? `IPFS (${m.ipfsCids.length})` : "IPFS",
                    },
                  ]
                : []),
            ];
            return (
          <Panel className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2.5 flex-wrap">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-primary" aria-hidden="true" />
                <h2 className="font-display text-base font-bold tracking-tight text-ink">
                  Download &amp; Use
                </h2>
              </div>
              <Segmented<DownloadTab>
                ariaLabel="Download method"
                value={activeDownloadTab}
                onChange={setDownloadTab}
                options={downloadOptions}
              />
            </div>

            {activeDownloadTab === "cli" && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 rounded border border-edge-strong bg-panel-subtle px-3 py-2">
                  <div className="flex items-center min-w-0 flex-1 overflow-x-auto font-mono text-xs text-ink">
                    <span className="text-primary select-none mr-2 shrink-0">$</span>
                    <code className="whitespace-nowrap">{downloadCmd}</code>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <label
                      className="hidden sm:inline-flex items-center gap-1.5 font-mono text-[11px] text-ink-dim hover:text-ink cursor-pointer select-none"
                      title="Keep seeding after download completes (--seed)"
                    >
                      <input
                        type="checkbox"
                        checked={autoSeed}
                        onChange={(e) => setAutoSeed(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-edge-strong accent-primary cursor-pointer"
                      />
                      <span>--seed</span>
                    </label>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => copy("cli-cmd", downloadCmd)}
                      aria-label={`Copy command: ${downloadCmd}`}
                    >
                      {copied === "cli-cmd" ? (
                        <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      {copied === "cli-cmd" ? "Copied" : "Copy"}
                    </Button>
                  </div>
                </div>

                {m.type !== "dataset" && (
                  <CopyCommand command={runCommandFor(m)} />
                )}

                <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5 font-mono text-[11px] text-ink-faint">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span>
                      Need <code className="text-ink-dim">nf</code>?
                    </span>
                    <Link to="/cli" className="text-primary hover:underline font-semibold">
                      Install CLI →
                    </Link>
                    <span className="text-edge-strong">·</span>
                    <Link to="/guides/quickstart" className="hover:text-primary hover:underline">
                      30s Quickstart
                    </Link>
                    <span className="text-edge-strong">·</span>
                    <Link
                      to="/guides/beginners"
                      className="text-info hover:text-primary hover:underline font-medium"
                    >
                      No-CLI Desktop Guide →
                    </Link>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Button variant="secondary" size="sm" onClick={seedThis}>
                      <Upload className="w-3 h-3" aria-hidden="true" />
                      I&apos;m seeding
                    </Button>
                    {lightning?.lud16 && (
                      <ZapButton
                        size="sm"
                        target={m.event}
                        lud16={lightning.lud16}
                        endpoint={zap.endpoint}
                        tally={zap.tally}
                        onZapped={zap.refreshTally}
                      />
                    )}
                  </div>
                </div>
              </div>
            )}

        {activeDownloadTab === "bittorrent" && (
          <div className="space-y-3">
            <div className="rounded border border-edge-strong bg-panel-subtle overflow-hidden">
              <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-2.5 border-b border-edge bg-panel/60">
                <span className="font-mono text-xs text-ink-dim">
                  {m.infoHashV2 ? "BEP-52 Hybrid v1 + v2 Magnet URI" : "BitTorrent v1 Magnet URI"}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => copy("magnet", magnet)}
                >
                  {copied === "magnet" ? (
                    <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copied === "magnet" ? "Copied" : "Copy URI"}
                </Button>
              </div>
              <div className="px-4 py-3 font-mono text-xs text-ink-dim break-all max-h-24 overflow-y-auto">
                {magnet}
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <a
                href={magnet}
                className="ow-btn-primary inline-flex items-center gap-1.5 rounded bg-primary px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover ow-glow"
              >
                <Magnet className="w-3.5 h-3.5" aria-hidden="true" />
                Open Magnet
              </a>
              <Button variant="secondary" onClick={seedThis}>
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Announce &quot;I&apos;m seeding&quot;
              </Button>
              {lightning?.lud16 && (
                <ZapButton
                  target={m.event}
                  lud16={lightning.lud16}
                  endpoint={zap.endpoint}
                  tally={zap.tally}
                  onZapped={zap.refreshTally}
                />
              )}
            </div>
          </div>
        )}

        {activeDownloadTab === "webseeds" && (
          <div className="space-y-3">
            <div className="rounded border border-edge-strong bg-panel-subtle overflow-hidden">
              <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-2.5 border-b border-edge bg-panel/60">
                <span className="font-mono text-xs text-ink-dim">
                  HTTPS-Only Pull (WebSeeds, no BitTorrent peers)
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => copy("https-cmd", httpsOnlyCmd)}
                >
                  {copied === "https-cmd" ? (
                    <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copied === "https-cmd" ? "Copied" : "Copy"}
                </Button>
              </div>
              <div className="px-4 py-3.5 font-mono text-xs sm:text-sm text-ink overflow-x-auto">
                <span className="text-primary select-none mr-2">$</span>
                <code className="whitespace-nowrap">{httpsOnlyCmd}</code>
              </div>
            </div>

            {webSeedList.length === 0 ? (
              <p className="font-mono text-xs text-ink-faint">
                No HTTP WebSeed URLs published on this kind-2003 event — use CLI Pull or BitTorrent to fetch from P2P peers.
              </p>
            ) : (
              <div className="space-y-1.5">
                {webSeedList.map((w) => (
                  <div
                    key={w.url}
                    className="flex items-center justify-between gap-2 rounded border border-edge bg-panel-subtle px-3 py-2 font-mono text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge tone={w.flat ? "info" : "verified"}>
                        {w.flat ? "FLAT HF" : "BEP-19"}
                      </Badge>
                      <span className="truncate text-ink-dim" title={w.url}>
                        {w.url}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copy(`ws:${w.url}`, w.url)}
                      className="text-ink-faint hover:text-primary shrink-0 cursor-pointer"
                      aria-label={`Copy WebSeed URL ${w.url}`}
                    >
                      {copied === `ws:${w.url}` ? (
                        <Check className="w-3.5 h-3.5 text-ok" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeDownloadTab === "ipfs" && m.ipfsCids.length > 0 && (
          <div className="space-y-3">
            <div className="rounded border border-edge-strong bg-panel-subtle overflow-hidden">
              <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-2.5 border-b border-edge bg-panel/60">
                <span className="font-mono text-xs text-ink-dim">
                  Fetch Directory via Local IPFS Node (Kubo)
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => copy("ipfs-cmd", `ipfs get ${m.ipfsCids[0]}`)}
                >
                  {copied === "ipfs-cmd" ? (
                    <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copied === "ipfs-cmd" ? "Copied" : "Copy"}
                </Button>
              </div>
              <div className="px-4 py-3.5 font-mono text-xs sm:text-sm text-ink overflow-x-auto">
                <span className="text-primary select-none mr-2">$</span>
                <code className="whitespace-nowrap">ipfs get {m.ipfsCids[0]}</code>
              </div>
            </div>

            <div className="space-y-1.5">
              {m.ipfsCids.map((cid) => {
                const gateways = ipfsGatewayUrls(cid, undefined, DEFAULT_IPFS_GATEWAYS);
                return (
                  <div
                    key={cid}
                    className="rounded border border-edge bg-panel-subtle px-3 py-2 font-mono text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Badge tone="wot">IPFS</Badge>
                        <span className="truncate text-ink-dim" title={`ipfs://${cid}`}>
                          ipfs://{cid}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => copy(`ipfs:${cid}`, cid)}
                        className="text-ink-faint hover:text-primary shrink-0 cursor-pointer"
                        aria-label={`Copy IPFS CID ${cid}`}
                      >
                        {copied === `ipfs:${cid}` ? (
                          <Check className="w-3.5 h-3.5 text-ok" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    {!isOnionBrowser() && (
                      <div className="flex items-center gap-2 flex-wrap text-[11px]">
                        <span className="text-ink-faint">Public gateways:</span>
                        {gateways.map((gwUrl) => {
                          const host = gwUrl.replace(/^https?:\/\//, "").split("/")[0];
                          return (
                            <a
                              key={gwUrl}
                              href={gwUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel px-2 py-0.5 text-ink-dim hover:border-primary hover:text-primary transition-colors"
                            >
                              {host}
                              <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
              <p className="font-mono text-[11px] text-ink-faint">
                IPFS gateways are also used automatically by <code className="text-ink-dim">nf pull</code> as a SHA-256-verified fallback if BitTorrent peers and Hugging Face are unreachable.
              </p>
            </div>
          </div>
        )}

        {seedingMsg && (
          <div className="font-mono text-[11px] text-ok">{seedingMsg}</div>
        )}
          </Panel>
            );
          })()}

          {/* Left main tabs panel: Model Card | Files | Comments | Seeding | Reports & Event */}
          <Panel className="min-w-0 overflow-hidden">
        <div className="px-4 sm:px-5 pt-2">
          <Tabs<DetailTab>
            ariaLabel="Artifact details"
            value={tab}
            onChange={setTab}
            options={[
              { value: "card", label: "Model Card" },
              { value: "files", label: `Files (${m.files.length})` },
              {
                value: "lineage",
                label:
                  lineage && lineage.totalMatched > 1
                    ? `Lineage (${lineage.totalMatched})`
                    : "Lineage",
              },
              { value: "slices", label: `Swarm & Slices (${slices.length})` },
              { value: "comments", label: `Comments (${comments.length})` },
              { value: "seeding", label: `Seeding (${statuses.length})` },
              { value: "reports", label: "Reports & Event" },
            ]}
          />
        </div>

        <div className="p-4 sm:p-5">
          {tab === "card" && (
            <div role="tabpanel">
              <ModelCardViewer
                model={m}
                catalog={catalog}
                onSelectFile={(f) => {
                  setPreviewFile(f);
                  setTab("files");
                }}
              />
            </div>
          )}

          {tab === "lineage" && lineage && (
            <div role="tabpanel">
              <ModelLineageGraph lineage={lineage} healthIndex={healthIndex} />
            </div>
          )}

          {tab === "files" && (
            <div role="tabpanel" className="space-y-4">
              {previewFile && (
                <div ref={previewAnchorRef} className="scroll-mt-20">
                  <CodeFileViewer
                    model={m}
                    file={previewFile}
                    onClose={() => setPreviewFile(null)}
                    onSelectFile={setPreviewFile}
                  />
                </div>
              )}
              {m.files.length === 0 ? (
                <p className="font-mono text-xs text-ink-dim">No file entries published in this event.</p>
              ) : (
                <div tabIndex={0} role="region" aria-label="Published files" className="table-wrapper">
                  <table className="w-full text-left border-collapse min-w-[600px]">
                    <thead>
                      <tr className="border-b border-edge font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                        <th scope="col" className="py-2 pr-3">Path</th>
                        <th scope="col" className="py-2 px-3 text-right">Size</th>
                        <th scope="col" className="py-2 px-3">SHA-256</th>
                        <th scope="col" className="py-2 pl-3 text-right">Status / Preview</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-edge/70 font-mono text-xs">
                      {m.files.map((f) => {
                        const canPreview = isPreviewableFile(f.name, f.size);
                        const isOpen = previewFile?.name === f.name;
                        const directUrl =
                          !canPreview && !isOnionBrowser()
                            ? resolvePreviewUrl(m, f.name)
                            : null;
                        return (
                          <tr key={f.name} className="hover:bg-panel-elevated/50">
                            <th scope="row" className="py-2.5 pr-3 font-normal text-ink break-all">
                              {canPreview ? (
                                <button
                                  type="button"
                                  onClick={() => setPreviewFile(isOpen ? null : f)}
                                  className="text-left hover:text-primary hover:underline cursor-pointer"
                                >
                                  {f.name}
                                </button>
                              ) : (
                                f.name
                              )}
                            </th>
                            <td className="py-2.5 px-3 text-right text-ink-dim whitespace-nowrap tabular-nums">
                              {humanSize(f.size)}
                            </td>
                            <td className="py-2.5 px-3 text-ink-dim whitespace-nowrap">
                              {f.sha256 ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <span title={f.sha256}>{truncHex(f.sha256, 10, 8)}</span>
                                  <button
                                    type="button"
                                    onClick={() => copy(`sha:${f.name}`, f.sha256!)}
                                    className="text-ink-faint hover:text-primary cursor-pointer"
                                    aria-label={`Copy SHA-256 for ${f.name}`}
                                  >
                                    {copied === `sha:${f.name}` ? (
                                      <Check className="w-3 h-3 text-ok" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                </span>
                              ) : (
                                <span className="text-ink-faint">not published</span>
                              )}
                            </td>
                            <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5 justify-end">
                                {canPreview && (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewFile(isOpen ? null : f)}
                                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                                      isOpen
                                        ? "border-primary bg-primary-tint text-primary"
                                        : "border-edge-strong bg-panel-subtle text-ink-dim hover:border-primary hover:text-primary"
                                    }`}
                                  >
                                    {isOpen ? "Close" : "Preview"}
                                  </button>
                                )}
                                {directUrl && (
                                  <a
                                    href={`${directUrl}?download=true`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Direct HTTPS WebSeed download (pinned revision)"
                                    className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel-subtle px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-dim hover:border-primary hover:text-primary transition-colors"
                                  >
                                    <Download className="w-2.5 h-2.5" aria-hidden="true" />
                                    Get
                                  </a>
                                )}
                                {f.sha256 ? (
                                  <Badge tone="verified">SHA-256</Badge>
                                ) : (
                                  <Badge tone="unverified">No hash</Badge>
                                )}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="font-mono text-[11px] text-ink-faint">
                {shaCount}/{m.files.length} files declare publisher SHA-256 digests. Full byte-level verification runs locally during{" "}
                <code className="text-ink-dim">nf pull</code> / <code className="text-ink-dim">nf verify</code>.
              </p>
            </div>
          )}

          {tab === "slices" && (
            <div role="tabpanel" className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h2 className="font-display text-base font-bold text-ink">
                    Swarm &amp; Slice Replication (BEP-47/52)
                  </h2>
                  <Badge
                    tone={
                      sliceCoverage.coveragePct === 100
                        ? "verified"
                        : sliceCoverage.coveredSlices > 0
                          ? "claimed"
                          : "danger"
                    }
                  >
                    {sliceCoverage.coveragePct}% covered
                  </Badge>
                </div>
                <p className="font-mono text-xs text-ink-dim">
                  {sliceCoverage.coveredSlices}/{sliceCoverage.totalSlices} piece-aligned slice
                  {sliceCoverage.totalSlices === 1 ? "" : "s"} covered ({sliceCoverage.coveragePct}%) ·{" "}
                  {sliceCoverage.fullNodes} full node{sliceCoverage.fullNodes === 1 ? "" : "s"} ·{" "}
                  {sliceCoverage.partialNodes} partial slice node
                  {sliceCoverage.partialNodes === 1 ? "" : "s"} · min {sliceCoverage.minReplication}x.
                </p>
              </div>

              {sliceCoverage.slices.length === 0 ? (
                <p className="font-mono text-xs text-ink-faint">
                  No file list published on this event to partition into BEP-47/52 slices.
                </p>
              ) : (
                <>
                  {/* Visual slice coverage bar */}
                  <div
                    className="grid gap-1.5"
                    style={{
                      gridTemplateColumns: `repeat(${Math.min(sliceCoverage.slices.length, 24)}, minmax(0, 1fr))`,
                    }}
                    role="group"
                    aria-label="BEP-47/52 slice replication bars"
                  >
                    {sliceCoverage.slices.map((row) => {
                      const active = expandedSliceId === row.slice.id;
                      const tone =
                        row.totalSeeders >= 3
                          ? "border-ok/70 bg-ok/25 hover:bg-ok/35"
                          : row.totalSeeders >= 1
                            ? "border-warn/70 bg-warn-tint hover:bg-warn/30"
                            : "border-danger/60 bg-danger-tint/40 hover:bg-danger-tint/70";
                      return (
                        <button
                          key={row.slice.id}
                          type="button"
                          onClick={() => setExpandedSliceId(active ? null : row.slice.id)}
                          title={`${row.slice.id}: ${row.slice.files.length} files · ${humanSize(row.slice.totalSize)} · ${row.totalSeeders} seeder(s)`}
                          className={`h-2.5 rounded-sm border transition-all cursor-pointer ${tone} ${
                            active ? "ring-1 ring-primary scale-y-125" : ""
                          }`}
                          aria-label={`Inspect slice ${row.slice.id} (${row.totalSeeders} seeders)`}
                        />
                      );
                    })}
                  </div>

                  {/* Slice table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-edge font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                          <th scope="col" className="py-2 pr-2 sm:pr-3">Slice</th>
                          <th scope="col" className="hidden sm:table-cell py-2 px-3">Files</th>
                          <th scope="col" className="py-2 px-2 sm:px-3">Size</th>
                          <th scope="col" className="py-2 px-2 sm:px-3">Seeders</th>
                          <th scope="col" className="py-2 pl-2 sm:pl-3 text-right">Seed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-edge/70 font-mono text-xs">
                        {sliceCoverage.slices.map((row) => {
                          const expanded = expandedSliceId === row.slice.id;
                          const sliceCmd = sliceCommandFor(m, row.slice.id, true);
                          const seederTone =
                            row.totalSeeders >= 3
                              ? "text-ok"
                              : row.totalSeeders >= 1
                                ? "text-warn"
                                : "text-ink-faint";
                          return (
                            <Fragment key={row.slice.id}>
                              <tr
                                className={`hover:bg-panel-elevated/50 ${expanded ? "bg-panel-elevated/40" : ""}`}
                              >
                                <th scope="row" className="py-2.5 pr-2 sm:pr-3 font-semibold text-ink whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => setExpandedSliceId(expanded ? null : row.slice.id)}
                                    className="inline-flex items-center gap-1.5 hover:text-primary cursor-pointer"
                                  >
                                    <span className="text-ink-faint text-[10px]">{expanded ? "▾" : "▸"}</span>
                                    {row.slice.id}
                                  </button>
                                </th>
                                <td className="hidden sm:table-cell py-2.5 px-3 text-ink-dim tabular-nums whitespace-nowrap">
                                  {row.slice.files.length} file{row.slice.files.length === 1 ? "" : "s"}
                                </td>
                                <td className="py-2.5 px-2 sm:px-3 text-ink-dim tabular-nums whitespace-nowrap">
                                  {humanSize(row.slice.totalSize)}
                                </td>
                                <td className={`py-2.5 px-2 sm:px-3 tabular-nums whitespace-nowrap ${seederTone}`}>
                                  {row.totalSeeders} seeder{row.totalSeeders === 1 ? "" : "s"}
                                  {row.partialSeeders > 0 && (
                                    <span className="text-ink-faint ml-1">
                                      ({row.partialSeeders} partial)
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 pl-2 sm:pl-3 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => copy(`slice:${row.slice.id}`, sliceCmd)}
                                    title={sliceCmd}
                                    className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel-subtle px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-dim hover:border-primary hover:text-primary transition-colors cursor-pointer"
                                  >
                                    {copied === `slice:${row.slice.id}` ? (
                                      <>
                                        <Check className="w-3 h-3 text-ok" aria-hidden="true" />
                                        <span className="hidden sm:inline">Copied</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3" aria-hidden="true" />
                                        <span className="hidden sm:inline">Copy CLI</span>
                                        <span className="sm:hidden">Copy</span>
                                      </>
                                    )}
                                  </button>
                                </td>
                              </tr>
                              {expanded && (
                                <tr className="bg-panel-subtle/70">
                                  <td colSpan={5} className="px-3 sm:px-4 py-2.5 space-y-2">
                                    <div className="text-[10px] uppercase tracking-widest text-ink-faint">
                                      {row.slice.files.length} file{row.slice.files.length === 1 ? "" : "s"} in {row.slice.id} (BEP-47 piece-aligned)
                                    </div>
                                    <div className="flex items-center justify-between gap-2 rounded border border-edge bg-panel px-2.5 py-1.5">
                                      <code className="text-[11px] text-primary break-all min-w-0">
                                        {sliceCmd}
                                      </code>
                                      <button
                                        type="button"
                                        onClick={() => copy(`slice:${row.slice.id}`, sliceCmd)}
                                        className="shrink-0 inline-flex items-center gap-1 rounded border border-edge-strong bg-panel-subtle px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-dim hover:border-primary hover:text-primary transition-colors cursor-pointer"
                                      >
                                        {copied === `slice:${row.slice.id}` ? (
                                          <>
                                            <Check className="w-3 h-3 text-ok" aria-hidden="true" />
                                            Copied
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="w-3 h-3" aria-hidden="true" />
                                            Copy
                                          </>
                                        )}
                                      </button>
                                    </div>
                                    <ul className="space-y-1 pt-0.5">
                                      {row.slice.files.map((f) => (
                                        <li
                                          key={f.name}
                                          className="flex items-center justify-between gap-3 text-[11px]"
                                        >
                                          <span className="text-ink-dim break-all min-w-0">{f.name}</span>
                                          <span className="text-ink-faint tabular-nums shrink-0">
                                            {humanSize(f.size)}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Help seed callout */}
                  <div className="rounded border border-edge bg-panel-subtle p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-mono text-[11px] text-ink-dim">
                        Help seed this archive (full or single ~8 GB slice)
                      </span>
                      <span className="font-mono text-[10px] text-ink-faint">
                        No central coordinator · announce via <code className="text-ink-dim">nf seed-status --slice</code>
                      </span>
                    </div>
                    <CopyCommand command={downloadCommandFor(m, true)} />
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "comments" && (
            <div role="tabpanel" className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-2">
                <textarea
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write a signed kind-2004 comment…"
                  rows={2}
                  className="flex-1 rounded border border-edge-strong bg-panel-subtle px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-primary resize-y"
                />
                <Button onClick={submitComment} disabled={posting || !commentText.trim()}>
                  {posting ? "Posting…" : "Post comment"}
                </Button>
              </div>
              {postMsg && <p className="font-mono text-xs text-ok">{postMsg}</p>}
              {comments.length === 0 ? (
                <p className="font-mono text-xs text-ink-dim">No kind-2004 comments on this artifact yet.</p>
              ) : (() => {
                const visibleComments = comments.filter((c) => !shouldHideAuthor(c.event.pubkey));
                const hiddenCount = comments.length - visibleComments.length;
                const shown = showHiddenComments ? comments : visibleComments;
                return (
                  <div className="space-y-3">
                    {hiddenCount > 0 && (
                      <div className="flex items-center justify-between gap-2 rounded border border-edge bg-panel-subtle px-3 py-2 font-mono text-[11px] text-ink-dim">
                        <span>
                          {hiddenCount} comment{hiddenCount === 1 ? "" : "s"} hidden by mute / overmute filter
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowHiddenComments((v) => !v)}
                          className="text-primary hover:underline cursor-pointer"
                        >
                          {showHiddenComments ? "Hide" : "Show"}
                        </button>
                      </div>
                    )}
                    {shown.length === 0 ? (
                      <p className="font-mono text-xs text-ink-dim">
                        All comments on this artifact are currently filtered by your social graph mute settings.
                      </p>
                    ) : (
                      <ul className="space-y-3">
                        {shown.map((c) => {
                          const cRel = getSocialRelation(c.event.pubkey);
                          return (
                            <li
                              key={c.event.id}
                              className="rounded border border-edge bg-panel-subtle p-3.5 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                                <PublisherBadge pubkey={c.event.pubkey} relation={cRel} compact />
                                <span className="text-ink-faint">{relativeTime(c.event.created_at)}</span>
                              </div>
                              <p className="text-sm text-ink whitespace-pre-wrap">{c.content}</p>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {tab === "seeding" && (
            <div role="tabpanel" className="space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="font-mono text-xs text-ink-dim">
                  Self-announced kind-2005 seeding pledges for this infohash. Seeders you follow come first.
                  Anyone can sign a pledge, so the others are self-claimed.
                </p>
                <Button variant="secondary" size="sm" onClick={seedThis}>
                  <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                  Announce "I'm seeding this"
                </Button>
              </div>
              {statuses.length === 0 ? (
                <p className="font-mono text-xs text-ink-faint">
                  No "I'm seeding this" announcements yet — be the first.
                </p>
              ) : (() => {
                const ranked = rankSeeders(statuses, (pubkey) => ({
                  trusted: getSocialRelation(pubkey).isTrustedAuthority,
                  hidden: shouldHideAuthor(pubkey),
                }));
                return (
                  <div className="space-y-2">
                    {ranked.seeders.length > 0 && (
                      <ul className="divide-y divide-edge/70 rounded border border-edge bg-panel-subtle px-3.5">
                        {ranked.seeders.map(({ status: s, trusted }) => {
                          const sRel = getSocialRelation(s.event.pubkey);
                          return (
                            <li
                              key={s.event.id}
                              className="py-2.5 flex items-center justify-between gap-2 font-mono text-xs"
                            >
                              <span className="inline-flex items-center gap-2 flex-wrap">
                                <span className="text-ok font-semibold">▲ SEEDING</span>
                                <PublisherBadge pubkey={s.event.pubkey} relation={sRel} compact />
                                {s.slices && s.slices.length > 0 ? (
                                  s.slices.map((sid) => (
                                    <Badge key={sid} tone="info">
                                      {sid}
                                    </Badge>
                                  ))
                                ) : (
                                  <Badge tone="verified">FULL</Badge>
                                )}
                                {trusted ? (
                                  <Badge tone="wot">TRUSTED</Badge>
                                ) : (
                                  <Badge tone="claimed">SELF-CLAIMED</Badge>
                                )}
                              </span>
                              <span className="inline-flex items-center gap-2">
                                <span className="text-ink-faint">{relativeTime(s.event.created_at)}</span>
                                <SeederZap status={s.event} trusted={trusted} />
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {ranked.hidden > 0 && (
                      <p className="font-mono text-[11px] text-ink-faint">
                        {ranked.hidden} seeder{ranked.hidden === 1 ? "" : "s"} hidden by mute / overmute filter
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {tab === "reports" && (
            <div role="tabpanel" className="space-y-5">
              <div className="space-y-2.5">
                <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                  Moderation — NIP-56 Report (kind 1984) &amp; Local Mute
                </div>
                <div className="flex flex-wrap gap-2">
                  {REPORT_TYPES.map((t) => (
                    <Button key={t} variant="secondary" size="sm" onClick={() => report(t)}>
                      <Flag className="w-3 h-3" aria-hidden="true" />
                      Report {t}
                    </Button>
                  ))}
                  <Button variant="danger" size="sm" onClick={mutePublisher}>
                    <VolumeX className="w-3 h-3" aria-hidden="true" />
                    {publisherRelation?.isMuted ? "Unmute publisher" : "Mute publisher"}
                  </Button>
                </div>
                {actionMsg && <p className="font-mono text-xs text-primary">{actionMsg}</p>}
                <p className="font-mono text-[11px] text-ink-faint">
                  Reports sign and publish a kind-1984 event to your relays. Muting hides this publisher locally across Discover and Search.
                </p>
              </div>

              <div className="border-t border-edge pt-4 space-y-2">
                <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                  Signed Nostr Event Envelope
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-[130px_1fr] gap-x-3 gap-y-1.5 font-mono text-xs">
                  <dt className="text-ink-faint">kind</dt>
                  <dd className="text-ink">{m.event.kind}</dd>
                  <dt className="text-ink-faint">event id</dt>
                  <dd className="text-ink break-all">{m.event.id}</dd>
                  <dt className="text-ink-faint">publisher</dt>
                  <dd className="text-ink break-all">{m.event.pubkey}</dd>
                  <dt className="text-ink-faint">signature</dt>
                  <dd className="text-ink-dim break-all">{truncHex(m.event.sig, 16, 12)}</dd>
                  <dt className="text-ink-faint">created</dt>
                  <dd className="text-ink">{new Date(m.event.created_at * 1000).toISOString()}</dd>
                </dl>
                <div className="flex items-center gap-2 pt-2">
                  <MonoInput readOnly value={m.infoHashHex} className="max-w-md" aria-label="v1 infohash" />
                  <Button variant="secondary" size="sm" onClick={() => copy("hash", m.infoHashHex)}>
                    {copied === "hash" ? "Copied" : "Copy hash"}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
          </Panel>
        </div>

        {/* Right Telemetry Sidebar (4 cols): Swarm Health + Hybrid Torrent + Comments preview */}
        <aside className="lg:col-span-4 space-y-4 min-w-0">
          {/* Swarm Health Card */}
          <Panel className="p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-primary" aria-hidden="true" />
                <h2 className="font-display text-sm font-bold text-ink">Swarm Health</h2>
              </div>
              <HealthBadge h={health} />
            </div>

            {health.source === "none" ? (
              <div className="rounded border border-edge bg-panel-subtle p-3.5 font-mono text-xs text-ink-dim space-y-1.5">
                <p>No tracker-scrape report (kind 2005) for this infohash yet.</p>
                <p className="text-ink-faint">
                  Run <code className="text-ink">nf scrape {m.modelId} --publish</code>
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded border border-edge bg-panel-subtle p-2.5">
                    <div className="font-mono text-[9px] uppercase tracking-widest text-ink-faint">
                      Seeders
                    </div>
                    <div className="font-display text-xl font-bold text-ok mt-0.5 tabular-nums">
                      {health.seeders}
                    </div>
                  </div>
                  <div className="rounded border border-edge bg-panel-subtle p-2.5">
                    <div className="font-mono text-[9px] uppercase tracking-widest text-ink-faint">
                      Leechers
                    </div>
                    <div className="font-display text-xl font-bold text-warn mt-0.5 tabular-nums">
                      {health.leechers}
                    </div>
                  </div>
                  <div className="rounded border border-edge bg-panel-subtle p-2.5">
                    <div className="font-mono text-[9px] uppercase tracking-widest text-ink-faint">
                      Completed
                    </div>
                    <div className="font-display text-xl font-bold text-ink mt-0.5 tabular-nums">
                      {health.completed ?? "—"}
                    </div>
                  </div>
                </div>

                <div className="rounded border border-edge bg-panel-subtle p-3 space-y-1.5">
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <span className="text-ink-dim">Swarm Availability</span>
                    <span className="text-ink-faint">
                      {health.source === "trusted" ? "Trusted" : "Claimed"}
                    </span>
                  </div>
                  <AsciiHealthBar seeders={health.seeders} health={health.health} />
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap font-mono text-[10px] text-ink-dim">
                  <span className="inline-flex items-center gap-1.5">
                    <span>Source:</span>
                    {health.reporter ? (
                      <PublisherBadge
                        pubkey={health.reporter}
                        relation={getSocialRelation(health.reporter)}
                        compact
                      />
                    ) : (
                      <span className={health.source === "trusted" ? "text-ok" : "text-warn"}>
                        publisher
                      </span>
                    )}
                  </span>
                  {health.scrapedAt && (
                    <span className="text-ink-faint">scraped {relativeTime(health.scrapedAt)}</span>
                  )}
                </div>

                {health.trackers.length > 0 && (
                  <div className="space-y-1">
                    <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                      Answered By ({health.trackers.length})
                    </div>
                    {health.trackers.slice(0, 4).map((t) => (
                      <div
                        key={t}
                        className="flex items-center justify-between gap-2 rounded border border-edge bg-panel-subtle px-2.5 py-1 font-mono text-[10px]"
                      >
                        <span className="truncate text-ink">{t}</span>
                        <span className="text-ok shrink-0">ONLINE</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </Panel>

          {/* Hybrid Torrent Card */}
          <Panel className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Network className="w-4 h-4 text-primary" aria-hidden="true" />
                <h2 className="font-display text-sm font-bold text-ink">
                  {m.infoHashV2 ? "Hybrid Torrent v1 + v2" : "BitTorrent v1"}
                </h2>
              </div>
              <Badge tone={m.infoHashV2 ? "verified" : "info"}>
                {m.infoHashV2 ? "BEP-52" : "BEP-3"}
              </Badge>
            </div>

            <div className="space-y-2">
              <div className="rounded border border-edge bg-panel-subtle p-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono text-[9px] uppercase tracking-widest text-ink-faint">
                    V1 Infohash (BTIH)
                  </div>
                  <div className="font-mono text-[11px] text-primary break-all mt-0.5">
                    btih:{m.infoHashHex}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copy("v1", m.infoHashHex)}
                  className="rounded border border-edge-strong bg-panel p-1.5 text-ink-dim hover:border-primary hover:text-primary cursor-pointer shrink-0"
                  aria-label="Copy v1 infohash"
                >
                  {copied === "v1" ? (
                    <Check className="w-3.5 h-3.5 text-ok" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {m.infoHashV2 && (
                <div className="rounded border border-edge bg-panel-subtle p-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-[9px] uppercase tracking-widest text-ink-faint">
                      V2 Infohash (BTMH)
                    </div>
                    <div className="font-mono text-[11px] text-info break-all mt-0.5">
                      btmh:1220{m.infoHashV2}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copy("v2", m.infoHashV2!)}
                    className="rounded border border-edge-strong bg-panel p-1.5 text-ink-dim hover:border-primary hover:text-primary cursor-pointer shrink-0"
                    aria-label="Copy v2 infohash"
                  >
                    {copied === "v2" ? (
                      <Check className="w-3.5 h-3.5 text-ok" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
              <div className="rounded border border-edge bg-panel-subtle px-2.5 py-2">
                <div className="text-ink-faint uppercase">Trackers</div>
                <div className="text-ink font-semibold mt-0.5">{m.trackers.length}</div>
              </div>
              <div className="rounded border border-edge bg-panel-subtle px-2.5 py-2">
                <div className="text-ink-faint uppercase">WebSeeds</div>
                <div className="text-ink font-semibold mt-0.5">
                  {bep19Seeds.length} BEP-19 · {flatSeeds.length} HF
                  {m.ipfsCids.length > 0 ? ` · ${m.ipfsCids.length} IPFS` : ""}
                </div>
              </div>
            </div>

            {m.categories.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                {m.categories.map((c) => (
                  <Chip key={c}>{c}</Chip>
                ))}
              </div>
            )}
          </Panel>

          {/* Always-visible README Badge Card for AI Labs & Quantizers */}
          <Panel className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-primary" aria-hidden="true" />
                <h2 className="font-display text-sm font-bold text-ink">README.md Badge</h2>
              </div>
              <span className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                For AI Labs
              </span>
            </div>
            <p className="font-mono text-[11px] text-ink-dim leading-relaxed">
              Embed a live seeder-count badge in your Hugging Face or GitHub{" "}
              <code className="text-ink">README.md</code>:
            </p>
            <div className="rounded border border-edge bg-panel-subtle p-2.5 flex items-center justify-between gap-2 flex-wrap">
              <img
                src={badgePath}
                alt={`Archived on NostrFace: ${m.modelId}`}
                height={20}
                loading="lazy"
                className="h-5"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => copy("sidebar-badge-md", badgeMarkdown)}
                  className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink hover:border-primary hover:text-primary cursor-pointer"
                >
                  {copied === "sidebar-badge-md" ? (
                    <Check className="w-3 h-3 text-ok" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3 h-3" aria-hidden="true" />
                  )}
                  {copied === "sidebar-badge-md" ? "Copied" : "Markdown"}
                </button>
                <button
                  type="button"
                  onClick={() => copy("sidebar-badge-html", badgeHtml)}
                  className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-dim hover:border-primary hover:text-primary cursor-pointer"
                >
                  {copied === "sidebar-badge-html" ? (
                    <Check className="w-3 h-3 text-ok" aria-hidden="true" />
                  ) : (
                    <Code2 className="w-3 h-3" aria-hidden="true" />
                  )}
                  {copied === "sidebar-badge-html" ? "Copied" : "HTML"}
                </button>
              </div>
            </div>
            {!activePublisherEntry?.labVerified && upstreamClaimRepo && (
              <p className="font-mono text-[10px] text-ink-faint leading-relaxed">
                Official lab? Append <code className="text-ink-dim">?npub=npub1…</code> to the badge URL to claim{" "}
                <button
                  type="button"
                  onClick={() => setClaimOpen(true)}
                  className="text-primary hover:underline cursor-pointer"
                >
                  Official Lab status →
                </button>
              </p>
            )}
          </Panel>

          {/* Compact Comments preview */}
          <Panel className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-widest">
              <span className="text-ink-faint">Nostr Comments ({comments.length})</span>
              <button
                type="button"
                onClick={() => setTab("comments")}
                className="text-primary hover:underline cursor-pointer"
              >
                OPEN →
              </button>
            </div>
            {comments.filter((c) => !shouldHideAuthor(c.event.pubkey)).length === 0 ? (
              <p className="font-mono text-[11px] text-ink-faint">
                No comments yet — post a signed review in the Comments tab.
              </p>
            ) : (
              <ul className="space-y-2">
                {comments
                  .filter((c) => !shouldHideAuthor(c.event.pubkey))
                  .slice(0, 3)
                  .map((c) => {
                    const cRel = getSocialRelation(c.event.pubkey);
                    return (
                      <li
                        key={c.event.id}
                        className="rounded border border-edge bg-panel-subtle p-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                          <PublisherBadge pubkey={c.event.pubkey} relation={cRel} compact />
                          <span className="text-ink-faint shrink-0">{relativeTime(c.event.created_at)}</span>
                        </div>
                        <p className="text-xs text-ink whitespace-pre-wrap line-clamp-3">{c.content}</p>
                      </li>
                    );
                  })}
              </ul>
            )}
          </Panel>
        </aside>
      </div>

      {/* Zero-Gatekeeper Official Lab Claim Modal (native <dialog>) */}
      {upstreamClaimRepo && (
        <dialog
          ref={claimDialogRef}
          aria-labelledby={claimTitleId}
          {...({ closedby: "any" } as Record<string, string>)}
          onClose={(e) => {
            e.currentTarget.returnValue = "";
            setClaimOpen(false);
          }}
          className="ow-modal w-[calc(100vw-2rem)] max-w-xl rounded-lg border border-primary/40 bg-panel p-0 text-ink shadow-2xl overflow-y-auto"
        >
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-edge pb-3.5">
              <div className="space-y-1">
                <div className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-primary">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Zero-Gatekeeper Lab Verification</span>
                </div>
                <h1 id={claimTitleId} className="text-base sm:text-lg font-semibold text-ink leading-snug">
                  Claim as {orgPart || upstreamClaimRepo}
                </h1>
              </div>
              <button
                type="button"
                autoFocus
                onClick={() => claimDialogRef.current?.close()}
                aria-label="Close claim dialog"
                className="inline-flex items-center justify-center rounded border border-edge bg-panel-subtle p-1.5 text-ink-dim hover:border-primary hover:text-primary transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <p className="text-xs sm:text-[13px] text-ink-dim leading-relaxed">
              Zero KYC, zero manual approval. Prove ownership cryptographically in 2 steps — your key automatically takes{" "}
              <strong className="text-ink">#1 Official Lab precedence</strong>, Publisher Zaps route 100% straight to your
              Lightning address, and NostrFace Indexer becomes a verified co-signer.
            </p>

            <div className="space-y-3 font-mono">
              <div className="rounded border border-edge bg-panel-subtle p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[10px] text-ink-faint uppercase tracking-wider">
                  <span className="font-semibold text-ink-dim">1. Embed badge with ?npub= in HF README.md</span>
                  <button
                    type="button"
                    onClick={() =>
                      copy(
                        "claim-badge",
                        `[![Archived on NostrFace](${badgeFullUrl}?npub=npub1<your_lab_npub>)](${canonicalUrl})`,
                      )
                    }
                    className="inline-flex items-center gap-1 rounded border border-edge bg-panel px-2 py-0.5 text-[10px] text-primary hover:border-primary transition-colors cursor-pointer shrink-0"
                  >
                    {copied === "claim-badge" ? (
                      <>
                        <Check className="w-3 h-3 text-ok" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <pre className="rounded border border-edge/80 bg-panel p-2.5 text-[11px] text-ink overflow-x-auto whitespace-pre-wrap break-all leading-relaxed">{`[![Archived on NostrFace](${badgeFullUrl}?npub=npub1<your_lab_npub>)](${canonicalUrl})`}</pre>
                <p className="text-[11px] text-ink-faint leading-relaxed">
                  Also works via YAML frontmatter (<code className="text-ink-dim">nostr: npub1…</code>) or{" "}
                  <code className="text-ink-dim">&lt;!-- nostr: npub1… --&gt;</code>.
                </p>
              </div>

              <div className="rounded border border-edge bg-panel-subtle p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[10px] text-ink-faint uppercase tracking-wider">
                  <span className="font-semibold text-ink-dim">2. Sign &amp; publish kind:2003</span>
                  <button
                    type="button"
                    onClick={() =>
                      copy(
                        "claim-cli",
                        `nf publish ./weights --model-id ${upstreamClaimRepo} --nsec $LAB_NSEC`,
                      )
                    }
                    className="inline-flex items-center gap-1 rounded border border-edge bg-panel px-2 py-0.5 text-[10px] text-primary hover:border-primary transition-colors cursor-pointer shrink-0"
                  >
                    {copied === "claim-cli" ? (
                      <>
                        <Check className="w-3 h-3 text-ok" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <pre className="rounded border border-edge/80 bg-panel p-2.5 text-[11px] text-primary overflow-x-auto whitespace-pre-wrap break-all leading-relaxed">{`nf publish ./weights --model-id ${upstreamClaimRepo} --nsec $LAB_NSEC`}</pre>
                <p className="text-[11px] text-ink-faint leading-relaxed">
                  Or sign directly in your browser via{" "}
                  <Link
                    to="/publish"
                    onClick={() => claimDialogRef.current?.close()}
                    className="text-primary hover:underline"
                  >
                    /publish
                  </Link>{" "}
                  (NIP-07 extension or NIP-46 bunker).
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-edge pt-3.5 font-mono text-xs">
              <Link
                to="/guides/lab-self-publishing"
                onClick={() => claimDialogRef.current?.close()}
                className="text-primary hover:underline"
              >
                Full Lab Self-Publishing Guide →
              </Link>
              <form method="dialog">
                <button
                  type="submit"
                  className="rounded border border-edge-strong bg-panel-subtle px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-dim hover:border-primary hover:text-primary transition-colors cursor-pointer"
                >
                  Close
                </button>
              </form>
            </div>
          </div>
        </dialog>
      )}
    </main>
  );
}
