import type { ParsedModelEvent } from "@nostrface/core";

export type LineageRole = "base" | "derivative" | "quant";

export type LineageReason = "base_model" | "shared_weights" | "subset" | "family";

export interface LineageNode {
  model: ParsedModelEvent;
  role: LineageRole;
  isCurrent: boolean;
  reasons: LineageReason[];
  sharedWeightFiles: number;
}

export interface ModelLineage {
  familyStem: string;
  base: LineageNode[];
  derivatives: LineageNode[];
  quants: LineageNode[];
  externalBaseModel: string | null;
  totalNodes: number;
  totalMatched: number;
}

const KNOWN_BASE_ORGS = new Set([
  "deepseek-ai",
  "qwen",
  "meta-llama",
  "mistralai",
  "google",
  "openai",
  "coherelabs",
  "nvidia",
  "microsoft",
  "allenai",
  "zai-org",
  "moonshotai",
  "minimaxai",
  "xai-org",
  "black-forest-labs",
  "stabilityai",
  "eleutherai",
  "bigscience",
  "tiiuae",
  "01-ai",
  "internlm",
  "baichuan-inc",
  "ibm-granite",
  "apple",
  "huggingfaceh4",
  "nousresearch",
  "stepfun-ai",
  "xiaomi",
  "bytedance-seed",
]);

const LEADING_MODIFIER_PREFIXES = [
  /^huihui[-_]+/i,
  /^heretic[-_]+/i,
  /^uncensored[-_]+/i,
  /^abliterated[-_]+/i,
  /^obliterated[-_]+/i,
  /^swift[-_]+/i,
  /^unsloth[-_]+/i,
  /^bartowski[-_]+/i,
  /^mradermacher[-_]+/i,
  /^meta(?=[-_]+llama\b)[-_]+/i,
];

const TRAILING_STRIP_RE =
  /[-_.]+(?:gguf|mlx|awq|gptq|exl2|exl3|hqq|bnb|onnx|safetensors|torch|vllm|sglang|trt|trtllm|aldrise|sm\d+|cuda\d*|rocm\d*|unsloth|bartowski|mradermacher|lmstudio|imatrix|matrix|dynamic|ud|iq\d[a-z0-9_]*|q\d+(?:_k(?:_[sml]|_xl)?|_0|_1)?|f16|f32|bf16|fp16|fp8|fp4|nvfp4|mxfp4|w4a16|w8a8|int4|int8|[234568]bit|uncensored|abliterated|obliterated|heretic|lora|qlora|dpo|sft|rlhf|merged|finetune|instruct|chat|base|quantized|quant|pruned|distill|it|pt|hf)$/i;

const QUANT_NAME_RE =
  /(?:^|[-_.])(?:gguf|mlx|awq|gptq|exl2|exl3|hqq|bnb|onnx|nvfp4|mxfp4|fp8|fp4|w4a16|w8a8|int4|int8|[234568]bit|aldrise|sm\d+|imatrix|iq\d[a-z0-9_]*|q\d+(?:_k(?:_[sml]|_xl)?|_0|_1)?)(?:$|[-_.])/i;

const DERIVATIVE_NAME_RE =
  /(?:^|[-_.])(?:uncensored|abliterated|obliterated|heretic|lora|qlora|dpo|sft|rlhf|merged|finetune|instruct|chat|swift|huihui|distill|pruned|psionic)(?:$|[-_.])/i;

const QUANT_FORMATS = new Set(["gguf", "mlx", "awq", "gptq", "exl2", "exl3", "onnx"]);

const WEIGHT_MIN_BYTES = 10 * 1024 * 1024; // 10 MiB — skip tiny shared tokenizer/license files
const HEX64_RE = /^[0-9a-f]{64}$/i;
const MAX_LINEAGE_NODES = 36;

export function normalizeModelRef(ref?: string | null): string {
  if (!ref) return "";
  let clean = ref.trim();
  if (!clean) return "";
  clean = clean.replace(/^https?:\/\/huggingface\.co\/(?:datasets\/)?/i, "");
  clean = clean.replace(/^hf:\/\//i, "");
  clean = clean.replace(/[?#].*$/, "").replace(/\/+$/, "");
  return clean.toLowerCase();
}

export function baseRepoOf(modelId: string): string {
  const norm = normalizeModelRef(modelId);
  const idx = norm.indexOf("--");
  return idx > 0 ? norm.slice(0, idx) : norm;
}

export function extractFamilyStem(modelId: string): string {
  const baseRepo = baseRepoOf(modelId);
  if (!baseRepo) return "";
  const slash = baseRepo.indexOf("/");
  let name = slash >= 0 ? baseRepo.slice(slash + 1) : baseRepo;
  name = name.trim().toLowerCase();
  if (!name) return "";

  let prev = "";
  while (name !== prev) {
    prev = name;
    for (const prefixRe of LEADING_MODIFIER_PREFIXES) {
      name = name.replace(prefixRe, "");
    }
    name = name.replace(TRAILING_STRIP_RE, "");
    name = name.replace(/^[-_.]+|[-_.]+$/g, "");
  }

  // Guard against overly short generic stems that cause false collisions
  if (name.length < 5) return "";
  if (!/[a-z]/.test(name)) return "";
  return name;
}

export function classifyLineageRole(
  m: ParsedModelEvent,
  isExplicitBase: boolean,
): LineageRole {
  if (isExplicitBase) return "base";

  const id = m.modelId || "";
  if (id.includes("--")) return "quant";

  const formats = (m.formats || []).map((f) => f.toLowerCase());
  if (formats.some((f) => QUANT_FORMATS.has(f))) return "quant";

  const quant = (m.quantization || "").trim().toLowerCase();
  if (quant && !["bf16", "fp16", "f16", "fp32", "f32"].includes(quant)) {
    return "quant";
  }

  const slash = id.indexOf("/");
  const repoName = (slash >= 0 ? id.slice(slash + 1) : id).toLowerCase();
  if (QUANT_NAME_RE.test(repoName)) return "quant";

  const ownRef = normalizeModelRef(id);
  const declaredBase = normalizeModelRef(m.baseModel);
  if (declaredBase && declaredBase !== ownRef) return "derivative";

  if (DERIVATIVE_NAME_RE.test(repoName)) return "derivative";

  return "base";
}

function realWeightHashes(m: ParsedModelEvent): Set<string> {
  const out = new Set<string>();
  for (const f of m.files || []) {
    if (
      f.size >= WEIGHT_MIN_BYTES &&
      f.sha256 &&
      HEX64_RE.test(f.sha256)
    ) {
      out.add(f.sha256.toLowerCase());
    }
  }
  return out;
}

function orgOf(modelId: string): string {
  const norm = normalizeModelRef(modelId);
  const slash = norm.indexOf("/");
  return slash > 0 ? norm.slice(0, slash) : "";
}

function seederHint(m: ParsedModelEvent): number {
  const tag = m.event?.tags?.find((t) => t[0] === "seeders")?.[1];
  const n = tag ? Number(tag) : 0;
  return Number.isFinite(n) ? n : 0;
}

export function isLineageRelated(a: ParsedModelEvent, b: ParsedModelEvent): boolean {
  if (a.infoHashHex.toLowerCase() === b.infoHashHex.toLowerCase()) return false;
  if (a.type !== b.type) return false;

  const aRef = normalizeModelRef(a.modelId);
  const bRef = normalizeModelRef(b.modelId);
  const aBase = normalizeModelRef(a.baseModel);
  const bBase = normalizeModelRef(b.baseModel);

  if (aBase && (aBase === bRef || aBase === baseRepoOf(b.modelId))) return true;
  if (bBase && (bBase === aRef || bBase === baseRepoOf(a.modelId))) return true;
  if (aBase && bBase && aBase === bBase) return true;

  const aRepo = baseRepoOf(a.modelId);
  const bRepo = baseRepoOf(b.modelId);
  if (aRepo && aRepo === bRepo) return true;

  const aStem = extractFamilyStem(a.modelId);
  const bStem = extractFamilyStem(b.modelId);
  if (aStem && bStem && aStem === bStem) return true;

  return false;
}

export function buildModelLineage(
  target: ParsedModelEvent,
  allModels: Iterable<ParsedModelEvent>,
): ModelLineage {
  const targetHash = target.infoHashHex.toLowerCase();
  const targetRef = normalizeModelRef(target.modelId);
  const targetRepo = baseRepoOf(target.modelId);
  const targetBase = normalizeModelRef(target.baseModel);
  const targetStem = extractFamilyStem(target.modelId);
  const targetBaseStem = targetBase ? extractFamilyStem(targetBase) : "";
  const targetWeights = realWeightHashes(target);

  // Deduplicate input models by infoHashHex, preferring the full target object
  const unique = new Map<string, ParsedModelEvent>();
  unique.set(targetHash, target);
  for (const m of allModels) {
    const h = m.infoHashHex.toLowerCase();
    if (!h || h === targetHash) continue;
    if (m.type !== target.type) continue;
    if (!unique.has(h)) unique.set(h, m);
  }

  // First pass: collect related candidates with match reasons
  const candidateReasons = new Map<string, Set<LineageReason>>();
  const sharedCounts = new Map<string, number>();

  const addReason = (hash: string, reason: LineageReason) => {
    let set = candidateReasons.get(hash);
    if (!set) {
      set = new Set<LineageReason>();
      candidateReasons.set(hash, set);
    }
    set.add(reason);
  };

  const stemSet = new Set<string>();
  if (targetStem) stemSet.add(targetStem);
  if (targetBaseStem) stemSet.add(targetBaseStem);

  for (const [h, m] of unique) {
    if (h === targetHash) continue;
    const ref = normalizeModelRef(m.modelId);
    const repo = baseRepoOf(m.modelId);
    const mBase = normalizeModelRef(m.baseModel);
    const mStem = extractFamilyStem(m.modelId);

    // 1. Explicit NIP-35 base_model link
    if (
      (targetBase && (ref === targetBase || repo === targetBase)) ||
      (mBase && (mBase === targetRef || mBase === targetRepo)) ||
      (targetBase && mBase && targetBase === mBase)
    ) {
      addReason(h, "base_model");
      if (mStem) stemSet.add(mStem);
    }

    // 2. Same repo subset (--variant)
    if (targetRepo && repo && targetRepo === repo && ref !== targetRef) {
      addReason(h, "subset");
    }

    // 3. Shared cryptographic weight hashes (>= 10 MiB files)
    if (targetWeights.size > 0 && m.files && m.files.length > 0) {
      let shared = 0;
      for (const f of m.files) {
        if (
          f.size >= WEIGHT_MIN_BYTES &&
          f.sha256 &&
          targetWeights.has(f.sha256.toLowerCase())
        ) {
          shared += 1;
        }
      }
      if (shared > 0) {
        sharedCounts.set(h, shared);
        addReason(h, "shared_weights");
      }
    }

    // 4. Family stem clustering
    if (mStem && stemSet.has(mStem)) {
      addReason(h, "family");
    }
  }

  // Check if any candidate is explicitly referenced as a base_model by another node in the group
  const matchedModels: ParsedModelEvent[] = [target];
  for (const h of candidateReasons.keys()) {
    const m = unique.get(h);
    if (m) matchedModels.push(m);
  }

  const referencedAsBase = new Set<string>();
  for (const m of matchedModels) {
    const b = normalizeModelRef(m.baseModel);
    if (b) referencedAsBase.add(b);
  }

  // Sort matched candidates so the strongest/healthiest survive the cap
  const reasonPriority = (h: string): number => {
    if (h === targetHash) return 1000;
    const rs = candidateReasons.get(h);
    if (!rs) return 0;
    let score = 0;
    if (rs.has("base_model")) score += 400;
    if (rs.has("shared_weights")) score += 300;
    if (rs.has("subset")) score += 200;
    if (rs.has("family")) score += 100;
    return score;
  };

  const totalMatched = matchedModels.length;

  const sortedMatched = [...matchedModels].sort((a, b) => {
    const ha = a.infoHashHex.toLowerCase();
    const hb = b.infoHashHex.toLowerCase();
    const pa = reasonPriority(ha);
    const pb = reasonPriority(hb);
    if (pa !== pb) return pb - pa;
    const sa = seederHint(a);
    const sb = seederHint(b);
    if (sa !== sb) return sb - sa;
    return b.totalSize - a.totalSize || a.modelId.localeCompare(b.modelId);
  });

  const kept = sortedMatched.slice(0, MAX_LINEAGE_NODES);

  const base: LineageNode[] = [];
  const derivatives: LineageNode[] = [];
  const quants: LineageNode[] = [];

  for (const m of kept) {
    const h = m.infoHashHex.toLowerCase();
    const ref = normalizeModelRef(m.modelId);
    const repo = baseRepoOf(m.modelId);
    const isExplicitBase = referencedAsBase.has(ref) || referencedAsBase.has(repo);
    const role = classifyLineageRole(m, isExplicitBase);
    const reasons = h === targetHash ? [] : Array.from(candidateReasons.get(h) ?? []);
    const node: LineageNode = {
      model: m,
      role,
      isCurrent: h === targetHash,
      reasons,
      sharedWeightFiles: sharedCounts.get(h) ?? 0,
    };
    if (role === "base") base.push(node);
    else if (role === "derivative") derivatives.push(node);
    else quants.push(node);
  }

  // Order within each tier: official orgs & current model & highest seeders first
  const sortTier = (nodes: LineageNode[]) => {
    nodes.sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
      const aOfficial = KNOWN_BASE_ORGS.has(orgOf(a.model.modelId)) ? 1 : 0;
      const bOfficial = KNOWN_BASE_ORGS.has(orgOf(b.model.modelId)) ? 1 : 0;
      if (aOfficial !== bOfficial) return bOfficial - aOfficial;
      const sa = seederHint(a.model);
      const sb = seederHint(b.model);
      if (sa !== sb) return sb - sa;
      return b.model.totalSize - a.model.totalSize || a.model.modelId.localeCompare(b.model.modelId);
    });
  };

  sortTier(base);
  sortTier(derivatives);
  sortTier(quants);

  // Detect if target declares an explicit baseModel that isn't archived yet
  let externalBaseModel: string | null = null;
  if (target.baseModel && targetBase && targetBase !== targetRef && targetBase !== targetRepo) {
    const foundBase = kept.some((m) => {
      const ref = normalizeModelRef(m.modelId);
      const repo = baseRepoOf(m.modelId);
      return ref === targetBase || repo === targetBase;
    });
    if (!foundBase) {
      externalBaseModel = target.baseModel.trim();
    }
  }

  return {
    familyStem: targetStem || targetBaseStem || targetRepo,
    base,
    derivatives,
    quants,
    externalBaseModel,
    totalNodes: kept.length,
    totalMatched,
  };
}

// Only exact, unambiguous base_model references establish ancestry.
// Other family members remain separate roots, linked visually to the viewed archive.
export function lineageTree(lineage: ModelLineage) {
  const nodes = [...lineage.base, ...lineage.derivatives, ...lineage.quants].map(node => ({
    id: node.model.modelId, node: node as LineageNode | null,
  }));
  if (lineage.externalBaseModel) nodes.push({ id: lineage.externalBaseModel, node: null });
  const current = nodes.findIndex(n => n.node?.isCurrent);
  const parents = nodes.map(({ node }, i) => {
    const ref = normalizeModelRef(node?.model.baseModel);
    if (!ref) return -1;
    const matches = nodes.flatMap((n, j) => normalizeModelRef(n.id) === ref ? [j] : []);
    return matches.length === 1 && matches[0] !== i ? matches[0] : -1;
  });
  // Discard cyclic claims, including cycles in untrusted catalog metadata.
  const cycle = new Set<number>();
  const chains = parents.map((_, i) => {
    const chain: number[] = [];
    while (i >= 0 && !chain.includes(i)) {
      chain.push(i);
      i = parents[i];
    }
    if (i >= 0) chain.slice(chain.indexOf(i)).forEach(j => cycle.add(j));
    return chain;
  });
  const branches = nodes.map((n, i) => {
    const parent = cycle.has(i) ? -1 : parents[i];
    return { ...n, parent, level: chains[i].filter(j => parents[j] >= 0 && !cycle.has(j)).length };
  });
  return { branches, current };
}

// A shared shard can establish similarity, but cannot establish which model
// descended from which. Only use declared references and unambiguous name hints.
export function catalogForest(models: ParsedModelEvent[]) {
  const seen = new Set<string>();
  const unique = models.filter(m => {
    const hash = m.infoHashHex.toLowerCase();
    if (seen.has(hash)) return false;
    seen.add(hash);
    return true;
  });
  const refs = new Map<string, number>();
  const stocks = new Map<string, number>();
  const roles = unique.map(m => classifyLineageRole(m, false));
  unique.forEach((m, i) => {
    const id = normalizeModelRef(m.modelId);
    refs.set(id, refs.has(id) ? -1 : i);
    const stem = extractFamilyStem(id);
    if (m.type === "model" && roles[i] === "base" && stem && !m.baseModel) {
      stocks.set(stem, stocks.has(stem) ? -1 : i);
    }
  });
  const declared = unique.map(m => normalizeModelRef(m.baseModel));
  const parents = unique.map((m, i) => {
    const id = normalizeModelRef(m.modelId);
    const repo = baseRepoOf(id);
    let parent = -1;
    if (declared[i]) parent = refs.get(declared[i]) ?? -1;
    else if (id !== repo && refs.has(repo)) parent = refs.get(repo)!;
    else if (m.type === "model" && roles[i] !== "base") {
      parent = stocks.get(extractFamilyStem(id)) ?? -1;
    }
    return parent === i ? -1 : parent;
  });
  const visited = new Set<number>();
  for (let i = 0; i < parents.length; i++) {
    const path = new Set<number>();
    let j = i;
    while (j >= 0 && !visited.has(j)) {
      visited.add(j);
      path.add(j);
      j = parents[j];
    }
    while (path.has(j)) {
      const next = parents[j];
      parents[j] = -1;
      path.delete(j);
      j = next;
    }
  }
  const children = unique.map(() => [] as number[]);
  const roots = new Map<string, number[]>();
  parents.forEach((parent, i) => {
    if (parent >= 0) children[parent].push(i);
    else {
      const missing = declared[i] && !refs.has(declared[i]);
      const key = missing ? declared[i] : "#" + i;
      if (!roots.has(key)) roots.set(key, []);
      roots.get(key)!.push(i);
    }
  });

  const nodes = unique.map((m, i) => ({
    m, role: roles[i], parent: parents[i], inferred: !declared[i] && parents[i] >= 0,
    depth: 0, family: -1, offset: 0, leaves: 1,
  }));
  const trees = [...roots.values()].map(top => {
    const id = top[0];
    const external = declared[id] && !refs.has(declared[id])
      ? (unique[id].baseModel?.trim().replace(/\/+$/, "") || null)
      : null;
    const ids = [...top];
    // Breadth-first generations, then reserve a contiguous span for each subtree.
    for (const i of ids) {
      nodes[i].family = id;
      nodes[i].depth = parents[i] < 0 ? (external ? 1 : 0) : nodes[parents[i]].depth + 1;
      for (const child of children[i]) ids.push(child);
    }
    for (let j = ids.length - 1; j >= 0; j--) {
      const i = ids[j];
      nodes[i].leaves = children[i].reduce((sum, child) => sum + nodes[child].leaves, 0) || 1;
    }
    const width = top.reduce((sum, i) => sum + nodes[i].leaves, 0);
    function place(siblings: number[], left: number) {
      for (const i of siblings) {
        nodes[i].offset = (left + nodes[i].leaves / 2) / width - .5;
        left += nodes[i].leaves;
      }
    }
    place(top, 0);
    for (const i of ids) place(children[i], (nodes[i].offset + .5) * width - nodes[i].leaves / 2);
    return { id, ids, external, width, depth: nodes[ids[ids.length - 1]].depth };
  });
  trees.sort((a, b) => b.ids.length - a.ids.length || b.depth - a.depth);
  return { nodes, trees };
}
