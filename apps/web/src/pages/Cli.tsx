/**
 * CLI & Run a Node — OpenWeights/NostrFace v2 Terminal Archive.
 * One-line install for `nf` CLI + `nf-relay`, direct tarball download,
 * tabbed usage guides (Install, Pull & Seed, Publish & Import, Run a Relay, Torznab/Agents),
 * and full environment variable reference.
 */
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { nip19 } from "nostr-tools";
import { loadOrCreateLocalKey } from "@nostrface/core";
import {
  BadgeCheck,
  Check,
  Copy,
  Download,
  ExternalLink,
  HardDrive,
  KeyRound,
  Radio,
  Server,
  ShieldCheck,
  Terminal,
  Upload,
} from "lucide-react";
import { Badge, Chip, CopyCommand, MonoInput, Panel, Tabs } from "../components/ui";
import { ONION_RELAY_URL, ONION_URL } from "../lib/store";

type CliTab = "install" | "pull" | "publish" | "verify" | "relay" | "agents";

const INSTALL_CMD = "curl -fsSL https://nostrface.co/install.sh | sh";
const DOCKER_CMD =
  "docker run -d --name nostrface-seeder -p 51413:51413/tcp -p 51413:51413/udp -v nf-data:/data ghcr.io/nostrface/nf pledge --disk 50G --upload-limit 5M --yes";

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

const CLI_TABS = new Set<CliTab>(["install", "pull", "publish", "verify", "relay", "agents"]);
function cliTabFromHash(hash: string): CliTab {
  const clean = hash.replace(/^#/, "").trim().toLowerCase();
  return CLI_TABS.has(clean as CliTab) ? (clean as CliTab) : "install";
}

export default function Cli() {
  const location = useLocation();
  const navigate = useNavigate();
  const [tab, setTabState] = useState<CliTab>(() => cliTabFromHash(location.hash));
  const setTab = (next: CliTab) => {
    setTabState(next);
    const nextHash = next === "install" ? "" : `#${next}`;
    if (location.hash !== nextHash) {
      navigate({ pathname: location.pathname, search: location.search, hash: nextHash }, { replace: true });
    }
  };
  const [handleInput, setHandleInput] = useState("yourlab");
  const [keyInput, setKeyInput] = useState(() => {
    try {
      const { pubkey } = loadOrCreateLocalKey();
      return nip19.npubEncode(pubkey);
    } catch {
      return "";
    }
  });
  const [copiedJson, setCopiedJson] = useState(false);

  useEffect(() => {
    setTabState(cliTabFromHash(location.hash));
  }, [location.hash]);

  const cleanHandle = useMemo(
    () => handleInput.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "") || "yourlab",
    [handleInput],
  );
  const resolvedHex = useMemo(() => toHexPubkey(keyInput), [keyInput]);
  const sampleNostrJson = useMemo(
    () =>
      JSON.stringify(
        {
          names: {
            [cleanHandle]: resolvedHex ?? "<64-char-hex-pubkey>",
          },
          relays: {
            [resolvedHex ?? "<64-char-hex-pubkey>"]: ["wss://relay.nostrface.co"],
          },
        },
        null,
        2,
      ),
    [cleanHandle, resolvedHex],
  );

  const copyNostrJson = async () => {
    try {
      await navigator.clipboard.writeText(sampleNostrJson);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1500);
    } catch {
      /* denied */
    }
  };

  return (
    <main className="mx-auto max-w-[1440px] px-4 sm:px-6 py-6 space-y-5">
      {/* Hero install panel */}
      <Panel className="p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="space-y-1.5">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">
              NF CLI // SELF-HOSTABLE RELAY // ZERO-ACCOUNT P2P TOOLING
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
              Install <code className="font-mono text-primary">nf</code> CLI &amp; Run a Node
            </h1>
            <p className="font-mono text-xs text-ink-dim max-w-2xl">
              Pull SHA-256 verified open-weight models and datasets via hybrid BitTorrent v1+v2, stateless BEP-19 WebSeeds, and IPFS fallbacks. Seed full archives or piece-aligned BEP-47/52 slices, cross-seed local caches with zero extra disk, or run your own Nostr relay.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Chip tone="primary">Single Binary · No Node.js</Chip>
            <Chip>macOS / Linux / Windows</Chip>
            <Chip>MIT</Chip>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <CopyCommand command={INSTALL_CMD} className="flex-1 min-w-[280px]" />
          <a
            href="https://github.com/nostrface/nf-go/releases/latest"
            target="_blank"
            rel="noopener noreferrer"
            className="ow-btn-primary inline-flex items-center gap-1.5 rounded bg-primary px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover ow-glow"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Windows &amp; Binaries
          </a>
          <a
            href="/install.sh"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel-subtle px-3.5 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-ink hover:border-primary hover:text-primary transition-colors"
          >
            Inspect install.sh
          </a>
        </div>

        <div className="flex items-center gap-4 flex-wrap font-mono text-[11px] text-ink-faint">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
            Auto-installs the zero-runtime native <code className="text-ink-dim">nf</code> binary (SHA-256 verified)
          </span>
          <span>·</span>
          <span>
            Relay: <code className="text-primary">wss://relay.nostrface.co</code>
          </span>
          <span>·</span>
          <a
            href="https://github.com/nostrface/nf-rs"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            Rust (nf-rs)
          </a>
          <a
            href="https://github.com/nostrface/nf-go"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            Go (nf-go)
          </a>
          <a
            href="https://github.com/nostrface/nostrface"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            TypeScript
          </a>
        </div>
      </Panel>

      {/* Focused tabbed guides */}
      <Panel className="overflow-hidden">
        <div className="px-4 sm:px-5 pt-2">
          <Tabs<CliTab>
            ariaLabel="CLI and node guides"
            value={tab}
            onChange={setTab}
            options={[
              { value: "install", label: "Install CLI" },
              { value: "pull", label: "Pull & Seed" },
              { value: "publish", label: "Publish & Import" },
              { value: "verify", label: "Verify Identity (NIP-05)" },
              { value: "relay", label: "Run a Relay" },
              { value: "agents", label: "Torznab & Agents" },
            ]}
          />
        </div>

        <div className="p-5 space-y-5">
          {tab === "install" && (
            <div role="tabpanel" className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h2 className="font-display text-base font-bold text-ink">
                    1. One-line install (macOS &amp; Linux)
                  </h2>
                </div>
                <p className="font-mono text-xs text-ink-dim leading-relaxed">
                  Auto-detects your OS and CPU, verifies <code className="text-ink">SHA256SUMS</code>, and installs a single native <code className="text-ink">nf</code> binary into{" "}
                  <code className="text-ink">~/.local/bin</code> — no Node.js or runtime setup needed.
                </p>
                <CopyCommand command={INSTALL_CMD} />
                <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-2">
                  Quick start
                </div>
                <CopyCommand command='nf search "qwen"' />
                <CopyCommand command="nf pledge" />
                <div className="rounded border border-edge bg-panel-subtle p-3 font-mono text-[11px] text-ink-faint space-y-1.5">
                  <div className="text-ink font-semibold">Alternative runtimes &amp; Windows</div>
                  <div>
                    Go binary: <code className="text-ink-dim">curl -fsSL https://nostrface.co/install.sh | NF_FLAVOR=go sh</code>
                  </div>
                  <div>
                    Node.js + <code className="text-ink-dim">nf-relay</code>: <code className="text-ink-dim">curl -fsSL https://nostrface.co/install.sh | NF_FLAVOR=node sh</code>
                  </div>
                  <div>
                    Windows <code className="text-ink-dim">.exe</code> / <code className="text-ink-dim">.zip</code> &amp; checksums:{" "}
                    <a
                      href="https://github.com/nostrface/nf-rs/releases"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline"
                    >
                      nf-rs Releases
                    </a>{" "}
                    ·{" "}
                    <a
                      href="https://github.com/nostrface/nf-go/releases/latest"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline"
                    >
                      nf-go Releases
                    </a>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h2 className="font-display text-base font-bold text-ink">
                    2. Docker (Homelab / NAS)
                  </h2>
                </div>
                <p className="font-mono text-xs text-ink-dim leading-relaxed">
                  Multi-arch (<code className="text-ink">amd64</code> + <code className="text-ink">arm64</code>) container with <code className="text-ink">nf</code> and BitTorrent transports pre-built. Pledge disk to auto-rescue endangered swarms, or mount existing caches read-only:
                </p>
                <CopyCommand command={DOCKER_CMD} />
                <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                  Or cross-seed existing local caches (0 extra disk)
                </div>
                <CopyCommand command="docker compose -f docker-compose.seeder.yml up -d" />
                <div className="rounded border border-edge bg-panel-subtle p-3 font-mono text-[11px] text-ink-faint">
                  <div className="text-ink font-semibold">Bandwidth &amp; privacy controls</div>
                  <div className="mt-0.5">
                    Cap upstream with <code className="text-ink-dim">--upload-limit 5M --max-conns 40</code>, or use{" "}
                    <code className="text-ink-dim">--no-p2p</code> / <code className="text-ink-dim">NF_ENGINE=none</code> for HTTPS WebSeeds only.
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === "pull" && (
            <div role="tabpanel" className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Download className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h2 className="font-display text-base font-bold text-ink">
                    Pull &amp; verify weights
                  </h2>
                </div>
                <p className="font-mono text-xs text-ink-dim">
                  Fetches from BitTorrent peers first (TCP/uTP/DHT/trackers), falls back automatically to BEP-19 WebSeeds, flat Hugging Face URLs, and IPFS gateways for any missing files, and verifies every byte against the publisher&apos;s SHA-256 digests. Defaults to <code className="text-ink">./&lt;org&gt;/&lt;repo&gt;</code>.
                </p>
                <div className="space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                    Download into ./&lt;org&gt;/&lt;repo&gt; &amp; keep seeding
                  </div>
                  <CopyCommand command="nf pull jondurbin/bagel-34b-v0.2 --seed" />
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                    Seed a single piece-aligned BEP-47/52 slice (great for 70B+ models on limited disk)
                  </div>
                  <CopyCommand command="nf pull jondurbin/bagel-34b-v0.2 --slice s03 --seed" />
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                    Pull, SHA-256 verify on disk &amp; launch local inference (llama-server / mlx / vllm / ollama)
                  </div>
                  <CopyCommand command="nf run OBLITERATUS/Inkling-2-Mini-OBLITERATED --port 8080" />
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                    Pin exact revision &amp; trusted publisher
                  </div>
                  <CopyCommand command="nf pull meta-llama/Llama-3.1-8B-Instruct --revision 0946190d --author npub1..." />
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                    Seed until 2.0 ratio or 4 hours (with upload cap)
                  </div>
                  <CopyCommand command="nf pull Qwen/Qwen3-0.6B-FP8 --seed --upload-limit 5M --seed-ratio 2.0 --seed-time 4h" />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h2 className="font-display text-base font-bold text-ink">
                    Seed existing local files
                  </h2>
                </div>
                <p className="font-mono text-xs text-ink-dim">
                  Already downloaded a model? Rebuilds its hybrid torrent locally, verifies the infohash matches the Nostr event, and announces to the swarm — refusing tampered or partial files.
                </p>
                <div className="space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                    Autopilot seeder wizard (auto-picks endangered swarms, disk &amp; upload caps, boot autostart)
                  </div>
                  <CopyCommand command="nf pledge --disk 50G --upload-limit 5M" />
                  <CopyCommand command="nf pledge --dry-run --disk 50G" />
                  <CopyCommand command="nf pledge --uninstall" />
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                    Cross-seed Ollama, LM Studio, ModelScope, OpenAgents, HF &amp; NAS (0 extra disk · PirateFace PACKING_SPEC v1)
                  </div>
                  <CopyCommand command="nf cross-seed --auto --dry-run" />
                  <CopyCommand command="nf cross-seed --auto --dir /mnt/nas/models --daemon --upload-limit 5M --bt-port 51413" />
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                    Publish a signed slice seeding receipt (kind:2005)
                  </div>
                  <CopyCommand command="nf seed-status <infohash> --slice s03 --nsec $NF_NSEC" />
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                    Auto-seed or publish your Hugging Face cache
                  </div>
                  <CopyCommand command="nf seed-hf-cache --publish --nsec $NF_NSEC" />
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                    Seed a single local model directory
                  </div>
                  <CopyCommand command="nf seed ./models/Llama-3.1-8B-Instruct --id meta-llama/Llama-3.1-8B-Instruct" />
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                    Verify a downloaded directory offline
                  </div>
                  <CopyCommand command="nf verify --event-file ./model.event.json --dir ./models" />
                </div>
              </div>
            </div>
          )}

          {tab === "publish" && (
            <div role="tabpanel" className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Upload className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h2 className="font-display text-base font-bold text-ink">
                    Publish hybrid v1+v2 torrents
                  </h2>
                </div>
                <p className="font-mono text-xs text-ink-dim">
                  Streams files from disk, computes BEP-52 hybrid v1+v2 infohashes + per-file SHA-256 digests, signs a NIP-35 kind-2003 event, and broadcasts to your relays.
                </p>
                <div className="space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                    Auto-index &amp; seed your entire Hugging Face cache
                  </div>
                  <CopyCommand command="nf seed-hf-cache --publish --nsec $NF_NSEC" />
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                    Publish with Hugging Face revision pin + auto flat WebSeed + optional IPFS CID
                  </div>
                  <CopyCommand command="nf publish ./model-dir --id org/model --from-hf org/model --ipfs bafybei... --nsec $NF_NSEC" />
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                    Publish a dataset (auto-detects parquet/formats)
                  </div>
                  <CopyCommand command="nf publish ./dataset-dir --id org/my-dataset --dataset --license cc-by-4.0 --nsec $NF_NSEC" />
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                    Tracker-free / DHT-only publish
                  </div>
                  <CopyCommand command="nf publish ./model-dir --id org/model --no-default-trackers --nsec $NF_NSEC" />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h2 className="font-display text-base font-bold text-ink">
                    Import live swarms &amp; scrape health
                  </h2>
                </div>
                <p className="font-mono text-xs text-ink-dim">
                  Bridge verified OpenFace and PirateFace hybrid manifests into any Nostr relay, enrich existing archives with 6529-ai IPFS CIDs, and publish live signed kind-2005 tracker scrapes.
                </p>
                <div className="space-y-2">
                  <CopyCommand command="nf import openface --limit 50 --min-seeders 1 --with-health --scrape --nsec $NF_NSEC" />
                  <CopyCommand command="nf import pirateface --limit 25 --with-health --nsec $NF_NSEC" />
                  <CopyCommand command="nf import 6529 --nsec $NF_NSEC" />
                  <CopyCommand command="nf scrape --all --publish --nsec $NF_NSEC" />
                </div>
              </div>
            </div>
          )}

          {tab === "verify" && (
            <div role="tabpanel" id="verify" className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <BadgeCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h2 className="font-display text-base font-bold text-ink">
                    Verified Publisher Badges (Zero Nostr Expertise Needed)
                  </h2>
                </div>
                <p className="font-mono text-xs text-ink-dim leading-relaxed">
                  New to Nostr? Think of a Nostr keypair like an <code className="text-ink">SSH / GPG</code> key: <code className="text-ink">npub1…</code> is your public ID (safe to share) and <code className="text-ink">nsec1…</code> signs your model releases.{" "}
                  <strong className="text-ink">NIP-05</strong> is simply DNS domain verification — a tiny static JSON file at{" "}
                  <code className="text-ink">/.well-known/nostr.json</code> proving a human-readable handle like{" "}
                  <code className="text-primary">qwen@your-lab.org</code> or{" "}
                  <code className="text-primary">yourlab@nostrface.co</code> belongs to your public key.
                </p>

                <div className="space-y-2.5 font-mono text-xs">
                  <div className="rounded border border-edge bg-panel-subtle p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ink font-semibold">Option A — Verify on your own domain (self-serve, 2 min)</span>
                      <Badge tone="verified">Permissionless</Badge>
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-[11px] text-ink-dim">
                      <li>Paste your <code className="text-ink">npub1…</code> on the right to get your 64-char hex pubkey + <code className="text-ink">nostr.json</code>.</li>
                      <li>Upload it to <code className="text-ink">https://your-domain/.well-known/nostr.json</code> with header <code className="text-ink">Access-Control-Allow-Origin: *</code>.</li>
                      <li>Set <code className="text-ink">nip05: "{cleanHandle}@your-domain"</code> in your Nostr profile (<code className="text-ink">kind:0</code>) — every model you sign immediately gets a verified green checkmark.</li>
                    </ol>
                  </div>

                  <div className="rounded border border-edge bg-panel-subtle p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ink font-semibold">Option B — Claim {cleanHandle}@nostrface.co + /p/{cleanHandle}</span>
                      <Badge tone="info">GitHub PR</Badge>
                    </div>
                    <p className="text-[11px] text-ink-dim">
                      Don&apos;t want to host your own domain? Open a 1-line PR adding your handle + hex pubkey to{" "}
                      <code className="text-ink">apps/web/public/.well-known/nostr.json</code>. Once merged, your models show{" "}
                      <code className="text-primary">{cleanHandle}@nostrface.co</code> and unlock a clean profile URL at{" "}
                      <code className="text-ink">nostrface.co/p/{cleanHandle}</code>.
                    </p>
                    <a
                      href="https://github.com/nostrface/nostrface/edit/main/apps/web/public/.well-known/nostr.json"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ow-btn-primary inline-flex items-center gap-1.5 rounded bg-primary px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover"
                    >
                      Edit nostr.json on GitHub
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-primary" aria-hidden="true" />
                    <h2 className="font-display text-base font-bold text-ink">
                      NIP-05 Config Generator
                    </h2>
                  </div>
                  <Badge tone={resolvedHex ? "verified" : "claimed"}>
                    {resolvedHex ? "Valid pubkey" : "Enter npub / hex"}
                  </Badge>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="space-y-1 font-mono text-[11px]">
                    <span className="text-ink-faint uppercase tracking-wider">Handle name</span>
                    <MonoInput
                      value={handleInput}
                      onChange={(e) => setHandleInput(e.target.value)}
                      placeholder="yourlab"
                      aria-label="Desired NIP-05 handle name"
                    />
                  </label>
                  <label className="sm:col-span-2 space-y-1 font-mono text-[11px]">
                    <span className="text-ink-faint uppercase tracking-wider">Your npub1… or 64-hex pubkey</span>
                    <MonoInput
                      value={keyInput}
                      onChange={(e) => setKeyInput(e.target.value)}
                      placeholder="npub1..."
                      aria-label="Nostr public key (npub or hex)"
                    />
                  </label>
                </div>

                {resolvedHex && (
                  <div className="rounded border border-edge bg-panel-subtle px-3 py-2 font-mono text-[11px] text-ink-dim break-all">
                    <span className="text-ink-faint uppercase tracking-wider mr-2">Hex pubkey:</span>
                    <span className="text-primary">{resolvedHex}</span>
                  </div>
                )}

                <div className="rounded border border-edge bg-panel-subtle overflow-hidden">
                  <div className="flex items-center justify-between px-3 py-2 border-b border-edge bg-panel">
                    <span className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                      /.well-known/nostr.json
                    </span>
                    <button
                      type="button"
                      onClick={copyNostrJson}
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-dim hover:text-primary hover:bg-panel-elevated transition-colors cursor-pointer"
                    >
                      {copiedJson ? <Check className="w-3 h-3 text-ok" /> : <Copy className="w-3 h-3" />}
                      {copiedJson ? "Copied" : "Copy JSON"}
                    </button>
                  </div>
                  <pre className="p-3 font-mono text-[11px] text-ink overflow-x-auto leading-relaxed">
                    {sampleNostrJson}
                  </pre>
                </div>

                <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint pt-1">
                  Test any verified handle with curl
                </div>
                <CopyCommand
                  command={`curl -fsSL "https://nostrface.co/.well-known/nostr.json?name=${cleanHandle}"`}
                  compact
                />
              </div>
            </div>
          )}

          {tab === "relay" && (
            <div role="tabpanel" className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h2 className="font-display text-base font-bold text-ink">
                    Run your own NostrFace relay
                  </h2>
                </div>
                <p className="font-mono text-xs text-ink-dim">
                  Zero central model storage — the relay only stores signed JSON metadata (~50–100 MB RAM on a 1 vCPU / 1 GB VPS). Includes NIP-01, NIP-09 deletion, 1 MB payload cap, signature verification on reload, and optional periodic BEP-15/48 tracker scraping.
                </p>
                <CopyCommand command="nf-relay --host=127.0.0.1 --port=7777 --data=/var/lib/nostrface/events.json --scrape-interval=15m" />
                <div className="rounded border border-edge bg-panel-subtle p-3 font-mono text-[11px] text-ink-dim space-y-1">
                  <div className="text-ink font-semibold">NostrFace primary relay &amp; Tor .onion</div>
                  <div>
                    Clearnet relay: <code className="text-primary">wss://relay.nostrface.co</code>
                  </div>
                  <div className="break-all">
                    Tor .onion web:{" "}
                    <a href={ONION_URL} className="text-primary hover:underline">
                      {ONION_URL}
                    </a>
                  </div>
                  <div className="break-all">
                    Tor .onion relay: <code className="text-primary">{ONION_RELAY_URL}</code>
                  </div>
                  <div className="break-all">
                    Scraper npub:{" "}
                    <code className="text-ok">
                      npub14w4hlvvr3fa2v88dkyuczpm9r2azrxmeckp4avx8pdv2vak5vapq8fyd3c
                    </code>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h2 className="font-display text-base font-bold text-ink">
                    Mirror &amp; Tor .onion notes
                  </h2>
                </div>
                <ul className="space-y-2 font-mono text-xs text-ink-dim">
                  <li className="rounded border border-edge bg-panel-subtle p-3">
                    <div className="text-ink font-semibold">Reverse proxy WebSockets (Nginx / Caddy)</div>
                    <div className="text-[11px] text-ink-faint mt-1">
                      Forward <code className="text-ink-dim">Upgrade</code> &amp;{" "}
                      <code className="text-ink-dim">Connection: upgrade</code> to{" "}
                      <code className="text-ink-dim">127.0.0.1:7777</code> with{" "}
                      <code className="text-ink-dim">proxy_read_timeout 3600s</code>.
                    </div>
                  </li>
                  <li className="rounded border border-edge bg-panel-subtle p-3 space-y-2">
                    <div className="text-ink font-semibold">Query over Tor with torsocks</div>
                    <div className="text-[11px] text-ink-faint">
                      Route CLI relay queries through Tor against the official hidden-service relay (no clearnet DNS):
                    </div>
                    <CopyCommand
                      command={`torsocks nf search "qwen" --relay ${ONION_RELAY_URL}`}
                      compact
                    />
                  </li>
                  <li className="rounded border border-edge bg-panel-subtle p-3">
                    <div className="text-ink font-semibold">Host your own Tor v3 (.onion) mirror</div>
                    <div className="text-[11px] text-ink-faint mt-1">
                      Map <code className="text-ink-dim">HiddenServicePort 80 127.0.0.1:8088</code> (static web + <code className="text-ink-dim">/relay</code> WS) and <code className="text-ink-dim">HiddenServicePort 7777 127.0.0.1:7777</code> in <code className="text-ink-dim">torrc</code>.
                    </div>
                  </li>
                </ul>
              </div>
            </div>
          )}

          {tab === "agents" && (
            <div role="tabpanel" className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h2 className="font-display text-base font-bold text-ink">
                    Public Agent API &amp; Local Torznab Bridge
                  </h2>
                </div>
                <p className="font-mono text-xs text-ink-dim">
                  AI agents, bots, and scripts can query our edge-cached public HTTPS endpoints with zero setup, or run a local Torznab XML bridge for Prowlarr / Jackett / qBittorrent.
                </p>

                <div className="space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                    Public HTTPS endpoints, drop-in HF URLs &amp; stateless BEP-19 WebSeed
                  </div>
                  <CopyCommand command="curl -fsSL https://nostrface.co/llms.txt" />
                  <CopyCommand command="curl -fsSL https://nostrface.co/api/stats.json" />
                  <CopyCommand command="curl -fsSL https://nostrface.co/api/catalog.json" />
                  <CopyCommand command="https://nostrface.co/jondurbin/bagel-34b-v0.2" />
                  <CopyCommand command="https://nostrface.co/ws/model/<org>/<repo>/<revision>/" />
                </div>

                <div className="space-y-2 pt-1">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                    Local Hugging Face Hub proxy (drop-in HF_ENDPOINT for transformers / vLLM / huggingface-cli)
                  </div>
                  <CopyCommand command="nf serve --port 8765" />
                  <CopyCommand command='HF_ENDPOINT=http://127.0.0.1:8765 huggingface-cli download Qwen/Qwen3-0.6B-FP8' />
                </div>

                <div className="space-y-2 pt-1">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                    Local Torznab bridge (binds loopback 127.0.0.1 on your machine)
                  </div>
                  <CopyCommand command="nf torznab --port 9117" />
                  <CopyCommand command='curl "http://127.0.0.1:9117/api?t=search&q=llama"' />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-ink">
                    Environment variables
                  </h2>
                  <Badge tone="info">CLI &amp; Relay</Badge>
                </div>
                <div tabIndex={0} role="region" aria-label="Environment variables" className="table-wrapper rounded border border-edge">
                  <table className="w-full text-left border-collapse font-mono text-[11px]">
                    <thead>
                      <tr className="border-b border-edge bg-panel-subtle text-[10px] uppercase tracking-widest text-ink-faint">
                        <th scope="col" className="py-2 px-3">Variable</th>
                        <th scope="col" className="py-2 px-3">Purpose</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-edge/70">
                      <tr>
                        <td className="py-2 px-3 text-primary">NF_RELAYS</td>
                        <td className="py-2 px-3 text-ink-dim">Comma-separated relay URLs (default: wss://relay.nostrface.co,wss://relay2.nostrface.co)</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 text-primary">NF_DISK_BUDGET</td>
                        <td className="py-2 px-3 text-ink-dim">Max disk cap for <code>nf pledge</code> (e.g. <code>50G</code>, <code>200G</code>, <code>1T</code>)</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 text-primary">NF_UPLOAD_LIMIT</td>
                        <td className="py-2 px-3 text-ink-dim">Max BitTorrent upload rate (e.g. <code>5M</code>, <code>10M</code>)</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 text-primary">NF_DOWNLOAD_LIMIT</td>
                        <td className="py-2 px-3 text-ink-dim">Max BitTorrent download rate (e.g. <code>20M</code>, <code>50M</code>)</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 text-primary">NF_NSEC</td>
                        <td className="py-2 px-3 text-ink-dim">Signing key (nsec1… or 64-hex) for publish / import / scrape</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 text-primary">NF_TRUSTED_AUTHORS</td>
                        <td className="py-2 px-3 text-ink-dim">Comma-separated trusted publisher npub/hex keys for pull/seed</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 text-primary">NF_ENGINE</td>
                        <td className="py-2 px-3 text-ink-dim">Set to <code>none</code> to disable BitTorrent and use WebSeeds only</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 text-primary">HF_TOKEN</td>
                        <td className="py-2 px-3 text-ink-dim">Optional Hugging Face token for gated repos &amp; flat WebSeeds</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </Panel>
    </main>
  );
}
