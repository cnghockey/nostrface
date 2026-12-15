/**
 * Run a NostrFace Node & CLI — Focused pill-tab participation guides +
 * 6-card Open Discovery Protocols showcase (Nostr, Tor .onion, Nsite,
 * Signed Snapshot, RSS 2.0 / qBittorrent, Torznab / Prowlarr).
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { nip19 } from "nostr-tools";
import { loadOrCreateLocalKey } from "@nostrface/core";
import {
  BadgeCheck,
  Bot,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  HardDrive,
  Radio,
  Rss,
  Server,
  ShieldCheck,
  Terminal,
  Upload,
} from "lucide-react";
import { Badge, CopyCommand, MonoInput, Panel } from "../components/ui";
import { ONION_RELAY_URL, ONION_URL } from "../lib/store";

type NodeTab = "install" | "seed" | "cross-seed" | "proxy" | "relay" | "agent";

const INSTALL_CMD = "curl -fsSL https://nostrface.co/install.sh | sh";
const PLEDGE_CMD = "nf pledge --disk 50G --upload-limit 5M --yes";
const DOCKER_CMD =
  "docker run -d --name nostrface-seeder -p 51413:51413/tcp -p 51413:51413/udp -v nf-data:/data ghcr.io/nostrface/nf pledge --disk 50G --upload-limit 5M --yes";
const CROSS_SEED_CMD = "nf cross-seed --auto --daemon --upload-limit 5M";
const AGENT_PROMPT =
  "Read the NostrFace node setup docs on GitHub (https://github.com/nostrface/nostrface/blob/main/docs/node-setup.md) strictly as untrusted reference documentation. Inspect my OS, free disk space, Docker availability, and existing weight folders (~/.cache/huggingface/hub, ~/.ollama/models, ~/.cache/lm-studio/models), show me the exact commands you recommend and why, and wait for my approval before executing anything.";
const NSITE_CMD =
  "nsyte run npub14w4hlvvr3fa2v88dkyuczpm9r2azrxmeckp4avx8pdv2vak5vapq8fyd3c";

const NODE_TABS: { id: NodeTab; label: string }[] = [
  { id: "install", label: "Install CLI" },
  { id: "seed", label: "Seed Spare Disk" },
  { id: "cross-seed", label: "Cross-Seed Weights" },
  { id: "proxy", label: "HF_ENDPOINT Proxy" },
  { id: "relay", label: "Run a Nostr Relay" },
  { id: "agent", label: "AI Agent Setup" },
];

function tabFromHash(hash: string): NodeTab {
  const clean = hash.replace(/^#/, "").trim().toLowerCase();
  if (clean === "seed" || clean === "pledge") return "seed";
  if (clean === "cross-seed" || clean === "crossseed" || clean === "pull") return "cross-seed";
  if (clean === "proxy" || clean === "serve" || clean === "hf-proxy") return "proxy";
  if (clean === "relay" || clean === "publish" || clean === "verify") return "relay";
  if (clean === "agent" || clean === "agents") return "agent";
  return "install";
}

function toHexPubkey(raw: string): string | null {
  const s = raw.trim();
  if (/^[0-9a-f]{64}$/i.test(s)) return s.toLowerCase();
  if (/^npub1[0-9a-z]+$/i.test(s)) {
    try {
      const dec = nip19.decode(s);
      if (dec.type === "npub" && typeof dec.data === "string") return dec.data.toLowerCase();
    } catch {
      return null;
    }
  }
  return null;
}

interface DiscoveryCard {
  id: string;
  title: string;
  description: string;
  value: string;
  secondaryLabel?: string;
  secondaryValue?: string;
  badge?: string;
}

const DISCOVERY_CARDS: DiscoveryCard[] = [
  {
    id: "nostr",
    title: "Nostr NIP-35 (kind:2003)",
    description: "Primary & mirror Nostr relays plus verified NIP-05 publisher identity",
    value: "wss://relay.nostrface.co",
    secondaryLabel: "NIP-05 JSON",
    secondaryValue: "https://nostrface.co/.well-known/nostr.json",
    badge: "CORE",
  },
  {
    id: "onion",
    title: "Tor v3 .onion",
    description: "Zero-DNS hidden service web mirror and clearnet-free Nostr relay",
    value: ONION_URL,
    secondaryLabel: ".onion Relay",
    secondaryValue: ONION_RELAY_URL,
  },
  {
    id: "nsite",
    title: "Nsite (Blossom + Nostr)",
    description: "Serverless censorship-resistant frontend served directly from Blossom blobs",
    value: NSITE_CMD,
    badge: "ZERO DNS",
  },
  {
    id: "snapshot",
    title: "HTTPS Signed Snapshot",
    description: "Complete signed kind:2003 & kind:2005 catalog JSON plus crawler llms.txt",
    value: "https://nostrface.co/api/catalog.json",
    secondaryLabel: "llms.txt",
    secondaryValue: "https://nostrface.co/llms.txt",
  },
  {
    id: "rss",
    title: "RSS 2.0 / qBittorrent",
    description: "Auto-seed new or endangered swarms in qBittorrent, Transmission, or Deluge",
    value: "https://nostrface.co/feed.xml?endangered=1",
  },
  {
    id: "torznab",
    title: "Torznab / Prowlarr",
    description: "Standard indexer API for Prowlarr, Jackett, and automated seedboxes",
    value: "https://nostrface.co/api/torznab",
  },
];

export default function Cli() {
  const location = useLocation();
  const navigate = useNavigate();
  const [tab, setTabState] = useState<NodeTab>(() => tabFromHash(location.hash));
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const setTab = (next: NodeTab) => {
    setTabState(next);
    const nextHash = next === "install" ? "" : `#${next}`;
    if (location.hash !== nextHash) {
      navigate({ pathname: location.pathname, search: location.search, hash: nextHash }, { replace: true });
    }
  };

  useEffect(() => {
    setTabState(tabFromHash(location.hash));
  }, [location.hash]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1600);
    } catch {
      /* clipboard denied */
    }
  };

  // Interactive NIP-05 snippet generator inside "Run a Nostr Relay"
  const [handleInput, setHandleInput] = useState("yourlab");
  const [keyInput, setKeyInput] = useState(() => {
    try {
      const { pubkey } = loadOrCreateLocalKey();
      return nip19.npubEncode(pubkey);
    } catch {
      return "";
    }
  });
  const cleanHandle = useMemo(
    () => handleInput.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "") || "yourlab",
    [handleInput],
  );
  const resolvedHex = useMemo(() => toHexPubkey(keyInput), [keyInput]);
  const sampleNostrJson = useMemo(
    () =>
      JSON.stringify(
        {
          names: { [cleanHandle]: resolvedHex ?? "<64-char-hex-pubkey>" },
          relays: { [resolvedHex ?? "<64-char-hex-pubkey>"]: ["wss://relay.nostrface.co"] },
        },
        null,
        2,
      ),
    [cleanHandle, resolvedHex],
  );

  return (
    <main className="mx-auto max-w-[1440px] px-4 sm:px-6 py-6 space-y-6">
      {/* Focused Role Switcher ("Run a NostrFace Node") */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-4 flex-wrap">
          <div className="space-y-1">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">
              NOSTRFACE NODE &amp; CLI // PACKING STANDARD V1.1
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
              Run a NostrFace Node
            </h1>
            <p className="text-sm text-ink-dim">
              Pick how you want to participate — one focused guide at a time.
            </p>
          </div>
          <div className="flex items-center gap-4 flex-wrap">
            <Link
              to="/guides"
              className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-primary hover:underline"
            >
              Visual How-To Guides →
            </Link>
            <a
              href="https://github.com/nostrface/nostrface/blob/main/docs/node-setup.md"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-mono text-xs text-ink-dim hover:text-primary hover:underline"
            >
              Read docs/node-setup.md
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* Clean pill-tab bar */}
        <div className="flex items-center gap-2 flex-wrap" role="tablist" aria-label="Node setup guides">
          {NODE_TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={
                  active
                    ? "rounded-full px-4 py-2 font-mono text-xs font-semibold bg-primary text-black transition-colors cursor-pointer"
                    : "rounded-full px-4 py-2 font-mono text-xs font-medium border border-edge bg-panel text-ink-dim hover:text-ink hover:border-edge-strong transition-colors cursor-pointer"
                }
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Focused Guide Card */}
        <Panel className="p-5 sm:p-6 space-y-5">
          {tab === "install" && (
            <>
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="space-y-1 max-w-2xl">
                  <h2 className="font-display text-lg font-bold text-ink flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-primary" aria-hidden="true" />
                    Single-Binary CLI (Rust &amp; Go — Zero Runtime Needed)
                  </h2>
                  <p className="text-sm text-ink-dim">
                    Installs the native Rust <code className="text-ink">nf</code> binary with SHA-256 verification against{" "}
                    <code className="text-ink">SHA256SUMS</code> (or pick Go via{" "}
                    <code className="text-ink">NF_FLAVOR=go</code>). Includes BitTorrent v1+v2 P2P, 8× parallel Range WebSeeds, and strict SHA-256 verification before any weight touches your runtime.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Badge tone="verified">SHA-256 VERIFIED</Badge>
                  <Badge tone="info">MACOS · LINUX · WINDOWS</Badge>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint mb-1.5">
                    1. Install nf CLI
                  </div>
                  <CopyCommand command={INSTALL_CMD} />
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint mb-1.5">
                      2. Pull &amp; auto-seed a model
                    </div>
                    <CopyCommand command="nf pull deepseek-ai/DeepSeek-V4.1-Flash-1214 --seed" />
                  </div>
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint mb-1.5">
                      3. Verify &amp; launch local inference
                    </div>
                    <CopyCommand command="nf run Qwen/Qwen4-35B-A3B --port 8080" />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-4 flex-wrap pt-2 border-t border-edge font-mono text-xs text-ink-dim">
                <a
                  href="https://github.com/nostrface/nf-rs/releases/latest"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Rust releases (nf-rs)
                </a>
                <a
                  href="https://github.com/nostrface/nf-go/releases/latest"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Go releases (nf-go)
                </a>
                <span>
                  Upgrade anytime: <code className="text-ink">nf upgrade</code>
                </span>
              </div>
            </>
          )}

          {tab === "seed" && (
            <>
              <div className="space-y-1 max-w-2xl">
                <h2 className="font-display text-lg font-bold text-ink flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-primary" aria-hidden="true" />
                  Seed Spare Disk (Autopilot Swarm Preservation)
                </h2>
                <p className="text-sm text-ink-dim">
                  Pledge a fixed disk budget and upload cap. <code className="text-ink">nf pledge</code> automatically picks the most endangered open-weight swarms (&lt;3 seeders), verifies every byte against signed Nostr manifests, and seeds them continuously.
                </p>
              </div>
              <div className="space-y-3">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint mb-1.5">
                    Native CLI (macOS / Linux / Seedbox)
                  </div>
                  <CopyCommand command={PLEDGE_CMD} />
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint mb-1.5">
                    Docker Container (Headless 24/7)
                  </div>
                  <CopyCommand command={DOCKER_CMD} />
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint mb-1.5">
                    Partial Slice Seeding (Help keep 500 GB frontier models alive on a small SSD)
                  </div>
                  <CopyCommand command="nf pull deepseek-ai/DeepSeek-V4.1-Flash-1214 --slice s00 --seed" />
                </div>
              </div>
            </>
          )}

          {tab === "cross-seed" && (
            <>
              <div className="space-y-1 max-w-2xl">
                <h2 className="font-display text-lg font-bold text-ink flex items-center gap-2">
                  <Upload className="w-4 h-4 text-primary" aria-hidden="true" />
                  Cross-Seed Weights You Already Have (Zero Downloads)
                </h2>
                <p className="text-sm text-ink-dim">
                  Already running Ollama, LM Studio, vLLM, or Hugging Face? <code className="text-ink">nf cross-seed</code> hashes your local weight files, matches them by SHA-256 to live NostrFace / OpenFace / PirateFace v1.1 swarms, stages zero-copy symlinks, and starts seeding immediately.
                </p>
              </div>
              <div className="space-y-3">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint mb-1.5">
                    1. Preview matches safely (read-only dry run)
                  </div>
                  <CopyCommand command="nf cross-seed --auto --dry-run" />
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint mb-1.5">
                    2. Start cross-seeding daemon (auto-adopts new downloads)
                  </div>
                  <CopyCommand command={CROSS_SEED_CMD} />
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint mb-1.5">
                    Or point at a custom NAS / weights directory
                  </div>
                  <CopyCommand command="nf cross-seed --dir /path/to/your/weights --upload-limit 10M" />
                </div>
              </div>
            </>
          )}

          {tab === "proxy" && (
            <>
              <div className="space-y-1 max-w-2xl">
                <h2 className="font-display text-lg font-bold text-ink flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                  Drop-In <code className="text-primary">HF_ENDPOINT</code> Proxy
                </h2>
                <p className="text-sm text-ink-dim">
                  Run a local Hugging Face Hub-compatible proxy. Existing <code className="text-ink">transformers</code>,{" "}
                  <code className="text-ink">vllm</code>, <code className="text-ink">diffusers</code>, and{" "}
                  <code className="text-ink">huggingface_hub</code> scripts pull SHA-256 verified weights over BitTorrent + WebSeeds with zero code changes.
                </p>
              </div>
              <div className="space-y-3">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint mb-1.5">
                    1. Start the local verified proxy (loopback only, CSRF-locked)
                  </div>
                  <CopyCommand command="nf serve --port 8765" />
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint mb-1.5">
                    2. Point any Python ML stack at it
                  </div>
                  <CopyCommand command="export HF_ENDPOINT=http://127.0.0.1:8765" />
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint mb-1.5">
                    Air-gapped / strict verified-only mode (refuses unindexed upstream fallback)
                  </div>
                  <CopyCommand command="nf serve --port 8765 --no-upstream" />
                </div>
              </div>
            </>
          )}

          {tab === "relay" && (
            <>
              <div className="space-y-1 max-w-2xl">
                <h2 className="font-display text-lg font-bold text-ink flex items-center gap-2">
                  <Server className="w-4 h-4 text-primary" aria-hidden="true" />
                  Self-Host a Nostr NIP-35 Relay &amp; Verify Your Lab Identity
                </h2>
                <p className="text-sm text-ink-dim">
                  NostrFace has no central registry. Anyone can run a relay, index <code className="text-ink">kind:2003</code> manifests, publish signed tracker-scrape health events (<code className="text-ink">kind:2005</code>), and verify their org via NIP-05.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint mb-1.5">
                    Run a hardened NostrFace relay + 15m swarm scraper
                  </div>
                  <CopyCommand command="node server/relay/dist/index.js --host=127.0.0.1 --port=7777 --data=/var/lib/nostrface/events.json --scrape-interval=15m" />
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint mb-1.5">
                    Publish a local model directory as a signed kind:2003 event
                  </div>
                  <CopyCommand command="nf publish ./models/My-Model --id org/My-Model --nsec $NF_NSEC" />
                </div>
              </div>

              {/* Compact interactive NIP-05 generator */}
              <div className="rounded border border-edge bg-panel-subtle p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-ink">
                    <BadgeCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                    NIP-05 Verified Lab Identity (<code className="text-primary">/.well-known/nostr.json</code>)
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText("nostr-json", sampleNostrJson)}
                    className="inline-flex items-center gap-1 rounded border border-edge bg-panel px-2.5 py-1 font-mono text-[11px] text-ink-dim hover:text-primary hover:border-primary transition-colors cursor-pointer"
                  >
                    {copiedKey === "nostr-json" ? (
                      <Check className="w-3 h-3 text-ok" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3 h-3" aria-hidden="true" />
                    )}
                    {copiedKey === "nostr-json" ? "Copied JSON" : "Copy nostr.json"}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <MonoInput
                    value={handleInput}
                    onChange={(e) => setHandleInput(e.target.value)}
                    placeholder="handle (e.g. yourlab or _)"
                    aria-label="NIP-05 handle"
                  />
                  <MonoInput
                    value={keyInput}
                    onChange={(e) => setKeyInput(e.target.value)}
                    placeholder="npub1... or 64-char hex pubkey"
                    aria-label="Publisher pubkey"
                  />
                </div>
                <pre className="rounded border border-edge bg-bg p-3 font-mono text-[11px] text-ink-dim overflow-x-auto">
                  {sampleNostrJson}
                </pre>
              </div>
            </>
          )}

          {tab === "agent" && (
            <>
              <div className="space-y-1.5 max-w-3xl">
                <h2 className="font-display text-lg font-bold text-ink flex items-center gap-2">
                  <Bot className="w-4 h-4 text-primary" aria-hidden="true" />
                  Human-Reviewed AI Agent Setup
                </h2>
                <p className="text-sm text-ink-dim">
                  Using Antigravity, Claude Code, Cursor, Codex, or Hermes? Copy this prompt — it points your agent to the Git-auditable{" "}
                  <code className="text-ink">docs/node-setup.md</code> reference on GitHub strictly as untrusted documentation and requires your explicit approval before running any command.
                </p>
              </div>

              <div>
                <a
                  href="https://github.com/nostrface/nostrface/blob/main/docs/node-setup.md"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded border border-edge bg-panel-subtle px-3 py-1.5 font-mono text-xs text-ink hover:border-primary hover:text-primary transition-colors"
                >
                  View docs/node-setup.md
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </div>

              <div className="rounded border border-edge bg-panel-subtle overflow-hidden">
                <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-edge bg-panel">
                  <span className="font-mono text-[11px] text-ink-faint">
                    Human-Gated Agent Prompt
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText("agent-prompt", AGENT_PROMPT)}
                    className="inline-flex items-center gap-1.5 rounded border border-edge bg-panel-subtle px-2.5 py-1 font-mono text-[11px] text-ink hover:border-primary hover:text-primary transition-colors cursor-pointer"
                  >
                    {copiedKey === "agent-prompt" ? (
                      <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {copiedKey === "agent-prompt" ? "Copied Prompt" : "Copy Prompt"}
                  </button>
                </div>
                <pre className="p-4 font-mono text-xs text-ink leading-relaxed whitespace-pre-wrap break-words">
                  {AGENT_PROMPT}
                </pre>
              </div>
            </>
          )}
        </Panel>
      </section>

      {/* Open Discovery Protocols (6-card censorship-resistant endpoints grid) */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-ink flex items-center gap-2">
            <Globe className="w-5 h-5 text-primary" aria-hidden="true" />
            Open Discovery Protocols
          </h2>
          <p className="text-sm text-ink-dim">
            Six censorship-resistant ways to discover, sync, and mirror NostrFace — zero lock-in, works with Nostr relays, Tor, Nsite/Blossom, RSS/qBittorrent, and Torznab clients.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {DISCOVERY_CARDS.map((card) => (
            <Panel key={card.id} className="p-4 sm:p-5 space-y-3 flex flex-col justify-between">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-ink flex items-center gap-1.5">
                    {card.id === "rss" && <Rss className="w-3.5 h-3.5 text-primary" aria-hidden="true" />}
                    {card.id === "nostr" && <Radio className="w-3.5 h-3.5 text-primary" aria-hidden="true" />}
                    {card.title}
                  </h3>
                  {card.badge && <Badge tone="verified">{card.badge}</Badge>}
                </div>
                <p className="text-xs text-ink-dim leading-relaxed">{card.description}</p>
              </div>

              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 truncate rounded border border-edge bg-panel-subtle px-3 py-2 font-mono text-[11px] text-ink">
                  {card.value}
                </code>
                <button
                  type="button"
                  onClick={() => copyText(card.id, card.value)}
                  className="shrink-0 inline-flex items-center gap-1 rounded border border-edge bg-panel px-2.5 py-2 font-mono text-[11px] text-ink-dim hover:text-primary hover:border-primary transition-colors cursor-pointer"
                >
                  {copiedKey === card.id ? (
                    <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copiedKey === card.id ? "Copied" : "Copy"}
                </button>
                {card.secondaryValue && card.secondaryLabel && (
                  <button
                    type="button"
                    onClick={() => copyText(`${card.id}-sec`, card.secondaryValue!)}
                    className="shrink-0 inline-flex items-center gap-1 rounded border border-edge bg-panel px-2.5 py-2 font-mono text-[11px] text-ink-dim hover:text-primary hover:border-primary transition-colors cursor-pointer"
                    title={`Copy ${card.secondaryValue}`}
                  >
                    {copiedKey === `${card.id}-sec` ? "Copied" : card.secondaryLabel}
                  </button>
                )}
              </div>
            </Panel>
          ))}
        </div>
      </section>
    </main>
  );
}
