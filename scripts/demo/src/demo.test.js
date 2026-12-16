/**
 * Tests for the local demo dataset loader (plan v1.1 §3.1/§3.2/§3.8/§3.9).
 *
 * Fully offline: runs against an in-process local relay via startRelay(0).
 * Run with: pnpm --filter @nostrface/demo test
 */

import test from "node:test";
import assert from "node:assert/strict";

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
  DEMO_MODEL_CREATED_AT,
  demoInfoHash,
  buildDemoModelEvents,
  buildDemoHealthEvent,
  demoModel,
} from "./demo-data.js";

test("demo infohashes are deterministic, 40-hex, and unique per model", () => {
  const hashes = DEMO_MODELS.map((m) => demoInfoHash(m.key));
  for (const h of hashes) assert.match(h, /^[0-9a-f]{40}$/);
  assert.equal(new Set(hashes).size, DEMO_MODELS.length);
  // fixed & shareable across runs
  for (const m of DEMO_MODELS) {
    assert.equal(demoInfoHash(m.key), m.input.infoHashHex);
  }
});

test("model events are deterministic: same ids on every build (idempotent reload)", () => {
  const a = buildDemoModelEvents();
  const b = buildDemoModelEvents();
  assert.equal(a.length, DEMO_MODELS.length);
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i].id, b[i].id, `event id drift for ${DEMO_MODELS[i].key}`);
    assert.equal(a[i].kind, 2003);
    assert.equal(a[i].created_at, DEMO_MODEL_CREATED_AT);
  }
});

test("parsed model events carry the §3.2 lineage signals", () => {
  const parsed = buildDemoModelEvents().map((e) => parseModelEvent(e));
  const byKey = new Map(DEMO_MODELS.map((m, i) => [m.key, parsed[i]]));

  // same-family derivatives declare base_model → root bridges / constellations
  assert.equal(byKey.get("qwen-7b").baseModel, "demo-local/Qwen3-Pandora-Base");
  assert.equal(byKey.get("qwen-32b").baseModel, "demo-local/Qwen3-Pandora-Base");
  assert.equal(byKey.get("qwen-base").baseModel, undefined);

  // cross-family compatibility pair shares the weight sha256 (shared_weights → pollen)
  const w7 = byKey.get("qwen-7b").files.find((f) => f.name === "qwen3-shared.safetensors");
  const wl = byKey.get("qwen-legacy").files.find((f) => f.name === "qwen3-shared.safetensors");
  assert.ok(w7 && wl);
  assert.equal(w7.sha256, wl.sha256);

  // unrelated model shares nothing
  const wu = byKey.get("llama-8b").files[0];
  assert.notEqual(wu.sha256, w7.sha256);
  assert.equal(byKey.get("llama-8b").baseModel, undefined);

  // all infohashes round-trip (the §3.8 join key)
  for (const m of DEMO_MODELS) {
    assert.equal(byKey.get(m.key).infoHashHex, m.input.infoHashHex);
  }
});

test("rescue health stages classify endangered → vulnerable → immortal", () => {
  const rescue = demoModel("rescue");
  assert.deepEqual(
    rescue.rescueStages.map((s) => classifyHealth(s.seeders)),
    ["endangered", "vulnerable", "immortal"],
  );
  assert.equal(classifyHealth(0), "endangered");
  assert.equal(classifyHealth(3), "vulnerable");
  assert.equal(classifyHealth(10), "immortal");

  for (const stage of rescue.rescueStages) {
    const ev = buildDemoHealthEvent("rescue", stage, 1767225600);
    const parsed = parseSwarmHealthEvent(ev);
    assert.ok(parsed, "health event must parse (signature-verified)");
    assert.equal(parsed.seeders, stage.seeders);
    assert.equal(parsed.infoHashHex, rescue.input.infoHashHex);
    assert.equal(parsed.health, classifyHealth(stage.seeders));
  }
});

test("local relay round-trip: models + baseline health + rescue progression read back", async () => {
  const relay = await startRelay(0);
  const pool = new RelayPool([relay.url], { timeoutMs: 8000 });
  await pool.connect();
  try {
    for (const ev of buildDemoModelEvents()) {
      const r = await pool.publish(ev);
      assert.equal(r.accepted, true, `relay rejected model ${ev.id}`);
    }
    for (const m of DEMO_MODELS) {
      const stage = m.key === "rescue" ? m.rescueStages[0] : m.health;
      const r = await pool.publish(buildDemoHealthEvent(m.key, stage));
      assert.equal(r.accepted, true, `relay rejected health for ${m.key}`);
    }
    // rescue progression, newest last
    for (const stage of demoModel("rescue").rescueStages.slice(1)) {
      const r = await pool.publish(
        buildDemoHealthEvent("rescue", stage, Math.floor(Date.now() / 1000) + 1),
      );
      assert.equal(r.accepted, true, `relay rejected rescue stage ${stage.seeders}`);
    }

    const modelEvents = await pool.query({ kinds: [2003] });
    const healthEvents = await pool.query({ kinds: [2005] });
    const models = modelEvents.map((e) => parseModelEvent(e)).filter(Boolean);
    assert.ok(models.length >= DEMO_MODELS.length);

    const latest = latestSwarmHealth(healthEvents);
    for (const m of DEMO_MODELS) {
      const h = latest.get(m.input.infoHashHex);
      assert.ok(h, `latest health missing for ${m.key}`);
    }
    const rescueLatest = latest.get(demoModel("rescue").input.infoHashHex);
    assert.equal(rescueLatest.seeders, 10);
    assert.equal(rescueLatest.health, "immortal");
    const llamaLatest = latest.get(demoModel("llama-8b").input.infoHashHex);
    assert.equal(llamaLatest.seeders, 0);
    assert.equal(llamaLatest.health, "endangered");
  } finally {
    pool.close();
    await relay.close();
  }
});