/**
 * ModelCard — OpenWeights v2 Terminal Archive.
 * Dense technical card: type + social-graph/trust header, bold Space Grotesk title,
 * monospace chips, live swarm health + ASCII bar, publisher social badge + btih snippet,
 * MAGNET + copyable `$ nf pull` actions.
 */
import { Link } from "react-router-dom";
import { Magnet } from "lucide-react";
import type { ParsedModelEvent } from "@nostrface/core";
import { createMagnet } from "@nostrface/core";
import { AsciiHealthBar, Chip, CopyCommand, Panel } from "./ui";
import { TrustBadge, TypeBadge } from "./HealthBadge";
import SocialDistanceBadge from "./SocialDistanceBadge";
import { downloadCommandFor, humanSize, toNpub, truncHex, truncPubkey } from "../lib/format";
import { NO_HEALTH, type ModelHealth } from "../lib/health";
import { bep19WebSeedsFor } from "../lib/webseed";
import type { SocialRelation } from "../lib/socialGraph";

export const ellipsis = "overflow-hidden text-ellipsis whitespace-nowrap";

/** Magnet with v1 + (when published) v2 infohash, trackers and BEP-19 web seeds.
 *  Flat (HF resolve-layout) seeds are left out: BEP-19 clients would misread them. */
export function magnetFor(m: ParsedModelEvent): string {
  const bep19 = bep19WebSeedsFor(m);
  try {
    return createMagnet({
      infoHashHex: /^[0-9a-f]{40}$/i.test(m.infoHashHex) ? m.infoHashHex : undefined,
      infoHashV2Hex: m.infoHashV2,
      name: m.modelId,
      trackers: m.trackers?.length ? m.trackers : undefined,
      webSeeds: bep19.length > 0 ? bep19 : undefined,
      length: m.totalSize > 0 ? m.totalSize : undefined,
    });
  } catch {
    return `magnet:?xt=urn:btih:${m.infoHashHex}`;
  }
}

export default function ModelCard({
  m,
  health = NO_HEALTH,
  followed = false,
  relation,
}: {
  m: ParsedModelEvent;
  health?: ModelHealth;
  followed?: boolean;
  relation?: SocialRelation | null;
}) {
  const hashesPublished = m.files.length > 0 && m.files.every((f) => Boolean(f.sha256));
  const magnet = magnetFor(m);
  const cmd = downloadCommandFor(m, true);
  const publisherPubkey = m.event.pubkey;
  const publisherNpub = publisherPubkey ? toNpub(publisherPubkey) : "";

  const healthLabelTone =
    health.health === "immortal"
      ? "text-ok"
      : health.health === "vulnerable"
        ? "text-warn"
        : health.health === "endangered"
          ? "text-danger"
          : "text-ink-faint";

  return (
    <Panel className="ow-bar-host p-4 flex flex-col gap-3 hover:border-edge-strong transition-colors min-w-0">
      {/* Row 1: Type + Trust & Social Graph badge */}
      <div className="flex items-center justify-between gap-2">
        <TypeBadge type={m.type} />
        <div className="inline-flex items-center gap-1.5 min-w-0">
          {relation && <SocialDistanceBadge relation={relation} size={15} />}
          <TrustBadge hashesPublished={hashesPublished} followed={followed} relation={relation} />
        </div>
      </div>

      {/* Row 2: Title + modelId */}
      <div className="min-w-0">
        <Link
          to={`/model/${m.infoHashHex}`}
          className={`font-display text-base font-bold text-ink hover:text-primary transition-colors block ${ellipsis}`}
          title={m.title}
        >
          {m.title}
        </Link>
        <div className={`font-mono text-[11px] text-ink-faint mt-0.5 ${ellipsis}`} title={m.modelId}>
          {m.modelId}
        </div>
      </div>

      {/* Row 3: Technical metadata chips */}
      <div className="flex flex-wrap gap-1.5">
        {m.quantization && <Chip tone="primary">{m.quantization}</Chip>}
        {m.formats.map((f) => (
          <Chip key={f}>{f}</Chip>
        ))}
        {m.totalSize > 0 && <Chip>{humanSize(m.totalSize)}</Chip>}
        {m.license && <Chip>{m.license}</Chip>}
        {m.params && <Chip>{m.params}</Chip>}
        {m.architecture && <Chip>{m.architecture}</Chip>}
      </div>

      {/* Row 4: Swarm health + ASCII progress bar */}
      <div className="space-y-1.5 pt-1 border-t border-edge/60">
        <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
          <span className={`font-semibold uppercase tracking-wider ${healthLabelTone}`}>
            {health.health ?? "unscraped"}
            {health.source === "claimed" && (
              <span className="ml-1.5 text-[9px] font-normal text-ink-faint">(claimed)</span>
            )}
          </span>
          {health.source !== "none" ? (
            <span className="text-ink-dim tabular-nums">
              <span className="text-ok">{health.seeders}</span> seeders /{" "}
              <span className="text-warn">{health.leechers}</span> leechers
            </span>
          ) : (
            <span className="text-ink-faint">no scrape data</span>
          )}
        </div>
        <AsciiHealthBar
          seeders={health.seeders}
          health={health.health}
          unknown={health.source === "none"}
        />
      </div>

      {/* Row 5: Infohashes + publisher link */}
      <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-ink-faint">
        <span className="truncate" title={m.infoHashHex}>
          btih:{truncHex(m.infoHashHex, 10, 6)}
          {m.infoHashV2 && <span className="ml-2 text-info">v2</span>}
        </span>
        <div className="inline-flex items-center gap-2 shrink-0">
          {publisherPubkey && (
            <Link
              to={`/p/${publisherNpub}`}
              className="inline-flex items-center gap-1 text-ink-dim hover:text-primary transition-colors"
              title={relation ? `${publisherNpub} · ${relation.description}` : publisherNpub}
            >
              <span>{truncPubkey(publisherPubkey)}</span>
            </Link>
          )}
          {hashesPublished && <span className="text-ok font-semibold">SHA-256</span>}
        </div>
      </div>

      {/* Row 6: Actions */}
      <div className="flex items-center gap-2 mt-auto pt-1">
        <a
          href={magnet}
          className="ow-btn-primary inline-flex items-center gap-1.5 rounded bg-primary px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover ow-glow shrink-0"
          title="Open magnet URI"
        >
          <Magnet className="w-3.5 h-3.5" aria-hidden="true" />
          Magnet
        </a>
        <CopyCommand command={cmd} compact className="flex-1 min-w-0" />
      </div>
    </Panel>
  );
}
