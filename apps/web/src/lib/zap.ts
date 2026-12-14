/**
 * NIP-57 zaps to a model's publisher: the LNURL-pay lookup, a signed kind-9734
 * zap request, the invoice, and a checked tally of kind-9735 receipts.
 *
 * Keys never leave the browser. A NIP-07 extension signs when present;
 * otherwise a one-time key signs an anonymous zap (`["anon"]` tag).
 * When the publisher's LNURL server cannot take a NIP-57 zap (CORS, no
 * `allowsNostr`, the .onion mirror), the caller keeps the plain
 * `lightning:<lud16>` link.
 */
import {
  finalizeEvent,
  generateSecretKey,
  nip19,
  nip57,
  verifyEvent,
  type Event,
  type EventTemplate,
} from "nostr-tools";
import { isNip07Available, RelayPool, signWithNip07 } from "@nostrface/core";
import { loadRelays } from "./store";

export interface ZapEndpoint {
  lud16: string;
  callback: string;
  /** millisats */
  minSendable: number;
  /** millisats */
  maxSendable: number;
  /** The key that signs this server's kind-9735 receipts. */
  nostrPubkey: string;
  /** bech32 `lnurl1…` of the LNURL-pay URL */
  lnurl: string;
  commentAllowed: number;
}

export interface ZapTally {
  sats: number;
  count: number;
}

const HEX64 = /^[0-9a-f]{64}$/;

function isOnionOrigin(): boolean {
  return typeof window !== "undefined" && window.location.hostname.endsWith(".onion");
}

function tagValue(event: { tags: string[][] }, name: string): string | undefined {
  return event.tags.find((t) => t[0] === name)?.[1];
}

/** Invoice amount in millisats, read from the bolt11 prefix (0 when unknown). */
export function bolt11Msat(bolt11: string): number {
  return Math.round(nip57.getSatoshisAmountFromBolt11(bolt11) * 1000);
}

/** The LNURL-pay endpoint of a lightning address, or null when it cannot take a NIP-57 zap. */
export async function fetchZapEndpoint(lud16: string): Promise<ZapEndpoint | null> {
  if (isOnionOrigin()) return null;
  const m = /^([a-z0-9._+-]+)@([a-z0-9.-]+\.[a-z]{2,})$/i.exec(lud16.trim());
  if (!m) return null;
  const url = `https://${m[2].toLowerCase()}/.well-known/lnurlp/${m[1]}`;
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const body = await res.json();
    if (body?.tag !== "payRequest" || body.allowsNostr !== true) return null;
    if (typeof body.nostrPubkey !== "string" || !HEX64.test(body.nostrPubkey)) return null;
    const callback = new URL(body.callback);
    if (callback.protocol !== "https:") return null;
    const minSendable = Number(body.minSendable);
    const maxSendable = Number(body.maxSendable);
    if (!(minSendable > 0) || !(maxSendable >= minSendable)) return null;
    return {
      lud16,
      callback: callback.toString(),
      minSendable,
      maxSendable,
      nostrPubkey: body.nostrPubkey,
      lnurl: nip19.encodeBytes("lnurl", new TextEncoder().encode(url)),
      commentAllowed: Math.max(0, Math.floor(Number(body.commentAllowed) || 0)),
    };
  } catch {
    return null;
  }
}

/** Relays the LNURL server publishes the receipt to: the same relays this page reads. */
export function zapRelays(): string[] {
  return loadRelays().filter((r) => /^wss?:\/\//i.test(r));
}

/** Sign a kind-9734 zap request for `target` (tags `p`, `e`, `k`, `amount`, `relays`, `lnurl`). */
export async function signZapRequest(
  target: Event,
  endpoint: ZapEndpoint,
  amountMsat: number,
  comment = "",
): Promise<{ zapRequest: Event; anonymous: boolean }> {
  const template: EventTemplate = nip57.makeZapRequest({
    event: target,
    amount: amountMsat,
    comment,
    relays: zapRelays(),
  });
  template.tags.push(["lnurl", endpoint.lnurl]);
  if (isNip07Available()) {
    return { zapRequest: await signWithNip07(template), anonymous: false };
  }
  template.tags.push(["anon"]);
  return { zapRequest: finalizeEvent(template, generateSecretKey()), anonymous: true };
}

/** Ask the LNURL server for the zap invoice and check that it is for the amount asked. */
export async function requestZapInvoice(
  endpoint: ZapEndpoint,
  zapRequest: Event,
  amountMsat: number,
): Promise<string> {
  if (amountMsat < endpoint.minSendable || amountMsat > endpoint.maxSendable) {
    throw new Error(
      `amount must be ${Math.ceil(endpoint.minSendable / 1000)}–${Math.floor(endpoint.maxSendable / 1000)} sats`,
    );
  }
  const url = new URL(endpoint.callback);
  url.searchParams.set("amount", String(amountMsat));
  url.searchParams.set("nostr", JSON.stringify(zapRequest));
  url.searchParams.set("lnurl", endpoint.lnurl);
  const res = await fetch(url.toString(), { headers: { Accept: "application/json" } });
  const body = await res.json().catch(() => null);
  if (typeof body?.pr !== "string") {
    throw new Error(typeof body?.reason === "string" ? body.reason : "the Lightning server sent no invoice");
  }
  if (bolt11Msat(body.pr) !== amountMsat) {
    throw new Error("the invoice amount is not the zap amount: not paying it");
  }
  return body.pr;
}

/** Pay with a WebLN wallet. False when there is none or it refused. */
export async function payWithWebln(invoice: string): Promise<boolean> {
  const webln = (globalThis as { webln?: { enable(): Promise<void>; sendPayment(pr: string): Promise<unknown> } }).webln;
  if (!webln) return false;
  try {
    await webln.enable();
    await webln.sendPayment(invoice);
    return true;
  } catch {
    return false;
  }
}

/**
 * Millisats a kind-9735 receipt proves for `eventId`, or 0 to reject it.
 * A receipt counts only when the recipient's LNURL server signed it, its
 * embedded zap request is a valid signed kind 9734 for this event and this
 * recipient, and the bolt11 amount equals the request's `amount` tag.
 */
export function checkZapReceipt(
  receipt: Event,
  eventId: string,
  recipientPubkey: string,
  serverPubkey: string,
): number {
  if (receipt.kind !== 9735 || receipt.pubkey !== serverPubkey) return 0;
  if (!verifyEvent(receipt)) return 0;
  if (tagValue(receipt, "e") !== eventId) return 0;
  const bolt11 = tagValue(receipt, "bolt11");
  const description = tagValue(receipt, "description");
  if (!bolt11 || !description) return 0;
  if (nip57.validateZapRequest(description) !== null) return 0;
  const request = JSON.parse(description) as Event;
  if (request.kind !== 9734) return 0;
  if (tagValue(request, "e") !== eventId || tagValue(request, "p") !== recipientPubkey) return 0;
  const msat = bolt11Msat(bolt11);
  if (msat <= 0) return 0;
  const asked = tagValue(request, "amount");
  if (asked !== undefined && Number(asked) !== msat) return 0;
  return msat;
}

/** Sum the receipts that pass `checkZapReceipt`, one per invoice. */
export function tallyZapReceipts(
  receipts: Event[],
  eventId: string,
  recipientPubkey: string,
  serverPubkey: string,
): ZapTally {
  const seen = new Set<string>();
  let msat = 0;
  let count = 0;
  for (const r of receipts) {
    const bolt11 = tagValue(r, "bolt11");
    if (!bolt11 || seen.has(bolt11)) continue;
    const m = checkZapReceipt(r, eventId, recipientPubkey, serverPubkey);
    if (m > 0) {
      seen.add(bolt11);
      msat += m;
      count++;
    }
  }
  return { sats: Math.floor(msat / 1000), count };
}

/** Checked zap total for a model event, read from the configured relays. */
export async function fetchZapTally(
  eventId: string,
  recipientPubkey: string,
  serverPubkey: string,
): Promise<ZapTally> {
  const pool = new RelayPool(loadRelays(), { timeoutMs: 4000 });
  try {
    await pool.connect();
  } catch {
    /* partial connect ok */
  }
  if (pool.connectedRelays.length === 0) {
    pool.close();
    return { sats: 0, count: 0 };
  }
  const receipts = await pool.query({ kinds: [9735], "#e": [eventId] });
  pool.close();
  return tallyZapReceipts(receipts, eventId, recipientPubkey, serverPubkey);
}
