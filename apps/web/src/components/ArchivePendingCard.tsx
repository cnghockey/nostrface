/**
 * ArchivePendingCard — Shown on /<org>/<repo> (or /datasets/<org>/<repo>) when
 * a repository isn't indexed on Nostr relays yet. Checks /api/archive/queue:
 *  - If currently streaming or queued: displays live progress / queue position
 *    and auto-reloads as soon as archival completes.
 *  - If not queued yet: offers a 1-click "Archive Now" button right on the page.
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  HardDrive,
  Loader2,
  Plus,
} from "lucide-react";
import { Badge, Button, Panel } from "./ui";
import { humanSize } from "../lib/format";

interface QueueJob {
  id: string;
  repoId: string;
  type: "model" | "dataset";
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
  infoHash: string | null;
  url: string;
  error: string | null;
}

interface QueueData {
  ok: boolean;
  active: QueueJob | null;
  actives?: QueueJob[];
  queued: QueueJob[];
  history: QueueJob[];
}

export default function ArchivePendingCard({
  modelId,
  routeType,
}: {
  modelId: string;
  routeType?: "model" | "dataset";
}) {
  const effectiveType: "model" | "dataset" = routeType === "dataset" ? "dataset" : "model";
  const [job, setJob] = useState<QueueJob | null>(null);
  const [queuePos, setQueuePos] = useState<number | null>(null);
  const [checkingQueue, setCheckingQueue] = useState(true);
  const [enqueuing, setEnqueuing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ tone: "info" | "ok" | "danger"; text: string } | null>(null);

  const onion =
    typeof window !== "undefined" && window.location.hostname.toLowerCase().endsWith(".onion");

  const pollQueue = useCallback(async () => {
    if (onion) {
      setCheckingQueue(false);
      return;
    }
    try {
      const res = await fetch("/api/archive/queue", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as QueueData;
      if (!data.ok) return;

      const want = modelId.toLowerCase();
      const actives = data.actives ?? (data.active ? [data.active] : []);
      const activeHit = actives.find(
        (j) => j.repoId.toLowerCase() === want && (!routeType || j.type === effectiveType),
      );
      if (activeHit) {
        setJob(activeHit);
        setQueuePos(null);
        return;
      }
      const qIdx = (data.queued ?? []).findIndex(
        (j) => j.repoId.toLowerCase() === want && (!routeType || j.type === effectiveType),
      );
      if (qIdx >= 0) {
        setJob(data.queued[qIdx]);
        setQueuePos(qIdx + 1);
        return;
      }
      const histHit = (data.history ?? []).find(
        (j) => j.repoId.toLowerCase() === want && (!routeType || j.type === effectiveType),
      );
      if (histHit) {
        setJob(histHit);
        setQueuePos(null);
        return;
      }
      setJob(null);
      setQueuePos(null);
    } catch {
      /* queue temporarily unreachable */
    } finally {
      setCheckingQueue(false);
    }
  }, [modelId, routeType, effectiveType, onion]);

  useEffect(() => {
    void pollQueue();
    if (onion) return;
    const id = setInterval(() => void pollQueue(), 4000);
    return () => clearInterval(id);
  }, [pollQueue, onion]);

  const handleEnqueue = async () => {
    setEnqueuing(true);
    setStatusMsg({ tone: "info", text: `Checking Hugging Face metadata for ${modelId}…` });
    try {
      const res = await fetch("/api/archive/enqueue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: modelId, type: effectiveType, revision: "main" }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setStatusMsg({ tone: "danger", text: data?.error || `Submission failed (HTTP ${res.status})` });
        return;
      }
      if (data.status === "already_archived") {
        setStatusMsg({ tone: "ok", text: "Archive already published — reloading page…" });
        window.location.reload();
        return;
      }
      setStatusMsg({
        tone: "ok",
        text: `Enqueued ${modelId} (${humanSize(data.job?.bytesTotal || 0)}, ${data.job?.filesTotal || 0} files).`,
      });
      void pollQueue();
    } catch (err) {
      setStatusMsg({
        tone: "danger",
        text: err instanceof Error ? err.message : "Network error",
      });
    } finally {
      setEnqueuing(false);
    }
  };

  const hfUrl =
    effectiveType === "dataset"
      ? `https://huggingface.co/datasets/${modelId}`
      : `https://huggingface.co/${modelId}`;

  return (
    <Panel className="p-6 sm:p-8 max-w-2xl mx-auto space-y-5">
      <div className="space-y-2">
        <div className="flex items-center gap-2 flex-wrap font-mono text-[10px] uppercase tracking-widest">
          <Badge tone={job?.status === "running" ? "verified" : job?.status === "queued" ? "claimed" : "info"}>
            <HardDrive className="w-3 h-3" aria-hidden="true" />
            {job?.status === "running"
              ? "Archiving Live"
              : job?.status === "queued"
                ? `In Archival Queue${queuePos ? ` · #${queuePos}` : ""}`
                : job?.status === "completed"
                  ? "Archive Published"
                  : "Not Yet Archived"}
          </Badge>
          {job?.lane && (
            <Badge tone={job.lane === "fast" ? "info" : "claimed"}>
              {job.lane === "fast" ? "fast lane" : "heavy lane"}
            </Badge>
          )}
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink break-words">
          {modelId}
        </h1>
      </div>

      {checkingQueue ? (
        <div className="flex items-center gap-2 font-mono text-xs text-ink-dim">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" aria-hidden="true" />
          Checking live archival queue…
        </div>
      ) : job?.status === "running" ? (
        <div className="space-y-3 rounded border border-primary/40 bg-panel-subtle p-4">
          <div className="flex items-center justify-between gap-2 flex-wrap font-mono text-xs">
            <span className="inline-flex items-center gap-2 text-ink font-semibold">
              <Activity className="w-4 h-4 text-primary animate-pulse" aria-hidden="true" />
              Zero-disk RAM stream-hashing in progress
            </span>
            <span className="text-primary tabular-nums">
              {job.mbPerSec > 0 ? `${job.mbPerSec.toFixed(1)} MiB/s` : "connecting…"}
            </span>
          </div>
          {(() => {
            const pct = job.bytesTotal > 0 ? Math.min(100, (job.bytesDone / job.bytesTotal) * 100) : 0;
            return (
              <div className="space-y-1.5">
                <div className="h-2 w-full rounded bg-panel border border-edge overflow-hidden">
                  <div
                    className="h-full bg-primary transition-all duration-500"
                    style={{ width: `${pct.toFixed(1)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap font-mono text-[11px] text-ink-dim">
                  <span className="tabular-nums">
                    {humanSize(job.bytesDone)} / {humanSize(job.bytesTotal)} ({pct.toFixed(1)}%) ·{" "}
                    {job.filesDone}/{job.filesTotal} files
                    {!!job.cachedBytes && ` · ${humanSize(job.cachedBytes)} reused`}
                  </span>
                  {job.currentFile && (
                    <span className="text-ink-faint break-all">{job.currentFile}</span>
                  )}
                </div>
              </div>
            );
          })()}
          <p className="font-mono text-[11px] text-ink-faint">
            Verifying upstream SHA-256 digests and computing BEP-52 hybrid v1+v2 Merkle roots. This page updates automatically.
          </p>
        </div>
      ) : job?.status === "queued" ? (
        <div className="space-y-2.5 rounded border border-edge-strong bg-panel-subtle p-4 font-mono text-xs">
          <div className="flex items-center gap-2 text-ink font-semibold">
            <Clock className="w-4 h-4 text-warn shrink-0" aria-hidden="true" />
            Queued for zero-disk archival{queuePos ? ` (position #${queuePos})` : ""}
          </div>
          <div className="text-ink-dim">
            {job.type} @ {job.commitSha.slice(0, 12)} · {job.filesTotal} files ·{" "}
            {humanSize(job.bytesTotal)}
          </div>
          <p className="text-[11px] text-ink-faint">
            Our worker is hashing upstream jobs right now and will automatically sign and publish the Nostr{" "}
            <code className="text-ink-dim">kind:2003</code> event when this finishes.
          </p>
        </div>
      ) : job?.status === "completed" ? (
        <div className="space-y-3 rounded border border-ok/40 bg-ok-tint p-4 font-mono text-xs text-ok">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            Archival complete — signed event published to Nostr relays!
          </div>
          <Button variant="primary" size="sm" onClick={() => window.location.reload()}>
            Load Archive Page
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {job?.status === "failed" && job.error && (
            <div className="flex items-start gap-2 rounded border border-danger/40 bg-danger-tint p-3 font-mono text-xs text-danger">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Previous attempt failed: {job.error}</span>
            </div>
          )}
          <p className="font-mono text-xs text-ink-dim leading-relaxed">
            No signed Nostr <code className="text-ink">kind:2003</code> event exists for{" "}
            <code className="text-ink">{modelId}</code> yet. Enqueue it to stream-hash every file in
            RAM (zero disk), verify SHA-256 digests, and publish a permanent BEP-52 archive.
          </p>
          {!onion && (
            <div className="flex items-center gap-2.5 flex-wrap">
              <Button variant="primary" onClick={handleEnqueue} disabled={enqueuing}>
                {enqueuing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    Checking…
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Archive {modelId} Now
                  </>
                )}
              </Button>
              <a
                href={hfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel-subtle px-3 py-2 font-mono text-xs font-semibold text-ink-dim hover:border-primary hover:text-primary transition-colors"
              >
                View on Hugging Face
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>
          )}
        </div>
      )}

      {statusMsg && (
        <div
          className={`rounded border px-3 py-2 font-mono text-xs ${
            statusMsg.tone === "ok"
              ? "border-ok/40 bg-ok-tint text-ok"
              : statusMsg.tone === "info"
                ? "border-info/40 bg-info-tint text-info"
                : "border-danger/40 bg-danger-tint text-danger"
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 flex-wrap pt-3 border-t border-edge font-mono text-xs">
        <Link to="/archive" className="inline-flex items-center gap-1 text-primary font-semibold hover:underline">
          View live archival queue
          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
        <Link to="/discover" className="text-ink-dim hover:text-primary transition-colors">
          ← Browse catalog
        </Link>
      </div>
    </Panel>
  );
}
