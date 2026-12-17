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
import { useT } from "../lib/i18n";

interface StarterModel {
  ramTierKey: string;
  ramTone: "verified" | "info" | "wot";
  name?: string;
  nameKey?: string;
  repoId: string;
  fileToPick: string;
  fileToPickKey?: string;
  downloadSize: string;
  summaryKey: string;
  bestForKey: string;
}

const STARTER_PACK: StarterModel[] = [
  {
    ramTierKey: "shell.beginner.ram.tiny",
    ramTone: "verified",
    nameKey: "shell.beginner.name.tiny",
    repoId: "Qwen/Qwen3-0.6B-GGUF",
    fileToPick: "Qwen3-0.6B-Q8_0.gguf",
    downloadSize: "0.6 GB",
    summaryKey: "shell.beginner.summary.tiny",
    bestForKey: "shell.beginner.best.tiny",
  },
  {
    ramTierKey: "shell.beginner.ram.basic",
    ramTone: "verified",
    name: "Qwen3 1.7B",
    repoId: "Qwen/Qwen3-1.7B-GGUF",
    fileToPick: "Qwen3-1.7B-Q8_0.gguf",
    downloadSize: "1.8 GB",
    summaryKey: "shell.beginner.summary.basic",
    bestForKey: "shell.beginner.best.basic",
  },
  {
    ramTierKey: "shell.beginner.ram.sweet",
    ramTone: "info",
    name: "Qwen3 4B",
    repoId: "ISTA-DASLab/Qwen3-4B-GGUF-GSQ",
    fileToPick: "qwen3-4b-Q3_K_M.gguf",
    downloadSize: "2.1 GB",
    summaryKey: "shell.beginner.summary.sweet",
    bestForKey: "shell.beginner.best.sweet",
  },
  {
    ramTierKey: "shell.beginner.ram.recommended",
    ramTone: "info",
    name: "Gemma 4 E4B (Google)",
    repoId: "unsloth/gemma-4-E4B-it-qat-GGUF",
    fileToPick: "gemma-4-E4B-it-qat-UD-Q4_K_XL.gguf",
    downloadSize: "4.2 GB",
    summaryKey: "shell.beginner.summary.recommended",
    bestForKey: "shell.beginner.best.recommended",
  },
  {
    ramTierKey: "shell.beginner.ram.vision",
    ramTone: "info",
    nameKey: "shell.beginner.name.vision",
    repoId: "Qwen/Qwen3-VL-4B-Instruct-GGUF",
    fileToPick: "Pick one *Q4_K_M.gguf file",
    fileToPickKey: "shell.beginner.pick.vision",
    downloadSize: "~2.8 GB",
    summaryKey: "shell.beginner.summary.vision",
    bestForKey: "shell.beginner.best.vision",
  },
  {
    ramTierKey: "shell.beginner.ram.power",
    ramTone: "wot",
    nameKey: "shell.beginner.name.moe",
    repoId: "unsloth/gemma-4-26B-A4B-it-qat-GGUF",
    fileToPick: "Pick one *Q4_K*.gguf file",
    fileToPickKey: "shell.beginner.pick.power",
    downloadSize: "~15 GB",
    summaryKey: "shell.beginner.summary.power",
    bestForKey: "shell.beginner.best.power",
  },
];

interface ClientEntry {
  id: string;
  name?: string;
  nameKey?: string;
  license?: string;
  licenseKey?: string;
  os: string;
  terminalKey: string;
  summaryKey: string;
  url: string;
  badgeKey?: string;
}

const RUN_CLIENTS: ClientEntry[] = [
  {
    id: "kobold",
    name: "KoboldCpp",
    license: "AGPL-3.0",
    os: "Windows · macOS · Linux",
    terminalKey: "shell.beginner.zeroTerminal",
    badgeKey: "shell.beginner.badge.easiest",
    summaryKey: "shell.beginner.client.kobold",
    url: "https://github.com/LostRuins/koboldcpp/releases",
  },
  {
    id: "jan",
    name: "Jan",
    license: "AGPL-3.0",
    os: "Windows · macOS · Linux",
    terminalKey: "shell.beginner.zeroTerminal",
    badgeKey: "shell.beginner.badge.desktop",
    summaryKey: "shell.beginner.client.jan",
    url: "https://jan.ai/",
  },
  {
    id: "gpt4all",
    name: "GPT4All",
    license: "MIT",
    os: "Windows · macOS · Linux",
    terminalKey: "shell.beginner.zeroTerminal",
    summaryKey: "shell.beginner.client.gpt4all",
    url: "https://github.com/nomic-ai/gpt4all/releases",
  },
  {
    id: "ollama",
    name: "Ollama + Open WebUI",
    license: "MIT",
    os: "Windows · macOS · Linux",
    terminalKey: "shell.beginner.optionalTerminal",
    summaryKey: "shell.beginner.client.ollama",
    url: "https://github.com/open-webui/open-webui",
  },
  {
    id: "llama",
    name: "llama-server (llama.cpp)",
    license: "MIT",
    os: "Windows · macOS · Linux",
    terminalKey: "shell.beginner.optionalTerminal",
    summaryKey: "shell.beginner.client.llama",
    url: "https://github.com/ggml-org/llama.cpp/releases",
  },
];

const DOWNLOAD_CLIENTS: ClientEntry[] = [
  {
    id: "browser",
    nameKey: "shell.beginner.dl.browserName",
    licenseKey: "shell.beginner.builtIn",
    os: "Windows · macOS · Linux",
    terminalKey: "shell.beginner.zeroTerminal",
    badgeKey: "shell.beginner.badge.zeroApps",
    summaryKey: "shell.beginner.dl.browser",
    url: "/discover?format=gguf",
  },
  {
    id: "qbit",
    name: "qBittorrent",
    license: "GPL-2.0",
    os: "Windows · macOS · Linux",
    terminalKey: "shell.beginner.zeroTerminal",
    badgeKey: "shell.beginner.badge.largeFiles",
    summaryKey: "shell.beginner.dl.qbit",
    url: "https://www.qbittorrent.org/download",
  },
  {
    id: "transmission",
    name: "Transmission",
    license: "GPL-2.0",
    os: "macOS · Linux · Windows",
    terminalKey: "shell.beginner.zeroTerminal",
    summaryKey: "shell.beginner.dl.transmission",
    url: "https://transmissionbt.com/download",
  },
  {
    id: "nf",
    name: "NostrFace nf (nf-rs / nf-go)",
    license: "MIT",
    os: "Windows .exe · macOS · Linux",
    terminalKey: "shell.beginner.standaloneBinary",
    summaryKey: "shell.beginner.dl.nf",
    url: "/cli",
  },
];

export default function BeginnerToolkit() {
  const t = useT();
  return (
    <div className="space-y-6">
      {/* Section 1 — Curated Beginner Starter Pack */}
      <Panel className="p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-primary">
              <Laptop className="w-3.5 h-3.5" aria-hidden="true" />
              {t("shell.beginner.eyebrow")}
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
              {t("shell.beginner.title")}
            </h2>
            <p className="text-sm text-ink-dim leading-relaxed max-w-2xl">
              {t("shell.beginner.leadBefore")}
              <strong className="text-ink">.gguf</strong>
              {t("shell.beginner.leadMid")}
              <strong className="text-ink">{t("shell.beginner.files")}</strong>
              {t("shell.beginner.leadAfter")}
            </p>
          </div>
          <Link
            to="/discover?format=gguf"
            className="inline-flex items-center gap-1 rounded border border-edge-strong bg-panel-subtle px-2.5 py-1.5 font-mono text-[11px] font-semibold text-primary hover:border-primary transition-colors"
          >
            {t("shell.beginner.browse")}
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
                    {t(item.ramTierKey)}
                  </Badge>
                  <span className="font-mono text-[11px] font-semibold text-primary tabular-nums">
                    {item.downloadSize}
                  </span>
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-ink">{item.nameKey ? t(item.nameKey) : item.name}</h3>
                  <div className="font-mono text-[10px] text-ink-faint">{t(item.bestForKey)}</div>
                </div>
                <p className="text-xs text-ink-dim leading-relaxed">{t(item.summaryKey)}</p>
              </div>

              <div className="space-y-2 pt-2 border-t border-edge/70">
                <div className="rounded border border-edge bg-panel px-2.5 py-1.5 font-mono text-[10px] text-ink-dim">
                  <span className="text-ink-faint">{t("shell.beginner.fileToPick")}</span>
                  <span className="text-ink break-all">{item.fileToPickKey ? t(item.fileToPickKey) : item.fileToPick}</span>
                </div>
                <Link
                  to={`/${item.repoId}#files`}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-primary/50 bg-primary-tint/50 px-3 py-1.5 font-mono text-[11px] font-semibold text-primary hover:bg-primary hover:text-on-primary transition-colors"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  {t("shell.beginner.openFiles")}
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
            {t("shell.beginner.runEyebrow")}
          </div>
          <h2 className="font-display text-xl font-bold text-ink">
            {t("shell.beginner.runTitle")}
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed max-w-2xl">
            {t("shell.beginner.runBefore")}
            <code className="text-ink">.gguf</code>
            {t("shell.beginner.runMid")}
            <code className="text-ink">.gguf</code>
            {t("shell.beginner.runAfter")}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {RUN_CLIENTS.map((c) => (
            <a
              key={c.id}
              href={c.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group rounded-lg border border-edge bg-panel-subtle p-4 flex flex-col justify-between gap-2.5 hover:border-primary transition-colors"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-display text-base font-bold text-ink group-hover:text-primary transition-colors">
                      {c.nameKey ? t(c.nameKey) : c.name}
                    </span>
                    <span className="rounded border border-edge-strong bg-panel px-1.5 py-0.5 font-mono text-[10px] text-ink-dim">
                      {c.licenseKey ? t(c.licenseKey) : c.license}
                    </span>
                    {c.badgeKey && <Badge tone="verified">{t(c.badgeKey)}</Badge>}
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-ink-faint group-hover:text-primary shrink-0" aria-hidden="true" />
                </div>
                <div className="flex items-center gap-2 flex-wrap font-mono text-[10px] text-ink-faint">
                  <span>{c.os}</span>
                  <span>·</span>
                  <span className={c.terminalKey === "shell.beginner.zeroTerminal" ? "text-ok font-semibold" : "text-info"}>
                    {t(c.terminalKey)}
                  </span>
                </div>
                <p className="text-xs text-ink-dim leading-relaxed">{t(c.summaryKey)}</p>
              </div>
            </a>
          ))}
        </div>

        <div className="rounded border border-edge bg-panel-subtle px-3.5 py-2.5 flex items-start gap-2.5 font-mono text-[11px] text-ink-dim">
          <ShieldCheck className="w-4 h-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong className="text-ink">{t("shell.beginner.noteLead")}</strong>
            {t("shell.beginner.noteBody")}
          </span>
        </div>
      </Panel>

      {/* Section 3 — Open-Source Downloaders (Zero Terminal + Optional nf) */}
      <Panel className="p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-info">
            <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
            {t("shell.beginner.dlEyebrow")}
          </div>
          <h2 className="font-display text-xl font-bold text-ink">
            {t("shell.beginner.dlTitle")}
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed max-w-2xl">
            {t("shell.beginner.dlBefore")}
            <code className="text-ink">nf</code>
            {t("shell.beginner.dlAfter")}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {DOWNLOAD_CLIENTS.map((c) => {
            const isInternal = c.url.startsWith("/");
            const clientName = c.nameKey ? t(c.nameKey) : c.name;
            const cardInner = (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-display text-base font-bold text-ink group-hover:text-primary transition-colors">
                      {clientName}
                    </span>
                    <span className="rounded border border-edge-strong bg-panel px-1.5 py-0.5 font-mono text-[10px] text-ink-dim">
                      {c.licenseKey ? t(c.licenseKey) : c.license}
                    </span>
                    {c.badgeKey && <Badge tone="info">{t(c.badgeKey)}</Badge>}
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
                  <span className={c.terminalKey === "shell.beginner.zeroTerminal" ? "text-ok font-semibold" : "text-info"}>
                    {t(c.terminalKey)}
                  </span>
                </div>
                <p className="text-xs text-ink-dim leading-relaxed">{t(c.summaryKey)}</p>
              </div>
            );
            return isInternal ? (
              <Link
                key={c.id}
                to={c.url}
                className="group rounded-lg border border-edge bg-panel-subtle p-4 hover:border-primary transition-colors"
              >
                {cardInner}
              </Link>
            ) : (
              <a
                key={c.id}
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
