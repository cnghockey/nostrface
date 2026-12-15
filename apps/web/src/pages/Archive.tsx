/**
 * Archive — Zero-Disk Hugging Face Archival Queue & Trending Auto-Archiver UI.
 * Lets anyone submit any public Hugging Face model or dataset URL to be
 * stream-hashed in RAM (zero disk), SHA-256 verified against upstream LFS,
 * packaged as a canonical BEP-52 hybrid v1+v2 kind:2003 Nostr event, and
 * published live to NostrFace relays.
 */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  HardDrive,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Badge, Button, Panel, inputClass } from "../components/ui";
import { humanSize } from "../lib/format";

interface ArchiveJob {
  id: string;
  repoId: string;
  hfRepoId?: string;
  subpath?: string | null;
  type: "model" | "dataset";
  revision: string;
  commitSha: string;
  source: "user" | "trending";
  lane?: "fast" | "heavy";
  status: "queued" | "running" | "completed" | "failed";
  filesTotal: number;
  filesDone: number;
  bytesTotal: number;
  bytesDone: number;
  cachedBytes?: number;
  currentFile: string | null;
  mbPerSec: number;
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
  infoHash: string | null;
  infoHashV2: string | null;
  eventId: string | null;
  url: string;
  error: string | null;
}

interface QueueResponse {
  ok: boolean;
  active: ArchiveJob | null;
  actives?: ArchiveJob[];
  queued: ArchiveJob[];
  history: ArchiveJob[];
  stats: {
    running: number;
    queued: number;
    completed: number;
    failed: number;
    maxQueue: number;
    maxUserBytes: number;
    maxTrendingBytes: number;
  };
  trending: {
    enabled: boolean;
    lastRunAt: number | null;
    lastEnqueued: number;
    lastError: string | null;
    intervalMs: number;
  };
}

function relativeTime(sec: number | null): string {
  if (!sec) return "—";
  const delta = Math.max(0, Math.floor(Date.now() / 1000) - sec);
  if (delta < 60) return `${delta}s ago`;
  if (delta < 3600) return `${Math.floor(delta / 60)}m ago`;
  if (delta < 86400) return `${Math.floor(delta / 3600)}h ago`;
  return `${Math.floor(delta / 86400)}d ago`;
}

export default function Archive() {
  const [searchParams] = useSearchParams();
  const [urlInput, setUrlInput] = useState(
    () => (searchParams.get("repo") ?? searchParams.get("url") ?? "").trim(),
  );
  const [repoType, setRepoType] = useState<"model" | "dataset">(() =>
    searchParams.get("type") === "dataset" ? "dataset" : "model",
  );
  const [revision, setRevision] = useState(
    () => (searchParams.get("rev") ?? "main").trim() || "main",
  );
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "ok" | "info" | "danger";
    message: string;
    link?: string;
  } | null>(null);

  const [queue, setQueue] = useState<QueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [copiedBadgeId, setCopiedBadgeId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const copyJobBadge = async (job: ArchiveJob) => {
    const [org, repo] = job.repoId.split("/");
    const badgeUrl =
      org && repo
        ? `https://nostrface.co/badge/${job.type === "dataset" ? "datasets" : "models"}/${encodeURIComponent(org)}/${encodeURIComponent(repo)}.svg`
        : job.infoHash
          ? `https://nostrface.co/badge/${job.infoHash}.svg`
          : "";
    if (!badgeUrl) return;
    const pageUrl = job.url.startsWith("http") ? job.url : `https://nostrface.co${job.url}`;
    const md = `[![Archived on NostrFace](${badgeUrl})](${pageUrl})`;
    try {
      await navigator.clipboard.writeText(md);
      setCopiedBadgeId(job.id);
      setTimeout(() => setCopiedBadgeId((cur) => (cur === job.id ? null : cur)), 1500);
    } catch {
      /* denied */
    }
  };

  const onion =
    typeof window !== "undefined" && window.location.hostname.toLowerCase().endsWith(".onion");
  const apiBase =
    typeof window !== "undefined" &&
    !onion &&
    window.location.hostname !== "nostrface.co" &&
    !window.location.hostname.endsWith(".nostrface.co") &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1"
      ? "https://nostrface.co"
      : "";

  const fetchQueue = useCallback(async () => {
    if (onion) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(`${apiBase}/api/archive/queue`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as QueueResponse;
      if (!data.ok) throw new Error("Archiver returned an error");
      setQueue(data);
      setLoadErr(null);
    } catch (err) {
      setLoadErr(err instanceof Error ? err.message : "Unable to reach archiver queue");
    } finally {
      setLoading(false);
    }
  }, [onion]);

  useEffect(() => {
    void fetchQueue();
    if (onion) return;
    const id = setInterval(() => void fetchQueue(), 4000);
    return () => clearInterval(id);
  }, [fetchQueue, onion]);

  const enqueueArchive = async (
    payload: { url: string; type: "model" | "dataset"; revision: string },
    opts?: { clearInput?: boolean; retryJobId?: string },
  ) => {
    if (opts?.retryJobId) {
      setRetryingId(opts.retryJobId);
    } else {
      setSubmitting(true);
    }
    setFeedback({
      tone: "info",
      message: `Checking Hugging Face metadata & catalog for ${payload.url}…`,
    });
    try {
      const res = await fetch(`${apiBase}/api/archive/enqueue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({
          tone: "danger",
          message: data?.error || `Submission failed (HTTP ${res.status})`,
        });
        return;
      }
      if (data.status === "already_archived") {
        setFeedback({
          tone: "ok",
          message: `Already archived at commit ${(data.existing?.revision || "").slice(0, 12)}.`,
          link: data.existing?.url,
        });
      } else if (data.status === "running") {
        setFeedback({
          tone: "info",
          message: `${data.job?.repoId} is already streaming right now.`,
        });
      } else {
        setFeedback({
          tone: "ok",
          message: `Enqueued ${data.job?.repoId} (${humanSize(data.job?.bytesTotal || 0)}, ${data.job?.filesTotal || 0} files).`,
        });
        if (opts?.clearInput) setUrlInput("");
      }
      void fetchQueue();
    } catch (err) {
      setFeedback({
        tone: "danger",
        message: err instanceof Error ? err.message : "Network error submitting job",
      });
    } finally {
      if (opts?.retryJobId) {
        setRetryingId((cur) => (cur === opts.retryJobId ? null : cur));
      } else {
        setSubmitting(false);
      }
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    await enqueueArchive(
      { url: trimmed, type: repoType, revision: revision.trim() || "main" },
      { clearInput: true },
    );
  };

  const retryJob = async (job: ArchiveJob) => {
    const rev = job.revision || "main";
    const baseRepo = job.hfRepoId || job.repoId;
    const url = job.subpath
      ? `https://huggingface.co/${job.type === "dataset" ? "datasets/" : ""}${baseRepo}/tree/${rev}/${job.subpath}`
      : baseRepo;
    await enqueueArchive({ url, type: job.type, revision: rev }, { retryJobId: job.id });
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const actives = queue?.actives ?? (queue?.active ? [queue.active] : []);
  const queued = queue?.queued ?? [];
  const history = queue?.history ?? [];
  const totalShown = actives.length + queued.length + history.length;
  const supersededKeys = new Set<string>([
    ...actives.map((j) => `${j.type}:${j.repoId.toLowerCase()}`),
    ...queued.map((j) => `${j.type}:${j.repoId.toLowerCase()}`),
    ...history
      .filter((j) => j.status === "completed")
      .map((j) => `${j.type}:${j.repoId.toLowerCase()}`),
  ]);

  return (
    <main className="mx-auto max-w-[1040px] px-4 sm:px-6 py-8 sm:py-12 space-y-6">
      {/* Header */}
      <header className="text-center space-y-3 max-w-2xl mx-auto">
        <div className="inline-flex items-center gap-2 rounded border border-edge-strong bg-panel-subtle px-2.5 py-1 font-mono text-[10px] uppercase tracking-widest text-primary">
          <HardDrive className="w-3 h-3" aria-hidden="true" />
          Zero-Disk RAM Stream-Archiver · BEP-52 Hybrid + NIP-35
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink">
          Archive a Hugging Face Repository
        </h1>
        <p className="font-mono text-xs sm:text-sm text-ink-dim leading-relaxed">
          Paste any public model, dataset, or <strong className="text-ink">subfolder URL</strong>{" "}
          (<code className="text-ink">/tree/main/&lt;folder&gt;</code> for single-quant GGUF folders).
          Workers stream-hash every file in RAM (zero disk), verify upstream LFS SHA-256 digests,
          compute Canonical Packing v1 BEP-52 v1+v2 infohashes, and publish live to our relays.
        </p>
      </header>

      {/* Enqueue Form */}
      <Panel className="p-4 sm:p-5 space-y-3">
        {onion ? (
          <div className="rounded border border-warn/40 bg-warn-tint p-3 font-mono text-xs text-warn">
            The public clearnet archiver form is disabled on the Tor .onion mirror to avoid clearnet
            leakage. Use <code className="text-ink">nf publish &lt;dir&gt; --from-hf org/repo</code>{" "}
            locally or submit via clearnet <code className="text-ink">nostrface.co/archive</code>.
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://huggingface.co/org/repo  or  .../tree/main/subfolder"
                aria-label="Hugging Face repository URL or org/repo"
                className={`${inputClass} flex-1 min-w-0`}
                disabled={submitting}
              />
              <div className="flex flex-wrap sm:flex-nowrap gap-2 shrink-0">
                <select
                  value={repoType}
                  onChange={(e) => setRepoType(e.target.value as "model" | "dataset")}
                  aria-label="Repository type"
                  className={`${inputClass} flex-1 sm:flex-none sm:w-28`}
                  disabled={submitting}
                >
                  <option value="model">Model</option>
                  <option value="dataset">Dataset</option>
                </select>
                <input
                  type="text"
                  value={revision}
                  onChange={(e) => setRevision(e.target.value)}
                  placeholder="main"
                  aria-label="Git revision"
                  className={`${inputClass} flex-1 sm:flex-none sm:w-24`}
                  disabled={submitting}
                />
                <Button
                  type="submit"
                  variant="primary"
                  className="w-full sm:w-auto whitespace-nowrap shrink-0"
                  disabled={submitting || !urlInput.trim()}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                      Checking…
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Enqueue
                    </>
                  )}
                </Button>
              </div>
            </div>

            {feedback && (
              <div
                className={`flex items-center justify-between gap-3 flex-wrap rounded border px-3 py-2 font-mono text-xs ${
                  feedback.tone === "ok"
                    ? "border-ok/40 bg-ok-tint text-ok"
                    : feedback.tone === "info"
                      ? "border-info/40 bg-info-tint text-info"
                      : "border-danger/40 bg-danger-tint text-danger"
                }`}
              >
                <span className="break-words">{feedback.message}</span>
                {feedback.link && (
                  <Link
                    to={feedback.link}
                    className="inline-flex items-center gap-1 font-semibold underline shrink-0"
                  >
                    Open archive
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 flex-wrap font-mono text-[11px] text-ink-faint">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                User submissions always jump ahead of the trending auto-archiver.
              </span>
              <Link to="/publish" className="text-primary hover:underline">
                Publishing local weights instead? → /publish
              </Link>
            </div>
          </form>
        )}
      </Panel>

      {/* Trending Auto-Archiver Status */}
      {queue && (
        <div className="flex items-center justify-between gap-3 flex-wrap rounded border border-edge bg-panel px-4 py-2.5 font-mono text-[11px]">
          <div className="flex items-center gap-2 flex-wrap text-ink-dim">
            <Flame className="w-3.5 h-3.5 text-warn shrink-0" aria-hidden="true" />
            <span className="font-semibold text-ink">Trending Auto-Archiver:</span>
            <Badge tone={queue.trending.enabled ? "verified" : "unverified"}>
              {queue.trending.enabled ? "Active" : "Paused"}
            </Badge>
            <span>
              Polls HF trending every {Math.round(queue.trending.intervalMs / 60_000)}m · last scan{" "}
              {relativeTime(queue.trending.lastRunAt)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void fetchQueue()}
            className="inline-flex items-center gap-1 text-ink-faint hover:text-primary cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" aria-hidden="true" />
            Refresh
          </button>
        </div>
      )}

      {/* Active Streaming Lanes (Fast Lane <= 20 GB + Heavy Lane > 20 GB) */}
      {actives.length > 0 && (
        <div className="space-y-3">
          {actives.map((job) => {
            const pct =
              job.bytesTotal > 0
                ? Math.min(100, (job.bytesDone / job.bytesTotal) * 100)
                : 0;
            return (
              <Panel key={job.id} className="p-4 sm:p-5 border-primary/50 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <Activity className="w-4 h-4 text-primary animate-pulse shrink-0" aria-hidden="true" />
                    <span className="font-mono text-sm font-bold text-ink break-all">{job.repoId}</span>
                    <Badge tone="verified">streaming</Badge>
                    {job.lane && (
                      <Badge tone={job.lane === "fast" ? "info" : "claimed"}>
                        {job.lane === "fast" ? "fast lane" : "heavy lane"}
                      </Badge>
                    )}
                    <Badge tone={job.source === "trending" ? "wot" : "info"}>
                      {job.source === "trending" ? "trending" : "user"}
                    </Badge>
                  </div>
                  <span className="font-mono text-xs text-primary tabular-nums">
                    {job.mbPerSec > 0 ? `${job.mbPerSec.toFixed(1)} MiB/s` : "connecting…"}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="h-2 w-full rounded bg-panel-subtle border border-edge overflow-hidden">
                    <div
                      className="h-full bg-primary transition-all duration-500"
                      style={{ width: `${pct.toFixed(1)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 flex-wrap font-mono text-[11px] text-ink-dim">
                    <span className="tabular-nums">
                      {humanSize(job.bytesDone)} / {humanSize(job.bytesTotal)} ({pct.toFixed(1)}
                      %) · {job.filesDone}/{job.filesTotal} files
                      {!!job.cachedBytes && ` · ${humanSize(job.cachedBytes)} reused`}
                    </span>
                    {job.currentFile && (
                      <span className="text-ink-faint break-all">{job.currentFile}</span>
                    )}
                  </div>
                </div>
              </Panel>
            );
          })}
        </div>
      )}

      {/* Live Archival Queue & Completed History */}
      <Panel className="p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-ink">Live Archival Queue</h2>
          <span className="font-mono text-xs text-ink-faint tabular-nums">
            {queue
              ? `${queue.stats.running} running · ${queue.stats.queued} queued · ${queue.stats.completed} completed`
              : `${totalShown} jobs`}
          </span>
        </div>

        {loading && (
          <div className="py-8 text-center font-mono text-xs text-ink-faint">
            Loading live archival queue…
          </div>
        )}

        {!loading && loadErr && (
          <div className="rounded border border-danger/40 bg-danger-tint p-3 font-mono text-xs text-danger">
            {loadErr}
          </div>
        )}

        {!loading && !loadErr && queued.length === 0 && history.length === 0 && actives.length === 0 && (
          <div className="py-8 text-center font-mono text-xs text-ink-faint">
            Queue is idle. Paste any public Hugging Face model or dataset above to archive it.
          </div>
        )}

        {/* Queued jobs */}
        {queued.length > 0 && (
          <div className="space-y-2">
            <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
              Waiting in Queue ({queued.length})
            </div>
            <div className="space-y-2">
              {queued.map((job, idx) => (
                <div
                  key={job.id}
                  className="flex items-center justify-between gap-3 flex-wrap rounded border border-edge bg-panel-subtle px-3.5 py-2.5"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-[10px] text-ink-faint">#{idx + 1}</span>
                      <span className="font-mono text-xs font-semibold text-ink break-all">
                        {job.repoId}
                      </span>
                      <Badge tone={job.source === "trending" ? "wot" : "info"}>
                        {job.source === "trending" ? "trending" : "user"}
                      </Badge>
                    </div>
                    <div className="font-mono text-[11px] text-ink-faint">
                      {job.type} @ {job.commitSha.slice(0, 12)} · {job.filesTotal} files ·{" "}
                      {humanSize(job.bytesTotal)}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink-dim">
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    queued
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Completed / Failed History */}
        {history.length > 0 && (
          <div className="space-y-2">
            <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
              Recent Archives ({history.length})
            </div>
            <div className="space-y-2">
              {history.map((job) => {
                const ok = job.status === "completed";
                const inner = (
                  <div className="flex items-center justify-between gap-3 flex-wrap rounded border border-edge bg-panel-subtle hover:border-edge-strong px-3.5 py-2.5 transition-colors">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-semibold text-ink break-all">
                          {job.repoId}
                        </span>
                        {job.source === "trending" && (
                          <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-ink-faint">
                            <Sparkles className="w-2.5 h-2.5 text-warn" aria-hidden="true" />
                            trending
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-ink-faint">
                        {job.type} @ {job.commitSha.slice(0, 12)} · {job.filesTotal} files ·{" "}
                        {humanSize(job.bytesTotal)} · {relativeTime(job.completedAt)}
                        {!!job.cachedBytes && ` · ${humanSize(job.cachedBytes)} reused`}
                      </div>
                      {!ok && job.error && (
                        <div className="font-mono text-[11px] text-danger break-words pt-0.5">
                          {job.error}
                        </div>
                      )}
                    </div>
                    {ok ? (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            void copyJobBadge(job);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-dim hover:border-primary hover:text-primary transition-colors cursor-pointer"
                          title="Copy live NostrFace README.md Markdown badge"
                        >
                          {copiedBadgeId === job.id ? (
                            <Check className="w-3 h-3 text-ok" aria-hidden="true" />
                          ) : (
                            <Award className="w-3 h-3 text-primary" aria-hidden="true" />
                          )}
                          {copiedBadgeId === job.id ? "Copied Badge" : "Copy Badge"}
                        </button>
                        <span className="inline-flex items-center gap-1 rounded border border-ok/40 bg-ok-tint px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ok">
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          completed
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 shrink-0">
                        {!onion && !supersededKeys.has(`${job.type}:${job.repoId.toLowerCase()}`) && (
                          <button
                            type="button"
                            disabled={retryingId === job.id || submitting}
                            onClick={() => void retryJob(job)}
                            className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-dim hover:border-primary hover:text-primary disabled:opacity-50 transition-colors cursor-pointer"
                            title={`Re-enqueue ${job.repoId}`}
                          >
                            {retryingId === job.id ? (
                              <Loader2 className="w-3 h-3 animate-spin text-primary" aria-hidden="true" />
                            ) : (
                              <RefreshCw className="w-3 h-3 text-primary" aria-hidden="true" />
                            )}
                            {retryingId === job.id ? "Retrying…" : "Retry"}
                          </button>
                        )}
                        <span className="inline-flex items-center gap-1 rounded border border-danger/40 bg-danger-tint px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-danger">
                          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                          failed
                        </span>
                      </div>
                    )}
                  </div>
                );
                return ok ? (
                  <Link key={job.id} to={job.url} className="block">
                    {inner}
                  </Link>
                ) : (
                  <div key={job.id}>{inner}</div>
                );
              })}
            </div>
          </div>
        )}
      </Panel>
    </main>
  );
}
