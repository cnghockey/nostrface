import { describe, expect, it } from "vitest";
import type { ParsedModelEvent } from "@nostrface/core";
import {
  buildModelLineage,
  catalogForest,
  lineageTree,
  classifyLineageRole,
  extractFamilyStem,
  isLineageRelated,
} from "./lineage";

function mockModel(
  modelId: string,
  hashChar: string,
  extra: Partial<ParsedModelEvent> = {},
): ParsedModelEvent {
  const hash = hashChar.repeat(40);
  return {
    event: {
      id: `evt-${hashChar}`,
      pubkey: "a".repeat(64),
      created_at: 1700000000,
      kind: 2003,
      tags: [["d", modelId], ["x", hash]],
      content: "",
      sig: "",
    },
    title: modelId,
    modelId,
    infoHashHex: hash,
    type: "model",
    formats: ["safetensors"],
    totalSize: 100_000_000_000,
    trackers: [],
    files: [],
    webSeeds: [],
    webSeedEntries: [],
    ipfsCids: [],
    categories: [],
    description: "",
    ...extra,
  };
}

describe("lineage family stem & classification", () => {
  it("extracts consistent stems across DeepSeek-V4.1 variants", () => {
    expect(extractFamilyStem("deepseek-ai/DeepSeek-V4.1-Flash-1214")).toBe(
      "deepseek-v4.1-flash-1214",
    );
    expect(
      extractFamilyStem("OpenUncensored/DeepSeek-V4.1-Flash-1214-Uncensored"),
    ).toBe("deepseek-v4.1-flash-1214");
    expect(
      extractFamilyStem("t6833vu4/DeepSeek-V4.1-Flash-1214-Uncensored"),
    ).toBe("deepseek-v4.1-flash-1214");
  });

  it("extracts consistent stems across Qwen4-35B-A3B variants and subsets", () => {
    expect(extractFamilyStem("Qwen/Qwen4-35B-A3B")).toBe("qwen4-35b-a3b");
    expect(extractFamilyStem("RadixArk/Qwen4-35B-A3B-NVFP4")).toBe("qwen4-35b-a3b");
    expect(extractFamilyStem("ALDRISE/Qwen4-35B-A3B-ALDRISE-SM121")).toBe("qwen4-35b-a3b");
    expect(
      extractFamilyStem("huihui-ai/Huihui-Qwen4-35B-A3B-abliterated-GGUF--unsloth-UD-Q8_K_XL"),
    ).toBe("qwen4-35b-a3b");
    expect(extractFamilyStem("ukisai/Swift-Qwen4-35B-A3B")).toBe("qwen4-35b-a3b");
  });

  it("builds a 3-tier lineage graph with base, derivatives, and quants", () => {
    const base = mockModel("Qwen/Qwen4-35B-A3B", "1", { totalSize: 106e9 });
    const swift = mockModel("ukisai/Swift-Qwen4-35B-A3B", "2", {
      baseModel: "Qwen/Qwen4-35B-A3B",
      totalSize: 106e9,
    });
    const nvfp4 = mockModel("RadixArk/Qwen4-35B-A3B-NVFP4", "3", {
      quantization: "NVFP4",
      totalSize: 47e9,
    });
    const gguf = mockModel(
      "huihui-ai/Huihui-Qwen4-35B-A3B-abliterated-GGUF--unsloth-UD-Q8_K_XL",
      "4",
      { formats: ["gguf"], totalSize: 58e9 },
    );
    const unrelated = mockModel("deepseek-ai/DeepSeek-V4.1-Flash-1214", "9", {
      totalSize: 475e9,
    });

    const lineage = buildModelLineage(base, [base, swift, nvfp4, gguf, unrelated]);
    expect(lineage.totalNodes).toBe(4);
    expect(lineage.base.map((n) => n.model.modelId)).toEqual(["Qwen/Qwen4-35B-A3B"]);
    expect(lineage.derivatives.map((n) => n.model.modelId)).toEqual([
      "ukisai/Swift-Qwen4-35B-A3B",
    ]);
    expect(lineage.derivatives[0].reasons).toContain("base_model");
    expect(lineage.quants.map((n) => n.model.modelId).sort()).toEqual([
      "RadixArk/Qwen4-35B-A3B-NVFP4",
      "huihui-ai/Huihui-Qwen4-35B-A3B-abliterated-GGUF--unsloth-UD-Q8_K_XL",
    ]);
    expect(isLineageRelated(base, gguf)).toBe(true);
    expect(isLineageRelated(base, unrelated)).toBe(false);
  });

  it("links models sharing >=10 MiB cryptographic weight SHA-256 hashes", () => {
    const sharedHash = "f".repeat(64);
    const a = mockModel("orgA/CustomBase-70B", "a", {
      files: [{ name: "model-00001.safetensors", size: 4_000_000_000, sha256: sharedHash }],
    });
    const b = mockModel("orgB/TotallyDifferentName-v2", "b", {
      files: [{ name: "model-00001.safetensors", size: 4_000_000_000, sha256: sharedHash }],
    });

    const lineage = buildModelLineage(a, [a, b]);
    expect(lineage.totalNodes).toBe(2);
    const found = [...lineage.base, ...lineage.derivatives, ...lineage.quants].find(
      (n) => n.model.modelId === "orgB/TotallyDifferentName-v2",
    );
    expect(found?.reasons).toContain("shared_weights");
    expect(found?.sharedWeightFiles).toBe(1);
  });

  it("surfaces unarchived external baseModel when declared via NIP-35 tag", () => {
    const child = mockModel("OpenUncensored/DeepSeek-V4.1-Flash-1214-Uncensored", "c", {
      baseModel: "deepseek-ai/DeepSeek-V4.1-Flash-1214",
    });
    const lineage = buildModelLineage(child, [child]);
    expect(lineage.externalBaseModel).toBe("deepseek-ai/DeepSeek-V4.1-Flash-1214");
    expect(classifyLineageRole(child, false)).toBe("derivative");
  });
});

describe("3D lineage tree", () => {
  it("only draws parent branches for declared bases", () => {
    const a = mockModel("Qwen/Qwen4", "a");
    const b = mockModel("user/Qwen4-GGUF", "b", { baseModel: a.modelId });
    const c = mockModel("user/Qwen4-MLX", "c");
    const { branches, current } = lineageTree(buildModelLineage(b, [a, b, c]));
    expect(branches[branches[current].parent].id).toBe(a.modelId);
    expect(branches[current].level).toBe(1);
    expect(branches.find(n => n.id === c.modelId)?.parent).toBe(-1);
  });

  it("includes unarchived bases and breaks cycles", () => {
    const a = mockModel("org/A", "a", { baseModel: "org/B" });
    const b = mockModel("org/B", "b", { baseModel: "org/A" });
    const { branches, current } = lineageTree(buildModelLineage(a, [a]));
    expect(branches[branches[current].parent].node).toBeNull();
    const cyclic = lineageTree(buildModelLineage(a, [a, b]));
    expect(cyclic.branches.map(n => n.parent)).toEqual([-1, -1]);
  });
});

describe("catalog forest", () => {
  it("groups across pages and keeps inferred relatives separate from declared parents", () => {
    const base = mockModel("org/ModelAlpha", "0");
    const child = mockModel("team/OtherName", "1", { baseModel: base.modelId });
    const quant = mockModel("team/ModelAlpha-GGUF", "2");
    const others = Array.from({ length: 40 }, (_, i) =>
      mockModel("org/model-" + i, (i + 10).toString(16).padStart(40, "0")));
    const { nodes, trees } = catalogForest([base, ...others, child, quant, base]);
    expect(nodes).toHaveLength(43);
    expect(trees[0].ids).toEqual([0, 41, 42]);
    expect(nodes[41].parent).toBe(0);
    expect(nodes[42].parent).toBe(0);
    expect(nodes[42].inferred).toBe(true);
  });

  it("places derivatives between their stock and quantizations regardless of feed order", () => {
    const stock = mockModel("org/Stock", "a");
    const tune = mockModel("user/Tuned", "b", { baseModel: stock.modelId });
    const gguf = mockModel("user/Tuned-GGUF", "c", { baseModel: tune.modelId });
    const sibling = mockModel("user/Sibling", "d", { baseModel: stock.modelId });
    const { trees, nodes } = catalogForest([gguf, tune, stock, sibling]);
    expect(trees).toHaveLength(1);
    expect(trees[0].id).toBe(2);
    expect(nodes.map(n => n.depth)).toEqual([2, 1, 0, 1]);
    expect(nodes[0].offset).toBe(nodes[1].offset);
    expect(nodes[3].offset).toBeGreaterThan(nodes[1].offset);
  });

  it("uses a missing parent as the common root without inventing an archive", () => {
    const models = ["a", "b"].map(id => mockModel("user/" + id, id, { baseModel: "org/Missing" }));
    const { trees, nodes } = catalogForest(models);
    expect(trees).toHaveLength(1);
    expect(trees[0].external).toBe("org/Missing");
    expect(nodes.map(n => n.depth)).toEqual([1, 1]);
  });

  it("breaks cycles and avoids guessing between revisions", () => {
    const a = mockModel("org/A", "a", { baseModel: "org/B" });
    const b = mockModel("org/B", "b", { baseModel: "org/A" });
    expect(catalogForest([a, b]).nodes.map(n => n.parent)).toEqual([-1, -1]);
    const other = mockModel("org/B", "c");
    expect(catalogForest([a, b, other]).nodes[0].parent).toBe(-1);
  });

  it("keeps independent stocks separate even with identical weight files", () => {
    const files = [{ name: "weights", size: 32 * 1024 ** 2, sha256: "f".repeat(64) }];
    const { trees, nodes } = catalogForest([
      mockModel("org/A", "a", { files }), mockModel("org/B", "b", { files }),
    ]);
    expect(trees.map(t => t.ids)).toEqual([[0], [1]]);
    expect(nodes[1].parent).toBe(-1);
  });
});
