/**
 * P2P slice phase 4: tracker scrape (BEP-15 UDP + BEP-48 HTTP) against a
 * local bittorrent-tracker, max-aggregation, `ow scrape --publish` signed
 * kind-2005 events, and the relay's in-process `--scrape-interval` loop.
 */

import { afterEach, describe, expect, it } from "vitest";
import { mkdir, rm } from "node:fs/promises";
import dgram from "node:dgram";
import path from "node:path";

import { generateSecretKey, getPublicKey, nip19 } from "nostr-tools";
import {
  RelayPool,
  SWARM_HEALTH_KIND,
  latestSwarmHealth,
  parseSwarmHealthEvent,
} from "@nostrface/core/node";
import { startRelay } from "@nostrface/relay";
import {
  bdecodeBinary,
  httpScrapeUrl,
  parseDuration,
  scrapeSwarms,
  scrapeTracker,
} from "@nostrface/relay/scrape";

import { runPublish } from "../src/publish.js";
import { runScrape } from "../src/scrape.js";
import { main } from "../src/cli.js";
import { makeFixtureDir, writeModelDir } from "./helpers.js";
import { fakeAnnounce, startLocalTracker } from "./tracker-helpers.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
});

const H1 = "a1".repeat(20); // bytes >= 0x80: exercises tracker key-encoding quirks
const H2 = "22".repeat(20);

function chunks() {
  const out: string[] = [];
  return { out, write: (s: string) => void out.push(s) };
}

/** A UDP port with nobody answering (bound, then never replies). */
async function deadUdp(): Promise<string> {
  const s = dgram.createSocket("udp4");
  await new Promise<void>((r) => s.bind(0, "127.0.0.1", () => r()));
  cleanups.push(() => new Promise<void>((r) => s.close(() => r())));
  return `udp://127.0.0.1:${s.address().port}`;
}

async function publishTo(relayUrl: string, modelId: string, trackers: string[]) {
  const root = await makeFixtureDir("scr");
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const dir = path.join(root, modelId.split("/")[1]);
  await mkdir(dir);
  await writeModelDir(dir);
  const box = chunks();
  expect(
    await runPublish(
      {
        dir,
        modelId,
        relays: [relayUrl],
        nsec: nip19.nsecEncode(generateSecretKey()),
        webSeeds: [],
        trackers,
        pieceLength: 16384,
        outDir: root,
      },
      box.write,
    ),
  ).toBe(0);
  return JSON.parse(box.out.join("")) as { infoHash: string; infoHashV2: string };
}

describe("scrape helpers", () => {
  it("parseDuration / httpScrapeUrl / bdecodeBinary", () => {
    expect(parseDuration("15m")).toBe(900_000);
    expect(parseDuration("1h30m")).toBe(5_400_000);
    expect(parseDuration("90")).toBe(90_000);
    expect(parseDuration("250ms")).toBe(250);
    expect(() => parseDuration("soon")).toThrow(/invalid duration/);
    expect(httpScrapeUrl("http://t.example/announce")).toBe("http://t.example/scrape");
    expect(httpScrapeUrl("https://t.example/x/announce.php?passkey=1")).toBe("https://t.example/x/scrape.php?passkey=1");
    expect(httpScrapeUrl("http://t.example/a")).toBeNull();
    const d = bdecodeBinary(Buffer.from("d5:filesd2:\xff\x00d8:completei3eeee", "latin1")) as Map<string, any>;
    expect((d.get("files") as Map<string, any>).get("\xff\x00").get("complete")).toBe(3);
  });
});

describe("tracker scrape against a local bittorrent-tracker", () => {
  it("HTTP and UDP scrape report seeders/leechers/completed", async () => {
    const tr = await startLocalTracker();
    cleanups.push(tr.close);
    await fakeAnnounce(tr.http, H1, { seeder: true, port: 7001 });
    await fakeAnnounce(tr.http, H1, { seeder: true, port: 7002, completed: true });
    await fakeAnnounce(tr.http, H1, { seeder: false, port: 7003 });

    for (const url of [tr.http, tr.udp]) {
      const r = await scrapeTracker(url, [H1, H2], { timeoutMs: 3000, allowLoopback: true });
      expect(r.ok, `${url}: ${r.error}`).toBe(true);
      expect(r.counts.get(H1)).toMatchObject({ seeders: 2, leechers: 1 });
      expect(r.counts.get(H1)!.completed).toBeGreaterThanOrEqual(1);
      // unknown hash: tracker reports zeros (or omits it)
      expect(r.counts.get(H2)?.seeders ?? 0).toBe(0);
    }
  });

  it("aggregates the max across trackers; dead trackers are reported, not fatal", async () => {
    const a = await startLocalTracker();
    const b = await startLocalTracker();
    cleanups.push(a.close, b.close);
    for (let i = 0; i < 4; i++) await fakeAnnounce(a.http, H1, { seeder: true, port: 7100 + i });
    await fakeAnnounce(a.http, H1, { seeder: false, port: 7200 });
    for (let i = 0; i < 2; i++) await fakeAnnounce(b.http, H1, { seeder: true, port: 7300 + i });
    for (let i = 0; i < 3; i++) await fakeAnnounce(b.http, H1, { seeder: false, port: 7400 + i });
    const dead = await deadUdp();

    const [r] = await scrapeSwarms(
      [{ infoHash: H1, trackers: [a.udp, b.http, dead] }],
      { timeoutMs: 1500, allowLoopback: true },
    );
    expect(r.seeders).toBe(4);
    expect(r.leechers).toBe(3);
    expect(r.health).toBe("vulnerable");
    expect(r.respondedTrackers.sort()).toEqual([a.udp, b.http].sort());
    const d = r.perTracker.find((p) => p.tracker === dead)!;
    expect(d.ok).toBe(false);
    expect(d.error).toMatch(/timeout/);
  });
});

describe("ow scrape", () => {
  it("scrapes one model, --all, and --publish signs kind-2005 events", async () => {
    const tr = await startLocalTracker();
    cleanups.push(tr.close);
    const relay = await startRelay(0, "127.0.0.1");
    cleanups.push(() => relay.close());
    const m1 = await publishTo(relay.url, "acme/scrape-one", [tr.http, tr.udp]);
    const m2 = await publishTo(relay.url, "acme/scrape-two", [tr.udp]);
    for (let i = 0; i < 12; i++) await fakeAnnounce(tr.http, m1.infoHash, { seeder: true, port: 7500 + i });

    const one = chunks();
    expect(
      await runScrape(
        { modelId: "acme/scrape-one", relays: [relay.url], timeoutMs: 2000, allowLoopback: true },
        one.write,
      ),
    ).toBe(0);
    const r1 = JSON.parse(one.out.join(""));
    expect(r1.count).toBe(1);
    expect(r1.results[0]).toMatchObject({
      modelId: "acme/scrape-one",
      infoHash: m1.infoHash,
      infoHashV2: m1.infoHashV2,
      seeders: 12,
      health: "immortal",
      known: true,
    });
    expect(r1.publish).toBeUndefined();

    // --all --publish through the CLI entry point
    const sk = generateSecretKey();
    const origWrite = process.stdout.write.bind(process.stdout);
    let captured = "";
    (process.stdout as any).write = (s: string) => ((captured += s), true);
    let code: number;
    const prevAllowLoopback = process.env.NF_SCRAPE_ALLOW_LOOPBACK;
    process.env.NF_SCRAPE_ALLOW_LOOPBACK = "1";
    try {
      code = await main([
        "scrape", "--all", "--relay", relay.url, "--timeout", "2s",
        "--publish", "--nsec", nip19.nsecEncode(sk),
      ]);
    } finally {
      if (prevAllowLoopback === undefined) delete process.env.NF_SCRAPE_ALLOW_LOOPBACK;
      else process.env.NF_SCRAPE_ALLOW_LOOPBACK = prevAllowLoopback;
      (process.stdout as any).write = origWrite;
    }
    expect(code).toBe(0);
    const all = JSON.parse(captured);
    expect(all.count).toBe(2);
    expect(all.publish).toMatchObject({ events: 2, accepted: 2 });
    const byId = Object.fromEntries(all.results.map((r: any) => [r.modelId, r]));
    expect(byId["acme/scrape-two"]).toMatchObject({ seeders: 0, health: "endangered", known: true });

    // events on the relay parse with core, are signed by the scraper key
    const pool = new RelayPool([relay.url]);
    await pool.connect();
    const evs = await pool.query({ kinds: [SWARM_HEALTH_KIND] });
    pool.close();
    expect(evs).toHaveLength(2);
    const parsed = evs.map((e) => parseSwarmHealthEvent(e)!);
    expect(parsed.every((p) => p.pubkey === getPublicKey(sk))).toBe(true);
    const latest = latestSwarmHealth(evs, { trustedPubkeys: [getPublicKey(sk)] });
    expect(latest.get(m1.infoHash)).toMatchObject({ seeders: 12, health: "immortal", modelId: "acme/scrape-one" });
    expect(latest.get(m1.infoHash)!.trackers.sort()).toEqual([tr.http, tr.udp].sort());
    expect(latest.get(m2.infoHash)?.health).toBe("endangered");
  });

  it("does not publish 'unknown' results when every tracker is down", async () => {
    const relay = await startRelay(0, "127.0.0.1");
    cleanups.push(() => relay.close());
    const dead = await deadUdp();
    await publishTo(relay.url, "acme/dark", [dead]);
    const box = chunks();
    expect(
      await runScrape(
        { modelId: "acme/dark", relays: [relay.url], timeoutMs: 800, publish: true, nsec: nip19.nsecEncode(generateSecretKey()) },
        box.write,
      ),
    ).toBe(0);
    const r = JSON.parse(box.out.join(""));
    expect(r.results[0].known).toBe(false);
    expect(r.publish).toMatchObject({ events: 0, skipped: 1 });
  });
});

describe("relay --scrape-interval (in-process)", () => {
  it("scrapeNow() and the timer publish kind-2005 events into the relay itself", async () => {
    const tr = await startLocalTracker();
    cleanups.push(tr.close);
    const sk = generateSecretKey();
    let onCycle!: (n: number) => void;
    const cycled = new Promise<number>((r) => (onCycle = r));
    const relay = await startRelay(0, "127.0.0.1", {
      scrape: {
        secretKey: sk,
        intervalMs: 60_000,
        initialDelayMs: 1500,
        timeoutMs: 2000,
        fallbackTrackers: [],
        onCycle: (r) => onCycle(r.published),
      },
    });
    cleanups.push(() => relay.close());
    const m = await publishTo(relay.url, "acme/relay-scraped", [tr.udp]);
    for (let i = 0; i < 2; i++) await fakeAnnounce(tr.http, m.infoHash, { seeder: true, port: 7600 + i });

    // timer-driven first cycle (2 seeders)
    expect(await cycled).toBe(1);
    // add a 3rd seeder and run an explicit cycle; relay compacts tracker-scrape
    // kind-2005 per (pubkey, infohash) so the newer scrape replaces the older one
    await fakeAnnounce(tr.http, m.infoHash, { seeder: true, port: 7602 });
    const r = await relay.scrapeNow();
    expect(r).toMatchObject({ models: 1, published: 1 });
    expect(r.reports[0]).toMatchObject({ modelId: "acme/relay-scraped", seeders: 3, health: "vulnerable" });

    const pool = new RelayPool([relay.url]);
    await pool.connect();
    const evs = await pool.query({ kinds: [SWARM_HEALTH_KIND], "#x": [m.infoHash] });
    pool.close();
    expect(evs.length).toBe(1);
    expect(evs.every((e) => e.pubkey === getPublicKey(sk))).toBe(true);
    expect(parseSwarmHealthEvent(evs[0])!.seeders).toBe(3);
  });
});
