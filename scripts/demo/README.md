# Pandora 3D local demo dataset

Self-contained local demo for the Pandora 3D scenes, per the technical plan
v1.1 §3.1 (living forest), §3.2 (social/hybrid), §3.8 (Forest×Galaxy focus
links), §3.9 (rescue mode). It only talks to a **local relay** — no production
relays, data pipelines or scenarios are touched. Identities are temporary,
task-local demo keys (deterministically derived, never a real account).

## Startup

```bash
# 1. install
pnpm install

# 2. seed the demo dataset into a local relay (starts its own relay on :7777, stays up)
node scripts/demo/src/demo.js

#    — or seed an already-running local relay, e.g. the production dev relay:
node server/relay/dist/index.js --port=7777 &
node scripts/demo/src/demo.js --relay=ws://127.0.0.1:7777 --oneshot

# 3. run the web app (dev default relay is ws://127.0.0.1:7777)
pnpm --filter @nostrface/web dev
```

Useful flags for `demo.js`:

| flag | default | meaning |
| --- | --- | --- |
| `--port` | `7777` | port for the relay it starts itself |
| `--relay=<url>` | – | seed an external (local) relay instead of starting one |
| `--stage-interval-ms` | `5000` | delay between rescue health stages |
| `--stages` | `0,3,10` | rescue seeders stages to publish |
| `--oneshot` | off | seed + verify, then exit (closes the relay it started itself) |
| `--write-sample` | – | regenerate `sample-data/demo-events.json` |
| `--web-url` | `http://localhost:5173` | base URL printed for focus links |

## Demo data ↔ scene mapping

All models are signed kind-2003 events with **fixed, shareable infohashes**
(derived deterministically; event ids are identical on every run, so reloading
the demo is idempotent). Health reports are signed kind-2005
`tracker-scrape` events in the real feed format (`["x", hash]`,
`["seeders", n]`, …).

| key | modelId | role in demo | baseline seeders |
| --- | --- | --- | --- |
| `qwen-base` | `demo-local/Qwen3-Pandora-Base` | family base | 15 (immortal) |
| `qwen-7b` | `demo-local/Qwen3-Pandora-7B-GGUF--Q4_K_M` | derivative (`base_model` → same family, root bridges) + shared weights | 12 (immortal) |
| `qwen-32b` | `demo-local/Qwen3-Pandora-32B-GGUF--Q8_0` | derivative of `qwen-base` (same-family pair) | 4 (vulnerable) |
| `qwen-legacy` | `demo-local/Qwen2.5-Pandora-Legacy-72B` | different family stem, **shares weight sha256 with `qwen-7b`** → `shared_weights` compatibility (pollen) | 7 (vulnerable) |
| `llama-8b` | `demo-local/Llama-Pandora-8B` | unrelated family, no links | 0 (endangered, static) |
| `rescue` | `demo-local/Pandora-Sakura-13B` | §3.9 rescue target | stages **0 → 3 → 10** live |

- **§3.1** — seeders≥10 models render at the brightest tier; `llama-8b` (0
  seeders) is the withering/endangered case.
- **§3.2** — same-family trio gives root-bridge/constellation inputs
  (`base_model` links); `qwen-7b`↔`qwen-legacy` share a weight sha256 for
  pollen/compatibility; no hybrid state is persisted anywhere.
- **§3.8** — every model has a fixed `infoHashHex` usable directly in
  `?focus=<infohash>` links (printed by the script):
  `/swarm/3d?focus=…` and `/discover/3d?focus=…`.
- **§3.9** — the rescue target's health walks seeders 0 (endangered) → 3
  (vulnerable, `HEALTH_THRESHOLDS.vulnerable`) → 10 (immortal,
  `HEALTH_THRESHOLDS.immortal`) with `--stage-interval-ms` spacing, so the
  scene observes the recovery live over its health subscription. Note: the
  relay compacts stored tracker-scrape history to the newest report per
  infohash, so intermediate stages are visible while they are broadcast, not
  in a post-hoc query.

`sample-data/demo-events.json` is a committed deterministic snapshot of the
kind-2003 events (regenerate with `pnpm --filter @nostrface/demo sample`).

## Tests

```bash
pnpm --filter @nostrface/demo test   # node:test, fully offline (in-process relay)
```