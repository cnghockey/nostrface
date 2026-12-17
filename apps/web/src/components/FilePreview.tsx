/**
 * Client-side SHA-256 verified Model Card (README.md) and Code/Config File Preview.
 *
 * Security & privacy:
 * - Zero raw HTML / dangerouslySetInnerHTML: Markdown is parsed into pure React elements.
 * - Strictly disabled on Tor `.onion` hosts so zero clearnet requests ever leak.
 * - Fetches raw file bytes through our edge-cached `/api/file-preview` proxy (allowlisted to
 *   huggingface.co /resolve/, capped at 512 KiB) and computes WebCrypto SHA-256 in-browser
 *   against the publisher's signed kind:2003 file hash.
 */
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import type { ParsedModelEvent } from "@nostrface/core";
import type { CatalogIndex } from "../lib/feed";
import { Badge, Button, LoadingLine } from "./ui";
import { humanSize, shellQuote } from "../lib/format";
import { t as tr, tCount, useT } from "../lib/i18n";
import { detectSyntaxLang, highlightLine } from "../lib/syntax";

export const MAX_PREVIEW_BYTES = 524_288; // 512 KiB
const MAX_MARKDOWN_CHARS = 128_000;
const MAX_MARKDOWN_LINES = 2_500;
const MAX_CELL_DEPTH = 16;

/** Linear-time GFM table separator check (avoids overlapping quantifier backtracking). */
function isGfmTableSeparator(line: string): boolean {
  if (line.length === 0 || line.length > 2000) return false;
  let hasPipe = false;
  let hasDash = false;
  for (let idx = 0; idx < line.length; idx++) {
    const ch = line.charCodeAt(idx);
    if (ch === 124) {
      hasPipe = true;
    } else if (ch === 45) {
      hasDash = true;
    } else if (ch !== 58 && ch !== 32 && ch !== 9) {
      return false;
    }
  }
  return hasPipe && hasDash;
}

const PREVIEW_EXTS = new Set([
  ".md",
  ".markdown",
  ".txt",
  ".json",
  ".jsonl",
  ".yaml",
  ".yml",
  ".toml",
  ".py",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".sh",
  ".bash",
  ".jinja",
  ".jinja2",
  ".j2",
  ".cfg",
  ".ini",
  ".conf",
  ".csv",
  ".tsv",
  ".c",
  ".cpp",
  ".h",
  ".rs",
  ".go",
]);

const PREVIEW_NAMES = new Set([
  "readme",
  "license",
  "notice",
  "dockerfile",
  "modelfile",
  "makefile",
  ".gitattributes",
]);

export function isOnionBrowser(): boolean {
  return typeof window !== "undefined" && window.location.hostname.toLowerCase().endsWith(".onion");
}

export function isPreviewableFile(name: string, size: number): boolean {
  if (size <= 0 || size > MAX_PREVIEW_BYTES) return false;
  const base = (name.split("/").pop() ?? name).toLowerCase();
  if (PREVIEW_NAMES.has(base)) return true;
  const dot = base.lastIndexOf(".");
  if (dot === -1) return false;
  return PREVIEW_EXTS.has(base.slice(dot));
}

export function resolvePreviewUrl(m: ParsedModelEvent, fileName: string): string | null {
  const encPath = fileName
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");

  // Prefer pinned flat HF webseed published directly on the signed kind:2003 event
  for (const w of m.webSeedEntries) {
    if (!w.flat) continue;
    try {
      const u = new URL(w.url);
      if ((u.hostname === "huggingface.co" || u.hostname === "hf.co") && u.pathname.includes("/resolve/")) {
        const base = w.url.endsWith("/") ? w.url : w.url + "/";
        return base + encPath;
      }
    } catch {
      /* ignore invalid */
    }
  }

  // Fallback to canonical HF resolve URL using event revision (or main)
  if (/^[^/\s]+\/[^/\s]+$/.test(m.modelId)) {
    const prefix = m.type === "dataset" ? `datasets/${m.modelId}` : m.modelId;
    const rev = m.revision && /^[0-9a-f]{7,40}$/i.test(m.revision) ? m.revision : "main";
    return `https://huggingface.co/${prefix}/resolve/${rev}/${encPath}`;
  }
  return null;
}

export interface PreviewState {
  status: "loading" | "ready" | "error" | "onion-blocked";
  text?: string;
  byteLength?: number;
  shaStatus?: "matched" | "mismatch" | "unpinned";
  actualSha256?: string;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
}

function fill(template: string, slots: Record<string, ReactNode>): ReactNode {
  return template.split(/(\{[a-zA-Z0-9_]+\})/g).map((part, i) => {
    const slot = /^\{([a-zA-Z0-9_]+)\}$/.exec(part);
    if (slot && Object.prototype.hasOwnProperty.call(slots, slot[1])) {
      return <Fragment key={i}>{slots[slot[1]]}</Fragment>;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function previewMessage(
  state: PreviewState,
  translate: (key: string, vars?: Record<string, string | number>) => string,
): string {
  if (state.errorKey) return translate(state.errorKey, state.errorVars);
  return state.error ?? "";
}

const memoryPreviewCache = new Map<string, PreviewState>();

async function sha256HexBrowser(buf: ArrayBuffer): Promise<string | null> {
  if (typeof crypto === "undefined" || !crypto.subtle) return null;
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function fetchVerifiedPreview(
  hfUrl: string,
  expectedSha256?: string,
): Promise<PreviewState> {
  if (isOnionBrowser()) {
    return { status: "onion-blocked" };
  }
  const cacheKey = `${hfUrl}::${expectedSha256 ?? ""}`;
  const hit = memoryPreviewCache.get(cacheKey);
  if (hit) return hit;

  try {
    const endpoint = import.meta.env.DEV
      ? hfUrl
      : `/api/file-preview?url=${encodeURIComponent(hfUrl)}`;
    const res = await fetch(endpoint);
    if (!res.ok) {
      if (res.status === 404) return { status: "error", errorKey: "detail.preview.notFound" };
      if (res.status === 413) return { status: "error", errorKey: "detail.preview.tooBig" };
      return {
        status: "error",
        errorKey: "detail.preview.http",
        errorVars: { status: res.status },
      };
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_PREVIEW_BYTES) {
      return { status: "error", errorKey: "detail.preview.tooBig" };
    }
    const text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
    let shaStatus: "matched" | "mismatch" | "unpinned" = "unpinned";
    let actualSha256: string | undefined;
    if (expectedSha256 && /^[0-9a-f]{64}$/i.test(expectedSha256)) {
      const actual = await sha256HexBrowser(buf);
      if (actual) {
        actualSha256 = actual;
        shaStatus = actual.toLowerCase() === expectedSha256.toLowerCase() ? "matched" : "mismatch";
      }
    }
    const state: PreviewState = {
      status: "ready",
      text,
      byteLength: buf.byteLength,
      shaStatus,
      actualSha256,
    };
    memoryPreviewCache.set(cacheKey, state);
    return state;
  } catch (err) {
    if (err instanceof Error && err.message) return { status: "error", error: err.message };
    return { status: "error", errorKey: "detail.preview.network" };
  }
}

/** Strip YAML frontmatter (`--- ... ---`) commonly found at the top of HF README.md files. */
function stripFrontmatter(md: string): { frontmatter: Record<string, string>; body: string } {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { frontmatter: {}, body: md };
  const fm: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/);
    if (kv && !kv[2].startsWith("[") && !kv[2].startsWith("{")) {
      fm[kv[1]] = kv[2].replace(/^["']|["']$/g, "").trim();
    }
  }
  return { frontmatter: fm, body: md.slice(m[0].length) };
}

export interface MarkdownLinkContext {
  currentModel?: ParsedModelEvent;
  catalog?: CatalogIndex;
  onSelectFile?: (file: { name: string; size: number; sha256?: string }) => void;
}

const HF_HOSTS = new Set(["huggingface.co", "www.huggingface.co", "hf.co", "www.hf.co"]);
const HF_NON_REPO_PREFIXES = new Set([
  "docs",
  "blog",
  "spaces",
  "papers",
  "collections",
  "settings",
  "organizations",
  "join",
  "login",
  "pricing",
  "enterprise",
  "tasks",
  "models",
  "chat",
  "inference-endpoints",
  "posts",
  "learn",
  "course",
  "api",
  "new",
]);

const GENERIC_HF_LABEL_RE =
  /^(?:🤗\s*)?(?:hugging\s*face|hf(?:\s+(?:hub|repo|model|link|weights|checkpoint|dataset))?|🤗(?:\s+(?:download|model|weights|checkpoint|dataset|hub|repo))?)(?:\s+(?:hub|repo|model|link|weights|checkpoint|dataset))?$/i;

function isGenericHfLabel(rawLabel: string): boolean {
  const cleaned = rawLabel.replace(/[*_`~]/g, "").trim();
  return GENERIC_HF_LABEL_RE.test(cleaned);
}

type ResolvedLink =
  | { kind: "internal"; to: string; label: string; isBrandLabel: boolean; title: string }
  | { kind: "file"; file: { name: string; size: number; sha256?: string }; label: string }
  | { kind: "external"; href: string; label: string; isHfFallback: boolean }
  | { kind: "text"; label: string };

function findModelFile(
  model: ParsedModelEvent | undefined,
  rawPath: string,
  previewableOnly = true,
): { name: string; size: number; sha256?: string } | null {
  if (!model) return null;
  let cleaned = rawPath.split(/[?#]/)[0].replace(/^\.\//, "").replace(/^\/+/, "");
  try {
    cleaned = decodeURIComponent(cleaned);
  } catch {
    /* keep raw */
  }
  if (!cleaned) return null;
  const exact = model.files.find((f) => f.name === cleaned);
  if (exact && (!previewableOnly || isPreviewableFile(exact.name, exact.size))) return exact;
  const lower = cleaned.toLowerCase();
  const ci = model.files.find((f) => f.name.toLowerCase() === lower);
  if (ci && (!previewableOnly || isPreviewableFile(ci.name, ci.size))) return ci;
  return null;
}

export function resolveMarkdownLink(
  href: string,
  rawLabel: string,
  ctx?: MarkdownLinkContext,
): ResolvedLink {
  const label = rawLabel.replace(/^\*\*|\*\*$/g, "").trim() || rawLabel;

  // Relative / non-HTTP links: allow previewing matching files in the current manifest
  if (!/^https?:\/\//i.test(href)) {
    if (/^(?:mailto:|#)/i.test(href)) return { kind: "text", label };
    const matchedFile = findModelFile(ctx?.currentModel, href, true);
    if (matchedFile && ctx?.onSelectFile) {
      return { kind: "file", file: matchedFile, label };
    }
    // Non-previewable relative file in current repo (e.g. a .gguf link) -> direct pinned WebSeed download
    const anyFile = findModelFile(ctx?.currentModel, href, false);
    if (anyFile && ctx?.currentModel && !isOnionBrowser()) {
      const dlUrl = resolvePreviewUrl(ctx.currentModel, anyFile.name);
      if (dlUrl) {
        return { kind: "external", href: `${dlUrl}?download=true`, label, isHfFallback: false };
      }
    }
    return { kind: "text", label };
  }

  let parsed: URL;
  try {
    parsed = new URL(href);
  } catch {
    return { kind: "text", label };
  }

  const host = parsed.hostname.toLowerCase();
  if (!HF_HOSTS.has(host)) {
    return { kind: "external", href, label, isHfFallback: false };
  }

  const segs = parsed.pathname.split("/").filter(Boolean);
  if (segs.length === 0) {
    return { kind: "external", href, label, isHfFallback: true };
  }

  const firstLower = segs[0].toLowerCase();
  if (HF_NON_REPO_PREFIXES.has(firstLower)) {
    return { kind: "external", href, label, isHfFallback: true };
  }

  // Parse datasets/<org>/<repo> or <org>/<repo> or <org>
  let org: string | null = null;
  let repo: string | null = null;
  let rest: string[] = [];

  if (firstLower === "datasets") {
    if (segs.length >= 3) {
      org = segs[1];
      repo = segs[2];
      rest = segs.slice(3);
    } else {
      return { kind: "external", href, label, isHfFallback: true };
    }
  } else if (segs.length >= 2) {
    org = segs[0];
    repo = segs[1];
    rest = segs.slice(2);
  } else {
    org = segs[0];
  }

  const catalog = ctx?.catalog;

  // Single-segment org link (e.g. https://huggingface.co/deepseek-ai)
  if (org && !repo) {
    if (catalog?.orgs.has(org.toLowerCase())) {
      const generic = isGenericHfLabel(label);
      return {
        kind: "internal",
        to: `/search?q=${encodeURIComponent(org)}`,
        label: generic ? "NostrFace" : label,
        isBrandLabel: generic,
        title: tr("detail.link.browseOrg", { org }),
      };
    }
    return { kind: "external", href, label, isHfFallback: true };
  }

  if (!org || !repo) {
    return { kind: "external", href, label, isHfFallback: true };
  }

  const repoId = `${org}/${repo}`;
  const repoIdLower = repoId.toLowerCase();
  const repoLower = repo.toLowerCase();

  // Individual file link (blob / raw / resolve): never collapse to repo page
  if (rest.length >= 3 && (rest[0] === "blob" || rest[0] === "raw" || rest[0] === "resolve")) {
    const filePath = rest.slice(2).join("/");
    if (ctx?.currentModel && ctx.currentModel.modelId.toLowerCase() === repoIdLower) {
      // Previewable text/code file in current manifest -> inline SHA-256 verified viewer
      const previewable = findModelFile(ctx.currentModel, filePath, true);
      if (previewable && ctx.onSelectFile) {
        return { kind: "file", file: previewable, label };
      }
      // Binary/weight file (e.g. .gguf) in current manifest -> pin to signed revision download URL
      const weightFile = findModelFile(ctx.currentModel, filePath, false);
      if (weightFile) {
        const pinnedUrl = resolvePreviewUrl(ctx.currentModel, weightFile.name);
        if (pinnedUrl) {
          return {
            kind: "external",
            href: `${pinnedUrl}?download=true`,
            label,
            isHfFallback: false,
          };
        }
      }
    }
    return { kind: "external", href, label, isHfFallback: false };
  }

  // Only rewrite repo-root or tree links; keep discussions/community/other subpages external
  if (rest.length > 0 && rest[0] !== "tree") {
    return { kind: "external", href, label, isHfFallback: true };
  }

  const generic = isGenericHfLabel(label);

  // 1. Exact org/repo match in NostrFace catalog -> direct /model/<infohash>
  const exactHit = catalog?.byModelId.get(repoIdLower);
  if (exactHit) {
    return {
      kind: "internal",
      to: `/model/${exactHit.infoHashHex}`,
      label: generic ? "NostrFace" : label,
      isBrandLabel: generic,
      title: tr("detail.link.openModel", { model: exactHit.modelId }),
    };
  }

  // 2. Exact repo-name match under a different org (e.g. community mirror)
  const sameRepoHits = catalog?.byRepoName.get(repoLower);
  if (sameRepoHits && sameRepoHits.length === 1) {
    return {
      kind: "internal",
      to: `/model/${sameRepoHits[0].infoHashHex}`,
      label: generic ? "NostrFace" : label,
      isBrandLabel: generic,
      title: tr("detail.link.openModel", { model: sameRepoHits[0].modelId }),
    };
  }

  // 3. Variant / quantized / sibling match in catalog -> in-site /search?q=<repo>
  if (
    catalog &&
    repoLower.length >= 3 &&
    catalog.allModelIds.some((id) => id.includes(repoLower))
  ) {
    return {
      kind: "internal",
      to: `/search?q=${encodeURIComponent(repo)}`,
      label: generic ? "NostrFace" : label,
      isBrandLabel: generic,
      title: tr("detail.link.searchVariants", { repo }),
    };
  }

  // 4. Not yet archived on NostrFace -> keep external HF link with subtle indicator
  return { kind: "external", href, label, isHfFallback: true };
}

/** Render inline markdown tokens safely (bold, inline code, in-site & https:// links). */
function renderInline(text: string, ctx?: MarkdownLinkContext): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|!?\[[^\]]+\]\(([^\s)]+)\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let k = 0;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const tok = match[0];
    if (tok.startsWith("`")) {
      nodes.push(
        <code
          key={k++}
          className="rounded border border-edge bg-panel-subtle px-1 py-0.5 font-mono text-[11px] text-primary"
        >
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith("**")) {
      nodes.push(
        <strong key={k++} className="font-semibold text-ink">
          {tok.slice(2, -2)}
        </strong>,
      );
    } else if (tok.startsWith("!")) {
      // Skip external markdown images (privacy/Tor-safe; zero third-party requests)
    } else if (tok.startsWith("[")) {
      const label = tok.slice(1, tok.indexOf("]("));
      const href = match[2];
      const resolved = resolveMarkdownLink(href, label, ctx);

      if (resolved.kind === "internal") {
        nodes.push(
          <Link
            key={k++}
            to={resolved.to}
            title={resolved.title}
            className="inline-flex items-center gap-1 text-primary hover:underline break-words font-medium"
          >
            {resolved.isBrandLabel && (
              <span
                className="inline-block w-1.5 h-1.5 rounded-full bg-primary shrink-0"
                aria-hidden="true"
              />
            )}
            <span>{resolved.label}</span>
          </Link>,
        );
      } else if (resolved.kind === "file") {
        nodes.push(
          <button
            key={k++}
            type="button"
            onClick={() => ctx?.onSelectFile?.(resolved.file)}
            title={tr("detail.link.inspectFile", { name: resolved.file.name })}
            className="inline-flex items-center gap-1 text-primary hover:underline break-words cursor-pointer font-mono"
          >
            <Code2 className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>{resolved.label}</span>
          </button>,
        );
      } else if (resolved.kind === "external") {
        nodes.push(
          <a
            key={k++}
            href={resolved.href}
            target="_blank"
            rel="noopener noreferrer"
            title={resolved.isHfFallback ? tr("detail.link.hfFallback") : undefined}
            className={
              resolved.isHfFallback
                ? "inline-flex items-center gap-1 text-ink-dim hover:text-ink hover:underline break-words"
                : "inline-flex items-center gap-1 text-primary hover:underline break-words"
            }
          >
            <span>{resolved.label}</span>
            <ExternalLink className="w-2.5 h-2.5 opacity-60 shrink-0" aria-hidden="true" />
          </a>,
        );
      } else {
        nodes.push(resolved.label);
      }
    }
    last = match.index + tok.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function renderResolvedLinkNode(
  resolved: ResolvedLink,
  key: number,
  ctx?: MarkdownLinkContext,
): ReactNode {
  if (resolved.kind === "internal") {
    return (
      <Link
        key={key}
        to={resolved.to}
        title={resolved.title}
        className="inline-flex items-center gap-1 text-primary hover:underline break-words font-medium"
      >
        {resolved.isBrandLabel && (
          <span
            className="inline-block w-1.5 h-1.5 rounded-full bg-primary shrink-0"
            aria-hidden="true"
          />
        )}
        <span>{resolved.label}</span>
      </Link>
    );
  }
  if (resolved.kind === "file") {
    return (
      <button
        key={key}
        type="button"
        onClick={() => ctx?.onSelectFile?.(resolved.file)}
        title={tr("detail.link.inspectFile", { name: resolved.file.name })}
        className="inline-flex items-center gap-1 text-primary hover:underline break-words cursor-pointer font-mono"
      >
        <Code2 className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{resolved.label}</span>
      </button>
    );
  }
  if (resolved.kind === "external") {
    return (
      <a
        key={key}
        href={resolved.href}
        target="_blank"
        rel="noopener noreferrer"
        title={resolved.isHfFallback ? tr("detail.link.hfFallback") : undefined}
        className={
          resolved.isHfFallback
            ? "inline-flex items-center gap-1 text-ink-dim hover:text-ink hover:underline break-words"
            : "inline-flex items-center gap-1 text-primary hover:underline break-words"
        }
      >
        <span>{resolved.label}</span>
        <ExternalLink className="w-2.5 h-2.5 opacity-60 shrink-0" aria-hidden="true" />
      </a>
    );
  }
  return resolved.label;
}

/** Recursively render safe inline children of an HTML table cell parsed via inert DOMParser. */
function renderSafeCellChildren(
  el: Element,
  ctx?: MarkdownLinkContext,
  depth = 0,
): ReactNode[] {
  if (depth > MAX_CELL_DEPTH) {
    const txt = el.textContent ?? "";
    return txt ? [txt] : [];
  }
  const out: ReactNode[] = [];
  let k = 0;
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === 3) {
      const txt = child.textContent ?? "";
      if (txt) out.push(...renderInline(txt, ctx));
    } else if (child.nodeType === 1) {
      const c = child as Element;
      const tag = c.tagName.toLowerCase();
      if (tag === "br") {
        out.push(<br key={`br-${k++}`} />);
      } else if (tag === "strong" || tag === "b") {
        out.push(
          <strong key={`b-${k++}`} className="font-semibold text-ink">
            {renderSafeCellChildren(c, ctx, depth + 1)}
          </strong>,
        );
      } else if (tag === "em" || tag === "i") {
        out.push(
          <em key={`i-${k++}`} className="italic">
            {renderSafeCellChildren(c, ctx, depth + 1)}
          </em>,
        );
      } else if (tag === "code") {
        out.push(
          <code
            key={`c-${k++}`}
            className="rounded border border-edge bg-panel-subtle px-1 py-0.5 font-mono text-[11px] text-primary"
          >
            {c.textContent ?? ""}
          </code>,
        );
      } else if (tag === "a") {
        const href = c.getAttribute("href") ?? "";
        const label = (c.textContent ?? "").trim() || href;
        const resolved = resolveMarkdownLink(href, label, ctx);
        out.push(renderResolvedLinkNode(resolved, k++, ctx));
      } else if (tag === "sub") {
        out.push(<sub key={`sub-${k++}`}>{c.textContent ?? ""}</sub>);
      } else if (tag === "sup") {
        out.push(<sup key={`sup-${k++}`}>{c.textContent ?? ""}</sup>);
      } else if (tag === "div" || tag === "p" || tag === "span" || tag === "small") {
        const inner = renderSafeCellChildren(c, ctx, depth + 1);
        if (inner.length > 0) {
          if (tag === "div" || tag === "p") {
            out.push(
              <div key={`d-${k++}`} className="leading-snug">
                {inner}
              </div>,
            );
          } else {
            out.push(<span key={`s-${k++}`}>{inner}</span>);
          }
        }
      }
    }
  }
  return out;
}

/** Parse an HTML <table> block into pure React elements (zero dangerouslySetInnerHTML). */
function renderHtmlTableBlock(
  html: string,
  key: number,
  ctx?: MarkdownLinkContext,
): ReactNode | null {
  if (typeof DOMParser === "undefined") return null;
  try {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const table = doc.querySelector("table");
    if (!table) return null;

    const headRows: Element[] = [];
    const bodyRows: Element[] = [];
    const directChildren = Array.from(table.children);

    for (const child of directChildren) {
      const tag = child.tagName.toLowerCase();
      if (tag === "thead") {
        headRows.push(...Array.from(child.querySelectorAll(":scope > tr")));
      } else if (tag === "tbody" || tag === "tfoot") {
        bodyRows.push(...Array.from(child.querySelectorAll(":scope > tr")));
      } else if (tag === "tr") {
        if (headRows.length === 0 && child.querySelector(":scope > th") && !child.querySelector(":scope > td")) {
          headRows.push(child);
        } else {
          bodyRows.push(child);
        }
      }
    }

    if (headRows.length === 0 && bodyRows.length === 0) return null;

    const clampSpan = (raw: string | null): number | undefined => {
      const n = Number(raw);
      return Number.isInteger(n) && n > 1 && n <= 20 ? n : undefined;
    };

    const renderTr = (tr: Element, rIdx: number, isHead: boolean) => {
      const cells = Array.from(tr.children).filter((c) => {
        const t = c.tagName.toLowerCase();
        return t === "th" || t === "td";
      });
      return (
        <tr key={rIdx} className={isHead ? "border-b border-edge bg-panel-subtle text-[10px] uppercase tracking-wider text-ink-faint" : "hover:bg-panel-elevated/40"}>
          {cells.map((cell, cIdx) => {
            const isTh = isHead || cell.tagName.toLowerCase() === "th";
            const colSpan = clampSpan(cell.getAttribute("colspan"));
            const rowSpan = clampSpan(cell.getAttribute("rowspan"));
            const content = renderSafeCellChildren(cell, ctx);
            if (isTh) {
              return (
                <th
                  key={cIdx}
                  colSpan={colSpan}
                  rowSpan={rowSpan}
                  className="py-2 px-3 font-semibold text-ink whitespace-nowrap"
                >
                  {content}
                </th>
              );
            }
            return (
              <td
                key={cIdx}
                colSpan={colSpan}
                rowSpan={rowSpan}
                className="py-2 px-3 text-ink-dim tabular-nums"
              >
                {content}
              </td>
            );
          })}
        </tr>
      );
    };

    return (
      <div key={key} className="table-wrapper rounded border border-edge my-3 overflow-x-auto">
        <table className="w-full text-left border-collapse font-mono text-xs">
          {headRows.length > 0 && (
            <thead>{headRows.map((tr, rIdx) => renderTr(tr, rIdx, true))}</thead>
          )}
          {bodyRows.length > 0 && (
            <tbody className="divide-y divide-edge/60">
              {bodyRows.map((tr, rIdx) => renderTr(tr, rIdx, false))}
            </tbody>
          )}
        </table>
      </div>
    );
  } catch {
    return null;
  }
}

/** Highlighted fenced code block inside SafeMarkdown with copy-to-clipboard. */
function FencedCodeBlock({ lang, codeLines }: { lang: string; codeLines: string[] }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const syntaxLang = useMemo(() => detectSyntaxLang(lang), [lang]);
  const raw = useMemo(() => codeLines.join("\n"), [codeLines]);
  const highlighted = useMemo(
    () => codeLines.map((ln) => highlightLine(ln, syntaxLang)),
    [codeLines, syntaxLang],
  );

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* denied */
    }
  };

  return (
    <div className="rounded border border-edge bg-panel-subtle overflow-hidden my-3">
      <div className="flex items-center justify-between gap-2 px-3 py-1 border-b border-edge bg-panel">
        <span className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
          {lang || t("detail.preview.langFallback")}
        </span>
        <button
          type="button"
          onClick={copyCode}
          className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-ink-faint hover:text-primary transition-colors cursor-pointer"
          aria-label={t("detail.preview.copyCodeAria")}
        >
          {copied ? <Check className="w-3 h-3 text-ok" /> : <Copy className="w-3 h-3" />}
          {copied ? t("detail.copied") : t("detail.copy")}
        </button>
      </div>
      <pre className="p-3 font-mono text-xs text-ink overflow-x-auto leading-relaxed">
        <code>
          {highlighted.map((nodes, idx) => (
            <span key={idx}>
              {nodes}
              {idx < highlighted.length - 1 ? "\n" : null}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}

/** Lightweight, 100% XSS-safe Markdown renderer (zero raw HTML injection). */
export function SafeMarkdown({
  text,
  linkContext,
}: {
  text: string;
  linkContext?: MarkdownLinkContext;
}) {
  const t = useT();
  const { body, truncated } = useMemo(() => {
    const capped =
      text.length > MAX_MARKDOWN_CHARS ? text.slice(0, MAX_MARKDOWN_CHARS) : text;
    const stripped = stripFrontmatter(capped);
    return {
      body: stripped.body,
      truncated: text.length > MAX_MARKDOWN_CHARS,
    };
  }, [text]);
  const { lines, lineTruncated } = useMemo(() => {
    const all = body.split(/\r?\n/);
    if (all.length > MAX_MARKDOWN_LINES) {
      return { lines: all.slice(0, MAX_MARKDOWN_LINES), lineTruncated: true };
    }
    return { lines: all, lineTruncated: false };
  }, [body]);

  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Safe HTML <table>...</table> block (common in frontier model Benchmark cards)
    if (/^\s*<table\b/i.test(line)) {
      const htmlLines: string[] = [line];
      let closed = /<\/table>/i.test(line);
      i++;
      while (i < lines.length && !closed) {
        htmlLines.push(lines[i]);
        if (/<\/table>/i.test(lines[i])) closed = true;
        i++;
      }
      const renderedTable = renderHtmlTableBlock(htmlLines.join("\n"), key, linkContext);
      if (renderedTable) {
        blocks.push(renderedTable);
        key++;
      }
      continue;
    }

    // Skip HTML comments
    if (/^\s*<!--/.test(line)) {
      let closed = /-->/.test(line);
      i++;
      while (i < lines.length && !closed) {
        if (/-->/.test(lines[i])) closed = true;
        i++;
      }
      continue;
    }

    // Skip raw HTML layout/badge tags so markdown stays clean
    if (
      /^\s*<\/?(div|p|img|a|br|hr|table|thead|tbody|tfoot|colgroup|col|caption|tr|td|th|details|summary|center|span|picture|source|figure|figcaption|h[1-6]|section|article|header|footer|style|script)\b/i.test(
        line,
      )
    ) {
      i++;
      continue;
    }

    // Fenced code block
    const fence = line.match(/^```([a-zA-Z0-9_+-]*)/);
    if (fence) {
      const lang = fence[1];
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(<FencedCodeBlock key={key++} lang={lang} codeLines={codeLines} />);
      continue;
    }

    // Headings
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      const lvl = heading[1].length;
      const content = heading[2].replace(/\s*#+\s*$/, "");
      const cls =
        lvl === 1
          ? "font-display text-xl font-bold text-ink mt-5 mb-2 pb-1.5 border-b border-edge"
          : lvl === 2
            ? "font-display text-lg font-bold text-ink mt-5 mb-2"
            : "font-display text-sm font-bold text-ink mt-4 mb-1.5";
      blocks.push(
        <div key={key++} className={cls}>
          {renderInline(content, linkContext)}
        </div>,
      );
      i++;
      continue;
    }

    // GFM Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isGfmTableSeparator(lines[i + 1])
    ) {
      const splitRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());
      const headers = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
        rows.push(splitRow(lines[i]));
        i++;
      }
      blocks.push(
        <div key={key++} className="table-wrapper rounded border border-edge my-3">
          <table className="w-full text-left border-collapse font-mono text-xs">
            <thead>
              <tr className="border-b border-edge bg-panel-subtle text-[10px] uppercase tracking-wider text-ink-faint">
                {headers.map((h, idx) => (
                  <th key={idx} className="py-2 px-3">
                    {renderInline(h, linkContext)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-edge/60">
              {rows.map((r, rIdx) => (
                <tr key={rIdx}>
                  {r.map((cell, cIdx) => (
                    <td key={cIdx} className="py-2 px-3 text-ink-dim">
                      {renderInline(cell, linkContext)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={key++} className="list-disc list-inside space-y-1 text-sm text-ink-dim my-2.5 pl-1">
          {items.map((it, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(it, linkContext)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Blockquote
    if (line.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) {
        quoteLines.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={key++}
          className="border-l-2 border-primary/60 pl-3 py-1 my-2.5 text-sm text-ink-dim italic"
        >
          {renderInline(quoteLines.join(" "), linkContext)}
        </blockquote>,
      );
      continue;
    }

    if (line.trim() === "") {
      i++;
      continue;
    }

    // Paragraph (coalesce consecutive plain lines)
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#{1,4}\s|```|\s*[-*+]\s|>|\s*<\/?(div|img|table|details)\b)/i.test(lines[i])
    ) {
      para.push(lines[i].trim());
      i++;
    }
    if (para.length > 0) {
      blocks.push(
        <p key={key++} className="text-sm text-ink-dim leading-relaxed my-2">
          {renderInline(para.join(" "), linkContext)}
        </p>,
      );
    }
  }

  return (
    <div className="max-w-none">
      {blocks}
      {(truncated || lineTruncated) && (
        <p className="mt-3 font-mono text-[11px] text-ink-faint border-t border-edge pt-2">
          {t("detail.preview.truncated", {
            chars: MAX_MARKDOWN_CHARS.toLocaleString(),
            lines: MAX_MARKDOWN_LINES.toLocaleString(),
          })}
        </p>
      )}
    </div>
  );
}

function ShaBadge({ state }: { state: PreviewState }) {
  const t = useT();
  if (state.shaStatus === "matched") {
    return (
      <Badge tone="verified">
        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
        {t("detail.preview.shaMatched")}
      </Badge>
    );
  }
  if (state.shaStatus === "mismatch") {
    return (
      <Badge tone="danger">
        <AlertTriangle className="w-3 h-3" aria-hidden="true" />
        {t("detail.preview.shaMismatch")}
      </Badge>
    );
  }
  return <Badge tone="info">{t("detail.preview.unpinned")}</Badge>;
}

export interface PythonAuditFinding {
  line: number;
  severity: "high" | "medium" | "low";
  rule: string;
  label: string;
  snippet: string;
}

const PY_AUDIT_RULES: {
  rule: string;
  severity: "high" | "medium" | "low";
  label: string;
  re: RegExp;
  allow?: RegExp;
}[] = [
  {
    rule: "process-exec",
    severity: "high",
    label: "Shell / process execution",
    re: /\b(?:subprocess\.(?:run|Popen|call|check_call|check_output)|os\.(?:system|popen|exec[lv]p?e?|spawn[lv]p?e?)|pty\.spawn)\s*\(/,
  },
  {
    rule: "dynamic-exec",
    severity: "high",
    label: "Dynamic eval / exec",
    re: /(?:^|[^.\w])(?:eval|exec|__import__)\s*\(/,
  },
  {
    rule: "unsafe-deserialize",
    severity: "high",
    label: "Unsafe pickle / torch.load",
    re: /\b(?:pickle\.loads?|cPickle\.loads?|marshal\.loads?|dill\.loads?|cloudpickle\.loads?|torch\.load|yaml\.load)\s*\(/,
    allow: /(?:weights_only\s*=\s*True|Loader\s*=\s*(?:yaml\.)?SafeLoader|yaml\.safe_load)/,
  },
  {
    rule: "network-io",
    severity: "medium",
    label: "Network / HTTP call",
    re: /\b(?:urllib\.request|requests\.(?:get|post|put|delete|head|request|Session)|http\.client|socket\.(?:socket|create_connection)|httpx\.|aiohttp\.|ftplib\.|smtplib\.)/,
  },
  {
    rule: "destructive-fs",
    severity: "medium",
    label: "Destructive FS / sensitive path",
    re: /\bshutil\.rmtree\s*\(|(?:\/etc\/passwd|~\/\.ssh|\/root\/\.ssh|\.aws\/credentials)/,
  },
  {
    rule: "env-access",
    severity: "low",
    label: "Environment variable read",
    re: /\bos\.(?:environ|getenv)\b/,
  },
];

/**
 * Lightweight static red-flag scanner for Hugging Face `--trust-remote-code` Python files.
 * Skips pure `#` comment lines and deduplicates by (line, rule).
 */
export function auditPythonSource(code: string): PythonAuditFinding[] {
  const findings: PythonAuditFinding[] = [];
  const rawLines = code.split("\n");
  for (let i = 0; i < rawLines.length; i += 1) {
    const raw = rawLines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    // Strip inline trailing comment outside quotes (best-effort)
    const codePart = trimmed.replace(/\s+#.*$/, "");
    for (const r of PY_AUDIT_RULES) {
      if (r.re.test(codePart) && (!r.allow || !r.allow.test(codePart))) {
        findings.push({
          line: i + 1,
          severity: r.severity,
          rule: r.rule,
          label: r.label,
          snippet: trimmed.slice(0, 90),
        });
      }
    }
  }
  return findings;
}

/** Return previewable `.py` files from a model manifest (sorted alphabetically). */
export function findPreviewablePythonFiles(
  files: { name: string; size: number; sha256?: string }[],
): { name: string; size: number; sha256?: string }[] {
  return files
    .filter((f) => f.name.toLowerCase().endsWith(".py") && isPreviewableFile(f.name, f.size))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Inline SHA-256 verified code/config file viewer for the Files tab (with .py Security Audit). */
export function CodeFileViewer({
  model,
  file,
  onClose,
  onSelectFile,
}: {
  model: ParsedModelEvent;
  file: { name: string; size: number; sha256?: string };
  onClose: () => void;
  onSelectFile?: (file: { name: string; size: number; sha256?: string }) => void;
}) {
  const t = useT();
  const [state, setState] = useState<PreviewState>({ status: "loading" });
  const [prettyJson, setPrettyJson] = useState(true);
  const [copied, setCopied] = useState(false);

  const hfUrl = useMemo(() => resolvePreviewUrl(model, file.name), [model, file.name]);
  const isJson = file.name.toLowerCase().endsWith(".json");
  const isPython = file.name.toLowerCase().endsWith(".py");
  const syntaxLang = useMemo(() => detectSyntaxLang(file.name), [file.name]);
  const langLabel = syntaxLang === "plain" ? null : t(`detail.lang.${syntaxLang}`);
  const pyFiles = useMemo(() => findPreviewablePythonFiles(model.files), [model.files]);

  useEffect(() => {
    if (!hfUrl) {
      setState({ status: "error", errorKey: "detail.preview.noWebseed" });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    fetchVerifiedPreview(hfUrl, file.sha256).then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, [hfUrl, file.sha256]);

  const renderedText = useMemo(() => {
    if (state.status !== "ready" || !state.text) return "";
    if (isJson && prettyJson) {
      try {
        return JSON.stringify(JSON.parse(state.text), null, 2);
      } catch {
        return state.text;
      }
    }
    return state.text;
  }, [state, isJson, prettyJson]);

  const lines = useMemo(() => renderedText.split("\n"), [renderedText]);
  const highlightedLines = useMemo(
    () => lines.map((ln) => highlightLine(ln, syntaxLang)),
    [lines, syntaxLang],
  );
  const pyFindings = useMemo(
    () => (isPython && state.status === "ready" ? auditPythonSource(renderedText) : []),
    [isPython, state.status, renderedText],
  );
  const findingsByLine = useMemo(() => {
    const map = new Map<number, PythonAuditFinding[]>();
    for (const f of pyFindings) {
      const list = map.get(f.line) ?? [];
      list.push(f);
      map.set(f.line, list);
    }
    return map;
  }, [pyFindings]);

  const highCount = pyFindings.filter((f) => f.severity === "high").length;
  const medCount = pyFindings.filter((f) => f.severity === "medium").length;

  const jumpToLine = (lineNum: number) => {
    const el = document.getElementById(`nf-code-line-${lineNum}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(renderedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* denied */
    }
  };

  return (
    <div className="rounded border border-primary/40 bg-panel-subtle overflow-hidden">
      <div className="flex items-center justify-between gap-2 flex-wrap px-3.5 py-2.5 border-b border-edge bg-panel">
        <div className="flex items-center gap-2 min-w-0">
          <Code2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
          <span className="font-mono text-xs font-semibold text-ink truncate" title={file.name}>
            {file.name}
          </span>
          <span className="font-mono text-[11px] text-ink-faint shrink-0">
            {humanSize(file.size)}
          </span>
          {langLabel && (
            <span className="rounded border border-edge bg-panel-subtle px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink-faint shrink-0">
              {langLabel}
            </span>
          )}
          {state.status === "ready" && <ShaBadge state={state} />}
        </div>
        <div className="flex items-center gap-1.5">
          {isJson && state.status === "ready" && (
            <button
              type="button"
              onClick={() => setPrettyJson((v) => !v)}
              className="rounded border border-edge bg-panel-subtle px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-ink-dim hover:border-primary hover:text-primary cursor-pointer"
            >
              {prettyJson ? t("detail.preview.raw") : t("detail.preview.pretty")}
            </button>
          )}
          {state.status === "ready" && (
            <button
              type="button"
              onClick={copyText}
              className="inline-flex items-center gap-1 rounded border border-edge bg-panel-subtle px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-ink-dim hover:border-primary hover:text-primary cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3 text-ok" /> : <Copy className="w-3 h-3" />}
              {copied ? t("detail.copied") : t("detail.copy")}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center rounded border border-edge bg-panel-subtle p-1 text-ink-dim hover:border-edge-strong hover:text-ink cursor-pointer"
            aria-label={t("detail.preview.closeAria")}
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {isPython && pyFiles.length > 1 && onSelectFile && (
        <div className="flex items-center gap-1.5 flex-wrap px-3.5 py-2 border-b border-edge bg-panel/70 font-mono text-[11px]">
          <span className="text-[10px] uppercase tracking-widest text-ink-faint mr-1">
            {t("detail.preview.pythonFiles", { count: pyFiles.length })}
          </span>
          {pyFiles.map((pf) => {
            const active = pf.name === file.name;
            return (
              <button
                key={pf.name}
                type="button"
                onClick={() => onSelectFile(pf)}
                className={`rounded border px-2 py-0.5 transition-colors cursor-pointer ${
                  active
                    ? "border-primary bg-primary-tint text-primary font-semibold"
                    : "border-edge bg-panel-subtle text-ink-dim hover:border-primary hover:text-ink"
                }`}
              >
                {pf.name}
              </button>
            );
          })}
        </div>
      )}

      {state.status === "loading" && (
        <div className="p-4">
          <LoadingLine text={t("detail.preview.fetching", { name: file.name })} />
        </div>
      )}

      {state.status === "onion-blocked" && (
        <div className="p-4 font-mono text-xs text-ink-dim">
          {fill(t("detail.preview.onionFile"), {
            onion: <code className="text-ink">.onion</code>,
            cmd: <code className="text-primary">nf pull {shellQuote(model.modelId)}</code>,
          })}
        </div>
      )}

      {state.status === "error" && (
        <div className="p-4 font-mono text-xs text-warn">{previewMessage(state, t)}</div>
      )}

      {state.status === "ready" && (
        <>
          {state.shaStatus === "mismatch" && (
            <div className="px-3.5 py-2 bg-danger-tint border-b border-danger/40 font-mono text-[11px] text-danger">
              {t("detail.preview.mismatchWarn", {
                actual: state.actualSha256?.slice(0, 12) ?? "",
                expected: file.sha256?.slice(0, 12) ?? "",
              })}
            </div>
          )}
          {isPython && (
            <div
              className={`px-3.5 py-2.5 border-b font-mono text-[11px] space-y-2 ${
                highCount > 0
                  ? "bg-danger-tint/60 border-danger/40 text-danger"
                  : pyFindings.length > 0
                    ? "bg-warn-tint/60 border-warn/40 text-warn"
                    : "bg-ok-tint/50 border-ok/35 text-ok"
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  {pyFindings.length === 0 ? (
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  {pyFindings.length === 0
                    ? t("detail.preview.auditClean", { name: file.name })
                    : tCount("detail.preview.audit", pyFindings.length, {
                        high: highCount,
                        med: medCount,
                      })}
                </span>
                <span className="text-[10px] text-ink-dim">
                  {t("detail.preview.auditDisclaimer")}
                </span>
              </div>
              {pyFindings.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {pyFindings.slice(0, 10).map((f, i) => (
                    <button
                      key={`${f.line}-${f.rule}-${i}`}
                      type="button"
                      onClick={() => jumpToLine(f.line)}
                      className={`rounded border px-2 py-0.5 text-[10px] font-semibold cursor-pointer transition-colors ${
                        f.severity === "high"
                          ? "border-danger/50 bg-panel text-danger hover:bg-danger hover:text-on-primary"
                          : "border-warn/50 bg-panel text-warn hover:bg-warn hover:text-on-primary"
                      }`}
                      title={t("detail.preview.auditLine", { line: f.line, snippet: f.snippet })}
                    >
                      L{f.line} · {t(`detail.audit.rule.${f.rule}`)}
                    </button>
                  ))}
                  {pyFindings.length > 10 && (
                    <span className="text-[10px] text-ink-dim">
                      {t("detail.preview.auditMore", { count: pyFindings.length - 10 })}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="max-h-[460px] overflow-auto font-mono text-xs leading-relaxed">
            <table className="w-full border-collapse">
              <tbody>
                {highlightedLines.map((nodes, idx) => {
                  const lineFindings = findingsByLine.get(idx + 1);
                  const rowTint = lineFindings
                    ? lineFindings.some((f) => f.severity === "high")
                      ? "bg-danger-tint/45"
                      : "bg-warn-tint/45"
                    : "hover:bg-panel-elevated/40";
                  return (
                    <tr key={idx} id={`nf-code-line-${idx + 1}`} className={rowTint}>
                      <td className="select-none text-right pr-3 pl-3 py-0.5 text-ink-faint/60 border-r border-edge/50 align-top tabular-nums w-10">
                        {idx + 1}
                      </td>
                      <td className="pl-3 pr-4 py-0.5 text-ink whitespace-pre">
                        {nodes}
                        {lineFindings && (
                          <span className="ml-3 rounded border border-warn/40 bg-panel px-1.5 py-0.5 text-[10px] text-warn">
                            {lineFindings.map((f) => t(`detail.audit.rule.${f.rule}`)).join(" · ")}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

/** Model Card tab: renders signed Nostr event description + SHA-256 verified README.md + config quick-links. */
export function ModelCardViewer({
  model,
  catalog,
  onSelectFile,
}: {
  model: ParsedModelEvent;
  catalog?: CatalogIndex;
  onSelectFile: (file: { name: string; size: number; sha256?: string }) => void;
}) {
  const t = useT();
  const readmeFile = useMemo(
    () =>
      model.files.find(
        (f) => f.name.toLowerCase() === "readme.md" || f.name.toLowerCase().endsWith("/readme.md"),
      ) ?? null,
    [model.files],
  );

  const quickFiles = useMemo(() => {
    const priority = ["config.json", "tokenizer_config.json", "generation_config.json", "chat_template.jinja"];
    return model.files
      .filter((f) => isPreviewableFile(f.name, f.size) && f.name !== readmeFile?.name)
      .sort((a, b) => {
        const ai = priority.indexOf(a.name.toLowerCase());
        const bi = priority.indexOf(b.name.toLowerCase());
        if (ai !== -1 && bi !== -1) return ai - bi;
        if (ai !== -1) return -1;
        if (bi !== -1) return 1;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 5);
  }, [model.files, readmeFile]);

  const readmeUrl = useMemo(
    () => (readmeFile ? resolvePreviewUrl(model, readmeFile.name) : null),
    [model, readmeFile],
  );

  const [state, setState] = useState<PreviewState>(() =>
    readmeUrl ? { status: "loading" } : { status: "error", errorKey: "detail.card.noReadmeShort" },
  );

  useEffect(() => {
    if (!readmeFile || !readmeUrl) {
      setState({ status: "error", errorKey: "detail.card.noReadme" });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    fetchVerifiedPreview(readmeUrl, readmeFile.sha256).then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, [readmeFile, readmeUrl]);

  const signedContent = model.event.content?.trim();

  return (
    <div className="space-y-4">
      {/* Signed Nostr manifest summary */}
      {signedContent && (
        <div className="rounded border border-edge bg-panel-subtle p-4 space-y-1.5">
          <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
            {t("detail.card.signed")}
          </div>
          <p className="font-mono text-xs text-ink whitespace-pre-wrap leading-relaxed">
            {signedContent}
          </p>
        </div>
      )}

      {/* Quick config/code preview buttons */}
      {quickFiles.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
            {t("detail.card.inspect")}
          </span>
          {quickFiles.map((f) => (
            <button
              key={f.name}
              type="button"
              onClick={() => onSelectFile(f)}
              className="inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel-subtle px-2.5 py-1 font-mono text-[11px] text-ink hover:border-primary hover:text-primary transition-colors cursor-pointer"
            >
              <Code2 className="w-3 h-3 text-primary" aria-hidden="true" />
              {f.name}
            </button>
          ))}
        </div>
      )}

      {/* Verified README.md Model Card */}
      {readmeFile && (
        <div className="rounded border border-edge bg-panel-subtle overflow-hidden">
          <div className="flex items-center justify-between gap-2 flex-wrap px-4 py-2.5 border-b border-edge bg-panel">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-primary" aria-hidden="true" />
              <span className="font-mono text-xs font-semibold text-ink">{readmeFile.name}</span>
              <span className="font-mono text-[11px] text-ink-faint">
                {humanSize(readmeFile.size)}
              </span>
              {state.status === "ready" && <ShaBadge state={state} />}
            </div>
            <Button variant="ghost" size="sm" onClick={() => onSelectFile(readmeFile)}>
              <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
              {t("detail.card.viewRaw")}
            </Button>
          </div>

          <div className="p-4 sm:p-5">
            {state.status === "loading" && (
              <LoadingLine text={t("detail.card.fetchingReadme")} />
            )}
            {state.status === "onion-blocked" && (
              <p className="font-mono text-xs text-ink-dim">
                {fill(t("detail.card.onionReadme"), {
                  onion: <code className="text-ink">.onion</code>,
                })}
              </p>
            )}
            {state.status === "error" && (
              <p className="font-mono text-xs text-ink-faint">{previewMessage(state, t)}</p>
            )}
            {state.status === "ready" && state.text && (
              <SafeMarkdown
                text={state.text}
                linkContext={{ currentModel: model, catalog, onSelectFile }}
              />
            )}
          </div>
        </div>
      )}

      {!readmeFile && !signedContent && (
        <p className="font-mono text-xs text-ink-faint">
          {t("detail.card.empty")}
        </p>
      )}
    </div>
  );
}
