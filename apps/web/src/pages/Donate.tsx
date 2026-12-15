/**
 * Donate (`/donate` and `/donation`) — Support NostrFace relay infrastructure & development.
 */
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity,
  Check,
  Copy,
  ExternalLink,
  HardDrive,
  Heart,
  Server,
  Shield,
  Zap,
} from "lucide-react";
import { Button, Panel } from "../components/ui";

const DONATION_BASE_URL = "https://pwa.cash/s/xbtoshi";
const LIGHTNING_ADDRESS = "nostrface@cake.cash";
const X_URL = "https://x.com/nostrface";

export default function Donate() {
  const [searchParams] = useSearchParams();
  const [memo, setMemo] = useState(() => (searchParams.get("memo") ?? "").slice(0, 200));
  const [copied, setCopied] = useState(false);
  const [copiedLn, setCopiedLn] = useState(false);

  const donationUrl = useMemo(() => {
    const params = new URLSearchParams({ r: "nostrface" });
    const trimmed = memo.trim().slice(0, 200);
    if (trimmed) params.set("memo", trimmed);
    return `${DONATION_BASE_URL}?${params.toString()}`;
  }, [memo]);

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(donationUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard denied */
    }
  };

  const copyLn = async () => {
    try {
      await navigator.clipboard.writeText(LIGHTNING_ADDRESS);
      setCopiedLn(true);
      setTimeout(() => setCopiedLn(false), 1500);
    } catch {
      /* clipboard denied */
    }
  };

  return (
    <main className="mx-auto max-w-[860px] px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-2">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">
          SUPPORT // INDEPENDENT · AD-FREE · ZERO VC LOCK-IN
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink">
          Fund the Swarm
        </h1>
        <p className="text-sm sm:text-base text-ink-dim leading-relaxed max-w-2xl">
          NostrFace is non-commercial, MIT-licensed, and runs with zero ads, zero paywalls, and zero tracking. Donations fund dedicated seedbox storage for endangered weights, the default Nostr relay, Tor <code className="text-ink">.onion</code> hosting, and open-source CLI development.
        </p>
      </div>

      {/* Primary Donation Card */}
      <Panel className="p-6 sm:p-8 border-primary/45 space-y-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-primary">
              <Zap className="w-4 h-4" aria-hidden="true" />
              Direct Support — No Account / No KYC
            </div>
            <h2 className="font-display text-2xl font-bold text-ink">
              Donate via pwa.cash
            </h2>
            <p className="font-mono text-xs text-ink-dim max-w-xl leading-relaxed">
              Can&apos;t leave a box running 24/7 or don&apos;t have terabytes of spare disk? Sponsor seedbox storage &amp; unmetered bandwidth — 100% goes toward seeding endangered archives, relay &amp; Tor infrastructure, and core development.
            </p>
          </div>
          <a
            href={donationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ow-btn-primary inline-flex items-center gap-2 rounded bg-primary px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover ow-glow shrink-0"
          >
            <Heart className="w-3.5 h-3.5" aria-hidden="true" />
            Donate Now
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        </div>

        {/* Optional seeding-priority memo (prefills pwa.cash memo field) */}
        <div className="space-y-1.5">
          <label
            htmlFor="donate-memo"
            className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-ink-faint"
          >
            Optional memo — prioritize a model or infohash for seeding
          </label>
          <input
            id="donate-memo"
            type="text"
            maxLength={200}
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            placeholder="e.g. deepseek-ai/DeepSeek-R1 or 40-char infohash (prefilled on pwa.cash)"
            className="w-full rounded border border-edge-strong bg-panel-subtle px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-primary"
          />
        </div>

        <div className="flex items-center gap-2 rounded border border-edge-strong bg-panel-subtle px-3.5 py-2.5 font-mono text-xs sm:text-sm">
          <code className="flex-1 min-w-0 truncate text-ink" title={donationUrl}>
            {donationUrl}
          </code>
          <Button variant="secondary" size="sm" onClick={copyUrl}>
            {copied ? (
              <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy URL"}
          </Button>
        </div>

        {/* Lightning / NIP-57 Zap Address */}
        <div className="rounded border border-warn/35 bg-warn-tint/40 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap font-mono text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider text-warn">
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              Lightning &amp; Nostr Zaps (NIP-57)
            </span>
            <span className="text-ink-faint">
              Also live on every indexed model page via <code className="text-ink">_@nostrface.co</code>
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap font-mono text-xs sm:text-sm">
            <code className="flex-1 min-w-0 truncate rounded border border-edge bg-panel px-3 py-1.5 text-ink">
              {LIGHTNING_ADDRESS}
            </code>
            <Button variant="secondary" size="sm" onClick={copyLn}>
              {copiedLn ? (
                <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {copiedLn ? "Copied" : "Copy LN"}
            </Button>
            <a
              href={`lightning:${LIGHTNING_ADDRESS}`}
              className="inline-flex items-center gap-1.5 rounded border border-warn/50 bg-warn-tint px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-warn hover:bg-warn hover:text-on-primary transition-colors"
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              Zap Wallet
            </a>
          </div>
        </div>

        {/* Transparent allocation breakdown */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div className="rounded border border-edge bg-panel-subtle p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-ok">
              <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
              Swarm Seeding
            </div>
            <p className="font-mono text-[11px] text-ink-dim leading-relaxed">
              High-bandwidth seedbox disks pinning endangered (&lt;3 seeders), uncensored, and 70B+–671B open-weight archives 24/7.
            </p>
          </div>
          <div className="rounded border border-edge bg-panel-subtle p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-info">
              <Server className="w-3.5 h-3.5" aria-hidden="true" />
              Relay &amp; Tor Mirror
            </div>
            <p className="font-mono text-[11px] text-ink-dim leading-relaxed">
              VPS hosting for <code className="text-ink">wss://relay.nostrface.co</code>, the vanity Tor v3 <code className="text-ink">.onion</code> mirror, and tracker scraping.
            </p>
          </div>
          <div className="rounded border border-edge bg-panel-subtle p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
              <Shield className="w-3.5 h-3.5" aria-hidden="true" />
              Open-Source CLI
            </div>
            <p className="font-mono text-[11px] text-ink-dim leading-relaxed">
              Maintenance of <code className="text-ink">nf</code> (BEP-52 hybrid torrents, SHA-256 verification, <code className="text-ink">nf run</code>, <code className="text-ink">nf cross-seed</code>).
            </p>
          </div>
        </div>

        <p className="font-mono text-[11px] text-ink-faint leading-relaxed">
          Want a specific endangered model or infohash prioritized on our seedboxes? Include the model ID or infohash in your payment memo — or ping{" "}
          <a
            href={X_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            @nostrface
          </a>{" "}
          on X / Nostr.
        </p>
      </Panel>

      {/* Non-monetary ways to support */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Panel className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-display text-base font-bold text-ink">
              <Activity className="w-4 h-4 text-ok" aria-hidden="true" />
              Seed Endangered Weights
            </div>
            <p className="font-mono text-xs text-ink-dim leading-relaxed">
              Already have weights in Hugging Face, Ollama, or LM Studio? Run <code className="text-ink">nf cross-seed --auto</code> to seed with zero extra disk, or pledge spare TB.
            </p>
          </div>
          <Link to="/swarm" className="font-mono text-xs text-primary hover:underline">
            Open Pledge Simulator →
          </Link>
        </Panel>

        <Panel className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-display text-base font-bold text-ink">
              <Server className="w-4 h-4 text-info" aria-hidden="true" />
              Mirror a Nostr Relay
            </div>
            <p className="font-mono text-xs text-ink-dim leading-relaxed">
              Run <code className="text-ink">nf-relay</code> on any small VPS or Tor .onion (~60 MB RAM, zero weight binaries).
            </p>
          </div>
          <Link to="/cli" className="font-mono text-xs text-primary hover:underline">
            Relay &amp; CLI Setup →
          </Link>
        </Panel>

        <Panel className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-display text-base font-bold text-ink">
              <ExternalLink className="w-4 h-4 text-primary" aria-hidden="true" />
              Follow &amp; Share
            </div>
            <p className="font-mono text-xs text-ink-dim leading-relaxed">
              Follow updates, release notes, and new swarm drops from the maintainer on X.
            </p>
          </div>
          <a
            href={X_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
          >
            @nostrface on X
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </Panel>
      </div>
    </main>
  );
}
