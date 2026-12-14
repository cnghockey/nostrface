/**
 * Browser key management for signing kind-2003 events (PRD §5.2 Publish):
 *
 *  1. Preferred: NIP-07 browser extension (`window.nostr`). The secret key
 *     never leaves the extension.
 *  2. Fallback: a locally generated nsec kept in localStorage
 *     (`openweights:_nsec`). Warned about in the UI — local keys are
 *     browser-held and must be exported/protected by the user.
 */

import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type Event,
  type EventTemplate,
} from "nostr-tools";

const NSEC_STORAGE_KEY = "openweights:nsec";
const KEY_ORIGIN_STORAGE_KEY = "openweights:keyOrigin";

/** localStorage is browser-only; access through a guarded reference. */
function localStorageRef(): any {
  return (globalThis as any).localStorage;
}

export interface NostrIdentity {
  pubkey: string;
  source: "nip07" | "local";
}

export interface Nip07Window {
  getPublicKey(): Promise<string>;
  signEvent?(template: EventTemplate): Promise<Event>;
}

export function nip07(): Nip07Window | undefined {
  return (globalThis as any).nostr as Nip07Window | undefined;
}

export function isNip07Available(): boolean {
  return typeof nip07()?.getPublicKey === "function";
}

export async function pubkeyViaNip07(): Promise<string> {
  return nip07()!.getPublicKey();
}

/** Sign via NIP-07 when available, else throw. */
export async function signWithNip07(template: EventTemplate): Promise<Event> {
  const w = nip07();
  if (!w?.signEvent) throw new Error("NIP-07 provider does not support signEvent");
  return w.signEvent(template);
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase().replace(/^nsec1/i, "");
  if (!/^[0-9a-f]{64}$/.test(clean)) {
    throw new Error("invalid nsec: expected 64 hex chars (or nsec1 bech32 not supported here)");
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return hex;
}

/** Load the locally stored nsec, generating + persisting one on first use. */
export function loadOrCreateLocalKey(): { secretKey: Uint8Array; pubkey: string } {
  const stored = localStorageRef()?.getItem(NSEC_STORAGE_KEY) ?? null;
  if (stored) {
    const secretKey = hexToBytes(stored);
    return { secretKey, pubkey: getPublicKey(secretKey) };
  }
  const secretKey = generateSecretKey();
  localStorageRef()?.setItem(NSEC_STORAGE_KEY, bytesToHex(secretKey));
  localStorageRef()?.setItem(KEY_ORIGIN_STORAGE_KEY, "generated");
  return { secretKey, pubkey: getPublicKey(secretKey) };
}

/** Import a hex nsec into local storage (Settings key import). */
export function importLocalKey(hexOrNsec: string): string {
  const secretKey = hexToBytes(hexOrNsec);
  localStorageRef()?.setItem(NSEC_STORAGE_KEY, bytesToHex(secretKey));
  localStorageRef()?.setItem(KEY_ORIGIN_STORAGE_KEY, "imported");
  return bytesToHex(secretKey);
}

/** True when the stored local key was explicitly imported by the user (not auto-generated). */
export function isImportedLocalKey(): boolean {
  return (
    Boolean(localStorageRef()?.getItem(NSEC_STORAGE_KEY)) &&
    localStorageRef()?.getItem(KEY_ORIGIN_STORAGE_KEY) === "imported"
  );
}

/** Export the local key as hex, or null when none is stored / NIP-07 in use. */
export function exportLocalKeyHex(): string | null {
  const stored = localStorageRef()?.getItem(NSEC_STORAGE_KEY) ?? null;
  if (!stored) return null;
  // normalize to plain hex
  try {
    return bytesToHex(hexToBytes(stored));
  } catch {
    return stored;
  }
}

export function hasLocalKey(): boolean {
  return Boolean(localStorageRef()?.getItem(NSEC_STORAGE_KEY));
}

export function deleteLocalKey(): void {
  localStorageRef()?.removeItem(NSEC_STORAGE_KEY);
  localStorageRef()?.removeItem(KEY_ORIGIN_STORAGE_KEY);
}

/**
 * Resolve the active identity: NIP-07 when present, otherwise the local key.
 * Also returns the secret key when signing must happen locally.
 */
export async function resolveIdentity(): Promise<
  NostrIdentity & { secretKey?: Uint8Array }
> {
  if (isNip07Available()) {
    return { pubkey: await pubkeyViaNip07(), source: "nip07" };
  }
  const { secretKey, pubkey } = loadOrCreateLocalKey();
  return { pubkey, source: "local", secretKey };
}

/** Build the event template for a kind-2003 publish (tags passed through). */
export function buildEventTemplate(
  tags: string[][],
  content: string,
  createdAt?: number,
): EventTemplate {
  return {
    kind: 2003,
    created_at: createdAt ?? Math.floor(Date.now() / 1000),
    tags,
    content,
  };
}

/** Finalize a template with the local secret key. */
export function finalizeWithLocalKey(template: EventTemplate, secretKey: Uint8Array): Event {
  return finalizeEvent(template, secretKey);
}