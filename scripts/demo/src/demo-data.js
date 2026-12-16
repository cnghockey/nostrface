/**
 * Demo dataset builder — Pandora 3D local demo (plan v1.1 §3.1, §3.2, §3.8, §3.9).
 *
 * Produces real feed-compatible signed events against the local relay:
 *   - kind-2003 model events (NIP-35, via @nostrface/core createModelEvent)
 *   - kind-2005 tracker-scrape health events (via createSwarmHealthEvent)
 *
 * Everything is deterministic: fixed infohashes (derived, shareable via
 * ?focus=<infohash>), fixed created_at for model events → identical event
 * ids across runs → idempotent reload into any relay. The temporary demo
 * identities below are task-local only (derived from fixed labels, never a
 * real nsec, never used for anything else).
 */

import { createHash } from "node:crypto";
import { getPublicKey } from "nostr-tools";
import { createModelEvent, createSwarmHealthEvent } from "@nostrface/core/node";

/** Fixed model-event timestamp (2026-01-01T00:00:00Z) so event ids are stable. */
export const DEMO_MODEL_CREATED_AT = 1767225600;

/** Deterministic, shareable 40-hex v1 infohash for a demo model key. */
export function demoInfoHash(key) {
  return createHash("sha256")
    .update(`openweights-demo:${key}`)
    .digest("hex")
    .slice(0, 40);
}

/** Temporary demo identity (derived secret key; demo-only, not a real account). */
function demoIdentity(label) {
  const secretKey = new Uint8Array(
    createHash("sha256").update(label).digest(),
  );
  return { secretKey, pubkey: getPublicKey(secretKey) };
}

export const DEMO_PUBLISHER = demoIdentity("openweights-demo-publisher-v1");
export const DEMO_HEALTH_REPORTER = demoIdentity("openweights-demo-health-reporter-v1");

/** Shared-weight file digest used as the §3.2 `shared_weights` compatibility signal. */
const SHARED_WEIGHT_SHA256 = createHash("sha256")
  .update("openweights-demo:shared-weights")
  .digest("hex");
const OTHER_WEIGHT_SHA256 = createHash("sha256")
  .update("openweights-demo:other-weights")
  .digest("hex");
const LLAMA_WEIGHT_SHA256 = createHash("sha256")
  .update("openweights-demo:llama-weights")
  .digest("hex");
const RESCUE_WEIGHT_SHA256 = createHash("sha256")
  .update("openweights-demo:rescue-weights")
  .digest("hex");

const MIB = 1024 * 1024;

/**
 * Demo models.
 *
 * §3.2 family structure:
 *   - qwen-base + qwen-7b + qwen-32b: same family (explicit `base_model`
 *     links) → Forest root bridges / Galaxy constellation arcs.
 *   - qwen-legacy: different family stem, but shares the weight file sha256
 *     with qwen-7b → `shared_weights` compatibility → pollen particles.
 *   - llama-8b: fully unrelated family, no links.
 *
 * §3.9 rescue: `rescue` is the Endangered target whose health stages walk
 * seeders 0 → 3 → 10 (endangered → vulnerable → immortal).
 */
export const DEMO_MODELS = [
  {
    key: "qwen-base",
    title: "Qwen3-Pandora-Base",
    modelId: "demo-local/Qwen3-Pandora-Base",
    lineage: "base",
    description:
      "Demo base model for the Pandora forest family (same-family root bridges).",
    input: {
      title: "Qwen3-Pandora-Base",
      modelId: "demo-local/Qwen3-Pandora-Base",
      infoHashHex: demoInfoHash("qwen-base"),
      type: "model",
      architecture: "qwen3",
      params: "32B",
      formats: ["safetensors"],
      license: "apache-2.0",
      totalSize: 64 * 1024 * MIB,
      categories: ["language-model"],
      files: [
        { name: "pandora-base.safetensors", size: 64 * 1024 * MIB, sha256: OTHER_WEIGHT_SHA256 },
      ],
    },
    health: { seeders: 15, leechers: 2, completed: 120 },
  },
  {
    key: "qwen-7b",
    title: "Qwen3-Pandora-7B-GGUF",
    modelId: "demo-local/Qwen3-Pandora-7B-GGUF--Q4_K_M",
    lineage: "derivative-of-qwen-base",
    description: "Quant of qwen-base; shares weights with qwen-legacy (pollen).",
    input: {
      title: "Qwen3-Pandora-7B-GGUF",
      modelId: "demo-local/Qwen3-Pandora-7B-GGUF--Q4_K_M",
      infoHashHex: demoInfoHash("qwen-7b"),
      type: "model",
      baseModel: "demo-local/Qwen3-Pandora-Base",
      architecture: "qwen3",
      quantization: "Q4_K_M",
      params: "7B",
      formats: ["gguf"],
      license: "apache-2.0",
      totalSize: 4 * 1024 * MIB,
      categories: ["language-model"],
      files: [
        { name: "qwen3-shared.safetensors", size: 16 * MIB, sha256: SHARED_WEIGHT_SHA256 },
      ],
    },
    health: { seeders: 12, leechers: 3, completed: 90 },
  },
  {
    key: "qwen-32b",
    title: "Qwen3-Pandora-32B-GGUF",
    modelId: "demo-local/Qwen3-Pandora-32B-GGUF--Q8_0",
    lineage: "derivative-of-qwen-base",
    description: "Second quant of qwen-base; same family (root bridge pair).",
    input: {
      title: "Qwen3-Pandora-32B-GGUF",
      modelId: "demo-local/Qwen3-Pandora-32B-GGUF--Q8_0",
      infoHashHex: demoInfoHash("qwen-32b"),
      type: "model",
      baseModel: "demo-local/Qwen3-Pandora-Base",
      architecture: "qwen3",
      quantization: "Q8_0",
      params: "32B",
      formats: ["gguf"],
      license: "apache-2.0",
      totalSize: 18 * 1024 * MIB,
      categories: ["language-model"],
      files: [
        { name: "qwen3-32b.safetensors", size: 18 * MIB, sha256: OTHER_WEIGHT_SHA256 },
      ],
    },
    health: { seeders: 4, leechers: 1, completed: 30 },
  },
  {
    key: "qwen-legacy",
    title: "Qwen2.5-Pandora-Legacy-72B",
    modelId: "demo-local/Qwen2.5-Pandora-Legacy-72B",
    lineage: "cross-family-compatible",
    description:
      "Different family stem, but shares weight sha256 with qwen-7b (§3.2 shared_weights pollen).",
    input: {
      title: "Qwen2.5-Pandora-Legacy-72B",
      modelId: "demo-local/Qwen2.5-Pandora-Legacy-72B",
      infoHashHex: demoInfoHash("qwen-legacy"),
      type: "model",
      architecture: "qwen3",
      params: "72B",
      formats: ["safetensors"],
      license: "apache-2.0",
      totalSize: 140 * 1024 * MIB,
      categories: ["language-model"],
      files: [
        { name: "qwen3-shared.safetensors", size: 16 * MIB, sha256: SHARED_WEIGHT_SHA256 },
      ],
    },
    health: { seeders: 7, leechers: 0, completed: 15 },
  },
  {
    key: "llama-8b",
    title: "Llama-Pandora-8B",
    modelId: "demo-local/Llama-Pandora-8B",
    lineage: "unrelated",
    description: "Unrelated family: no root bridges, no pollen, stays endangered.",
    input: {
      title: "Llama-Pandora-8B",
      modelId: "demo-local/Llama-Pandora-8B",
      infoHashHex: demoInfoHash("llama-8b"),
      type: "model",
      architecture: "llama",
      params: "8B",
      formats: ["safetensors"],
      license: "llama3",
      totalSize: 16 * 1024 * MIB,
      categories: ["language-model"],
      files: [
        { name: "llama-pandora.safetensors", size: 16 * MIB, sha256: LLAMA_WEIGHT_SHA256 },
      ],
    },
    health: { seeders: 0, leechers: 3, completed: 0 },
  },
  {
    key: "rescue",
    title: "Pandora-Sakura-13B",
    modelId: "demo-local/Pandora-Sakura-13B",
    lineage: "rescue-target",
    description:
      "§3.9 rescue target: health stages walk seeders 0 → 3 → 10 live.",
    input: {
      title: "Pandora-Sakura-13B",
      modelId: "demo-local/Pandora-Sakura-13B",
      infoHashHex: demoInfoHash("rescue"),
      type: "model",
      architecture: "qwen3",
      params: "13B",
      formats: ["safetensors"],
      license: "mit",
      totalSize: 26 * 1024 * MIB,
      categories: ["language-model"],
      files: [
        { name: "pandora-sakura.safetensors", size: 26 * MIB, sha256: RESCUE_WEIGHT_SHA256 },
      ],
    },
    /** §3.9 rescue storyline: endangered (0) → vulnerable (≥3) → immortal (≥10). */
    rescueStages: [
      { seeders: 0, leechers: 5, completed: 0, label: "endangered (zero seeders)" },
      { seeders: 3, leechers: 2, completed: 8, label: "rescued to vulnerable (≥3)" },
      { seeders: 10, leechers: 1, completed: 21, label: "flourishing immortal (≥10)" },
    ],
  },
];

/** Look up a demo model spec by key. */
export function demoModel(key) {
  const m = DEMO_MODELS.find((x) => x.key === key);
  if (!m) throw new Error(`unknown demo model key "${key}"`);
  return m;
}

/** Build all signed kind-2003 demo model events (deterministic, idempotent). */
export function buildDemoModelEvents() {
  return DEMO_MODELS.map((m) =>
    createModelEvent(
      { ...m.input, createdAt: DEMO_MODEL_CREATED_AT },
      DEMO_PUBLISHER.secretKey,
    ),
  );
}

/** Build one signed kind-2005 tracker-scrape health event for a demo model. */
export function buildDemoHealthEvent(
  modelKey,
  { seeders, leechers, completed = 0 },
  createdAtSec = Math.floor(Date.now() / 1000),
) {
  const m = demoModel(modelKey);
  return createSwarmHealthEvent(
    {
      infoHashHex: m.input.infoHashHex,
      modelId: m.input.modelId,
      seeders,
      leechers,
      completed,
      createdAt: createdAtSec,
      content: "",
    },
    DEMO_HEALTH_REPORTER.secretKey,
  );
}