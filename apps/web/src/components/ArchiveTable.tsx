/**
 * ArchiveTable — dense terminal archive table shared by Discover ("Archive Index") and Search.
 * Follows modern-web-guidance responsive-table: keyboard-scrollable wrapper with role="region"
 * and tabindex="0", semantic <thead>/<tbody>/<th scope="col">, crisp tabular monospace data.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, Copy, Magnet } from "lucide-react";
import type { Row } from "../lib/facets";
import { magnetFor } from "./ModelCard";
import { HealthBadge, TrustBadge, TypeBadge } from "./HealthBadge";
import PublisherBadge from "./PublisherBadge";
import { downloadCommandFor, humanSize, truncHex } from "../lib/format";
import type { SocialRelation } from "../lib/socialGraph";

export default function ArchiveTable({
  rows,
  follows = new Set<string>(),
  getRelation,
  label = "Archive index",
}: {
  rows: Row[];
  follows?: Set<string>;
  getRelation?: (pubkey: string) => SocialRelation;
  label?: string;
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copyCli = async (id: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    } catch {
      /* clipboard denied */
    }
  };

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={label}
      className="table-wrapper rounded border border-edge bg-panel"
    >
      <table className="w-full text-left border-collapse min-w-[760px]">
        <thead>
          <tr className="border-b border-edge bg-panel-subtle font-mono text-[10px] font-semibold uppercase tracking-widest text-ink-faint">
            <th scope="col" className="py-2.5 px-3">Name / ID</th>
            <th scope="col" className="py-2.5 px-1.5">Type</th>
            <th scope="col" className="py-2.5 px-1.5">Format</th>
            <th scope="col" className="py-2.5 px-1.5 text-right">Size</th>
            <th scope="col" className="py-2.5 px-1.5">License</th>
            <th scope="col" className="py-2.5 px-1.5">Publisher</th>
            <th scope="col" className="py-2.5 px-1.5">Health</th>
            <th scope="col" className="py-2.5 px-1.5 text-right">S / L</th>
            <th scope="col" className="py-2.5 px-1.5">Infohash</th>
            <th scope="col" className="py-2.5 px-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-edge/70 text-xs">
          {rows.map((row) => {
            const { m, health } = row;
            const hashesPublished = m.files.length > 0 && m.files.every((f) => Boolean(f.sha256));
            const relation = row.social ?? getRelation?.(m.event.pubkey) ?? null;
            const followed = relation ? relation.isFollowed : follows.has(m.event.pubkey);
            const magnet = magnetFor(m);
            const cmd = downloadCommandFor(m, true);
            const fmtLabel = [
              ...m.formats.map((f) => f.toUpperCase()),
              m.quantization ? `(${m.quantization})` : "",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <tr
                key={m.event.id}
                className="hover:bg-panel-elevated/60 transition-colors"
              >
                <th scope="row" className="py-2.5 px-3 font-normal max-w-[205px]">
                  <Link
                    to={`/model/${m.infoHashHex}`}
                    className="font-display text-sm font-semibold text-ink hover:text-primary block truncate"
                    title={m.title}
                  >
                    {m.title}
                  </Link>
                  <div className="font-mono text-[10px] text-ink-faint truncate" title={m.modelId}>
                    {m.modelId}
                  </div>
                </th>
                <td className="py-2.5 px-1.5 whitespace-nowrap">
                  <TypeBadge type={m.type} />
                </td>
                <td className="py-2.5 px-1.5 font-mono text-[11px] text-ink-dim whitespace-nowrap">
                  {fmtLabel || "—"}
                </td>
                <td className="py-2.5 px-1.5 text-right font-mono text-[11px] text-ink tabular-nums whitespace-nowrap">
                  {m.totalSize > 0 ? humanSize(m.totalSize) : "—"}
                </td>
                <td className="py-2.5 px-1.5 font-mono text-[11px] text-ink-dim whitespace-nowrap">
                  {m.license ?? "—"}
                </td>
                <td className="py-2.5 px-1.5 whitespace-nowrap">
                  {m.event.pubkey ? (
                    <PublisherBadge
                      pubkey={m.event.pubkey}
                      relation={relation}
                      followed={followed}
                      hashesPublished={hashesPublished}
                      compact
                    />
                  ) : (
                    <TrustBadge
                      hashesPublished={hashesPublished}
                      followed={followed}
                      relation={relation}
                    />
                  )}
                </td>
                <td className="py-2.5 px-1.5 whitespace-nowrap">
                  <HealthBadge h={health} compact />
                </td>
                <td className="py-2.5 px-1.5 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                  {health.source === "none" ? (
                    <span className="text-ink-faint">—</span>
                  ) : (
                    <>
                      <span
                        className={
                          health.health === "endangered"
                            ? "text-danger font-semibold"
                            : health.health === "vulnerable"
                              ? "text-warn font-semibold"
                              : "text-ok font-semibold"
                        }
                      >
                        {health.seeders}
                      </span>
                      <span className="text-ink-faint"> / </span>
                      <span className="text-ink-dim">{health.leechers}</span>
                    </>
                  )}
                </td>
                <td className="py-2.5 px-1.5 font-mono text-[11px] text-ink-faint whitespace-nowrap">
                  <span title={m.infoHashHex}>{truncHex(m.infoHashHex, 6, 4)}</span>
                </td>
                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    <a
                      href={magnet}
                      className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover transition-colors"
                      title="Open magnet URI"
                    >
                      <Magnet className="w-3 h-3" aria-hidden="true" />
                      Magnet
                    </a>
                    <button
                      type="button"
                      onClick={() => copyCli(m.event.id, cmd)}
                      className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel-subtle px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-dim hover:border-primary hover:text-primary transition-colors cursor-pointer"
                      title={`Copy: ${cmd}`}
                    >
                      {copiedId === m.event.id ? (
                        <Check className="w-3 h-3 text-ok" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3 h-3" aria-hidden="true" />
                      )}
                      {copiedId === m.event.id ? "Copied" : "CLI"}
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
