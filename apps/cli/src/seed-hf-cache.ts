/**
 * nf seed-hf-cache [cacheDir] [--publish --nsec nsec1...] [--dry-run]
 *                  [--filter substr] [--type model|dataset] [--limit N]
 *                  [--author npub]... [--relay ws://...] [--tracker url]...
 *                  [--no-default-trackers] [--no-dht] [--seed-ratio N | --seed-time 1h]
 *
 * Scans a local Hugging Face Hub cache (~/.cache/huggingface/hub) and turns
 * existing cached snapshots into live BitTorrent seeds with zero extra disk:
 *   1. Follows HF snapshot symlinks (snapshots/<rev>/* -> ../../blobs/<sha>).
 *   2. Matches each snapshot against kind-2003 events on configured relays,
 *      rebuilds the BEP-52 hybrid metainfo, verifies SHA-256 digests, and seeds
 *      all matched swarms concurrently on one shared BitTorrent engine.
 *   3. With --publish (and --nsec / NF_NSEC), indexes unindexed snapshots as
 *      signed kind-2003 events with exact HF revision pins + flat WebSeeds and
 *      immediately seeds them too.
 */

import { readdir, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  RelayPool,
  createHybridTorrent,
  createModelEvent,
  detectFormats,
  parseModelEvent,
  resolveTrackers,
  suggestPieceLength,
  type ModelType,
  type ParsedModelEvent,
} from "@nostrface/core/node";

import { nip19 } from "nostr-tools";
import { type SeedPolicy } from "./download.js";
import { loadEngine, type EngineFactory, type EngineOptions, type SeedSession } from "./engine/index.js";
import { decodeSecretKey } from "./nsec.js";
import { walkFiles } from "./publish.js";
import { matchTorrent } from "./seed.js";
import {
  filterAndRankModelsBySocialGraph,
  loadCliSocialGraph,
  type CliSocialGraph,
  type CliSocialGraphOptions,
} from "./social-graph.js";

export interface HfCachedSnapshot {
  type: ModelType;
  modelId: string;
  revision: string;
  snapshotDir: string;
  files: { rel: string; size: number }[];
  totalSize: number;
}

export interface SeedHfCacheInput {
  cacheDir?: string;
  relays: string[];
  publish?: boolean;
  nsec?: string;
  dryRun?: boolean;
  filter?: string;
  type?: ModelType;
  limit?: number;
  authors?: string[];
  wot?: CliSocialGraphOptions;
  socialGraph?: CliSocialGraph | null;
  trackers?: string[];
  noDefaultTrackers?: boolean;
  policy?: SeedPolicy;
  engineOptions?: EngineOptions;
  engineFactory?: EngineFactory;
  log?: (s: string) => void;
  /** test hook: resolves when seeding should stop */
  seedStop?: Promise<void>;
}

export interface SnapshotActionResult {
  modelId: string;
  type: ModelType;
  revision: string;
  snapshotDir: string;
  totalSize: number;
  fileCount: number;
  status:
    | "seeding"
    | "published-and-seeding"
    | "would-seed"
    | "would-publish"
    | "unindexed"
    | "mismatch"
    | "error";
  infoHash?: string;
  infoHashV2?: string;
  eventId?: string;
  reason?: string;
}

/** Resolve default HF Hub cache directory following huggingface_hub conventions. */
export function resolveHfCacheDir(explicit?: string): string {
  if (explicit) return path.resolve(explicit);
  if (process.env.HF_HUB_CACHE) return path.resolve(process.env.HF_HUB_CACHE);
  if (process.env.HF_HOME) return path.join(path.resolve(process.env.HF_HOME), "hub");
  const xdg = process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache");
  return path.join(xdg, "huggingface", "hub");
}

/** Parse HF cache directory name like `models--Qwen--Qwen4-35B-A3B` or `datasets--HuggingFaceFW--fineweb-2`. */
export function parseHfCacheFolder(name: string): { type: ModelType; modelId: string } | null {
  let type: ModelType;
  let rest: string;
  if (name.startsWith("models--")) {
    type = "model";
    rest = name.slice("models--".length);
  } else if (name.startsWith("datasets--")) {
    type = "dataset";
    rest = name.slice("datasets--".length);
  } else {
    return null;
  }
  const parts = rest.split("--").filter(Boolean);
  if (parts.length === 0) return null;
  const modelId = parts.length >= 2 ? `${parts[0]}/${parts.slice(1).join("--")}` : parts[0];
  return { type, modelId };
}

/** Scan a Hugging Face hub cache directory and return ready snapshots (following symlinks). */
export async function scanHfCache(
  cacheDir: string,
  opts: { type?: ModelType; filter?: string; limit?: number } = {},
): Promise<HfCachedSnapshot[]> {
  let ents;
  try {
    ents = await readdir(cacheDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const filterLower = opts.filter?.trim().toLowerCase();
  const results: HfCachedSnapshot[] = [];

  for (const ent of ents) {
    if (!ent.isDirectory()) continue;
    const parsed = parseHfCacheFolder(ent.name);
    if (!parsed) continue;
    if (opts.type && parsed.type !== opts.type) continue;
    if (filterLower && !parsed.modelId.toLowerCase().includes(filterLower)) continue;

    const repoRoot = path.join(cacheDir, ent.name);
    const snapshotsRoot = path.join(repoRoot, "snapshots");

    // Check if refs/main points to a preferred revision
    let preferredRev: string | null = null;
    try {
      preferredRev = (await readFile(path.join(repoRoot, "refs", "main"), "utf8")).trim() || null;
    } catch {
      /* no refs/main */
    }

    let snapEnts;
    try {
      snapEnts = await readdir(snapshotsRoot, { withFileTypes: true });
    } catch {
      continue;
    }

    const revDirs = snapEnts.filter((d) => d.isDirectory()).map((d) => d.name);
    if (revDirs.length === 0) continue;

    // Order: refs/main first, then most recently modified snapshot dir
    const withMtime = await Promise.all(
      revDirs.map(async (rev) => {
        const dir = path.join(snapshotsRoot, rev);
        const st = await stat(dir).catch(() => null);
        return { rev, dir, mtime: st?.mtimeMs ?? 0 };
      }),
    );
    withMtime.sort((a, b) => {
      if (preferredRev && a.rev === preferredRev) return -1;
      if (preferredRev && b.rev === preferredRev) return 1;
      return b.mtime - a.mtime;
    });

    for (const candidate of withMtime) {
      const files = await walkFiles(candidate.dir);
      if (files.length === 0) continue;
      // Skip incomplete downloads
      if (files.some((f) => f.rel.endsWith(".incomplete") || f.rel.endsWith(".lock"))) continue;
      const totalSize = files.reduce((s, f) => s + f.size, 0);
      if (totalSize === 0) continue;
      results.push({
        type: parsed.type,
        modelId: parsed.modelId,
        revision: candidate.rev,
        snapshotDir: candidate.dir,
        files,
        totalSize,
      });
      break; // one active snapshot per repo
    }

    if (opts.limit && results.length >= opts.limit) break;
  }

  results.sort((a, b) => a.modelId.localeCompare(b.modelId));
  return results;
}

function hfUpstreamUrls(type: ModelType, modelId: string, revision: string): {
  upstream: string;
  flatWebSeed: string;
} {
  const prefix = type === "dataset" ? `datasets/${modelId}` : modelId;
  return {
    upstream: `https://huggingface.co/${prefix}`,
    flatWebSeed: `https://huggingface.co/${prefix}/resolve/${revision}/`,
  };
}

/** Pick the best matching relay event for a cached snapshot (exact revision preferred). */
function pickMatchingEvent(
  snap: HfCachedSnapshot,
  events: ParsedModelEvent[],
): ParsedModelEvent | null {
  const wantId = snap.modelId.toLowerCase();
  const candidates = events.filter(
    (e) => e.modelId.toLowerCase() === wantId && e.type === snap.type,
  );
  if (candidates.length === 0) return null;
  const revMatch = candidates.find(
    (e) => e.revision && e.revision.toLowerCase() === snap.revision.toLowerCase(),
  );
  if (revMatch) return revMatch;
  // Otherwise newest event for that repo (matchTorrent will still verify exact infohash/SHA-256!)
  return [...candidates].sort((a, b) => b.event.created_at - a.event.created_at)[0];
}

function normalizeAuthorKey(a: string): string {
  const s = a.trim();
  if (/^npub1[0-9a-z]+$/i.test(s)) {
    const dec = nip19.decode(s);
    if (dec.type === "npub" && typeof dec.data === "string") return dec.data.toLowerCase();
  }
  return s.toLowerCase();
}

export async function runSeedHfCache(
  input: SeedHfCacheInput,
  write: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> {
  const cacheDir = resolveHfCacheDir(input.cacheDir);
  if (input.publish && !input.dryRun && !input.nsec) {
    throw new Error("seed-hf-cache: --publish requires --nsec nsec1... or NF_NSEC env");
  }

  input.log?.(`seed-hf-cache: scanning ${cacheDir}\n`);
  const snapshots = await scanHfCache(cacheDir, {
    type: input.type,
    filter: input.filter,
    limit: input.limit,
  });

  if (snapshots.length === 0) {
    write(
      JSON.stringify(
        {
          ok: true,
          cacheDir,
          scanned: 0,
          results: [],
          message: "no complete Hugging Face snapshots found in cache",
        },
        null,
        2,
      ) + "\n",
    );
    return 0;
  }

  // Fetch existing kind-2003 events from relays once
  const authorSet = new Set((input.authors ?? []).map(normalizeAuthorKey));
  const socialGraph =
    input.socialGraph !== undefined
      ? input.socialGraph
      : authorSet.size > 0
        ? null
        : await loadCliSocialGraph({ relays: input.relays, log: input.log, ...input.wot });
  const pool = new RelayPool(input.relays, { timeoutMs: 30_000 });
  let relayEvents: ParsedModelEvent[] = [];
  let connectedRelays = 0;
  if (input.relays.length > 0) {
    try {
      await pool.connect();
    } catch {
      /* partial */
    }
    connectedRelays = pool.connectedRelays.length;
    if (connectedRelays > 0) {
      const raw = await pool.query({ kinds: [2003], limit: 1000 });
      const parsed = raw
        .map((e) => parseModelEvent(e))
        .filter((p): p is ParsedModelEvent => p !== null)
        .filter((p) => authorSet.size === 0 || authorSet.has(p.event.pubkey.toLowerCase()));
      relayEvents = filterAndRankModelsBySocialGraph(parsed, socialGraph);
    }
  }

  const results: SnapshotActionResult[] = [];
  const toSeed: {
    snap: HfCachedSnapshot;
    torrent: Buffer;
    trackers: string[];
    infoHash: string;
    totalSize: number;
  }[] = [];

  const trackersForPublish = resolveTrackers({
    trackers: input.trackers,
    noDefaultTrackers: input.noDefaultTrackers,
  });

  try {
    for (const snap of snapshots) {
      const matched = pickMatchingEvent(snap, relayEvents);

      if (matched) {
        if (input.dryRun) {
          results.push({
            modelId: snap.modelId,
            type: snap.type,
            revision: snap.revision,
            snapshotDir: snap.snapshotDir,
            totalSize: snap.totalSize,
            fileCount: snap.files.length,
            status: "would-seed",
            infoHash: matched.infoHashHex,
            infoHashV2: matched.infoHashV2,
            eventId: matched.event.id,
          });
          continue;
        }

        try {
          input.log?.(`seed-hf-cache: verifying ${snap.modelId} (${snap.revision.slice(0, 8)})…\n`);
          const { match } = await matchTorrent(snap.snapshotDir, matched);
          if (match) {
            const trackers = [...new Set([...(matched.trackers ?? []), ...(input.trackers ?? [])])];
            toSeed.push({
              snap,
              torrent: match.torrent,
              trackers,
              infoHash: matched.infoHashHex,
              totalSize: snap.totalSize,
            });
            results.push({
              modelId: snap.modelId,
              type: snap.type,
              revision: snap.revision,
              snapshotDir: snap.snapshotDir,
              totalSize: snap.totalSize,
              fileCount: snap.files.length,
              status: "seeding",
              infoHash: matched.infoHashHex,
              infoHashV2: matched.infoHashV2,
              eventId: matched.event.id,
            });
            continue;
          }
          // Existing event had different revision/files — fall through to --publish if requested
          if (!input.publish) {
            results.push({
              modelId: snap.modelId,
              type: snap.type,
              revision: snap.revision,
              snapshotDir: snap.snapshotDir,
              totalSize: snap.totalSize,
              fileCount: snap.files.length,
              status: "mismatch",
              infoHash: matched.infoHashHex,
              reason:
                "local snapshot infohash differs from indexed event (different revision/files); pass --publish to publish this revision",
            });
            continue;
          }
        } catch (err) {
          results.push({
            modelId: snap.modelId,
            type: snap.type,
            revision: snap.revision,
            snapshotDir: snap.snapshotDir,
            totalSize: snap.totalSize,
            fileCount: snap.files.length,
            status: "error",
            reason: err instanceof Error ? err.message : String(err),
          });
          continue;
        }
      }

      // Unindexed (or mismatched revision with --publish)
      if (!input.publish) {
        results.push({
          modelId: snap.modelId,
          type: snap.type,
          revision: snap.revision,
          snapshotDir: snap.snapshotDir,
          totalSize: snap.totalSize,
          fileCount: snap.files.length,
          status: "unindexed",
          reason: "not indexed on configured relays; pass --publish --nsec $NF_NSEC to index & seed",
        });
        continue;
      }

      if (input.dryRun) {
        results.push({
          modelId: snap.modelId,
          type: snap.type,
          revision: snap.revision,
          snapshotDir: snap.snapshotDir,
          totalSize: snap.totalSize,
          fileCount: snap.files.length,
          status: "would-publish",
        });
        continue;
      }

      try {
        input.log?.(`seed-hf-cache: hashing & publishing ${snap.modelId} (${snap.revision.slice(0, 8)})…\n`);
        const tail = snap.modelId.split("/").pop() ?? snap.modelId;
        const pieceLength = suggestPieceLength(snap.totalSize);
        const built = await createHybridTorrent({
          name: tail,
          files: snap.files.map((f) => ({
            path: f.rel,
            source: path.join(snap.snapshotDir, f.rel),
            length: f.size,
          })),
          pieceLength,
          trackers: trackersForPublish.length > 0 ? trackersForPublish : undefined,
          comment: `NostrFace HF cache publish: ${snap.modelId}@${snap.revision}`,
          sha256: true,
        });
        const formats = detectFormats(
          snap.files.map((f) => f.rel),
          snap.type,
        );
        const { upstream, flatWebSeed } = hfUpstreamUrls(snap.type, snap.modelId, snap.revision);
        const sk = decodeSecretKey(input.nsec!);
        const event = createModelEvent(
          {
            title: tail,
            modelId: snap.modelId,
            type: snap.type,
            infoHashHex: built.infoHashV1,
            infoHashV2Hex: built.infoHashV2,
            totalSize: snap.totalSize,
            formats,
            trackers: trackersForPublish,
            revision: snap.revision,
            upstream,
            flatWebSeeds: [flatWebSeed],
            files: built.files.map((f) => ({
              name: f.path,
              size: f.length,
              sha256: f.sha256!,
            })),
          },
          sk,
        );
        if (connectedRelays > 0) {
          await pool.publish(event);
        }
        toSeed.push({
          snap,
          torrent: built.torrent,
          trackers: trackersForPublish,
          infoHash: built.infoHashV1,
          totalSize: snap.totalSize,
        });
        results.push({
          modelId: snap.modelId,
          type: snap.type,
          revision: snap.revision,
          snapshotDir: snap.snapshotDir,
          totalSize: snap.totalSize,
          fileCount: snap.files.length,
          status: "published-and-seeding",
          infoHash: built.infoHashV1,
          infoHashV2: built.infoHashV2,
          eventId: event.id,
        });
      } catch (err) {
        results.push({
          modelId: snap.modelId,
          type: snap.type,
          revision: snap.revision,
          snapshotDir: snap.snapshotDir,
          totalSize: snap.totalSize,
          fileCount: snap.files.length,
          status: "error",
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
  } finally {
    pool.close();
  }

  if (input.dryRun || toSeed.length === 0) {
    write(
      JSON.stringify(
        {
          ok: true,
          cacheDir,
          dryRun: Boolean(input.dryRun),
          scanned: snapshots.length,
          seedingCount: 0,
          results,
        },
        null,
        2,
      ) + "\n",
    );
    return 0;
  }

  const loaded = await loadEngine(input.engineOptions, input.engineFactory);
  if (!loaded.engine) {
    write(
      JSON.stringify({
        ok: false,
        cacheDir,
        error: `torrent engine unavailable: ${loaded.error}`,
        results,
      }) + "\n",
    );
    return 1;
  }

  const engine = loaded.engine;
  const sessions: { session: SeedSession; infoHash: string; totalSize: number }[] = [];
  try {
    for (const item of toSeed) {
      const session = await engine.seed({
        torrent: item.torrent,
        dir: item.snap.snapshotDir,
        announce: item.trackers,
      });
      if (!session.complete) {
        await session.stop();
        const r = results.find(
          (x) => x.modelId === item.snap.modelId && x.revision === item.snap.revision,
        );
        if (r) {
          r.status = "error";
          r.reason = `${session.missingPieces} missing/corrupt piece(s) in ${item.snap.snapshotDir}`;
        }
        continue;
      }
      sessions.push({ session, infoHash: item.infoHash, totalSize: item.totalSize });
    }

    write(
      JSON.stringify(
        {
          ok: true,
          cacheDir,
          scanned: snapshots.length,
          seedingCount: sessions.length,
          engine: engine.name,
          transports: engine.transports,
          results,
        },
        null,
        2,
      ) + "\n",
    );

    if (sessions.length === 0) return 0;

    // Wait until policy (timeMs / ratio) or SIGINT / seedStop
    const policy = input.policy ?? {};
    const started = Date.now();
    await new Promise<void>((resolve) => {
      let done = false;
      let timer: NodeJS.Timeout | undefined;
      let poll: NodeJS.Timeout | undefined;
      const finish = () => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        if (poll) clearInterval(poll);
        process.off("SIGINT", finish);
        process.off("SIGTERM", finish);
        resolve();
      };
      process.on("SIGINT", finish);
      process.on("SIGTERM", finish);
      input.seedStop?.then(finish, finish);
      if (policy.timeMs !== undefined) {
        timer = setTimeout(finish, policy.timeMs);
      }
      if (policy.ratio !== undefined) {
        const totalAll = Math.max(
          1,
          sessions.reduce((s, x) => s + x.totalSize, 0),
        );
        poll = setInterval(() => {
          const uploaded = sessions.reduce((s, x) => s + x.session.stats().uploaded, 0);
          if (uploaded / totalAll >= policy.ratio!) finish();
        }, 500);
      }
    });

    let totalUploaded = 0;
    for (const s of sessions) {
      totalUploaded += s.session.stats().uploaded;
      await s.session.stop();
    }
    write(
      JSON.stringify({
        ok: true,
        seeded: true,
        swarms: sessions.length,
        uploaded: totalUploaded,
        ms: Date.now() - started,
      }) + "\n",
    );
    return 0;
  } finally {
    await engine.destroy();
  }
}
