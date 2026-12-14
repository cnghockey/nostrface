/**
 * Engine loader.
 *
 * Supported backends (selected via `--engine` or `NF_ENGINE` / `OW_ENGINE`):
 *   - `webtorrent` (default): in-process webtorrent@3 (imported lazily so native
 *     addon failures degrade to the web-seed-only download path).
 *   - `spill`: native Rust `spill` daemon over its Unix control socket (BEP-52
 *     v2 + hybrid swarms, zero npm native addons, persistent seeding).
 *   - `none`: disables P2P entirely (web seeds only).
 */

import type { EngineOptions, TorrentEngine } from "./types.js";

export type { TorrentEngine, EngineOptions } from "./types.js";
export * from "./types.js";

export type EngineFactory = (opts: EngineOptions) => Promise<TorrentEngine>;

export interface LoadedEngine {
  engine: TorrentEngine | null;
  /** why the engine is unavailable */
  error?: string;
}

export const webtorrentFactory: EngineFactory = async (opts) => {
  const mod = await import("./webtorrent.js");
  return mod.createWebTorrentEngine(opts);
};

export const spillFactory: EngineFactory = async (opts) => {
  const mod = await import("./spill.js");
  return mod.createSpillEngine(opts);
};

export async function loadEngine(
  opts: EngineOptions = {},
  factory?: EngineFactory,
): Promise<LoadedEngine> {
  const requested = (opts.engine ?? process.env.NF_ENGINE ?? process.env.OW_ENGINE ?? "")
    .trim()
    .toLowerCase();
  if (requested === "none") {
    return { engine: null, error: "disabled by NF_ENGINE=none (or OW_ENGINE=none)" };
  }
  let selected: EngineFactory;
  if (factory) {
    selected = factory;
  } else if (requested === "" || requested === "webtorrent") {
    selected = webtorrentFactory;
  } else if (requested === "spill") {
    selected = spillFactory;
  } else {
    return {
      engine: null,
      error: `unknown torrent engine "${requested}" (expected webtorrent, spill, or none)`,
    };
  }
  try {
    return { engine: await selected(opts) };
  } catch (err) {
    return { engine: null, error: err instanceof Error ? err.message : String(err) };
  }
}
