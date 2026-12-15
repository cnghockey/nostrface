/**
 * P2P slice phase 2: hf-import for models + datasets (fixtures, no live
 * network), revision pinning, flat HF web seeds, `--type dataset`, hybrid
 * publish + trackers, and `ow download --revision`.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";

import { generateSecretKey, nip19, getPublicKey } from "nostr-tools";
import {
  DEFAULT_TRACKERS,
  createModelEvent,
  parseMagnet,
  parseModelEvent,
  type ParsedModelEvent,
} from "@nostrface/core/node";

import {
  fetchHfRepo,
  hfResolveBase,
  hfUpstreamUrl,
  mergeHfTree,
  nextLink,
  parseHfDatasetApi,
  parseHfModelApi,
  parseHfTree,
  type HfImport,
} from "../src/hf.js";
import { gitBlobOid, runPublish } from "../src/publish.js";
import { runDownload, selectModelEvent, webSeedFileUrls, normalizePubkey } from "../src/download.js";
import { magnetForEvent } from "../src/magnet.js";
import { main } from "../src/cli.js";
import { bdecode, makeFixtureDir, startTestRelay } from "./helpers.js";

const FIX = path.join(__dirname, "fixtures", "hf");
const fixture = (name: string): unknown => JSON.parse(readFileSync(path.join(FIX, name), "utf8"));

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function capture() {
  const box = { out: "" };
  return { box, write: (s: string) => void (box.out += s) };
}

function jsonResponse(body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json", ...headers },
  });
}

/** Fake HF API over fixtures; records requested URLs + auth headers. */
function fakeHfFetch(routes: Record<string, { body: unknown; link?: string }>) {
  const calls: { url: string; auth?: string }[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, auth: headers.authorization });
    const r = routes[url];
    if (!r) return new Response("not found", { status: 404 });
    return jsonResponse(r.body, r.link ? { link: r.link } : {});
  }) as typeof fetch;
  return { impl, calls };
}

describe("hf-import parsers (fixtures)", () => {
  it("model: revision, upstream, flat web seed, formats", () => {
    const imp = parseHfModelApi(fixture("model.json"));
    expect(imp.type).toBe("model");
    expect(imp.revision).toBe("3f1c2a9e8b7d6c5f4e3d2c1b0a9f8e7d6c5b4a39");
    expect(imp.upstream).toBe("https://huggingface.co/acme/tiny-llama-gguf");
    expect(imp.webSeed).toBe(
      "https://huggingface.co/acme/tiny-llama-gguf/resolve/3f1c2a9e8b7d6c5f4e3d2c1b0a9f8e7d6c5b4a39/",
    );
    expect(imp.license).toBe("apache-2.0");
    expect(imp.architecture).toBe("llama");
    expect(imp.formats).toEqual(["gguf"]);
  });

  it("model tree: per-file LFS sha256 + git oids, sizes, totals", () => {
    const tree = parseHfTree(fixture("model-tree.json"));
    expect(tree).toHaveLength(5);
    const gguf = tree.find((f) => f.name === "tiny-llama.Q4_K_M.gguf")!;
    expect(gguf.sha256).toBe("2e9e0b7c3c0b1e8f5a4d6c7b8a9f0e1d2c3b4a5f6e7d8c9b0a1f2e3d4c5b6a79");
    expect(gguf.size).toBe(668788096);
    const cfg = tree.find((f) => f.name === "config.json")!;
    expect(cfg.sha256).toBeUndefined();
    expect(cfg.gitOid).toBe("9c8b7a6f5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b");
    const merged = mergeHfTree(parseHfModelApi(fixture("model.json")), tree);
    expect(merged.totalSize).toBe(1519 + 2210 + 591 + 668788096 + 1170781568);
    expect(merged.files.map((f) => f.name)[0]).toBe(".gitattributes");
  });

  it("dataset: datasets/ upstream + resolve base, pretty_name title, card license", () => {
    const imp = parseHfDatasetApi(fixture("dataset.json"));
    expect(imp.type).toBe("dataset");
    expect(imp.title).toBe("Tiny Corpus");
    expect(imp.license).toBe("cc-by-4.0");
    expect(imp.upstream).toBe("https://huggingface.co/datasets/acme/tiny-corpus");
    expect(imp.webSeed).toBe(
      "https://huggingface.co/datasets/acme/tiny-corpus/resolve/c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00/",
    );
    expect(imp.formats).toEqual(["jsonl", "parquet"]);
    expect(imp.architecture).toBeUndefined();
  });

  it("helpers: URLs, Link pagination header", () => {
    expect(hfUpstreamUrl("a/b", "dataset")).toBe("https://huggingface.co/datasets/a/b");
    expect(hfResolveBase("a/b", "main")).toBe("https://huggingface.co/a/b/resolve/main/");
    expect(nextLink('<https://huggingface.co/api/x?cursor=abc>; rel="next"')).toBe(
      "https://huggingface.co/api/x?cursor=abc",
    );
    expect(nextLink(null)).toBeUndefined();
  });
});

describe("fetchHfRepo (injected fetch, no network)", () => {
  const dsApi = "https://huggingface.co/api/datasets/acme/tiny-corpus";
  const sha = "c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00";
  const page1 = `${dsApi}/tree/${sha}?recursive=true`;
  const page2 = `${dsApi}/tree/${sha}?recursive=true&cursor=p2`;

  it("follows tree pagination and passes HF_TOKEN through", async () => {
    vi.stubEnv("HF_TOKEN", "hf_test_token");
    const { impl, calls } = fakeHfFetch({
      [dsApi]: { body: fixture("dataset.json") },
      [page1]: { body: fixture("dataset-tree-page1.json"), link: `<${page2}>; rel="next"` },
      [page2]: { body: fixture("dataset-tree-page2.json") },
    });
    const imp = await fetchHfRepo("acme/tiny-corpus", { type: "dataset", fetchImpl: impl });
    expect(calls.map((c) => c.url)).toEqual([dsApi, page1, page2]);
    expect(calls.every((c) => c.auth === "Bearer hf_test_token")).toBe(true);
    expect(imp.files.map((f) => f.name)).toEqual([
      ".gitattributes",
      "README.md",
      "data/train-00000-of-00002.parquet",
      "data/train-00001-of-00002.parquet",
      "data/validation.jsonl.gz",
    ]);
    expect(imp.files[2].sha256).toBe("a".repeat(64));
    expect(imp.totalSize).toBe(2307 + 812 + 104857600 + 99614720 + 5242880);
  });

  it("resolves an explicit --revision via /revision/<rev>", async () => {
    const { impl, calls } = fakeHfFetch({
      "https://huggingface.co/api/models/acme/tiny-llama-gguf/revision/v1.0": { body: fixture("model.json") },
      "https://huggingface.co/api/models/acme/tiny-llama-gguf/tree/3f1c2a9e8b7d6c5f4e3d2c1b0a9f8e7d6c5b4a39?recursive=true":
        { body: fixture("model-tree.json") },
    });
    const imp = await fetchHfRepo("acme/tiny-llama-gguf", { revision: "v1.0", fetchImpl: impl });
    expect(calls).toHaveLength(2);
    expect(imp.revision).toBe("3f1c2a9e8b7d6c5f4e3d2c1b0a9f8e7d6c5b4a39");
    expect(imp.files.filter((f) => f.sha256)).toHaveLength(2);
  });

  it("clear errors: 404 hints --dataset, 401 hints HF_TOKEN, bad ids rejected", async () => {
    const { impl } = fakeHfFetch({});
    await expect(fetchHfRepo("acme/nope", { fetchImpl: impl })).rejects.toThrow(/--dataset/);
    const deny = (async () => new Response("", { status: 401 })) as unknown as typeof fetch;
    await expect(fetchHfRepo("acme/gated", { fetchImpl: deny })).rejects.toThrow(/HF_TOKEN/);
    await expect(fetchHfRepo("bad id!", { fetchImpl: impl })).rejects.toThrow(/invalid/);
  });

  it("`ow hf-import --dataset` CLI path (stubbed global fetch)", async () => {
    const { impl } = fakeHfFetch({
      [dsApi]: { body: fixture("dataset.json") },
      [page1]: { body: fixture("dataset-tree-page1.json"), link: `<${page2}>; rel="next"` },
      [page2]: { body: fixture("dataset-tree-page2.json") },
    });
    vi.stubGlobal("fetch", impl);
    let out = "";
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((s: string | Uint8Array) => {
      out += String(s);
      return true;
    });
    cleanups.push(() => spy.mockRestore());
    const code = await main(["hf-import", "--dataset", "acme/tiny-corpus"]);
    spy.mockRestore();
    expect(code).toBe(0);
    const res = JSON.parse(out);
    expect(res.ok).toBe(true);
    expect(res.type).toBe("dataset");
    expect(res.revision).toBe(sha);
    expect(res.webSeed).toContain("/datasets/acme/tiny-corpus/resolve/" + sha + "/");
  });
});

// ---------------------------------------------------------------------------
// end-to-end: hf-import → publish (hybrid, pinned) → flat web seed download
// ---------------------------------------------------------------------------

function bytes(seed: number, size: number): Buffer {
  const b = Buffer.alloc(size);
  for (let i = 0; i < size; i++) b[i] = (i * 13 + seed * 7 + (i >> 9)) & 0xff;
  return b;
}

async function writeDatasetDir(dir: string, seed = 1): Promise<Record<string, Buffer>> {
  const files: Record<string, Buffer> = {
    ".gitattributes": Buffer.from("*.parquet filter=lfs diff=lfs merge=lfs -text\n"),
    "README.md": Buffer.from("# tiny dataset " + seed + "\n"),
    "data/train-00000-of-00001.parquet": bytes(seed, 70_000),
    "data/my file.jsonl": Buffer.from('{"a":1}\n{"a":2}\n'),
  };
  for (const [rel, data] of Object.entries(files)) {
    const p = path.join(dir, ...rel.split("/"));
    await mkdir(path.dirname(p), { recursive: true });
    await writeFile(p, data);
  }
  return files;
}

/** Tree-API JSON for local files (LFS for parquet, git oid for the rest). */
function treeFor(files: Record<string, Buffer>): unknown[] {
  return Object.entries(files).map(([rel, data]) => {
    const oid = createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");
    const e: Record<string, unknown> = { type: "file", oid, size: data.length, path: rel };
    if (rel.endsWith(".parquet")) {
      e.lfs = { oid: createHash("sha256").update(data).digest("hex"), size: data.length, pointerSize: 130 };
    }
    return e;
  });
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => resolve(port));
    });
  });
}

/** scripts/ow-static-server.mjs as a child process. */
async function startOwStatic(root: string): Promise<string> {
  const port = await freePort();
  const script = path.resolve(__dirname, "..", "..", "..", "scripts", "ow-static-server.mjs");
  const child = spawn(process.execPath, [script, root, String(port)], { stdio: ["ignore", "pipe", "inherit"] });
  cleanups.push(() => {
    child.kill();
  });
  await new Promise<void>((resolve, reject) => {
    child.stdout!.on("data", (d: Buffer) => {
      if (d.toString().includes("listening")) resolve();
    });
    child.once("exit", (c) => reject(new Error("ow-static exited " + c)));
  });
  return `http://127.0.0.1:${port}`;
}

async function hfImportFor(
  id: string,
  sha: string,
  files: Record<string, Buffer>,
  endpoint: string,
): Promise<HfImport> {
  const api = `${endpoint}/api/datasets/${id}`;
  const { impl } = fakeHfFetch({
    [api]: {
      body: {
        id,
        sha,
        tags: ["license:mit"],
        cardData: { pretty_name: "Tiny DS" },
        siblings: Object.keys(files).map((rfilename) => ({ rfilename })),
      },
    },
    [`${api}/tree/${sha}?recursive=true`]: { body: treeFor(files) },
  });
  return fetchHfRepo(id, { type: "dataset", endpoint, fetchImpl: impl });
}

/** What `ow publish <dir> --from-hf <id> --dataset` feeds runPublish. */
function publishInputFromHf(dir: string, hf: HfImport, nsec: string, relay: string) {
  return {
    dir,
    modelId: hf.modelId,
    title: hf.title,
    type: hf.type,
    license: hf.license,
    relays: [relay],
    nsec,
    webSeeds: [] as string[],
    flatWebSeeds: hf.webSeed ? [hf.webSeed] : [],
    pieceLength: 16384,
    revision: hf.revision,
    upstream: hf.upstream,
    upstreamFiles: new Map(hf.files.map((f) => [f.name, { sha256: f.sha256, gitOid: f.gitOid, size: f.size }])),
  };
}

describe("hf dataset → hybrid publish → flat web seed download", () => {
  it("pins revision, emits flat HF-style web seed, downloads + verifies via ow-static-server", async () => {
    const id = "acme/tiny-ds";
    const sha = "0123456789abcdef0123456789abcdef01234567";
    const relay = await startTestRelay();
    cleanups.push(relay.close);

    // "upstream": static server root mirrors HF's /datasets/<id>/resolve/<sha>/<path>
    const seedRoot = await makeFixtureDir("hf-seed");
    cleanups.push(() => rm(seedRoot, { recursive: true, force: true }));
    const resolveDir = path.join(seedRoot, "datasets", "acme", "tiny-ds", "resolve", sha);
    await mkdir(resolveDir, { recursive: true });
    const files = await writeDatasetDir(resolveDir);
    const endpoint = await startOwStatic(seedRoot);

    const hf = await hfImportFor(id, sha, files, endpoint);
    expect(hf.webSeed).toBe(`${endpoint}/datasets/acme/tiny-ds/resolve/${sha}/`);

    // local copy of the repo (as huggingface-cli download --local-dir would)
    const local = await makeFixtureDir("tiny-ds");
    cleanups.push(() => rm(local, { recursive: true, force: true }));
    await writeDatasetDir(local);
    await mkdir(path.join(local, ".cache", "huggingface"), { recursive: true });
    await writeFile(path.join(local, ".cache", "huggingface", "junk.lock"), "x");

    const secret = generateSecretKey();
    const pub = capture();
    expect(await runPublish(publishInputFromHf(local, hf, nip19.nsecEncode(secret), relay.url), pub.write)).toBe(0);
    const result = JSON.parse(pub.box.out);
    expect(result.type).toBe("dataset");
    expect(result.revision).toBe(sha);
    expect(result.formats).toEqual(["jsonl", "parquet"]);
    expect(result.warnings).toEqual([]);
    expect(result.files.map((f: { name: string }) => f.name)).not.toContain(".cache/huggingface/junk.lock");
    expect(result.infoHashV2).toMatch(/^[0-9a-f]{64}$/);
    expect(result.trackers).toEqual([...DEFAULT_TRACKERS]);

    // event tags
    const p = parseModelEvent(result.event)!;
    expect(p.type).toBe("dataset");
    expect(p.revision).toBe(sha);
    expect(p.upstream).toBe(`${endpoint}/datasets/acme/tiny-ds`);
    expect(p.infoHashV2).toBe(result.infoHashV2);
    expect(p.webSeedEntries).toEqual([{ url: hf.webSeed, flat: true }]);
    expect(p.totalSize).toBe(
      Object.entries(files)
        .filter(([name]) => !name.startsWith("."))
        .reduce((s, [, b]) => s + b.length, 0),
    );
    expect(p.files.every((f) => /^[0-9a-f]{64}$/.test(f.piecesRoot ?? ""))).toBe(true);

    // torrent: hybrid, trackers, flat seed NOT in url-list (not BEP-19)
    const t = bdecode(await readFile(result.torrentPath)) as Record<string, any>;
    expect(t.info["meta version"]).toBe(2);
    expect(t.announce).toBe(DEFAULT_TRACKERS[0]);
    expect(t["url-list"]).toBeUndefined();
    const m = parseMagnet(result.magnet);
    expect(m.infoHashV2Hex).toBe(result.infoHashV2);
    expect(m.webSeeds).toEqual([]);

    // download via the flat seed (base + path, URL-encoded segments)
    const out = await makeFixtureDir("dl");
    cleanups.push(() => rm(out, { recursive: true, force: true }));
    const dl = capture();
    const code = await runDownload({ modelId: id, dir: out, relays: [relay.url], revision: sha.slice(0, 10) }, dl.write);
    const dres = JSON.parse(dl.box.out);
    expect(code).toBe(0);
    expect(dres.ok).toBe(true);
    expect(dres.revision).toBe(sha);
    expect(dres.results).toHaveLength(3);
    for (const r of dres.results) {
      expect(r.status).toBe("verified");
      expect(r.url.startsWith(hf.webSeed!)).toBe(true);
    }
    expect(dres.results.find((r: { name: string }) => r.name === "data/my file.jsonl").url).toContain("my%20file.jsonl");
    expect(await readFile(path.join(out, "data", "train-00000-of-00001.parquet"))).toEqual(
      files["data/train-00000-of-00001.parquet"],
    );
  });

  it("refuses to publish when local bytes differ from the pinned upstream revision", async () => {
    const sha = "89abcdef0123456789abcdef0123456789abcdef";
    const upstreamFiles = await (async () => {
      const d = await makeFixtureDir("up");
      cleanups.push(() => rm(d, { recursive: true, force: true }));
      return writeDatasetDir(d, 1);
    })();
    const hf = await hfImportFor("acme/tiny-ds", sha, upstreamFiles, "https://huggingface.co");

    // LFS file mismatch (same size, different bytes)
    const local = await makeFixtureDir("tampered");
    cleanups.push(() => rm(local, { recursive: true, force: true }));
    await writeDatasetDir(local, 2);
    await writeFile(path.join(local, "README.md"), upstreamFiles["README.md"]);
    const nsec = nip19.nsecEncode(generateSecretKey());
    const input = { ...publishInputFromHf(local, hf, nsec, ""), relays: [] };
    await expect(runPublish(input, () => {})).rejects.toThrow(/differ from upstream revision .*train-00000/);

    // git-oid (non-LFS) mismatch
    await writeDatasetDir(local, 1);
    await writeFile(path.join(local, "data", "my file.jsonl"), '{"a":9}\n{"a":2}\n');
    await expect(runPublish(input, () => {})).rejects.toThrow(/my file\.jsonl/);

    // size mismatch fails fast
    await writeDatasetDir(local, 1);
    await writeFile(path.join(local, "README.md"), "different length");
    await expect(runPublish(input, () => {})).rejects.toThrow(/bytes but upstream/);

    // matching bytes: ok; extra local file → warning, not failure
    await writeDatasetDir(local, 1);
    await writeFile(path.join(local, "extra.txt"), "local only");
    const ok = capture();
    expect(await runPublish(input, ok.write)).toBe(0);
    expect(JSON.parse(ok.box.out).warnings[0]).toMatch(/extra\.txt: not in upstream/);
  });

  it("gitBlobOid matches git's blob hashing", async () => {
    const d = await makeFixtureDir("oid");
    cleanups.push(() => rm(d, { recursive: true, force: true }));
    await writeFile(path.join(d, "f"), "hello\n");
    // `printf 'hello\n' | git hash-object --stdin`
    expect(await gitBlobOid(path.join(d, "f"), 6)).toBe("ce013625030ba8dba906f756967f9e9ca394464a");
  });
});

describe("ow publish --type dataset / trackers", () => {
  it("auto-detects dataset formats and honours --tracker / --no-default-trackers", async () => {
    const dir = await makeFixtureDir("ds");
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    await writeDatasetDir(dir);
    const box = capture();
    await runPublish(
      {
        dir,
        modelId: "acme/ds",
        type: "dataset",
        relays: [],
        nsec: nip19.nsecEncode(generateSecretKey()),
        webSeeds: ["http://mirror.example/"],
        trackers: ["udp://127.0.0.1:6969/announce"],
      },
      box.write,
    );
    const r = JSON.parse(box.box.out);
    const tags = r.event.tags as string[][];
    expect(tags).toContainEqual(["type", "dataset"]);
    expect(tags.filter((t) => t[0] === "format").map((t) => t[1])).toEqual(["jsonl", "parquet"]);
    expect(tags.filter((t) => t[0] === "tracker").map((t) => t[1])).toEqual(["udp://127.0.0.1:6969/announce"]);
    expect(tags).toContainEqual(["webseed", "http://mirror.example/"]);
    expect(tags.find((t) => t[0] === "title")?.[1]).toBe(path.basename(dir));
    expect(tags.find((t) => t[0] === "t")?.[1]).toBe(path.basename(dir));
    expect(r.pieceLength).toBe(262144); // Packing Standard v1.1 minimum (256 KiB)
    const t = bdecode(await readFile(r.torrentPath)) as Record<string, any>;
    expect(t["url-list"]).toEqual(["http://mirror.example/"]);
  });

  it("CLI: --dataset --tracker --no-default-trackers wiring", async () => {
    const dir = await makeFixtureDir("cli-ds");
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    await writeDatasetDir(dir);
    let out = "";
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((s: string | Uint8Array) => {
      out += String(s);
      return true;
    });
    cleanups.push(() => spy.mockRestore());
    vi.stubEnv("OW_RELAYS", "");
    const code = await main([
      "publish", dir, "--id", "acme/cli-ds", "--dataset",
      "--tracker", "udp://a:1/announce", "--no-default-trackers",
      "--nsec", nip19.nsecEncode(generateSecretKey()),
    ]);
    spy.mockRestore();
    expect(code).toBe(0);
    const r = JSON.parse(out);
    expect(r.type).toBe("dataset");
    expect(r.trackers).toEqual(["udp://a:1/announce"]);
    await expect(main(["publish", dir, "--id", "x/y", "--piece-length", "4096", "--nsec", "x"])).rejects.toThrow(
      /power of two/,
    );
  });
});

describe("revision selection + web seed URL semantics", () => {
  const sk1 = generateSecretKey();
  const sk2 = generateSecretKey();
  const mk = (rev: string | undefined, createdAt: number, sk = sk1): ParsedModelEvent =>
    parseModelEvent(
      createModelEvent(
        { title: "t", modelId: "a/b", infoHashHex: "f".repeat(40), files: [], revision: rev, createdAt },
        sk,
      ),
    )!;

  it("default = newest; --revision exact or prefix; --author filters", () => {
    const evs = [mk("1111111aaaa", 100), mk("2222222bbbb", 300), mk(undefined, 200), mk("3333333cccc", 400, sk2)];
    expect(selectModelEvent(evs, { modelId: "a/b" }).selected!.revision).toBe("3333333cccc");
    expect(selectModelEvent(evs, { modelId: "a/b", revision: "1111111aaaa" }).selected!.event.created_at).toBe(100);
    expect(selectModelEvent(evs, { modelId: "a/b", revision: "2222222" }).selected!.revision).toBe("2222222bbbb");
    expect(selectModelEvent(evs, { modelId: "a/b", revision: "222" }).selected).toBeNull(); // short prefix
    const trusted = selectModelEvent(evs, { modelId: "a/b", authors: [nip19.npubEncode(getPublicKey(sk1))] });
    expect(trusted.selected!.revision).toBe("2222222bbbb");
    expect(trusted.revisions.sort()).toEqual(["1111111aaaa", "2222222bbbb"]);
    expect(() => normalizePubkey("nope")).toThrow(/invalid author/);
  });

  it("flat = base + path; plain = legacy join then BEP-19 name/path", () => {
    expect(webSeedFileUrls({ url: "https://hf.co/a/b/resolve/r/", flat: true }, "d/x y.bin", "tor")).toEqual([
      "https://hf.co/a/b/resolve/r/d/x%20y.bin",
    ]);
    expect(webSeedFileUrls({ url: "http://m/", flat: false }, "d/x.bin", "tor")).toEqual([
      "http://m/d/x.bin",
      "http://m/tor/d/x.bin",
    ]);
    expect(webSeedFileUrls("http://m", "x.bin")).toEqual(["http://m/x.bin"]);
  });

  it("magnetForEvent: v1+v2, trackers, BEP-19 seeds only", () => {
    const p = parseModelEvent(
      createModelEvent(
        {
          title: "t",
          modelId: "a/b",
          infoHashHex: "f".repeat(40),
          infoHashV2Hex: "e".repeat(64),
          trackers: ["udp://t:1"],
          files: [{ name: "x", size: 3 }],
          webSeeds: ["http://bep19/"],
          flatWebSeeds: ["http://flat/"],
        },
        sk1,
      ),
    )!;
    const m = parseMagnet(magnetForEvent(p));
    expect(m.infoHashHex).toBe("f".repeat(40));
    expect(m.infoHashV2Hex).toBe("e".repeat(64));
    expect(m.trackers).toEqual(["udp://t:1"]);
    expect(m.webSeeds).toEqual(["http://bep19/"]);
    expect(m.length).toBe(3);
  });

  it("download --revision against a relay picks the pinned event's bytes", async () => {
    const relay = await startTestRelay();
    cleanups.push(relay.close);
    const sk = generateSecretKey();
    const nsec = nip19.nsecEncode(sk);
    const revs = ["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"];
    const seedRoot = await makeFixtureDir("revs");
    cleanups.push(() => rm(seedRoot, { recursive: true, force: true }));
    const base = await startOwStatic(seedRoot);
    for (const [i, rev] of revs.entries()) {
      const d = path.join(seedRoot, "resolve", rev);
      await mkdir(d, { recursive: true });
      await writeDatasetDir(d, i + 10);
      await runPublish(
        {
          dir: d,
          modelId: "acme/revs",
          relays: [relay.url],
          nsec,
          webSeeds: [],
          flatWebSeeds: [`${base}/resolve/${rev}/`],
          revision: rev,
          trackers: [],
        },
        () => {},
      );
    }
    for (const [i, rev] of revs.entries()) {
      const out = await makeFixtureDir("revdl");
      cleanups.push(() => rm(out, { recursive: true, force: true }));
      const box = capture();
      expect(await runDownload({ modelId: "acme/revs", dir: out, relays: [relay.url], revision: rev }, box.write)).toBe(0);
      expect(JSON.parse(box.box.out).revision).toBe(rev);
      expect(await readFile(path.join(out, "README.md"), "utf8")).toBe("# tiny dataset " + (i + 10) + "\n");
    }
    const miss = capture();
    expect(await runDownload({ modelId: "acme/revs", dir: seedRoot, relays: [relay.url], revision: "c".repeat(40) }, miss.write)).toBe(1);
    const mres = JSON.parse(miss.box.out);
    expect(mres.ok).toBe(false);
    expect(mres.availableRevisions.sort()).toEqual(revs);
  });
});
