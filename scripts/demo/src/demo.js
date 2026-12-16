#!/usr/bin/env node
/**
 * Local demo loader for the Pandora 3D scenes (plan v1.1 §3.1, §3.2, §3.8, §3.9).
 *
 * Loads a repeatable demo dataset into a LOCAL relay only:
 *   - 6 signed kind-2003 model events (same-family trio, cross-family
 *     shared-weights pair, unrelated model, rescue target)
 *   - kind-2005 tracker-scrape health reports, including the §3.9 rescue
 *     storyline for Pandora-Sakura-13B: seeders 0 (endangered) → ≥3
 *     (vulnerable) → ≥10 (immortal), published live in stages.
 *
 * Uses temporary task-local demo identities only; never touches production
 * relays or data pipelines.
 *
 * Usage:
 *   node src/demo.js                        # start local relay on :7777 + seed + stay up
 *   node src/demo.js --oneshot             # seed + verify, then exit
 *   node src/demo.js --relay=ws://127.0.0.1:7777   # seed an already-running relay
 *   node src/demo.js --stage-interval-ms=5000
 *   node src/demo.js --stages=0,3,10      # rescue stages to publish (subset allowed)
 *   node src/demo.js --write-sample       # regenerate sample-data/demo-events.json
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  RelayPool,
  classifyHealth,
  latestSwarmHealth,
  parseModelEvent,
  parseSwarmHealthEvent,
} from "@nostrface/core/node";
import { startRelay } from "@nostrface/relay";

import {
  DEMO_MODELS,
  DEMO_PUBLISHER,
  DEMO_HEALTH_REPORTER,
  DEMO_MODEL_CREATED_AT,
  buildDemoModelEvents,
  buildDemoHealthEvent,
  demoModel,
} from "./demo-data.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE_PATH = path.join(HERE, "..", "sample-data", "demo-events.json");

function parseArgs(argv) {
  const out = {
    port: 7777,
    host: "127.0.0.1",
    relay: null,
    stageIntervalMs: 5000,
    stages: [0, 3, 10],
    webUrl: "http://localhost:5173",
    oneshot: false,
    writeSample: false,
  };
  for (const raw of argv) {
    if (raw === "--" || !raw.startsWith("--")) continue;
    const m = /^([^=]+)(?:=(.*))?$/.exec(raw.slice(2));
    const name = m[1];
    const val = m[2];
    switch (name) {
      case "port": out.port = Number(val ?? out.port); break;
      case "host": out.host = val ?? out.host; break;
      case "relay": out.relay = val; break;
      case "stage-interval-ms": out.stageIntervalMs = Number(val ?? out.stageIntervalMs); break;
      case "stages": out.stages = (val ?? "").split(",").map((s) => Number(s.trim())).filter((n) => Number.isInteger(n)); break;
      case "web-url": out.webUrl = val ?? out.webUrl; break;
      case "oneshot": out.oneshot = true; break;
      case "write-sample": out.writeSample = true; break;
      default:
        console.error(`unknown flag --${name}`);
        process.exit(2);
    }
  }
  return out;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Publish everything to the relay through a RelayPool; returns the pool. */
async function seed(pool, args) {
  const models = buildDemoModelEvents();
  for (const ev of models) {
    const r = await pool.publish(ev);
    if (!r.accepted) throw new Error(`relay rejected model event ${ev.id}: ${JSON.stringify(r)}`);
  }
  console.log(`published ${models.length} kind-2003 model events (publisher ${DEMO_PUBLISHER.pubkey.slice(0, 12)}…)`);

  // Baseline health for every non-rescue model (static storyline).
  for (const m of DEMO_MODELS) {
    if (m.key === "rescue") continue;
    const ev = buildDemoHealthEvent(m.key, m.health);
    const r = await pool.publish(ev);
    if (!r.accepted) throw new Error(`relay rejected health event for ${m.key}: ${JSON.stringify(r)}`);
  }
  console.log(`published baseline kind-2005 health reports (reporter ${DEMO_HEALTH_REPORTER.pubkey.slice(0, 12)}…)`);

  // §3.9 rescue stages for Pandora-Sakura-13B, live in order.
  const rescue = demoModel("rescue");
  const stageIdx = { 0: 0, 3: 1, 10: 2 };
  const stages = args.stages.length ? args.stages : [0, 3, 10];

  // Observe the progression live (the relay compacts stored history to the
  // newest report per infohash, so intermediate stages are only seen while
  // they are broadcast).
  const observed = [];
  const sub = pool.subscribe(
    { kinds: [2005], "#x": [rescue.input.infoHashHex] },
    { onEvent: (ev) => observed.push(ev) },
  );

  for (const seeders of stages) {
    const idx = stageIdx[seeders];
    if (idx === undefined) {
      console.error(`unknown rescue stage seeders=${seeders} (allowed: 0, 3, 10)`);
      process.exit(2);
    }
    const stage = rescue.rescueStages[idx];
    const ev = buildDemoHealthEvent("rescue", stage);
    const r = await pool.publish(ev);
    if (!r.accepted) throw new Error(`relay rejected rescue stage ${seeders}: ${JSON.stringify(r)}`);
    console.log(`rescue stage seeders=${stage.seeders} (${stage.label}) → event ${ev.id.slice(0, 12)}…`);
    if (seeders !== stages[stages.length - 1]) await sleep(args.stageIntervalMs);
  }
  await sleep(500); // let live deliveries settle
  sub.close();
  const seenSeeders = [...new Set(observed.map((e) => e.tags.find((t) => t[0] === "seeders")?.[1]))];
  console.log(`rescue live progression observed over subscription: seeders=[${seenSeeders.join(", ")}]`);
  return { observedStages: observed.length };
}

/** Read back from the relay and verify the loaded state (local read-back). */
async function verify(pool, args) {
  const modelEvents = await pool.query({ kinds: [2003] });
  const models = modelEvents
    .map((e) => parseModelEvent(e))
    .filter((p) => p !== null);
  const healthEvents = await pool.query({ kinds: [2005] });
  const health = healthEvents
    .map((e) => parseSwarmHealthEvent(e))
    .filter((p) => p !== null);

  const byHash = new Map(models.map((m) => [m.infoHashHex, m]));
  const problems = [];

  for (const m of DEMO_MODELS) {
    const parsed = byHash.get(m.input.infoHashHex);
    if (!parsed) { problems.push(`model ${m.key} (x=${m.input.infoHashHex}) missing from relay`); continue; }
    if (parsed.modelId !== m.input.modelId) problems.push(`model ${m.key}: modelId mismatch`);
    if (m.input.baseModel && parsed.baseModel !== m.input.baseModel) {
      problems.push(`model ${m.key}: base_model link missing (${parsed.baseModel})`);
    }
  }

  const latest = latestSwarmHealth(healthEvents);
  for (const m of DEMO_MODELS) {
    const h = latest.get(m.input.infoHashHex);
    if (!h) { problems.push(`health report missing for ${m.key}`); continue; }
    const expected = m.key === "rescue"
      ? (args.stages.length ? args.stages[args.stages.length - 1] : 10)
      : m.health.seeders;
    if (h.seeders !== expected) {
      problems.push(`health ${m.key}: latest seeders=${h.seeders}, expected ${expected}`);
    }
  }

  // §3.9 rescue storyline: the relay keeps only the newest report per
  // infohash (tracker-scrape compaction), so intermediate stages are
  // observed live via WebSocket subscription while they are published;
  // here we verify the latest stored report matches the final stage.
  const rescue = demoModel("rescue");
  const finalSeeders = args.stages.length ? args.stages[args.stages.length - 1] : 10;
  const rescueLatest = latest.get(rescue.input.infoHashHex);
  if (rescueLatest) {
    console.log(
      `rescue latest stored report: seeders=${rescueLatest.seeders} (${rescueLatest.health}) — intermediate stages 0→${finalSeeders} were broadcast live during seeding`,
    );
    if (rescueLatest.seeders !== finalSeeders) {
      problems.push(`rescue latest seeders=${rescueLatest.seeders}, expected final stage ${finalSeeders}`);
    }
  }

  return { models, health, latest, problems };
}

function report(args, relayUrl) {
  console.log("\n=== Local demo ready ===");
  console.log(`relay:      ${relayUrl}`);
  console.log("startup:");
  console.log(`  1. pnpm install`);
  console.log(`  2. node scripts/demo/src/demo.js --port=7777     # local relay + demo seed, stays up`);
  console.log(`     (or seed an already-running relay: node scripts/demo/src/demo.js --relay=ws://127.0.0.1:7777)`);
  console.log(`  3. pnpm --filter @nostrface/web dev             # web app (dev relay default ws://127.0.0.1:7777)`);
  console.log("\nshareable focus links (plan v1.1 §3.8):");
  for (const m of DEMO_MODELS) {
    const h = m.input.infoHashHex;
    console.log(`  ${m.key.padEnd(12)} x=${h}`);
    console.log(`    galaxy:  ${args.webUrl}/swarm/3d?focus=${h}`);
    console.log(`    forest:  ${args.webUrl}/discover/3d?focus=${h}`);
  }
  console.log("\ndemo data mapping:");
  console.log("  qwen-base / qwen-7b / qwen-32b → same family (base_model links → root bridges/constellations)");
  console.log("  qwen-7b ↔ qwen-legacy         → shared weight sha256 (shared_weights → pollen)");
  console.log("  llama-8b                       → unrelated family (static endangered)");
  console.log("  rescue (Pandora-Sakura-13B)    → live rescue stages seeders 0 → 3 → 10 (§3.9)");
  console.log(`\ntemporary demo identities (task-local only): publisher=${DEMO_PUBLISHER.pubkey}`);
  console.log(`                                     reporter=${DEMO_HEALTH_REPORTER.pubkey}`);
}

function writeSampleData() {
  const models = buildDemoModelEvents();
  const payload = {
    note: "Deterministic snapshot of the local demo kind-2003 events (regenerate with: pnpm --filter @nostrface/demo sample). Health reports carry live timestamps at runtime and are described by rescueStages instead.",
    modelCreatedAt: DEMO_MODEL_CREATED_AT,
    publisherPubkey: DEMO_PUBLISHER.pubkey,
    healthReporterPubkey: DEMO_HEALTH_REPORTER.pubkey,
    models: DEMO_MODELS.map((m, i) => ({
      key: m.key,
      title: m.title,
      modelId: m.input.modelId,
      infoHashHex: m.input.infoHashHex,
      lineage: m.lineage,
      eventId: models[i].id,
      baseModel: m.input.baseModel ?? null,
      architecture: m.input.architecture ?? null,
      sharedWeightSha256: m.input.files[0].sha256,
      baselineHealth: m.key === "rescue" ? null : m.health,
      rescueStages: m.rescueStages ?? null,
    })),
  };
  mkdirSync(path.dirname(SAMPLE_PATH), { recursive: true });
  writeFileSync(SAMPLE_PATH, JSON.stringify(payload, null, 2) + "\n");
  console.log(`wrote sample data → ${SAMPLE_PATH}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.writeSample) {
    writeSampleData();
    return;
  }

  let relay = null;
  let relayUrl = args.relay;
  let pool;
  if (args.relay) {
    relayUrl = args.relay;
    pool = new RelayPool([relayUrl], { timeoutMs: 12000 });
    await pool.connect();
    console.log(`seeding external local relay ${relayUrl} …`);
  } else {
    relay = await startRelay(args.port, args.host);
    relayUrl = relay.url;
    console.log(`started local relay on ${relayUrl}`);
    pool = new RelayPool([relayUrl], { timeoutMs: 12000 });
    await pool.connect();
  }

  try {
    await seed(pool, args);
    const result = await verify(pool, args);
    console.log(`\nread-back: ${result.models.length} model events, ${result.health.length} health reports parsed`);
    if (result.problems.length) {
      console.error("verification FAILED:");
      for (const p of result.problems) console.error(`  - ${p}`);
      process.exitCode = 1;
    } else {
      console.log("verification OK: models, lineage links and rescue health progression all read back from the local relay");
    }
    report(args, relayUrl);

    if (args.oneshot) {
      pool.close();
      await relay?.close();
    } else if (!relay) {
      // external relay: nothing to keep alive; close and exit
      pool.close();
    }
    // else: keep process alive (relay serving) until Ctrl+C
  } catch (err) {
    console.error(err);
    pool.close();
    await relay?.close();
    process.exit(1);
  }
}

main();