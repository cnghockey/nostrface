import { lazy, Suspense, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUpRight, GitBranch, Layers, Plus, ShieldCheck } from "lucide-react";
import type { HealthIndex } from "../lib/health";
import { resolveHealth } from "../lib/health";
import type { LineageNode, LineageReason, ModelLineage } from "../lib/lineage";
import { humanSize } from "../lib/format";
import { Badge, Chip } from "./ui";
import { HealthBadge } from "./HealthBadge";

const LineageTree = lazy(() => import("./LineageTree"));

interface ModelLineageGraphProps {
  lineage: ModelLineage;
  healthIndex: HealthIndex;
}

const REASON_LABELS: Record<
  LineageReason,
  { label: string; tone: "verified" | "wot" | "info" | "model" }
> = {
  base_model: { label: "NIP-35 base_model", tone: "verified" },
  shared_weights: { label: "shared SHA-256", tone: "wot" },
  subset: { label: "repo subset", tone: "info" },
  family: { label: "same family", tone: "model" },
};

function LineageCard({
  node,
  healthIndex,
}: {
  node: LineageNode;
  healthIndex: HealthIndex;
}) {
  const m = node.model;
  const h = resolveHealth(m, healthIndex);
  const slash = m.modelId.indexOf("/");
  const org = slash > 0 ? m.modelId.slice(0, slash) : "";
  const repo = slash > 0 ? m.modelId.slice(slash + 1) : m.modelId;

  const cardClasses = node.isCurrent
    ? "border-primary bg-primary-tint/40 shadow-[0_0_0_1px_var(--color-primary)]"
    : "border-edge-strong bg-panel-subtle hover:border-primary/70 hover:bg-panel-elevated/60";

  const inner = (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {org && (
            <div className="font-mono text-[10px] text-ink-faint truncate">{org}/</div>
          )}
          <div className="font-mono text-xs font-semibold text-ink break-all leading-snug">
            {repo}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {node.isCurrent ? (
            <Badge tone="verified">viewing</Badge>
          ) : (
            <ArrowUpRight className="w-3.5 h-3.5 text-ink-faint group-hover:text-primary transition-colors" />
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        <HealthBadge h={h} compact />
        {m.totalSize > 0 && (
          <span className="font-mono text-[10px] text-ink-dim tabular-nums">
            {humanSize(m.totalSize)}
          </span>
        )}
        {m.quantization && (
          <Chip tone="primary" className="text-[10px] px-1.5 py-0">
            {m.quantization}
          </Chip>
        )}
        {m.formats.slice(0, 2).map((fmt) => (
          <Chip key={fmt} className="text-[10px] px-1.5 py-0">
            {fmt}
          </Chip>
        ))}
      </div>

      {!node.isCurrent && node.reasons.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
          {node.reasons.slice(0, 2).map((r) => {
            const meta = REASON_LABELS[r];
            const text =
              r === "shared_weights" && node.sharedWeightFiles > 0
                ? `${node.sharedWeightFiles} shared SHA-256`
                : meta.label;
            return (
              <Badge key={r} tone={meta.tone} className="text-[9px] px-1.5 py-0">
                {r === "base_model" && <ShieldCheck className="w-2.5 h-2.5" aria-hidden="true" />}
                {text}
              </Badge>
            );
          })}
        </div>
      )}
    </div>
  );

  if (node.isCurrent) {
    return (
      <div
        className={`rounded border p-3 transition-colors ${cardClasses}`}
        aria-current="page"
      >
        {inner}
      </div>
    );
  }

  return (
    <Link
      to={`/model/${m.infoHashHex}#lineage`}
      className={`group block rounded border p-3 transition-colors ${cardClasses}`}
    >
      {inner}
    </Link>
  );
}

function TierConnector({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-1" aria-hidden="true">
      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-edge-strong to-edge-strong" />
      <span className="inline-flex items-center gap-1 rounded-full border border-edge bg-panel-subtle px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-widest text-ink-faint">
        <ArrowDown className="w-2.5 h-2.5 text-primary" />
        {label}
      </span>
      <div className="h-px flex-1 bg-gradient-to-l from-transparent via-edge-strong to-edge-strong" />
    </div>
  );
}

export default function ModelLineageGraph({
  lineage,
  healthIndex,
}: ModelLineageGraphProps) {
  const [tree, setTree] = useState(false);
  const tiers: Array<{
    key: "base" | "derivatives" | "quants";
    title: string;
    subtitle: string;
    connectorLabel: string;
    nodes: LineageNode[];
    showExternalBase?: boolean;
  }> = [];

  if (lineage.base.length > 0 || lineage.externalBaseModel) {
    tiers.push({
      key: "base",
      title: "Base Model",
      subtitle: "Upstream foundation weights",
      connectorLabel: "derived / quantized",
      nodes: lineage.base,
      showExternalBase: Boolean(lineage.externalBaseModel),
    });
  }

  if (lineage.derivatives.length > 0) {
    tiers.push({
      key: "derivatives",
      title: "Derivatives & Fine-Tunes",
      subtitle: "Uncensored, abliterated, instruct & merged checkpoints",
      connectorLabel: "quantized / subsets",
      nodes: lineage.derivatives,
    });
  }

  if (lineage.quants.length > 0) {
    tiers.push({
      key: "quants",
      title: "Quants & Subsets",
      subtitle: "GGUF, NVFP4, MLX, EXL2 & single-quant archives",
      connectorLabel: "",
      nodes: lineage.quants,
    });
  }

  const hasRelatives = lineage.totalNodes >= 2 || Boolean(lineage.externalBaseModel);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-primary" aria-hidden="true" />
            <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-ink">
              Model Lineage Graph
            </h2>
            {lineage.familyStem && (
              <Chip className="text-[10px]">{lineage.familyStem}</Chip>
            )}
          </div>
          <p className="font-mono text-[11px] text-ink-dim">
            Resolved from signed NIP-35 <code className="text-ink">base_model</code> tags, shared
            weight SHA-256 hashes, and family stems across the Nostr catalog.
          </p>
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px] text-ink-faint">
          {hasRelatives && (
            <button type="button" aria-pressed={tree} onClick={() => setTree(!tree)}
              className="rounded border border-primary px-3 py-1 text-primary hover:bg-primary-tint">
              {tree ? "Show cards" : "3D tree"}
            </button>
          )}
          <Layers className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
          <span>
            {lineage.totalMatched > lineage.totalNodes
              ? `Showing ${lineage.totalNodes} of ${lineage.totalMatched} related archives`
              : `${lineage.totalNodes} archive${lineage.totalNodes === 1 ? "" : "s"} in family`}
          </span>
        </div>
      </div>

      {!hasRelatives ? (
        <div className="rounded border border-edge bg-panel-subtle p-4 space-y-2 font-mono text-xs">
          <p className="text-ink-dim">
            No sibling quantizations, uncensored derivatives, or parent base models are archived on
            NostrFace for this family yet.
          </p>
          <p className="text-[11px] text-ink-faint">
            Archive a GGUF quant, NVFP4 conversion, or uncensored fine-tune via{" "}
            <Link to="/archive" className="text-primary hover:underline">
              /archive
            </Link>{" "}
            and it will appear here automatically.
          </p>
        </div>
      ) : tree ? (
        <Suspense fallback={<p>Loading 3D tree…</p>}>
          <LineageTree lineage={lineage} />
        </Suspense>
      ) : (
        <div className="space-y-2.5">
          {tiers.map((tier, idx) => (
            <div key={tier.key} className="space-y-2.5">
              {idx > 0 && (
                <TierConnector label={tiers[idx - 1].connectorLabel || "related"} />
              )}

              <div className="rounded border border-edge bg-panel/60 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-widest text-ink">
                      {tier.title}
                    </span>
                    <span className="font-mono text-[10px] text-ink-faint">
                      ({tier.nodes.length + (tier.showExternalBase ? 1 : 0)})
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-ink-faint">{tier.subtitle}</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {tier.showExternalBase && lineage.externalBaseModel && (
                    <div className="rounded border border-dashed border-edge-strong bg-panel-subtle/60 p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-[10px] uppercase tracking-wider text-ink-faint">
                            Declared base_model (not yet archived)
                          </div>
                          <div className="font-mono text-xs font-semibold text-ink break-all">
                            {lineage.externalBaseModel}
                          </div>
                        </div>
                        <Badge tone="info">unarchived</Badge>
                      </div>
                      <Link
                        to={`/archive?repo=${encodeURIComponent(lineage.externalBaseModel)}`}
                        className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-primary hover:border-primary transition-colors"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        Archive Base Model
                      </Link>
                    </div>
                  )}

                  {tier.nodes.map((node) => (
                    <LineageCard
                      key={node.model.infoHashHex}
                      node={node}
                      healthIndex={healthIndex}
                    />
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
