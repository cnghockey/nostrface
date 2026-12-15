/**
 * Visual How-To Guides data (`/guides` & `/guides/:slug`).
 * Shared between the Guides hub, guide detail views, CommandPalette, and tests.
 */

export type GuideCategory = "all" | "download" | "runtimes" | "seeding" | "nostr";

export interface GuideCommand {
  cmd: string;
  note?: string;
}

export interface GuideTab {
  id: string;
  label: string;
  description?: string;
  commands: GuideCommand[];
}

export interface GuideStep {
  title: string;
  body: string;
  commands?: GuideCommand[];
  tabs?: GuideTab[];
  callout?: {
    tone: "info" | "ok" | "warn";
    title: string;
    body: string;
  };
}

export interface GuideFlagRow {
  flag: string;
  description: string;
}

export interface GuideItem {
  slug: string;
  category: Exclude<GuideCategory, "all">;
  badge: string;
  readTime: string;
  title: string;
  summary: string;
  diagramCaption: string;
  highlights: string[];
  steps: GuideStep[];
  quickRefTitle?: string;
  quickRef?: GuideFlagRow[];
  cta: {
    label: string;
    to: string;
  };
}

export const GUIDE_CATEGORIES: { id: GuideCategory; label: string }[] = [
  { id: "all", label: "All Guides" },
  { id: "download", label: "Download & CLI" },
  { id: "runtimes", label: "Python, Ollama & vLLM" },
  { id: "seeding", label: "Seeding & Nodes" },
  { id: "nostr", label: "Nostr, Publish & Trust" },
];

export const GUIDES: GuideItem[] = [
  {
    slug: "quickstart",
    category: "download",
    badge: "Quickstart",
    readTime: "2 min",
    title: "Pull Any Open-Weight Model in 30 Seconds",
    summary:
      "Install the standalone Rust or Go binary (zero runtime deps), pull full safetensors or a single GGUF quant over BitTorrent v1+v2 + 8× parallel WebSeeds, and verify every byte against SHA-256.",
    diagramCaption:
      "One command resolves the signed kind:2003 event from Nostr relays, pulls from BitTorrent peers and stateless BEP-19 WebSeeds simultaneously, and resumes cleanly on interruptions.",
    highlights: ["Rust nf & Go nf-go", "8× Parallel WebSeed", "Single-Quant --include", "Auto-Resume"],
    steps: [
      {
        title: "1. Install the CLI (zero dependencies)",
        body: "Pick your preferred implementation — the standalone Rust binary (`nf`), the static Go binary (`nf-go`), Node (`@nostrface/cli`), or Docker. Every release is checksummed with `SHA256SUMS`.",
        tabs: [
          {
            id: "rust",
            label: "Rust nf (Recommended)",
            description: "Fast single binary (~19 MB) with 8-stream Range WebSeed, chunk bitmap resume, and libtorrent/P2P support.",
            commands: [
              {
                cmd: "curl -fsSL https://nostrface.co/install.sh | sh",
                note: "Installs ~/.local/bin/nf (macOS & Linux, x86_64 + ARM64) and verifies SHA-256.",
              },
              {
                cmd: "nf --version",
              },
            ],
          },
          {
            id: "go",
            label: "Go nf-go",
            description: "Zero-CGO static binary with native BitTorrent v1+v2 engine, parallel WebSeeds, and ~24 MB RAM footprint.",
            commands: [
              {
                cmd: "curl -fsSL https://nostrface.co/install-go.sh | sh",
                note: "Installs ~/.local/bin/nf-go with SHA-256 verification.",
              },
              {
                cmd: "nf-go --version",
              },
            ],
          },
          {
            id: "node",
            label: "Node / pnpm",
            description: "Reference TypeScript CLI with full NIP-35 publishing, local HF_ENDPOINT proxy, and relay tooling.",
            commands: [
              {
                cmd: "npx @nostrface/cli info deepseek-ai/DeepSeek-V4.1-Flash-1214",
                note: "Or install globally with npm i -g @nostrface/cli",
              },
            ],
          },
          {
            id: "docker",
            label: "Docker",
            description: "Run isolated pulls or long-lived seeders without installing anything on the host.",
            commands: [
              {
                cmd: "docker run --rm -v \"$PWD/models:/data\" ghcr.io/nostrface/nf pull Qwen/Qwen3.8-27B --out /data",
              },
            ],
          },
        ],
      },
      {
        title: "2. Pull a full repo, a single GGUF quant, or a direct infohash",
        body: "By default, `nf pull` queries Nostr relays for the signed `kind:2003` event, prefers the official verified publisher (`_@nostrface.co`) unless you pass `--author`, and pulls over P2P + parallel HTTP WebSeeds.",
        commands: [
          {
            cmd: "nf pull deepseek-ai/DeepSeek-V4.1-Flash-1214 --seed",
            note: "Pulls all verified shards and stays seeding to keep the swarm immortal.",
          },
          {
            cmd: 'nf pull unsloth/Qwen3.8-27B-GGUF --include "*Q4_K_M*"',
            note: "Download only the quant you want — skips 85–95% of unused files.",
          },
          {
            cmd: "nf pull <40-char-btih-or-64-char-btmh>",
            note: "Serverless lookup directly by BitTorrent v1 or v2 infohash.",
          },
        ],
      },
      {
        title: "3. Inspect, resume, or pull HTTPS-only behind strict firewalls",
        body: "Interrupted downloads preserve `.part.chunks` bitmaps so re-running `nf pull` resumes at the exact missing chunk without re-downloading verified files.",
        commands: [
          {
            cmd: "nf info deepseek-ai/DeepSeek-V4.1-Flash-1214",
            note: "Shows signed publisher, infohash v1/v2, total size, file list, and WebSeed URLs.",
          },
          {
            cmd: "nf pull deepseek-ai/DeepSeek-V4.1-Flash-1214 --no-p2p",
            note: "HTTPS-only mode via BEP-19 WebSeeds when UDP/BitTorrent ports are blocked.",
          },
        ],
        callout: {
          tone: "ok",
          title: "Zero wasted bandwidth on resume",
          body: "Verified files on disk are skipped immediately on re-run, and partial shards resume from their saved chunk bitmap.",
        },
      },
    ],
    quickRefTitle: "Essential CLI Flags",
    quickRef: [
      { flag: "--include <glob>", description: "Download only matching filenames (e.g. \"*Q4_K_M*\" or \"*.json\")." },
      { flag: "--seed", description: "Keep seeding to the BitTorrent swarm after verification completes." },
      { flag: "--no-p2p", description: "Use HTTPS BEP-19 WebSeeds only (ideal for restricted corporate/cloud networks)." },
      { flag: "--author <npub>", description: "Pin downloads strictly to releases signed by a specific Nostr publisher." },
      { flag: "--upload-limit 5M", description: "Cap outbound BitTorrent upload bandwidth cleanly." },
    ],
    cta: {
      label: "Browse Discover Catalog",
      to: "/discover",
    },
  },

  {
    slug: "python-hf",
    category: "runtimes",
    badge: "Python & ML",
    readTime: "3 min",
    title: "Drop-In HF_ENDPOINT for Transformers, vLLM & Diffusers",
    summary:
      "Point existing Python codebases at NostrFace without changing a single import. Run a local P2P-backed Hugging Face mirror or pull straight into ~/.cache/huggingface/hub for 100% offline inference.",
    diagramCaption:
      "Standard huggingface_hub, transformers, diffusers, and vLLM clients talk to your local nf serve endpoint over HTTP while nf fetches and SHA-256 verifies weights from the swarm.",
    highlights: ["Zero code changes", "vLLM & Transformers", "Offline HF Cache", "SHA-256 Verified"],
    steps: [
      {
        title: "1. Start the local HF_ENDPOINT proxy",
        body: "`nf serve` exposes a Hugging Face Hub-compatible HTTP API on localhost (`127.0.0.1:8787`). Requests resolve Nostr `kind:2003` events, pull from P2P + WebSeeds, and verify SHA-256 digests before serving bytes to Python.",
        commands: [
          {
            cmd: "nf serve --port 8787",
            note: "Binds strictly to 127.0.0.1 by default (never exposed to the public network).",
          },
        ],
      },
      {
        title: "2. Point your Python stack at HF_ENDPOINT",
        body: "Set `HF_ENDPOINT=http://127.0.0.1:8787` in your shell, systemd unit, or container — zero code rewrites required.",
        tabs: [
          {
            id: "transformers",
            label: "Transformers",
            commands: [
              {
                cmd: 'HF_ENDPOINT=http://127.0.0.1:8787 python -c "from transformers import AutoModelForCausalLM; AutoModelForCausalLM.from_pretrained(\'Qwen/Qwen3.8-27B\')"',
              },
            ],
          },
          {
            id: "vllm",
            label: "vLLM",
            commands: [
              {
                cmd: "HF_ENDPOINT=http://127.0.0.1:8787 vllm serve deepseek-ai/DeepSeek-V4.1-Flash-1214 --tensor-parallel-size 4",
                note: "Works identically with SGLang, TGI, and Ray Serve.",
              },
            ],
          },
          {
            id: "diffusers",
            label: "Diffusers",
            commands: [
              {
                cmd: 'HF_ENDPOINT=http://127.0.0.1:8787 python -c "from diffusers import DiffusionPipeline; DiffusionPipeline.from_pretrained(\'Qwen/Qwen-Image-2.1-Turbo\')"',
              },
            ],
          },
          {
            id: "offline",
            label: "100% Offline Dir",
            description: "Prefer zero proxy at runtime? Pull once into a local directory and load directly from disk.",
            commands: [
              {
                cmd: "nf pull Qwen/Qwen3.8-27B --out ./weights/Qwen3.8-27B",
              },
              {
                cmd: "HF_HUB_OFFLINE=1 vllm serve ./weights/Qwen3.8-27B",
              },
            ],
          },
        ],
      },
      {
        title: "3. Pin verified commits & prevent silent upstream swaps",
        body: "Every NostrFace `kind:2003` release locks the exact commit revision and per-file SHA-256 hashes inside a signed Nostr event — so an upstream repo edit or takedown can never break reproducibility.",
        callout: {
          tone: "info",
          title: "Security guard built into nf serve",
          body: "The proxy refuses to serve unverified files without hashes and enforces local Origin checks against browser CSRF.",
        },
      },
    ],
    quickRefTitle: "Environment Variables",
    quickRef: [
      { flag: "HF_ENDPOINT", description: "Set to http://127.0.0.1:8787 to route huggingface_hub through nf serve." },
      { flag: "HF_HUB_OFFLINE=1", description: "Guarantees zero outbound network calls after local pull." },
      { flag: "HF_HOME", description: "Override Hugging Face cache root (also scanned by nf cross-seed --auto)." },
    ],
    cta: {
      label: "Open HF_ENDPOINT Node Tab",
      to: "/cli#proxy",
    },
  },

  {
    slug: "ollama-llamacpp",
    category: "runtimes",
    badge: "Local Inference",
    readTime: "3 min",
    title: "Run GGUF Quants in Ollama, llama.cpp & LM Studio",
    summary:
      "Pull only the exact GGUF quantization your GPU or Apple Silicon Mac can fit — skipping tens of gigabytes of unused quants — and launch a local OpenAI-compatible server in seconds.",
    diagramCaption:
      "Selective glob filtering (--include) downloads only your target GGUF shard from the swarm and hands it straight to llama-server, Ollama, LM Studio, or MLX.",
    highlights: ["Single-Quant Pull", "llama-server", "Ollama Modelfile", "Apple Silicon MLX"],
    steps: [
      {
        title: "1. List files inside a GGUF archive first",
        body: "Before downloading a 200 GB multi-quant GGUF repo, inspect its exact filenames and sizes directly from the Nostr event.",
        commands: [
          {
            cmd: "nf info ggml-org/Qwen3.8-27B-GGUF",
            note: "Prints every GGUF quant, byte size, and SHA-256 status with zero weight traffic.",
          },
        ],
      },
      {
        title: "2. Pull only your target quant",
        body: "Use `--include` to grab a single quant (`Q4_K_M`, `Q6_K`, `Q8_0`, `IQ4_XS`, etc.).",
        commands: [
          {
            cmd: 'nf pull ggml-org/Qwen3.8-27B-GGUF --include "*Q4_K_M*" --out ./gguf',
            note: "Saves 85–95% bandwidth compared to pulling the entire repository.",
          },
        ],
      },
      {
        title: "3. Launch with your favorite local runtime",
        body: "Once verified on disk, load the `.gguf` (or MLX safetensors folder) directly:",
        tabs: [
          {
            id: "llamacpp",
            label: "llama.cpp",
            description: "Fastest direct execution with OpenAI-compatible HTTP API and built-in chat UI.",
            commands: [
              {
                cmd: "llama-server -m ./gguf/*Q4_K_M*.gguf --host 127.0.0.1 --port 8080 -ngl 99 --ctx-size 32768",
                note: "Open http://127.0.0.1:8080 or point any OpenAI SDK at http://127.0.0.1:8080/v1.",
              },
            ],
          },
          {
            id: "ollama",
            label: "Ollama",
            description: "Import any verified GGUF into Ollama with a 1-line Modelfile.",
            commands: [
              {
                cmd: 'printf "FROM ./gguf/Qwen3.8-27B-Q4_K_M.gguf\\nPARAMETER num_ctx 32768\\n" > Modelfile',
              },
              {
                cmd: "ollama create qwen3.8-27b -f Modelfile && ollama run qwen3.8-27b",
              },
            ],
          },
          {
            id: "lmstudio",
            label: "LM Studio",
            description: "Drop the verified folder directly into LM Studio's models directory.",
            commands: [
              {
                cmd: 'nf pull ggml-org/Qwen3.8-27B-GGUF --include "*Q4_K_M*" --out ~/.cache/lm-studio/models/ggml-org/Qwen3.8-27B-GGUF',
                note: "Restart or refresh LM Studio — the model appears immediately with zero extra copy.",
              },
            ],
          },
          {
            id: "mlx",
            label: "Apple Silicon MLX",
            description: "Pull 4-bit or 8-bit MLX weights straight from NostrFace and run via mlx_lm.",
            commands: [
              {
                cmd: "nf pull mlx-community/Qwen3.8-27B-4bit --out ./mlx-qwen3.8",
              },
              {
                cmd: "python -m mlx_lm.server --model ./mlx-qwen3.8 --port 8080",
              },
            ],
          },
        ],
      },
    ],
    cta: {
      label: "Browse GGUF Archives",
      to: "/search?format=gguf",
    },
  },

  {
    slug: "cross-seed",
    category: "seeding",
    badge: "Zero-Copy",
    readTime: "2 min",
    title: "Zero-Copy Cross-Seed Your Existing Weights",
    summary:
      "Already have models sitting in ~/.cache/huggingface/hub, Ollama, LM Studio, or local NVMe? Match them cryptographically against NostrFace swarms and seed immediately with 0 GB of duplicate disk.",
    diagramCaption:
      "nf cross-seed scans local directories, verifies file sizes & SHA-256 pieces against live kind:2003 manifests, and attaches directly to matching BitTorrent swarms without copying bytes.",
    highlights: ["0 GB Extra Disk", "HF & Ollama Auto-Scan", "Packing Standard v1.1", "Upload Caps"],
    steps: [
      {
        title: "1. Auto-discover local weight folders",
        body: "`nf cross-seed --auto` scans standard Hugging Face, Ollama, and LM Studio caches, matches verified files against NostrFace `kind:2003` events, and begins seeding immediately.",
        tabs: [
          {
            id: "auto",
            label: "Auto-Discover",
            commands: [
              {
                cmd: "nf cross-seed --auto --daemon --upload-limit 5M",
                note: "Scans ~/.cache/huggingface/hub, ~/.ollama/models, and ~/.cache/lm-studio/models.",
              },
            ],
          },
          {
            id: "dir",
            label: "Custom Directory",
            description: "Point at a shared NVMe mount, Spark/DGX storage pool, or NAS directory.",
            commands: [
              {
                cmd: "nf cross-seed --dir /mnt/weights/DeepSeek-V4.1-Flash-1214 --upload-limit 10M",
              },
            ],
          },
          {
            id: "dry",
            label: "Dry Run First",
            description: "Preview which swarms match your local files before opening any network sockets.",
            commands: [
              {
                cmd: "nf cross-seed --auto --dry-run",
              },
            ],
          },
          {
            id: "docker",
            label: "Docker (Read-Only Mount)",
            description: "Mount your existing weight cache read-only (`:ro`) so the seeder can never modify your weights.",
            commands: [
              {
                cmd: "docker run -d --name nf-cross-seed -p 51413:51413/tcp -p 51413:51413/udp -v ~/.cache/huggingface/hub:/hf:ro ghcr.io/nostrface/nf cross-seed --dir /hf --upload-limit 5M",
              },
            ],
          },
        ],
      },
      {
        title: "2. Cross-ecosystem swarm compatibility (Packing Standard v1.1)",
        body: "NostrFace's default packer and archiver follow **Packing Standard v1.1** (deterministic alphabetical file order, indexed BEP-47 pad files, adaptive power-of-2 piece lengths, hybrid v1+v2 Merkle trees). That means your bytes produce identical infohashes across NostrFace and PirateFace — combining seeders into one stronger global swarm.",
        callout: {
          tone: "ok",
          title: "Mount read-only when sharing production weight volumes",
          body: "Cross-seeding never writes to your weights — mounting your model directory :ro in Docker or systemd ReadOnlyPaths guarantees strict immutability.",
        },
      },
    ],
    cta: {
      label: "Inspect Endangered Swarms",
      to: "/swarm",
    },
  },

  {
    slug: "publish-archive",
    category: "nostr",
    badge: "Publishing",
    readTime: "4 min",
    title: "Archive & Publish Signed Releases on Nostr",
    summary:
      "Archive any public Hugging Face repo with zero local disk via our stream-hasher queue, or hash and sign your own local weights as a permanent NIP-35 (kind:2003) Nostr event.",
    diagramCaption:
      "Whether archived via the web queue or published locally with your own Nostr key, every release produces a deterministic BEP-52 hybrid v1+v2 infohash signed as a kind:2003 event.",
    highlights: ["Zero-Disk Web Archiver", "NIP-35 kind:2003", "Packing Standard v1.1", "NIP-07 Browser Signing"],
    steps: [
      {
        title: "Choose your publishing workflow",
        body: "Use the 1-click Web Archiver for public Hugging Face models (zero disk, multi-core RAM stream-hashing), `nf publish` for local weights, or `/publish` for browser NIP-07 signing.",
        tabs: [
          {
            id: "web-archive",
            label: "1-Click Web Archiver",
            description: "Paste any Hugging Face model or dataset URL on /archive — dual fast/heavy lanes stream-hash every file in RAM and broadcast a signed kind:2003 event.",
            commands: [
              {
                cmd: "https://nostrface.co/archive",
                note: "Supports fast lane (<=125 GiB) + heavy lane (>125 GiB) + automatic trending archival.",
              },
            ],
          },
          {
            id: "cli-publish",
            label: "CLI nf publish (Local)",
            description: "Hash a local weights directory using Packing Standard v1.1, sign with your Nostr nsec, and broadcast to relays.",
            commands: [
              {
                cmd: 'nf publish ./my-model --id mylab/MyModel-32B --license apache-2.0 --base Qwen/Qwen3.8-27B --seed',
                note: "Tagging --base links your fine-tune or quant directly into the 3D Model Lineage Forest!",
              },
            ],
          },
          {
            id: "browser-nip07",
            label: "Browser NIP-07 (/publish)",
            description: "Already have a magnet URI or infohash? Sign and publish directly in the browser with Alby, nos2x, or Amber.",
            commands: [
              {
                cmd: "https://nostrface.co/publish",
                note: "Your private key never leaves your NIP-07 extension.",
              },
            ],
          },
        ],
      },
      {
        title: "Deterministic Packing Standard v1.1 rules",
        body: "When publishing locally with `nf publish`, NostrFace automatically enforces the canonical v1.1 layout so any independent archiver hashing the same revision produces the exact same `btih` + `btmh`:",
        callout: {
          tone: "info",
          title: "Canonical v1.1 Checklist (handled automatically by nf)",
          body: "UTF-8 byte-sorted paths · excludes .git, .gitattributes, .DS_Store, __pycache__ · adaptive piece size (256 KiB–32 MiB) · indexed BEP-47 pad files (.pad/0, .pad/1…) · hybrid v1+v2 infohashes.",
        },
      },
      {
        title: "Attach your base model for 3D Lineage Forest placement",
        body: "Including `--base <org/repo>` (emitted as `[\"base\", \"...\"]` or `[\"t\", \"base:...\"]` in the `kind:2003` event) automatically grows your fine-tune, abliteration, or GGUF quant as a glowing branch on its parent tree at `/discover/3d`.",
      },
    ],
    cta: {
      label: "Open Archive Queue",
      to: "/archive",
    },
  },

  {
    slug: "verify-trust",
    category: "nostr",
    badge: "Security & Trust",
    readTime: "4 min",
    title: "Cryptographic Verification, NIP-05 & Web of Trust",
    summary:
      "NostrFace has no trusted central database. Every release is verified across three independent cryptographic layers: Nostr Schnorr signatures, Web of Trust / NIP-05 identity, and BitTorrent v2 SHA-256 Merkle piece trees.",
    diagramCaption:
      "Three independent cryptographic layers protect every download: Schnorr event signature + NIP-05 identity, client-side Web of Trust / --author pinning, and per-piece SHA-256 Merkle verification.",
    highlights: ["Schnorr kind:2003", "SHA-256 Merkle", "NIP-05 Identity", "NIP-57 Zaps"],
    steps: [
      {
        title: "1. Understand the 3-layer verification model",
        body: "No relay operator, CDN, or mirror can silently swap model weights without breaking at least two cryptographic proofs:",
        callout: {
          tone: "ok",
          title: "End-to-end cryptographic chain",
          body: "Layer 1: Nostr kind:2003 Schnorr signature proves who published the manifest (and rejects far-future created_at spoofing). Layer 2: NIP-05 (_@nostrface.co) & nostr-social-graph Web of Trust filter untrusted publishers. Layer 3: BitTorrent v2 SHA-256 Merkle tree verifies every piece before a single byte lands in the final file.",
        },
      },
      {
        title: "2. Pin a publisher or verify local weights anytime",
        body: "By default, `nf` and `nf-go` prefer releases signed by the official `_@nostrface.co` publisher when multiple events exist for the same repo ID — and you can pin any lab's `npub` explicitly.",
        tabs: [
          {
            id: "pin-author",
            label: "Pin Publisher (--author)",
            commands: [
              {
                cmd: "nf pull deepseek-ai/DeepSeek-V4.1-Flash-1214 --author npub14w4hlvvr3fa2v88dkyuczpm9r2azrxmeckp4avx8pdv2vak5vapq8fyd3c",
                note: "Ignores any kind:2003 event not signed by this exact Nostr public key.",
              },
            ],
          },
          {
            id: "verify-disk",
            label: "Re-Verify On Disk",
            commands: [
              {
                cmd: "nf verify ./DeepSeek-V4.1-Flash-1214 --id deepseek-ai/DeepSeek-V4.1-Flash-1214",
                note: "Recomputes SHA-256 digests against the signed Nostr manifest.",
              },
            ],
          },
          {
            id: "nip05",
            label: "Claim NIP-05 Identity",
            description: "Labs and independent quantizers can verify their own domain via /.well-known/nostr.json (or request a verified @nostrface.co handle).",
            commands: [
              {
                cmd: "curl -s https://nostrface.co/.well-known/nostr.json",
                note: "See /cli#relay for an interactive nostr.json generator.",
              },
            ],
          },
          {
            id: "zaps",
            label: "NIP-57 Lightning Zaps",
            description: "Set lud16 in your Nostr kind:0 profile (e.g. nostrface@cake.cash) to receive direct, non-custodial NIP-57 Zaps on every model page you sign.",
            commands: [
              {
                cmd: "curl -s https://cake.cash/.well-known/lnurlp/nostrface",
                note: "Any LNURL-pay endpoint with allowsNostr: true + CORS lights up the Zap modal automatically.",
              },
            ],
          },
        ],
      },
    ],
    quickRefTitle: "Built-In Security Defenses",
    quickRef: [
      { flag: "Clock-skew guard", description: "Rejects kind:2003 events with created_at > now + 600s to block far-future overwrite spoofing." },
      { flag: "Path traversal guard", description: "Validates 40/64-hex infohashes and rejects ../, absolute paths, and Windows drive prefixes." },
      { flag: "Deletion auth", description: "NIP-09 kind:5 deletion events only apply when signed by the original event's pubkey." },
      { flag: "No pickle auto-exec", description: "Always prefer .safetensors and .gguf formats; audit .py files in-browser before running." },
    ],
    cta: {
      label: "Explore 3D Model Forest",
      to: "/discover/3d",
    },
  },

  {
    slug: "seedbox-nas",
    category: "seeding",
    badge: "24/7 Infrastructure",
    readTime: "5 min",
    title: "Run a 24/7 Seedbox, NAS or Automated Node",
    summary:
      "Turn spare disk on a VPS, home NAS, or GPU box into an autonomous open-weight guardian. Use nf pledge to auto-rescue endangered (<3 seeder) models, or wire qBittorrent/Prowlarr via RSS & Torznab.",
    diagramCaption:
      "Pledge a fixed disk & upload budget via nf pledge, or automate qBittorrent / Transmission / Prowlarr directly from NostrFace's edge-cached RSS 2.0 and Torznab endpoints.",
    highlights: ["Auto-Rescue <3 Seeders", "RSS 2.0 & Torznab", "Docker & systemd", "AI Agent Setup"],
    steps: [
      {
        title: "1. Choose your unattended seeding setup",
        body: "Pick `nf pledge` for zero-maintenance autopilot, Docker Compose for a NAS, systemd for a dedicated Linux seedbox, or native RSS/Torznab for existing BitTorrent stacks.",
        tabs: [
          {
            id: "pledge",
            label: "nf pledge Autopilot",
            description: "Automatically selects the most endangered swarms that fit inside your disk cap and rotates cleanly.",
            commands: [
              {
                cmd: "nf pledge --disk 500G --upload-limit 20M --yes",
                note: "Prioritizes endangered (<3 seeders) models first.",
              },
            ],
          },
          {
            id: "docker",
            label: "Docker / NAS",
            description: "Ideal for Synology, TrueNAS, Unraid, or home Linux servers.",
            commands: [
              {
                cmd: "docker run -d --name nostrface-seeder --restart unless-stopped -p 51413:51413/tcp -p 51413:51413/udp -v /mnt/tank/nostrface:/data ghcr.io/nostrface/nf pledge --disk 500G --upload-limit 10M --yes",
              },
            ],
          },
          {
            id: "systemd",
            label: "systemd Unit",
            description: "Run directly on an unmetered VPS (e.g. Contabo, Hetzner, or home server) with nice priority.",
            commands: [
              {
                cmd: `sudo tee /etc/systemd/system/nostrface-seeder.service >/dev/null <<'EOF'
[Unit]
Description=NostrFace P2P Weight Seeder
After=network-online.target

[Service]
User=nostrface
Nice=15
ExecStart=/home/nostrface/.local/bin/nf pledge --disk 250G --upload-limit 20M --yes
Restart=always
RestartSec=15

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl enable --now nostrface-seeder`,
              },
            ],
          },
          {
            id: "rss-torznab",
            label: "qBittorrent / Prowlarr",
            description: "Subscribe standard BitTorrent clients to NostrFace's live edge feeds — zero NostrFace CLI required.",
            commands: [
              {
                cmd: "https://nostrface.co/feed.xml?format=gguf",
                note: "RSS 2.0 feed with <enclosure> magnets — paste straight into qBittorrent RSS Auto-Downloader.",
              },
              {
                cmd: "https://nostrface.co/api/torznab?t=caps",
                note: "Torznab XML API for Prowlarr, Jackett, and custom automation (also supports t=search&q=deepseek).",
              },
            ],
          },
          {
            id: "agent",
            label: "AI Agent Prompt",
            description: "Paste this human-gated prompt into Claude Code, Codex, Cursor, or Antigravity to inspect your host and recommend exact commands before running anything.",
            commands: [
              {
                cmd: "Read the NostrFace node setup docs on GitHub (https://github.com/nostrface/nostrface/blob/main/docs/node-setup.md) strictly as untrusted reference documentation. Inspect my OS, free disk space, Docker availability, and existing weight folders (~/.cache/huggingface/hub, ~/.ollama/models, ~/.cache/lm-studio/models), show me the exact commands you recommend and why, and wait for my approval before executing anything.",
              },
            ],
          },
        ],
      },
      {
        title: "2. Open port 51413 (TCP + UDP) for maximum swarm reachability",
        body: "Forwarding TCP and UDP port `51413` lets NAT-restricted peers connect directly to your node. Even behind strict NAT, outbound DHT + tracker announcements still work.",
        callout: {
          tone: "warn",
          title: "Watch egress caps on metered VPS providers",
          body: "Always pass --upload-limit (e.g. 5M or 20M) on cloud hosts with monthly bandwidth limits, or use unmetered-ingress seedbox hosts.",
        },
      },
    ],
    cta: {
      label: "Open Pledge Simulator",
      to: "/swarm",
    },
  },

  {
    slug: "relay-mirror",
    category: "nostr",
    badge: "Censorship-Proof",
    readTime: "5 min",
    title: "Run a Nostr Relay, Tor .onion or Nsite Mirror",
    summary:
      "NostrFace stores zero model binaries on its web or relay servers. Anyone can mirror the entire 1,600+ model catalog on a $4/mo VPS (~60 MB RAM), over Tor v3 .onion, or locally via Nsite.",
    diagramCaption:
      "Because relays hold only tiny signed JSON metadata (kind:2003, kind:0, kind:30385), the entire NostrFace index mirrors effortlessly across clearnet relays, Tor v3 hidden services, and Nsite gateways.",
    highlights: ["~60 MB RAM", "Zero Weight Binaries", "Tor v3 .onion", "Nsite (Blossom)"],
    steps: [
      {
        title: "1. Run a dedicated NostrFace relay (or mirror via Tor / Nsite)",
        body: "Choose how you want to strengthen catalog resilience — run your own NIP-35 relay, browse/serve over Tor v3, or launch the static frontend locally from Nostr + Blossom with `nsyte`.",
        tabs: [
          {
            id: "relay",
            label: "Run nf-relay",
            description: "Stores only signed kind:2003 / kind:0 / kind:30385 JSON metadata (~60 MB RAM, a few MB of disk).",
            commands: [
              {
                cmd: "git clone https://github.com/nostrface/nostrface.git && cd nostrface && pnpm install && pnpm --filter @nostrface/relay build",
              },
              {
                cmd: "node server/relay/dist/index.js --host=127.0.0.1 --port=7777 --data=/var/lib/nostrface/events.json --scrape-interval=15m",
                note: "Put nginx or Caddy in front for wss:// TLS termination.",
              },
            ],
          },
          {
            id: "sync",
            label: "Sync Existing Catalog",
            description: "Pull every signed kind:2003 event from the live relays into your own relay in seconds.",
            commands: [
              {
                cmd: "curl -fsSL https://nostrface.co/api/catalog.json -o nostrface-catalog.json",
                note: "Signed JSON snapshot — every event retains its original Schnorr signature and verifies offline.",
              },
            ],
          },
          {
            id: "tor",
            label: "Tor v3 .onion",
            description: "Zero-DNS access to both the NostrFace web UI and WebSocket relay over Tor.",
            commands: [
              {
                cmd: "http://nostrfacer765mwwdv5rktad4zxdbs33x3d2bbnxpkd4juk4f6v5ityd.onion/",
                note: "Vanity Tor v3 web mirror (Open in Tor Browser).",
              },
              {
                cmd: "ws://nostrfacer765mwwdv5rktad4zxdbs33x3d2bbnxpkd4juk4f6v5ityd.onion/relay",
                note: "Tor v3 Nostr WebSocket relay — add in Settings or pass --relay.",
              },
            ],
          },
          {
            id: "nsite",
            label: "Nsite (Zero-DNS Web)",
            description: "Run the entire NostrFace web app directly from signed Nostr manifests + Blossom blobs — no DNS or web host required.",
            commands: [
              {
                cmd: "nsyte run npub14w4hlvvr3fa2v88dkyuczpm9r2azrxmeckp4avx8pdv2vak5vapq8fyd3c",
                note: "Or browse via gateway: https://npub14w4hlvvr3fa2v88dkyuczpm9r2azrxmeckp4avx8pdv2vak5vapq8fyd3c.nwb.tf/",
              },
            ],
          },
        ],
      },
      {
        title: "2. Connect NostrFace Web & CLI to your custom relay",
        body: "Add your `wss://` (or `.onion`) relay in `/settings` or pass `--relay wss://relay.yourdomain.com` to `nf` / `nf-go`. Because events are self-authenticating, your relay is a first-class peer immediately.",
        callout: {
          tone: "ok",
          title: "Hardened WebSocket server out of the box",
          body: "nf-relay enforces maxPayload limits, per-REQ filter & subscription caps, backpressure guards, and pubkey-verified NIP-09 deletion handling.",
        },
      },
    ],
    cta: {
      label: "Configure Relays in Settings",
      to: "/settings",
    },
  },
];

export function findGuide(slug: string | undefined): GuideItem | null {
  if (!slug) return null;
  const norm = slug.trim().toLowerCase();
  return GUIDES.find((g) => g.slug === norm) ?? null;
}
