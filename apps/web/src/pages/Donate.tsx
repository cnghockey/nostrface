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
import { usePageTitle, useT } from "../lib/i18n";

const DONATION_BASE_URL = "https://pwa.cash/s/xbtoshi";
const LIGHTNING_ADDRESS = "nostrface@cake.cash";
const X_URL = "https://x.com/nostrface";

export default function Donate() {
  const t = useT();
  usePageTitle(t("home.donate.metaTitle"));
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
          {t("home.donate.kicker")}
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink">
          {t("home.donate.title")}
        </h1>
        <p className="text-sm sm:text-base text-ink-dim leading-relaxed max-w-2xl">
          {t("home.donate.leadBefore")}{" "}
          <code className="text-ink">.onion</code>{" "}
          {t("home.donate.leadAfter")}
        </p>
      </div>

      {/* Primary Donation Card */}
      <Panel className="p-6 sm:p-8 border-primary/45 space-y-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-primary">
              <Zap className="w-4 h-4" aria-hidden="true" />
              {t("home.donate.direct")}
            </div>
            <h2 className="font-display text-2xl font-bold text-ink">
              {t("home.donate.via")}
            </h2>
            <p className="font-mono text-xs text-ink-dim max-w-xl leading-relaxed">
              {t("home.donate.pitch")}
            </p>
          </div>
          <a
            href={donationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ow-btn-primary inline-flex items-center gap-2 rounded bg-primary px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover ow-glow shrink-0"
          >
            <Heart className="w-3.5 h-3.5" aria-hidden="true" />
            {t("home.donate.now")}
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        </div>

        {/* Optional seeding-priority memo (prefills pwa.cash memo field) */}
        <div className="space-y-1.5">
          <label
            htmlFor="donate-memo"
            className="block font-mono text-[10px] font-semibold uppercase tracking-widest text-ink-faint"
          >
            {t("home.donate.memoLabel")}
          </label>
          <input
            id="donate-memo"
            type="text"
            maxLength={200}
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            placeholder={t("home.donate.memoPlaceholder")}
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
            {copied ? t("home.copied") : t("home.donate.copyUrl")}
          </Button>
        </div>

        {/* Lightning / NIP-57 Zap Address */}
        <div className="rounded border border-warn/35 bg-warn-tint/40 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap font-mono text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider text-warn">
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              {t("home.donate.lnTitle")}
            </span>
            <span className="text-ink-faint">
              {t("home.donate.lnAlso")} <code className="text-ink">_@nostrface.co</code>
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
              {copiedLn ? t("home.copied") : t("home.donate.copyLn")}
            </Button>
            <a
              href={`lightning:${LIGHTNING_ADDRESS}`}
              className="inline-flex items-center gap-1.5 rounded border border-warn/50 bg-warn-tint px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-warn hover:bg-warn hover:text-on-primary transition-colors"
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              {t("home.donate.zap")}
            </a>
          </div>
        </div>

        {/* Transparent allocation breakdown */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div className="rounded border border-edge bg-panel-subtle p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-ok">
              <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
              {t("home.donate.seedTitle")}
            </div>
            <p className="font-mono text-[11px] text-ink-dim leading-relaxed">
              {t("home.donate.seedBody")}
            </p>
          </div>
          <div className="rounded border border-edge bg-panel-subtle p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-info">
              <Server className="w-3.5 h-3.5" aria-hidden="true" />
              {t("home.donate.relayTitle")}
            </div>
            <p className="font-mono text-[11px] text-ink-dim leading-relaxed">
              {t("home.donate.relayBefore")}{" "}
              <code className="text-ink">wss://relay.nostrface.co</code>{t("home.donate.relayMid")}{" "}
              <code className="text-ink">.onion</code>{" "}
              {t("home.donate.relayAfter")}
            </p>
          </div>
          <div className="rounded border border-edge bg-panel-subtle p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
              <Shield className="w-3.5 h-3.5" aria-hidden="true" />
              {t("home.donate.cliTitle")}
            </div>
            <p className="font-mono text-[11px] text-ink-dim leading-relaxed">
              {t("home.donate.cliBefore")}{" "}
              <code className="text-ink">nf</code>{" "}
              {t("home.donate.cliMid")}{" "}
              <code className="text-ink">nf run</code>{", "}
              <code className="text-ink">nf cross-seed</code>{t("home.donate.cliEnd")}
            </p>
          </div>
        </div>

        <p className="font-mono text-[11px] text-ink-faint leading-relaxed">
          {t("home.donate.priorityBefore")}{" "}
          <a
            href={X_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            @nostrface
          </a>{t("home.donate.priorityAfter")}
        </p>
      </Panel>

      {/* Non-monetary ways to support */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Panel className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-display text-base font-bold text-ink">
              <Activity className="w-4 h-4 text-ok" aria-hidden="true" />
              {t("home.donate.weightsTitle")}
            </div>
            <p className="font-mono text-xs text-ink-dim leading-relaxed">
              {t("home.donate.weightsBefore")}{" "}
              <code className="text-ink">nf cross-seed --auto</code>{" "}
              {t("home.donate.weightsAfter")}
            </p>
          </div>
          <Link to="/swarm" className="font-mono text-xs text-primary hover:underline">
            {t("home.donate.pledge")}
          </Link>
        </Panel>

        <Panel className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-display text-base font-bold text-ink">
              <Server className="w-4 h-4 text-info" aria-hidden="true" />
              {t("home.donate.mirrorTitle")}
            </div>
            <p className="font-mono text-xs text-ink-dim leading-relaxed">
              {t("home.donate.mirrorBefore")}{" "}
              <code className="text-ink">nf-relay</code>{" "}
              {t("home.donate.mirrorAfter")}
            </p>
          </div>
          <Link to="/cli" className="font-mono text-xs text-primary hover:underline">
            {t("home.donate.relaySetup")}
          </Link>
        </Panel>

        <Panel className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-display text-base font-bold text-ink">
              <ExternalLink className="w-4 h-4 text-primary" aria-hidden="true" />
              {t("home.donate.followTitle")}
            </div>
            <p className="font-mono text-xs text-ink-dim leading-relaxed">
              {t("home.donate.followBody")}
            </p>
          </div>
          <a
            href={X_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
          >
            {t("home.donate.followLink")}
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </Panel>
      </div>
    </main>
  );
}
