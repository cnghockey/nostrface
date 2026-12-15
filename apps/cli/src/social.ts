/**
 * Social & coordination commands (PRD §5.4):
 *   - kind 2004 comment on a model event
 *   - kind 2005 "I'm seeding this" status (x=infohash, t=modelId)
 *   - kind 1984 NIP-56 report (spam/other) referencing e= model event id
 *
 * Event construction lives in apps/cli (not packages/core) so the CLI does
 * not depend on core exports owned by another worker. Events are built with
 * nostr-tools finalizeEvent — strictly the same signing path as publish.
 */

import { finalizeEvent, type Event } from "nostr-tools";

import { RelayPool, normalizeSliceId } from "@nostrface/core/node";
import type { ParsedModelEvent } from "@nostrface/core/node";

import { decodeSecretKey } from "./nsec.js";
import { resolveModelEvent as resolveDownloadModelEvent } from "./download.js";
import {
  loadCliSocialGraph,
  type CliSocialGraph,
  type CliSocialGraphOptions,
} from "./social-graph.js";

export const COMMENT_KIND = 2004;
export const SEED_STATUS_KIND = 2005;
export const REPORT_KIND = 1984; // NIP-56

export interface SocialRunInput {
  modelId: string;
  relays: string[];
  nsec: string;
  authors?: string[];
  wot?: CliSocialGraphOptions;
  socialGraph?: CliSocialGraph | null;
}

export interface SocialRunResult {
  ok: true;
  kind: number;
  modelId: string;
  modelEventId: string;
  infoHash: string;
  event: Event;
  publish: { accepted: boolean; acceptedBy: string[]; rejectedBy: string[] } | { skipped: true };
}

/** Resolve the best trusted kind-2003 event for a model id. */
export async function resolveModelEvent(
  modelId: string,
  relays: string[],
  opts: {
    authors?: string[];
    wot?: CliSocialGraphOptions;
    socialGraph?: CliSocialGraph | null;
  } = {},
): Promise<ParsedModelEvent> {
  const { selected } = await resolveDownloadModelEvent({
    modelId,
    relays,
    authors: opts.authors,
    wot: opts.wot,
    socialGraph: opts.socialGraph,
  });
  if (!selected) {
    throw new Error(`no kind-2003 event found for ${modelId} on the configured relays`);
  }
  return selected;
}

async function publishEvent(
  event: Event,
  relays: string[],
): Promise<SocialRunResult["publish"]> {
  if (relays.length === 0) return { skipped: true };
  const pool = new RelayPool(relays, { timeoutMs: 8000 });
  try {
    await pool.connect();
    return await pool.publish(event);
  } finally {
    pool.close();
  }
}

function baseResult(
  kind: number,
  model: ParsedModelEvent,
  event: Event,
  publish: SocialRunResult["publish"],
): SocialRunResult {
  return {
    ok: true,
    kind,
    modelId: model.modelId,
    modelEventId: model.event.id,
    infoHash: model.infoHashHex,
    event,
    publish,
  };
}

/** ow comment <modelId> --content ...: kind 2004 comment event. */
export async function runComment(
  input: SocialRunInput & { content: string; createdAt?: number },
  write: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> {
  if (!input.content.trim()) throw new Error("comment: --content is required");
  const model = await resolveModelEvent(input.modelId, input.relays, input);
  const secret = decodeSecretKey(input.nsec);
  const event = finalizeEvent(
    {
      kind: COMMENT_KIND,
      created_at: input.createdAt ?? Math.floor(Date.now() / 1000),
      tags: [
        ["e", model.event.id], // root = the kind-2003 model event
        ["a", `2003:${model.event.pubkey}:${model.modelId}`, ""],
        ["p", model.event.pubkey],
        ["d", input.modelId],
      ],
      content: input.content,
    },
    secret,
  );
  const publish = await publishEvent(event, input.relays);
  write(JSON.stringify(baseResult(COMMENT_KIND, model, event, publish), null, 2) + "\n");
  return 0;
}

/** ow seed-status <modelId> [--slice s00]... [--content ...]: kind 2005 seeding status. */
export async function runSeedStatus(
  input: SocialRunInput & { content?: string; seeding?: boolean; slices?: string[]; createdAt?: number },
  write: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> {
  const model = await resolveModelEvent(input.modelId, input.relays, input);
  const secret = decodeSecretKey(input.nsec);
  const seeding = input.seeding !== false;
  const sliceTags: string[][] = [];
  const seenSlices = new Set<string>();
  for (const raw of input.slices ?? []) {
    const norm = normalizeSliceId(raw);
    if (!norm || seenSlices.has(norm)) continue;
    seenSlices.add(norm);
    sliceTags.push(["slice", norm]);
  }
  const event = finalizeEvent(
    {
      kind: SEED_STATUS_KIND,
      created_at: input.createdAt ?? Math.floor(Date.now() / 1000),
      tags: [
        ["x", model.infoHashHex],
        ["t", input.modelId],
        ["e", model.event.id],
        ...sliceTags,
      ],
      content: input.content ?? (seeding ? (sliceTags.length > 0 ? `seeding slices ${[...seenSlices].join(",")}` : "seeding") : "stopped"),
    },
    secret,
  );
  const publish = await publishEvent(event, input.relays);
  write(JSON.stringify(baseResult(SEED_STATUS_KIND, model, event, publish), null, 2) + "\n");
  return 0;
}

/** ow report <modelId> --type spam|other: NIP-56 kind 1984 report event. */
export async function runReport(
  input: SocialRunInput & { type: string; content?: string; createdAt?: number },
  write: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> {
  const type = (input.type ?? "").toLowerCase();
  if (!["spam", "scam", "mislabeled", "malware", "other"].includes(type)) {
    throw new Error(`report: --type must be one of spam|scam|mislabeled|malware|other (got "${input.type ?? ""}")`);
  }
  const model = await resolveModelEvent(input.modelId, input.relays, input);
  const secret = decodeSecretKey(input.nsec);
  const event = finalizeEvent(
    {
      kind: REPORT_KIND,
      created_at: input.createdAt ?? Math.floor(Date.now() / 1000),
      tags: [
        ["e", model.event.id],
        ["p", model.event.pubkey], // reported user
        ["x", model.infoHashHex],
        ["t", input.modelId],
        ["l", type],
      ],
      content: input.content ?? type,
    },
    secret,
  );
  const publish = await publishEvent(event, input.relays);
  try {
    const sg =
      input.socialGraph !== undefined
        ? input.socialGraph
        : await loadCliSocialGraph({ relays: input.relays, nsec: input.nsec, autoSync: false, ...input.wot });
    if (sg && sg.observeEvent(event) && sg.source !== "injected") {
      await sg.save().catch(() => {});
    }
  } catch {
    /* local graph update is best-effort */
  }
  write(JSON.stringify(baseResult(REPORT_KIND, model, event, publish), null, 2) + "\n");
  return 0;
}