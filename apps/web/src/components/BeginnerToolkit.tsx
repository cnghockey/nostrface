/**
 * Zero-jargon Beginner Starter Pack & 100% Open-Source Offline Client Matrix
 * rendered on `/guides/beginners` (DOC-18).
 */
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Cpu,
  Download,
  ExternalLink,
  HardDrive,
  Laptop,
  MessageSquare,
  ShieldCheck,
} from "lucide-react";
import { Badge, Panel } from "./ui";

interface StarterModel {
  ramTier: string;
  ramTone: "verified" | "info" | "wot";
  name: string;
  repoId: string;
  fileToPick: string;
  downloadSize: string;
  summary: string;
  bestFor: string;
}

const STARTER_PACK: StarterModel[] = [
  {
    ramTier: "4 GB RAM · Any Old Laptop",
    ramTone: "verified",
    name: "Qwen3 0.6B (Tiny)",
    repoId: "Qwen/Qwen3-0.6B-GGUF",
    fileToPick: "Qwen3-0.6B-Q8_0.gguf",
    downloadSize: "0.6 GB",
    summary: "One tiny file. Downloads in seconds and runs offline on almost any laptop or older PC without a dedicated GPU.",
    bestFor: "First 2-minute test",
  },
  {
    ramTier: "4–8 GB RAM · Basic Laptop",
    ramTone: "verified",
    name: "Qwen3 1.7B",
    repoId: "Qwen/Qwen3-1.7B-GGUF",
    fileToPick: "Qwen3-1.7B-Q8_0.gguf",
    downloadSize: "1.8 GB",
    summary: "Single-file repo — no confusing choices. Fast everyday Q&A, summaries, and drafting completely offline.",
    bestFor: "Zero-confusion daily chat",
  },
  {
    ramTier: "8 GB RAM · Sweet Spot",
    ramTone: "info",
    name: "Qwen3 4B",
    repoId: "ISTA-DASLab/Qwen3-4B-GGUF-GSQ",
    fileToPick: "qwen3-4b-Q3_K_M.gguf",
    downloadSize: "2.1 GB",
    summary: "Noticeably smarter reasoning and coding while still leaving plenty of memory free on an 8 GB laptop.",
    bestFor: "Writing & coding on 8 GB",
  },
  {
    ramTier: "8–16 GB RAM · Recommended",
    ramTone: "info",
    name: "Gemma 4 E4B (Google)",
    repoId: "unsloth/gemma-4-E4B-it-qat-GGUF",
    fileToPick: "gemma-4-E4B-it-qat-UD-Q4_K_XL.gguf",
    downloadSize: "4.2 GB",
    summary: "Strong all-around assistant built for laptops. Open the Files tab and grab just that one 4.2 GB file.",
    bestFor: "Best overall 8–16 GB pick",
  },
  {
    ramTier: "8–16 GB RAM · Chat + Vision",
    ramTone: "info",
    name: "Qwen3-VL 4B (Sees Images)",
    repoId: "Qwen/Qwen3-VL-4B-Instruct-GGUF",
    fileToPick: "Pick one *Q4_K_M.gguf file",
    downloadSize: "~2.8 GB",
    summary: "Drop in a screenshot or photo and ask questions about it completely offline (supported in KoboldCpp & llama.cpp).",
    bestFor: "Offline image + text chat",
  },
  {
    ramTier: "16–32 GB RAM · Power Laptop",
    ramTone: "wot",
    name: "Gemma 4 26B-A4B (Fast MoE)",
    repoId: "unsloth/gemma-4-26B-A4B-it-qat-GGUF",
    fileToPick: "Pick one *Q4_K*.gguf file",
    downloadSize: "~15 GB",
    summary: "Big-model smarts at small-model speed — only 4B parameters activate per word, great on 16–32 GB Macs & PCs.",
    bestFor: "Heavy local reasoning",
  },
];

interface ClientEntry {
  name: string;
  license: string;
  os: string;
  noTerminal: boolean;
  summary: string;
  url: string;
  badge?: string;
}

const RUN_CLIENTS: ClientEntry[] = [
  {
    name: "KoboldCpp",
    license: "AGPL-3.0",
    os: "Windows · macOS · Linux",
    noTerminal: true,
    badge: "Easiest (No Install)",
    summary:
      "Single standalone file. Double-click it, pick your downloaded .gguf file, and a private chat UI opens straight in your browser.",
    url: "https://github.com/LostRuins/koboldcpp/releases",
  },
  {
    name: "Jan",
    license: "AGPL-3.0",
    os: "Windows · macOS · Linux",
    noTerminal: true,
    badge: "Best Desktop UI",
    summary:
      "Polished ChatGPT-style desktop app that works 100% offline with zero accounts. Import any local .gguf file via Settings → Local Models.",
    url: "https://jan.ai/",
  },
  {
    name: "GPT4All",
    license: "MIT",
    os: "Windows · macOS · Linux",
    noTerminal: true,
    summary:
      "Beginner-friendly offline desktop app with built-in LocalDocs so you can chat with your own PDFs and notes privately.",
    url: "https://github.com/nomic-ai/gpt4all/releases",
  },
  {
    name: "Ollama + Open WebUI",
    license: "MIT",
    os: "Windows · macOS · Linux",
    noTerminal: false,
    summary:
      "Local background engine paired with a full-featured browser interface. Ideal once you keep several models on disk.",
    url: "https://github.com/open-webui/open-webui",
  },
  {
    name: "llama-server (llama.cpp)",
    license: "MIT",
    os: "Windows · macOS · Linux",
    noTerminal: false,
    summary:
      "Ultra-fast reference engine with a built-in clean web chat at http://localhost:8080 (also launched automatically by nf run).",
    url: "https://github.com/ggml-org/llama.cpp/releases",
  },
];

const DOWNLOAD_CLIENTS: ClientEntry[] = [
  {
    name: "Your Web Browser (Direct)",
    license: "Built-in",
    os: "Windows · macOS · Linux",
    noTerminal: true,
    badge: "Zero Extra Apps",
    summary:
      "Open any model on NostrFace → click the Files tab → click Download on a single .gguf file. Works just like any normal download.",
    url: "/discover?format=gguf",
  },
  {
    name: "qBittorrent",
    license: "GPL-2.0",
    os: "Windows · macOS · Linux",
    noTerminal: true,
    badge: "Best for Large Files",
    summary:
      "Free, ad-free open-source BitTorrent app. Click BitTorrent → Magnet on a model page, then uncheck everything except the one .gguf file you want.",
    url: "https://www.qbittorrent.org/download",
  },
  {
    name: "Transmission",
    license: "GPL-2.0",
    os: "macOS · Linux · Windows",
    noTerminal: true,
    summary:
      "Minimal, lightweight open-source torrent app that handles BitTorrent downloads cleanly with selective file picking.",
    url: "https://transmissionbt.com/download",
  },
  {
    name: "NostrFace nf (nf-rs / nf-go)",
    license: "MIT",
    os: "Windows .exe · macOS · Linux",
    noTerminal: false,
    summary:
      "Our optional standalone tool (pre-built binaries for Win/Mac/Linux). Downloads, verifies SHA-256 checksums, and opens a browser chat at localhost:8080.",
    url: "/cli",
  },
];

export default function BeginnerToolkit() {
  return (
    <div className="space-y-6">
      {/* Section 1 — Curated Beginner Starter Pack */}
      <Panel className="p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-primary">
              <Laptop className="w-3.5 h-3.5" aria-hidden="true" />
              STARTER PACK // PICK BY YOUR COMPUTER&apos;S RAM
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
              6 Offline-Ready Starter Models (Real .gguf Files)
            </h2>
            <p className="text-sm text-ink-dim leading-relaxed max-w-2xl">
              Don&apos;t start with 400 GB server models. Pick one small <strong className="text-ink">.gguf</strong> file below that fits your laptop&apos;s memory — every link opens the model&apos;s{" "}
              <strong className="text-ink">Files</strong> tab so you can grab just that single file.
            </p>
          </div>
          <Link
            to="/discover?format=gguf"
            className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel-subtle px-2.5 py-1.5 font-mono text-[11px] font-semibold text-primary hover:border-primary transition-colors"
          >
            Browse all GGUF models
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {STARTER_PACK.map((item) => (
            <div
              key={item.repoId}
              className="rounded-lg border border-edge bg-panel-subtle p-4 flex flex-col justify-between gap-3 hover:border-primary/60 transition-colors"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <Badge tone={item.ramTone}>
                    <Cpu className="w-2.5 h-2.5" aria-hidden="true" />
                    {item.ramTier}
                  </Badge>
                  <span className="font-mono text-[11px] font-semibold text-primary tabular-nums">
                    {item.downloadSize}
                  </span>
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-ink">{item.name}</h3>
                  <div className="font-mono text-[10px] text-ink-faint">{item.bestFor}</div>
                </div>
                <p className="text-xs text-ink-dim leading-relaxed">{item.summary}</p>
              </div>

              <div className="space-y-2 pt-2 border-t border-edge/70">
                <div className="rounded border border-edge bg-panel px-2.5 py-1.5 font-mono text-[10px] text-ink-dim">
                  <span className="text-ink-faint">File to pick: </span>
                  <span className="text-ink break-all">{item.fileToPick}</span>
                </div>
                <Link
                  to={`/${item.repoId}#files`}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-primary/50 bg-primary-tint/50 px-3 py-1.5 font-mono text-[11px] font-semibold text-primary hover:bg-primary hover:text-on-primary transition-colors"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Open Files &amp; Download →
                </Link>
              </div>
            </div>
          ))}
        </div>
      </Panel>

      {/* Section 2 — 100% Open-Source & Offline Apps to RUN & CHAT */}
      <Panel className="p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-primary">
            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
            STEP A // OPEN-SOURCE OFFLINE APPS TO RUN YOUR MODEL
          </div>
          <h2 className="font-display text-xl font-bold text-ink">
            Fully Offline, Open-Source Chat Clients (Windows · macOS · Linux)
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed max-w-2xl">
            Downloading a <code className="text-ink">.gguf</code> file is like downloading a movie file — you just need a player to open it. Pick any open-source app below, point it at your <code className="text-ink">.gguf</code> file, and chat with your Wi-Fi completely turned off.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {RUN_CLIENTS.map((c) => (
            <a
              key={c.name}
              href={c.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group rounded-lg border border-edge bg-panel-subtle p-4 flex flex-col justify-between gap-2.5 hover:border-primary transition-colors"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-display text-base font-bold text-ink group-hover:text-primary transition-colors">
                      {c.name}
                    </span>
                    <span className="rounded border border-edge-strong bg-panel px-1.5 py-0.5 font-mono text-[10px] text-ink-dim">
                      {c.license}
                    </span>
                    {c.badge && <Badge tone="verified">{c.badge}</Badge>}
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-ink-faint group-hover:text-primary shrink-0" aria-hidden="true" />
                </div>
                <div className="flex items-center gap-2 flex-wrap font-mono text-[10px] text-ink-faint">
                  <span>{c.os}</span>
                  <span>·</span>
                  <span className={c.noTerminal ? "text-ok font-semibold" : "text-info"}>
                    {c.noTerminal ? "Zero Terminal" : "Optional Terminal"}
                  </span>
                </div>
                <p className="text-xs text-ink-dim leading-relaxed">{c.summary}</p>
              </div>
            </a>
          ))}
        </div>

        <div className="rounded border border-edge bg-panel-subtle px-3.5 py-2.5 flex items-start gap-2.5 font-mono text-[11px] text-ink-dim">
          <ShieldCheck className="w-4 h-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong className="text-ink">100% Open Source &amp; Offline:</strong> Every client above is open-source and runs completely offline with zero accounts. (LM Studio is also popular for beginners, but it is closed-source, so we list open-source apps first.)
          </span>
        </div>
      </Panel>

      {/* Section 3 — Open-Source Downloaders (Zero Terminal + Optional nf) */}
      <Panel className="p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-info">
            <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
            STEP B // DOWNLOAD CLIENTS (BROWSER, TORRENT, OR OPTIONAL NF)
          </div>
          <h2 className="font-display text-xl font-bold text-ink">
            How to Download Models Without Using a Terminal
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed max-w-2xl">
            For small starter files (0.6–5 GB), your regular web browser is all you need. For larger files or resumable peer-to-peer downloads, use any open-source torrent app or our standalone <code className="text-ink">nf</code> binary.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {DOWNLOAD_CLIENTS.map((c) => {
            const isInternal = c.url.startsWith("/");
            const cardInner = (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-display text-base font-bold text-ink group-hover:text-primary transition-colors">
                      {c.name}
                    </span>
                    <span className="rounded border border-edge-strong bg-panel px-1.5 py-0.5 font-mono text-[10px] text-ink-dim">
                      {c.license}
                    </span>
                    {c.badge && <Badge tone="info">{c.badge}</Badge>}
                  </div>
                  {isInternal ? (
                    <ArrowUpRight className="w-3.5 h-3.5 text-ink-faint group-hover:text-primary shrink-0" aria-hidden="true" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5 text-ink-faint group-hover:text-primary shrink-0" aria-hidden="true" />
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap font-mono text-[10px] text-ink-faint">
                  <span>{c.os}</span>
                  <span>·</span>
                  <span className={c.noTerminal ? "text-ok font-semibold" : "text-info"}>
                    {c.noTerminal ? "Zero Terminal" : "Standalone Win / Mac / Linux Binary"}
                  </span>
                </div>
                <p className="text-xs text-ink-dim leading-relaxed">{c.summary}</p>
              </div>
            );
            return isInternal ? (
              <Link
                key={c.name}
                to={c.url}
                className="group rounded-lg border border-edge bg-panel-subtle p-4 hover:border-primary transition-colors"
              >
                {cardInner}
              </Link>
            ) : (
              <a
                key={c.name}
                href={c.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group rounded-lg border border-edge bg-panel-subtle p-4 hover:border-primary transition-colors"
              >
                {cardInner}
              </a>
            );
          })}
        </div>
      </Panel>
    </div>
  );
}
