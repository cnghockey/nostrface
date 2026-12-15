/**
 * CLI integration tests on temp fixture dirs:
 *  - publish -> metainfo -> magnet round-trip (incl. relay publish)
 *  - hash tamper detection + verify command exit codes
 *  - download via web seeds (verified + resume) and needs_torrent_client fallback
 */

import { afterEach, describe, expect, it } from "vitest";
import { readFile, writeFile, rm, mkdir } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";

import { generateSecretKey,nip19 } from "nostr-tools";
import { parseMagnet, parseSeedingStatusEvent, sha256File } from "@nostrface/core/node";

import { runPublish } from "../src/publish.js";
import { runVerify } from "../src/verify.js";
import { runSearch } from "../src/search.js";
import { runInfo } from "../src/info.js";
import { runDownload } from "../src/download.js";
import { runSeedStatus } from "../src/social.js";
import {
  makeFixtureDir,
  writeModelDir,
  startTestRelay,
  startStaticServer,
  bdecode,
  type TestRelay,
  type TestServer,
} from "./helpers.js";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

function capture(): { out: string; write: (s: string) => void } {
  const box = { out: "" };
  return {
    get out() {
      return box.out;
    },
    write: (s: string) => {
      box.out += s;
    },
  };
}

async function publishFixture(opts?: { webSeeds?: string[]; relay?: TestRelay }) {
  const dir = await makeFixtureDir("model");
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  const names = await writeModelDir(dir);
  const secret = generateSecretKey();
  const nsec = nip19.nsecEncode(secret);
  const box = capture();
  const code = await runPublish(
    {
      dir,
      modelId: "acme/qwen-72b-test",
      title: "Qwen 72B Test",
      license: "apache-2.0",
      architecture: "x86_64",
      quantization: "Q4_K_M",
      params: "72B",
      relays: opts?.relay ? [opts.relay.url] : [],
      nsec,
      webSeeds: opts?.webSeeds ?? [],
      pieceLength: 16384,
    },
    box.write,
  );
  return { dir, names, code, result: JSON.parse(box.out), secret, nsec };
}

describe("ow publish", () => {
  it("publish -> metainfo -> magnet round-trip", async () => {
    const relay = await startTestRelay();
    cleanups.push(relay.close);
    const { dir, names, code, result } = await publishFixture({ relay });

    expect(code).toBe(0);
    expect(result.ok).toBe(true);
    expect(result.modelId).toBe("acme/qwen-72b-test");
    expect(result.publish.accepted).toBe(true);
    expect(result.publish.acceptedBy).toContain(relay.url);

    // .torrent written next to the model dir
    const torrentPath = path.join(dir, path.basename(dir) + ".torrent");
    expect(result.torrentPath).toBe(torrentPath);
    const torrent = bdecode(await readFile(torrentPath)) as {
      info: {
        name: string;
        "piece length": number;
        files: { path: string[]; length: number; attr?: string }[];
      };
    };
    expect(torrent.info.name).toBe(path.basename(dir));
    expect(torrent.info["piece length"]).toBe(16384);
    // hybrid (BEP-52) torrents add BEP-47 pad files (attr "p") between files
    expect(torrent.info.files.filter((f) => f.attr !== "p").length).toBe(names.length);

    // magnet round-trip: infohash + total length
    const magnet = parseMagnet(result.magnet);
    expect(magnet.infoHashHex).toBe(result.infoHash);
    expect(magnet.length).toBe(
      result.files.reduce((s: number, f: { size: number }) => s + f.size, 0),
    );

    // kind-2003 event carries the same infohash and per-file sha256
    const ev = result.event as {
      kind: number;
      tags: string[][];
    };
    expect(ev.kind).toBe(2003);
    const dTag = ev.tags.find((t) => t[0] === "d");
    const xTag = ev.tags.find((t) => t[0] === "x");
    expect(dTag?.[1]).toBe("acme/qwen-72b-test");
    expect(xTag?.[1]).toBe(result.infoHash);
    for (const f of result.files as { name: string; sha256: string }[]) {
      const actual = await sha256File(path.join(dir, f.name));
      expect(actual).toBe(f.sha256);
      const shaTag = ev.tags.find((t) => t[0] === "sha256" && t[1] === f.name);
      expect(shaTag?.[2]).toBe(f.sha256);
    }

    // relay stored the published event
    // relay stored the published event
    expect(relay.store.some((e) => e.id === ev.id)).toBe(true);
  });

  it("publish without relays skips publishing but still writes torrent+magnet", async () => {
    const { code, result } = await publishFixture();
    expect(code).toBe(0);
    expect(result.publish).toEqual({ skipped: true });
    expect(result.magnet.startsWith("magnet:?xt=urn:btih:")).toBe(true);
  });

  it("matches Packing Standard v1.1 conformance vector by default when --revision is set", async () => {
    const dir = await makeFixtureDir("pf-v11-");
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    await mkdir(path.join(dir, "a"), { recursive: true });
    await writeFile(path.join(dir, "a.txt"), Buffer.from("hello"));
    await writeFile(path.join(dir, "a", "b"), Buffer.alloc(16385, 0x78));
    await writeFile(path.join(dir, ".gitattributes"), "*.bin filter=lfs\n");

    const nsec = nip19.nsecEncode(generateSecretKey());
    const box = capture();
    const code = await runPublish(
      {
        dir,
        modelId: "unsloth/Qwen4-35B-A3B-GGUF",
        revision: "3ef64303abd0e81681d257437fc35d1ab0d49519",
        relays: [],
        nsec,
        webSeeds: [],
      },
      box.write,
    );
    expect(code).toBe(0);
    const result = JSON.parse(box.out);
    expect(result.name).toBe("unsloth--Qwen4-35B-A3B-GGUF@3ef64303abd0");
    expect(result.pieceLength).toBe(262144);
    expect(result.infoHash).toBe("74315edc8eadb7c1473b4d10134190175f932a36");
    expect(result.infoHashV2).toBe(
      "d0ec013e7d72f63c5e181f81e1d0defffdb2a0343fb1d72621c678af412d0815",
    );
  });
});

describe("ow verify", () => {
  it("exit 0 when all files verified", async () => {
    const { dir, result } = await publishFixture();
    const evFile = path.join(dir, "event.json");
    await writeFile(evFile, JSON.stringify(result.event));
    const box = capture();
    const code = await runVerify(evFile, dir, box.write);
    expect(code).toBe(0);
    const out = JSON.parse(box.out);
    expect(out.ok).toBe(true);
    expect(out.summary).toEqual({
      verified: 3,
      tampered: 0,
      missing: 0,
      noHashPublished: 0,
    });
  });

  it("exit 1 + tampered status when a file hash is tampered", async () => {
    const { dir, result } = await publishFixture();
    await writeFile(path.join(dir, "config.json"), '{"tampered":true}');
    const evFile = path.join(dir, "event.json");
    await writeFile(evFile, JSON.stringify(result.event));
    const box = capture();
    const code = await runVerify(evFile, dir, box.write);
    expect(code).toBe(1);
    const out = JSON.parse(box.out);
    expect(out.summary.tampered).toBe(1);
    const configResult = out.results.find(
      (r: { name: string }) => r.name === "config.json",
    );
    expect(configResult.status).toBe("tampered");
  });

  it("exit 1 when a published file is missing on disk", async () => {
    const { dir, result } = await publishFixture();
    await rm(path.join(dir, "sub", "notes.txt"));
    const evFile = path.join(dir, "event.json");
    await writeFile(evFile, JSON.stringify(result.event));
    const box = capture();
    const code = await runVerify(evFile, dir, box.write);
    expect(code).toBe(1);
    const out = JSON.parse(box.out);
    expect(out.summary.missing).toBe(1);
  });

  it("exit 2 for invalid/unsigned event", async () => {
    const { dir, result } = await publishFixture();
    const bad = result.event;
    bad.id = "00".repeat(32);
    const evFile = path.join(dir, "bad-event.json");
    await writeFile(evFile, JSON.stringify(bad));
    const box = capture();
    const code = await runVerify(evFile, dir, box.write);
    expect(code).toBe(2);
  });
});

describe("ow search / info", () => {
  it("search filters by name/org tokens; info returns parsed event + magnet", async () => {
    const relay = await startTestRelay();
    cleanups.push(relay.close);
    const { result } = await publishFixture({ relay });

    const sBox = capture();
    const sCode = await runSearch("qwen 72b", [relay.url], sBox.write);
    expect(sCode).toBe(0);
    const sOut = JSON.parse(sBox.out);
    expect(sOut.count).toBe(1);
    expect(sOut.results[0].modelId).toBe("acme/qwen-72b-test");

    const sMiss = capture();
    await runSearch("llama 3", [relay.url], sMiss.write);
    expect(JSON.parse(sMiss.out).count).toBe(0);

    const iBox = capture();
    const iCode = await runInfo("acme/qwen-72b-test", [relay.url], iBox.write);
    expect(iCode).toBe(0);
    const iOut = JSON.parse(iBox.out);
    expect(iOut.infoHash).toBe(result.infoHash);
    expect(parseMagnet(iOut.magnet).infoHashHex).toBe(result.infoHash);
    expect(iOut.event.id).toBe(result.event.id);
  });
});

describe("ow download", () => {
  it("downloads via web seeds with streaming sha256 verification", async () => {
    const relay = await startTestRelay();
    cleanups.push(relay.close);
    const seedDir = await makeFixtureDir("seed");
    cleanups.push(() => rm(seedDir, { recursive: true, force: true }));
    await writeModelDir(seedDir);
    const server = await startStaticServer(seedDir);
    cleanups.push(server.close);

    // publish a model dir with identical content and a webseed at the server
    const dir = await makeFixtureDir("model");
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    await writeModelDir(dir);
    const secret = generateSecretKey();
    const pub = capture();
    const code = await runPublish(
      {
        dir,
        modelId: "acme/qwen-72b-web",
        relays: [relay.url],
        nsec: nip19.nsecEncode(secret),
        webSeeds: [server.url],
        pieceLength: 16384,
      },
      pub.write,
    );
    expect(code).toBe(0);
    const pubOut = JSON.parse(pub.out);

    const outDir = await makeFixtureDir("dl");
    cleanups.push(() => rm(outDir, { recursive: true, force: true }));
    const dBox = capture();
    const dCode = await runDownload(
      { modelId: "acme/qwen-72b-web", dir: outDir, relays: [relay.url] },
      dBox.write,
    );
    expect(dCode).toBe(0);
    const dOut = JSON.parse(dBox.out);
    expect(dOut.ok).toBe(true);
    expect(dOut.results.every((r: { status: string }) => r.status === "verified")).toBe(true);
    expect(dOut.results.length).toBe(3);
    // files landed on disk with the published hashes
    for (const f of pubOut.files as { name: string; sha256: string }[]) {
      const actual = await sha256File(path.join(outDir, f.name));
      expect(actual).toBe(f.sha256);
    }
  });

  it("resumes a partial .part download", async () => {
    const relay = await startTestRelay();
    cleanups.push(relay.close);
    const seedDir = await makeFixtureDir("seed2");
    cleanups.push(() => rm(seedDir, { recursive: true, force: true }));
    await writeModelDir(seedDir);
    const server = await startStaticServer(seedDir);
    cleanups.push(server.close);

    const dir = await makeFixtureDir("modelr");
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    await writeModelDir(dir);
    const secret = generateSecretKey();
    const pub = capture();
    await runPublish(
      {
        dir,
        modelId: "acme/resume-test",
        relays: [relay.url],
        nsec: nip19.nsecEncode(secret),
        webSeeds: [server.url],
        pieceLength: 16384,
      },
      pub.write,
    );
    const pubOut = JSON.parse(pub.out);

    // pre-create a partial .part with the first 100 KiB of model.gguf
    const outDir = await makeFixtureDir("dlr");
    cleanups.push(() => rm(outDir, { recursive: true, force: true }));
    const full = await readFile(path.join(seedDir, "model.gguf"));
    await writeFile(path.join(outDir, "model.gguf.part"), full.subarray(0, 100 * 1024));

    const dBox = capture();
    const dCode = await runDownload(
      { modelId: "acme/resume-test", dir: outDir, relays: [relay.url] },
      dBox.write,
    );
    expect(dCode).toBe(0);
    const dOut = JSON.parse(dBox.out);
    const gguf = dOut.results.find((r: { name: string }) => r.name === "model.gguf");
    expect(gguf.status).toBe("verified");
    const actual = await sha256File(path.join(outDir, "model.gguf"));
    const expected = (pubOut.files as { name: string; sha256: string }[]).find(
      (f) => f.name === "model.gguf",
    )?.sha256;
    expect(actual).toBe(expected);
  });

  it("emits needs_torrent_client when no web seeds are published", async () => {
    const relay = await startTestRelay();
    cleanups.push(relay.close);
    await publishFixture({ relay });
    const outDir = await makeFixtureDir("dl-none");
    cleanups.push(() => rm(outDir, { recursive: true, force: true }));
    const box = capture();
    const code = await runDownload(
      { modelId: "acme/qwen-72b-test", dir: outDir, relays: [relay.url] },
      box.write,
    );
    expect(code).toBe(0);
    const out = JSON.parse(box.out);
    expect(out.needs_torrent_client).toBe(true);
    expect(out.magnet.startsWith("magnet:?xt=urn:btih:")).toBe(true);
  });

  it("pulls and verifies a single BEP-47/52 slice (--slice) and announces slice seed-status", async () => {
    const relay = await startTestRelay();
    cleanups.push(relay.close);
    const seedDir = await makeFixtureDir("slice-seed");
    cleanups.push(() => rm(seedDir, { recursive: true, force: true }));
    await writeFile(path.join(seedDir, "a-shard.bin"), Buffer.alloc(6000, 0xaa));
    await writeFile(path.join(seedDir, "b-shard.bin"), Buffer.alloc(6000, 0xbb));
    await writeFile(path.join(seedDir, "c-shard.bin"), Buffer.alloc(6000, 0xcc));

    const server = await startStaticServer(seedDir);
    cleanups.push(server.close);
    const secret = generateSecretKey();
    const pub = capture();
    await runPublish(
      {
        dir: seedDir,
        modelId: "acme/sliced-model",
        relays: [relay.url],
        nsec: nip19.nsecEncode(secret),
        webSeeds: [server.url],
        pieceLength: 16384,
      },
      pub.write,
    );

    const outDir = await makeFixtureDir("slice-out");
    cleanups.push(() => rm(outDir, { recursive: true, force: true }));
    const dBox = capture();
    const dCode = await runDownload(
      {
        modelId: "acme/sliced-model",
        dir: outDir,
        relays: [relay.url],
        p2p: false,
        slice: "s01",
        sliceTargetBytes: 8000, // 3 slices: s00=[a], s01=[b], s02=[c]
      },
      dBox.write,
    );
    expect(dCode).toBe(0);
    const dOut = JSON.parse(dBox.out);
    expect(dOut.ok).toBe(true);
    expect(dOut.slice).toBe("s01");
    expect(dOut.totalSlices).toBe(3);
    expect(dOut.results.map((r: { name: string }) => r.name)).toEqual(["b-shard.bin"]);
    expect(dOut.results[0].status).toBe("verified");
    // Ensure s00/s02 files were NOT downloaded
    await expect(readFile(path.join(outDir, "a-shard.bin"))).rejects.toThrow();

    // Unknown slice fails cleanly with availableSlices
    const badBox = capture();
    const badCode = await runDownload(
      {
        modelId: "acme/sliced-model",
        dir: outDir,
        relays: [relay.url],
        p2p: false,
        slice: "s99",
        sliceTargetBytes: 8000,
      },
      badBox.write,
    );
    expect(badCode).toBe(1);
    expect(JSON.parse(badBox.out).availableSlices).toHaveLength(3);

    // Announce partial slice seeding on Nostr (kind:2005 with ["slice", "s01"])
    const stBox = capture();
    const stCode = await runSeedStatus(
      {
        modelId: "acme/sliced-model",
        relays: [relay.url],
        nsec: nip19.nsecEncode(secret),
        slices: ["s1", "s02"],
      },
      stBox.write,
    );
    expect(stCode).toBe(0);
    const parsedStatus = parseSeedingStatusEvent(JSON.parse(stBox.out).event)!;
    expect(parsedStatus.slices).toEqual(["s01", "s02"]);
  });
});
