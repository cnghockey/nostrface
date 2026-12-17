/**
 * NIP-57 Zap button for a model's publisher or one of its seeders. With a zap-capable LNURL server
 * it opens a dialog: amount, signed zap request, WebLN payment or a locally
 * rendered QR code. Otherwise it stays the plain `lightning:<lud16>` link.
 */
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, X, Zap } from "lucide-react";
import { encode } from "uqr";
import type { Event } from "nostr-tools";
import { isNip07Available } from "@nostrface/core";
import { Button } from "./ui";
import { tCount, useT } from "../lib/i18n";
import { fetchPublisherLightning } from "../lib/feed";
import {
  fetchZapEndpoint,
  fetchZapTally,
  payWithWebln,
  requestZapInvoice,
  signZapRequest,
  type ZapEndpoint,
  type ZapTally,
} from "../lib/zap";

const PRESETS_SATS = [21, 100, 1000, 10000];

/** The recipient's NIP-57 endpoint and the checked receipt total for one event (a model or a seeding status). */
export function useZap(target: Event | undefined, lud16: string | null | undefined) {
  const [endpoint, setEndpoint] = useState<ZapEndpoint | null>(null);
  const [tally, setTally] = useState<ZapTally | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    setEndpoint(null);
    if (!lud16) return;
    let cancelled = false;
    fetchZapEndpoint(lud16).then((e) => {
      if (!cancelled) setEndpoint(e);
    });
    return () => {
      cancelled = true;
    };
  }, [lud16]);

  const targetId = target?.id;
  const targetPubkey = target?.pubkey;
  const serverPubkey = endpoint?.nostrPubkey;
  useEffect(() => {
    if (!targetId || !targetPubkey || !serverPubkey) return;
    let cancelled = false;
    fetchZapTally(targetId, targetPubkey, serverPubkey).then((t) => {
      if (!cancelled) setTally(t);
    });
    return () => {
      cancelled = true;
    };
  }, [targetId, targetPubkey, serverPubkey, round]);

  return { endpoint, tally, refreshTally: () => setRound((n) => n + 1) };
}

function formatSats(n: number): string {
  return n.toLocaleString("en-US");
}

/** QR code drawn in the page: no request to any QR image service. */
function InvoiceQr({ invoice }: { invoice: string }) {
  const t = useT();
  const { path, size } = useMemo(() => {
    const { data } = encode(`lightning:${invoice}`.toUpperCase(), { ecc: "L", border: 2 });
    let d = "";
    data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) d += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return { path: d, size: data.length };
  }, [invoice]);
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={t("detail.zap.qrAria")}
      className="w-56 h-56 rounded bg-white"
    >
      <path d={path} fill="#000" />
    </svg>
  );
}

type Step =
  | { kind: "form" }
  | { kind: "working"; noteKey: "detail.zap.workingSign" | "detail.zap.workingInvoice" }
  | { kind: "invoice"; invoice: string }
  | { kind: "paid" }
  | { kind: "error"; message: string };

export function ZapButton({
  target,
  lud16,
  endpoint,
  tally,
  onZapped,
  size = "md",
  recipient,
  warning,
}: {
  target: Event;
  lud16: string;
  endpoint: ZapEndpoint | null;
  tally: ZapTally | null;
  onZapped: () => void;
  size?: "sm" | "md";
  /** Who gets the sats, already translated, as in "Zap the publisher". */
  recipient?: string;
  /** Shown in the dialog, e.g. for a self-claimed seeder. */
  warning?: string;
}) {
  const t = useT();
  const who = recipient ?? t("detail.zap.recipientPublisher");
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const btn =
    size === "sm"
      ? "inline-flex items-center gap-1.5 rounded border border-warn/50 bg-warn-tint px-2.5 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-warn hover:bg-warn hover:text-on-primary transition-colors"
      : "inline-flex items-center gap-1.5 rounded border border-warn/50 bg-warn-tint px-3.5 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-warn hover:bg-warn hover:text-on-primary transition-colors";
  const icon = size === "sm" ? "w-3 h-3" : "w-3.5 h-3.5";

  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied((cur) => (cur === label ? null : cur)), 1500);
    } catch {
      /* clipboard denied */
    }
  };

  // No NIP-57 support (or still looking): today's plain Lightning-address link.
  if (!endpoint) {
    return (
      <a href={`lightning:${lud16}`} onClick={() => copy("lud16", lud16)} className={btn} title={t("detail.zap.titleAddress", { address: lud16 })}>
        <Zap className={icon} aria-hidden="true" />
        {copied === "lud16" ? t("detail.zap.copiedLn") : t("detail.zap.zap")}
      </a>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={btn}
        title={t("detail.zap.titleRecipient", { recipient: who, address: lud16 })}
      >
        <Zap className={icon} aria-hidden="true" />
        {t("detail.zap.zap")}
        {tally && tally.count > 0 && (
          <span className="normal-case tracking-normal font-normal">
            {t("detail.zap.tallyInline", { sats: formatSats(tally.sats) })}
          </span>
        )}
      </button>
      {open && (
        <ZapDialog
          target={target}
          endpoint={endpoint}
          tally={tally}
          recipient={who}
          warning={warning}
          onClose={() => {
            setOpen(false);
            onZapped();
          }}
          onPaid={onZapped}
        />
      )}
    </>
  );
}

function ZapDialog({
  target,
  endpoint,
  tally,
  recipient,
  warning,
  onClose,
  onPaid,
}: {
  target: Event;
  endpoint: ZapEndpoint;
  tally: ZapTally | null;
  recipient: string;
  warning?: string;
  onClose: () => void;
  onPaid: () => void;
}) {
  const minSats = Math.ceil(endpoint.minSendable / 1000);
  const maxSats = Math.floor(endpoint.maxSendable / 1000);
  const presets = PRESETS_SATS.filter((s) => s >= minSats && s <= maxSats);
  const [sats, setSats] = useState<number>(presets[0] ?? minSats);
  const [comment, setComment] = useState("");
  const t = useT();
  const [step, setStep] = useState<Step>({ kind: "form" });
  const [copied, setCopied] = useState(false);
  const signer = isNip07Available()
    ? t("detail.zap.signedNip07")
    : t("detail.zap.anonymous");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const valid = Number.isInteger(sats) && sats >= minSats && sats <= maxSats;

  const zap = async () => {
    try {
      setStep({ kind: "working", noteKey: "detail.zap.workingSign" });
      const amountMsat = sats * 1000;
      const { zapRequest } = await signZapRequest(target, endpoint, amountMsat, comment.trim());
      setStep({ kind: "working", noteKey: "detail.zap.workingInvoice" });
      const invoice = await requestZapInvoice(endpoint, zapRequest, amountMsat);
      if (await payWithWebln(invoice)) {
        setStep({ kind: "paid" });
        setTimeout(onPaid, 3000);
      } else {
        setStep({ kind: "invoice", invoice });
      }
    } catch (err) {
      setStep({ kind: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-[10vh] bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-label={t("detail.zap.aria", { recipient })}
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded border border-edge-strong bg-panel p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-warn">
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              {t("detail.zap.heading", { recipient })}
            </div>
            <div className="mt-1 font-mono text-[11px] text-ink-faint break-all">{endpoint.lud16}</div>
            {warning && <div className="mt-1 font-mono text-[11px] text-warn">{warning}</div>}
            {tally && tally.count > 0 && (
              <div className="mt-1 font-mono text-[11px] text-ink-dim">
                {tCount("detail.zap.tally", tally.count, { sats: formatSats(tally.sats) })}
              </div>
            )}
          </div>
          <button type="button" onClick={onClose} className="text-ink-dim hover:text-ink" aria-label={t("detail.zap.close")}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {(step.kind === "form" || step.kind === "working" || step.kind === "error") && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => (
                <Button
                  key={p}
                  size="sm"
                  variant={sats === p ? "amber" : "secondary"}
                  onClick={() => setSats(p)}
                  disabled={step.kind === "working"}
                >
                  {formatSats(p)}
                </Button>
              ))}
            </div>
            <label className="block font-mono text-[11px] text-ink-dim">
              {t("detail.zap.satsRange", { min: formatSats(minSats), max: formatSats(maxSats) })}
              <input
                type="number"
                inputMode="numeric"
                min={minSats}
                max={maxSats}
                value={Number.isFinite(sats) ? sats : ""}
                onChange={(e) => setSats(Math.floor(Number(e.target.value)))}
                disabled={step.kind === "working"}
                className="mt-1 w-full rounded border border-edge bg-panel-subtle px-2 py-1.5 font-mono text-xs text-ink"
              />
            </label>
            {endpoint.commentAllowed > 0 && (
              <label className="block font-mono text-[11px] text-ink-dim">
                {t("detail.zap.comment")}
                <input
                  type="text"
                  maxLength={endpoint.commentAllowed}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  disabled={step.kind === "working"}
                  className="mt-1 w-full rounded border border-edge bg-panel-subtle px-2 py-1.5 font-mono text-xs text-ink"
                />
              </label>
            )}
            <p className="font-mono text-[11px] text-ink-faint">{signer}</p>
            {step.kind === "error" && (
              <p className="font-mono text-[11px] text-danger">
                {step.message}.{" "}
                <a href={`lightning:${endpoint.lud16}`} className="underline">
                  {t("detail.zap.payDirect")}
                </a>
              </p>
            )}
            <Button onClick={zap} disabled={!valid || step.kind === "working"} className="w-full">
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              {step.kind === "working" ? t(step.noteKey) : valid ? t("detail.zap.amount", { sats: formatSats(sats) }) : t("detail.zap.zap")}
            </Button>
          </div>
        )}

        {step.kind === "invoice" && (
          <div className="space-y-3 flex flex-col items-center">
            <InvoiceQr invoice={step.invoice} />
            <div className="flex flex-wrap justify-center gap-2">
              <a
                href={`lightning:${step.invoice}`}
                className="inline-flex items-center gap-1.5 rounded bg-primary px-3.5 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover"
              >
                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                {t("detail.zap.openWallet")}
              </a>
              <Button
                variant="secondary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(step.invoice);
                    setCopied(true);
                  } catch {
                    /* clipboard denied */
                  }
                }}
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {copied ? t("detail.copied") : t("detail.zap.copyInvoice")}
              </Button>
            </div>
            <p className="font-mono text-[11px] text-ink-faint text-center">
              {t("detail.zap.invoiceNote", { sats: formatSats(sats) })}
            </p>
          </div>
        )}

        {step.kind === "paid" && (
          <p className="font-mono text-xs text-ok">
            {t("detail.zap.paid", { sats: formatSats(sats) })}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Zap one seeder for their kind-2005 status. Shows nothing until their kind-0
 * profile gives a Lightning address. One payment per seeder: NIP-57 has no
 * invoice that pays several people at once.
 */
export function SeederZap({ status, trusted }: { status: Event; trusted: boolean }) {
  const t = useT();
  const [lud16, setLud16] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchPublisherLightning(status.pubkey).then((p) => {
      if (!cancelled) setLud16(p?.lud16 ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [status.pubkey]);
  const zap = useZap(status, lud16);
  if (!lud16) return null;
  return (
    <ZapButton
      target={status}
      lud16={lud16}
      endpoint={zap.endpoint}
      tally={zap.tally}
      onZapped={zap.refreshTally}
      size="sm"
      recipient={t("detail.zap.recipientSeeder")}
      warning={trusted ? undefined : t("detail.zap.seederWarning")}
    />
  );
}
