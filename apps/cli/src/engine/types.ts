/**
 * TorrentEngine: the CLI's BitTorrent abstraction (P2P slice, phase 3).
 *
 * The engine moves bytes; it is NOT a trust boundary. Every file it
 * produces is re-verified against the kind-2003 event's `sha256` tags by
 * the caller (download.ts), exactly like web-seed downloads.
 */

export interface Progress {
  /** bytes of verified pieces held */
  downloaded: number;
  /** torrent payload length (incl. BEP-47 pad bytes) */
  total: number;
  /** 0..1 */
  progress: number;
  uploaded: number;
  peers: number;
  downloadSpeed: number;
  uploadSpeed: number;
}

export interface EngineFile {
  /** path relative to the target dir, as used by the event's `file` tags */
  path: string;
  length: number;
}

export interface FetchOptions {
  /** magnet (v1 btih); peers only — HTTP seeds are handled by the caller */
  magnet: string;
  /** metainfo, when known (skips ut_metadata) */
  torrent?: Buffer;
  /** BEP-19 web seeds handed to the engine (multi-file BEP-19 layout) */
  webSeeds?: string[];
  /** files land at <dir>/<event file path> (no torrent-name folder) */
  dir: string;
  /** keep the torrent alive after completion (see FetchResult.session) */
  seed?: boolean;
  /** optional relative POSIX file paths to fetch/seed exclusively (BEP-47/52 slice seeding) */
  selectFiles?: string[];
  /** extra announce URLs */
  announce?: string[];
  /** give up if metadata hasn't arrived after this long (default 30 s) */
  metadataTimeoutMs?: number;
  /** give up if no new verified bytes arrive for this long (default 60 s) */
  stallTimeoutMs?: number;
  onProgress?(p: Progress): void;
}

export interface SeedSession {
  infoHash: string;
  stats(): Progress;
  stop(): Promise<void>;
}

export interface FetchResult {
  infoHash: string;
  name?: string;
  /** true when every piece verified (v1 SHA-1) */
  complete: boolean;
  /** why the engine stopped early */
  reason?: "metadata-timeout" | "stalled" | "error";
  error?: string;
  /** payload files, BEP-47 pad files filtered out */
  files: EngineFile[];
  /** metainfo (bencoded) once known */
  torrent?: Buffer;
  stats: Progress;
  /** present when opts.seed and complete */
  session?: SeedSession;
}

export interface SeedOptions {
  torrent: Buffer;
  /** directory holding the payload at <dir>/<event file path> */
  dir: string;
  announce?: string[];
  /** allow seeding verified pieces of a BEP-47/52 partial slice without requiring 100% of all files */
  allowPartial?: boolean;
  onProgress?(p: Progress): void;
}

export interface ScrapeCountsResult {
  seeders: number;
  leechers: number;
  completed: number;
}

export type EngineKind = "webtorrent" | "spill" | "none";

export interface TorrentEngine {
  readonly name: string;
  /** transports active in this process (e.g. tcp, utp, dht, trackers, webrtc, v2) */
  readonly transports: string[];
  /** true when the engine natively speaks BEP-52 v2 / hybrid swarms (dual-xt magnets) */
  readonly supportsV2?: boolean;
  fetch(opts: FetchOptions): Promise<FetchResult>;
  /** seed already-present data; resolves once the local data is verified */
  seed(opts: SeedOptions): Promise<SeedSession & { complete: boolean; missingPieces: number }>;
  scrape(infoHash: string, trackers: string[]): Promise<ScrapeCountsResult>;
  destroy(): Promise<void>;
}

export interface EngineOptions {
  /** BitTorrent backend selection (overrides NF_ENGINE / OW_ENGINE) */
  engine?: EngineKind;
  /** Unix control socket path for the spill daemon (overrides SPILL_SOCKET) */
  spillSocket?: string;
  /** DHT (default true) */
  dht?: boolean;
  /** local service discovery (default false — leaks on LAN) */
  lsd?: boolean;
  /** uTP (default true when the native addon loads) */
  utp?: boolean;
  /** UPnP / NAT-PMP port mapping (default false) */
  nat?: boolean;
  /** tracker announces (default true) */
  trackers?: boolean;
  /** BEP-19 web seeds inside the engine (default false; see download.ts) */
  webSeeds?: boolean;
  /** TCP/uTP listen port (default random) */
  torrentPort?: number;
  maxConns?: number;
  /** Upload speed cap in bytes/sec (-1 or undefined = unlimited) */
  uploadLimit?: number;
  /** Download speed cap in bytes/sec (-1 or undefined = unlimited) */
  downloadLimit?: number;
}
