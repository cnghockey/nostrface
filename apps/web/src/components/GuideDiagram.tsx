/**
 * Stitch-styled Blueprint Schematic Panel (`SCHEMATIC // ...` + `LIVE_SIGNAL`)
 * with theme-aware inline SVG vector diagrams for all 12 NostrFace dossiers.
 * Uses NostrFace's light-dark() CSS variables (--ow-*) for crisp Light & Dark rendering.
 */

export default function GuideDiagram({
  slug,
  title,
  figure,
  transport,
  caption,
}: {
  slug: string;
  title: string;
  figure: string;
  transport: string;
  caption: string;
}) {
  return (
    <figure className="rounded border border-edge-strong bg-panel overflow-hidden">
      {/* Top Blueprint Chrome */}
      <div className="px-4 py-2 bg-panel-subtle border-b border-edge flex items-center justify-between gap-2 flex-wrap font-mono text-[11px]">
        <span className="text-ink-dim font-semibold tracking-wider">{title}</span>
        <span className="inline-flex items-center gap-1.5 text-primary font-semibold tracking-wider">
          <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" aria-hidden="true" />
          LIVE_SIGNAL
        </span>
      </div>

      {/* SVG Canvas */}
      <div className="p-3 sm:p-4 bg-panel-subtle/60 overflow-x-auto">
        <div className="min-w-[600px]">{renderSvg(slug)}</div>
      </div>

      {/* Bottom Figure + Caption Chrome */}
      <figcaption className="border-t border-edge bg-panel px-4 py-2.5 space-y-1">
        <div className="flex items-center justify-between gap-2 flex-wrap font-mono text-[10px] uppercase tracking-widest text-ink-faint">
          <span>{figure}</span>
          <span className="text-ink-dim">{transport}</span>
        </div>
        <p className="font-mono text-[11px] text-ink-dim leading-relaxed">{caption}</p>
      </figcaption>
    </figure>
  );
}

function renderSvg(slug: string) {
  switch (slug) {
    case "what-are-open-weights":
      return (
        <svg viewBox="0 0 820 210" className="w-full h-auto block" role="img" aria-label="Closed API versus sovereign open weights comparison">
          <rect x="1" y="1" width="818" height="208" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />

          {/* Left: Closed API */}
          <rect x="24" y="24" width="366" height="162" rx="6" fill="var(--ow-panel)" stroke="var(--ow-danger)" strokeDasharray="5 3" />
          <text x="44" y="50" fill="var(--ow-danger)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">CLOSED API // RENTED INTELLIGENCE</text>
          <text x="44" y="78" fill="var(--ow-ink)" fontSize="14" fontWeight="700">Proprietary Cloud Black Box</text>
          <text x="44" y="106" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10.5">✗ Weights hidden behind paywall</text>
          <text x="44" y="128" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10.5">✗ Prompts logged · rate-limited · revocable</text>
          <text x="44" y="150" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10.5">✗ Silent model swaps &amp; sunset dates</text>
          <text x="44" y="172" fill="var(--ow-danger)" fontFamily="var(--font-mono)" fontSize="10">Dependency: 100% vendor permission</text>

          {/* Right: Open Weights */}
          <rect x="430" y="24" width="366" height="162" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.6" />
          <text x="450" y="50" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">OPEN WEIGHTS // SOVEREIGN HARDWARE</text>
          <text x="450" y="78" fill="var(--ow-ink)" fontSize="14" fontWeight="700">.safetensors · .gguf · MLX on Your Disk</text>
          <text x="450" y="106" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10.5">✓ Runs 100% offline — zero prompt logging</text>
          <text x="450" y="128" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="10.5">✓ Quantize, abliterate, fine-tune freely</text>
          <text x="450" y="150" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="10.5">✓ Exact SHA-256 checkpoint reproducible forever</text>
          <text x="450" y="172" fill="var(--ow-info)" fontFamily="var(--font-mono)" fontSize="10">Ownership: permanent on your NVMe / GPU</text>
        </svg>
      );

    case "why-decentralization":
      return (
        <svg viewBox="0 0 820 214" className="w-full h-auto block" role="img" aria-label="Centralized model hub single point of failure versus NostrFace decentralized mesh">
          <rect x="1" y="1" width="818" height="212" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />

          {/* Left: Centralized Hub */}
          <rect x="24" y="24" width="318" height="166" rx="6" fill="var(--ow-panel)" stroke="var(--ow-danger)" />
          <text x="183" y="48" textAnchor="middle" fill="var(--ow-danger)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">CENTRALIZED HUB (SINGLE CHOKEPOINT)</text>
          <rect x="78" y="66" width="210" height="54" rx="5" fill="var(--ow-danger-tint)" stroke="var(--ow-danger)" />
          <text x="183" y="89" textAnchor="middle" fill="var(--ow-danger)" fontSize="12.5" fontWeight="700">1 Domain · 1 Company</text>
          <text x="183" y="108" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="9.5">DNS + Auth + Storage + Moderation</text>
          <text x="183" y="144" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">1 takedown / geoblock / ban</text>
          <text x="183" y="164" textAnchor="middle" fill="var(--ow-danger)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">→ Entire archive goes dark</text>

          {/* Arrow */}
          <line x1="348" y1="107" x2="394" y2="107" stroke="var(--ow-primary)" strokeWidth="2" />
          <polygon points="394,102 404,107 394,112" fill="var(--ow-primary)" />

          {/* Right: NostrFace Unbundled Mesh */}
          <rect x="410" y="24" width="386" height="166" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.6" />
          <text x="603" y="48" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">NOSTRFACE MESH (ZERO KILL-SWITCH)</text>
          <rect x="428" y="62" width="166" height="50" rx="5" fill="var(--ow-bg)" stroke="var(--ow-primary)" />
          <text x="511" y="83" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">Nostr Relays</text>
          <text x="511" y="100" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="9.5">Signed kind:2003</text>

          <rect x="612" y="62" width="166" height="50" rx="5" fill="var(--ow-bg)" stroke="var(--ow-info)" />
          <text x="695" y="83" textAnchor="middle" fill="var(--ow-info)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">BitTorrent v1+v2</text>
          <text x="695" y="100" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="9.5">Global peer swarms</text>

          <rect x="428" y="124" width="166" height="50" rx="5" fill="var(--ow-bg)" stroke="var(--ow-warn)" />
          <text x="511" y="145" textAnchor="middle" fill="var(--ow-warn)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">Nsite + Tor .onion</text>
          <text x="511" y="162" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="9.5">Zero-DNS frontends</text>

          <rect x="612" y="124" width="166" height="50" rx="5" fill="var(--ow-bg)" stroke="var(--ow-ok)" />
          <text x="695" y="145" textAnchor="middle" fill="var(--ow-ok)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">SHA-256 + WoT</text>
          <text x="695" y="162" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="9.5">Client-side verify</text>
        </svg>
      );

    case "what-is-nostr":
      return (
        <svg viewBox="0 0 820 206" className="w-full h-auto block" role="img" aria-label="Nostr keypair, relays, and local verification diagram">
          <rect x="1" y="1" width="818" height="204" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />

          <rect x="24" y="38" width="194" height="130" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.6" />
          <text x="121" y="64" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">YOUR KEYPAIR</text>
          <text x="121" y="92" textAnchor="middle" fill="var(--ow-ink)" fontSize="13.5" fontWeight="700">npub / nsec</text>
          <text x="121" y="116" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">No signup · No email</text>
          <text x="121" y="138" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Signs kind:2003 / 0 / 3</text>

          <line x1="218" y1="103" x2="288" y2="103" stroke="var(--ow-primary)" strokeWidth="2" />
          <polygon points="288,98 298,103 288,108" fill="var(--ow-primary)" />
          <text x="255" y="90" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="9.5">Schnorr sig</text>

          <rect x="300" y="28" width="218" height="150" rx="6" fill="var(--ow-panel)" stroke="var(--ow-info)" />
          <text x="409" y="54" textAnchor="middle" fill="var(--ow-info)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">OPEN RELAY POOL</text>
          <rect x="320" y="68" width="178" height="24" rx="4" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <text x="409" y="84" textAnchor="middle" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="10">wss://relay.nostrface.co</text>
          <rect x="320" y="98" width="178" height="24" rx="4" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <text x="409" y="114" textAnchor="middle" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="10">wss://relay2.nostrface.co</text>
          <rect x="320" y="128" width="178" height="24" rx="4" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <text x="409" y="144" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">+ any community / .onion</text>

          <line x1="518" y1="103" x2="588" y2="103" stroke="var(--ow-info)" strokeWidth="2" />
          <polygon points="588,98 598,103 588,108" fill="var(--ow-info)" />

          <rect x="600" y="34" width="196" height="138" rx="6" fill="var(--ow-panel)" stroke="var(--ow-warn)" />
          <text x="698" y="60" textAnchor="middle" fill="var(--ow-warn)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">ANY CLIENT</text>
          <text x="698" y="88" textAnchor="middle" fill="var(--ow-ink)" fontSize="13" fontWeight="700">Local Verification</text>
          <text x="698" y="112" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Web · nf · nf-go · ROS</text>
          <text x="698" y="134" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10">Checks sig + WoT + NIP-05</text>
          <text x="698" y="154" textAnchor="middle" fill="var(--ow-warn)" fontFamily="var(--font-mono)" fontSize="10">+ NIP-57 Lightning Zaps</text>
        </svg>
      );

    case "what-is-nsite":
      return (
        <svg viewBox="0 0 820 206" className="w-full h-auto block" role="img" aria-label="Nsite and Blossom zero-DNS web hosting diagram">
          <rect x="1" y="1" width="818" height="204" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />

          <rect x="24" y="44" width="184" height="118" rx="6" fill="var(--ow-panel)" stroke="var(--ow-edge-strong)" />
          <text x="116" y="70" textAnchor="middle" fill="var(--ow-ink-faint)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">WEB APP BUILD</text>
          <text x="116" y="98" textAnchor="middle" fill="var(--ow-ink)" fontSize="13.5" fontWeight="700">dist/ Static Files</text>
          <text x="116" y="122" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">HTML · JS · CSS · Fonts</text>
          <text x="116" y="144" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10">Zero external CDNs</text>

          <path d="M208 84 L280 58" fill="none" stroke="var(--ow-primary)" strokeWidth="1.8" />
          <path d="M208 122 L280 148" fill="none" stroke="var(--ow-info)" strokeWidth="1.8" />

          <rect x="282" y="24" width="234" height="68" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" />
          <text x="399" y="50" textAnchor="middle" fill="var(--ow-primary)" fontSize="12.5" fontWeight="700">Blossom Blob Servers</text>
          <text x="399" y="72" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Content-addressed by SHA-256</text>

          <rect x="282" y="114" width="234" height="68" rx="6" fill="var(--ow-panel)" stroke="var(--ow-info)" />
          <text x="399" y="140" textAnchor="middle" fill="var(--ow-info)" fontSize="12.5" fontWeight="700">Nostr Manifest (kind:34128)</text>
          <text x="399" y="162" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Signed path → SHA-256 map</text>

          <path d="M516 58 L586 96" fill="none" stroke="var(--ow-primary)" strokeWidth="1.8" />
          <path d="M516 148 L586 110" fill="none" stroke="var(--ow-info)" strokeWidth="1.8" />

          <rect x="588" y="34" width="208" height="138" rx="6" fill="var(--ow-panel)" stroke="var(--ow-warn)" strokeWidth="1.5" />
          <text x="692" y="60" textAnchor="middle" fill="var(--ow-warn)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">ZERO-DNS ACCESS</text>
          <text x="692" y="88" textAnchor="middle" fill="var(--ow-ink)" fontSize="13" fontWeight="700">nsyte run &lt;npub&gt;</text>
          <text x="692" y="112" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">+ Public Nsite Gateways</text>
          <text x="692" y="134" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">+ Tor v3 .onion Mirror</text>
          <text x="692" y="156" textAnchor="middle" fill="var(--ow-ok)" fontFamily="var(--font-mono)" fontSize="10">Tamper-proof UI forever</text>
        </svg>
      );

    case "quickstart":
      return (
        <svg viewBox="0 0 820 226" className="w-full h-auto block" role="img" aria-label="NostrFace CLI routing modes">
          <rect x="1" y="1" width="818" height="224" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <rect x="24" y="64" width="180" height="98" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.6" />
          <text x="114" y="88" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="9.5" fontWeight="700">ENTRY_POINT</text>
          <text x="114" y="114" textAnchor="middle" fill="var(--ow-ink)" fontSize="15" fontWeight="700" fontFamily="var(--font-display)">NostrFace CLI</text>
          <text x="114" y="138" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">nf / nf-go · Nostr + P2P</text>

          <path d="M204 113 L254 113 L254 48 L302 48" fill="none" stroke="var(--ow-primary)" strokeWidth="1.6" strokeDasharray="4 3" />
          <path d="M204 113 L302 113" fill="none" stroke="var(--ow-info)" strokeWidth="2" />
          <path d="M204 113 L254 113 L254 178 L302 178" fill="none" stroke="var(--ow-edge-strong)" strokeWidth="1.6" />
          <circle cx="254" cy="113" r="4" fill="var(--ow-primary)" />
          <circle cx="302" cy="48" r="3.5" fill="var(--ow-primary)" />
          <circle cx="302" cy="113" r="3.5" fill="var(--ow-info)" />
          <circle cx="302" cy="178" r="3.5" fill="var(--ow-warn)" />

          <rect x="310" y="20" width="486" height="56" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" />
          <text x="328" y="42" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="12.5" fontWeight="700">Full Repo + Seed</text>
          <text x="328" y="62" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10.5">nf pull deepseek-ai/DeepSeek-V4.1-Flash-1214 --seed</text>

          <rect x="310" y="85" width="486" height="56" rx="6" fill="var(--ow-panel)" stroke="var(--ow-info)" />
          <text x="328" y="107" fill="var(--ow-info)" fontFamily="var(--font-mono)" fontSize="12.5" fontWeight="700">Single GGUF --include</text>
          <text x="328" y="127" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10.5">Selective file filter · Q4_K_M / Q8_0 (skips 90% unused bytes)</text>

          <rect x="310" y="150" width="486" height="56" rx="6" fill="var(--ow-panel)" stroke="var(--ow-edge-strong)" />
          <text x="328" y="172" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="12.5" fontWeight="700">Direct InfoHash / HTTPS WebSeed</text>
          <text x="328" y="192" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10.5">nf pull &lt;btih-or-btmh&gt; --no-p2p · Zero-relay / firewall-safe</text>
        </svg>
      );

    case "bep52-webseed":
      return (
        <svg viewBox="0 0 820 206" className="w-full h-auto block" role="img" aria-label="BEP-52 hybrid and BEP-19 WebSeed architecture">
          <rect x="1" y="1" width="818" height="204" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <rect x="24" y="34" width="218" height="138" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.5" />
          <text x="133" y="58" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">PACKING STANDARD V1.1</text>
          <text x="133" y="86" textAnchor="middle" fill="var(--ow-ink)" fontSize="13" fontWeight="700">Hybrid v1 + v2 InfoHash</text>
          <text x="133" y="110" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">v1 btih (40-hex SHA-1)</text>
          <text x="133" y="130" textAnchor="middle" fill="var(--ow-info)" fontFamily="var(--font-mono)" fontSize="10">v2 btmh (64-hex SHA-256)</text>
          <text x="133" y="152" textAnchor="middle" fill="var(--ow-ink-faint)" fontFamily="var(--font-mono)" fontSize="9.5">Indexed .pad/N · Sorted UTF-8</text>

          <path d="M242 80 L306 58" fill="none" stroke="var(--ow-primary)" strokeWidth="1.8" />
          <path d="M242 126 L306 148" fill="none" stroke="var(--ow-warn)" strokeWidth="1.8" />

          <rect x="308" y="24" width="224" height="68" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" />
          <text x="420" y="50" textAnchor="middle" fill="var(--ow-primary)" fontSize="12" fontWeight="700">P2P BitTorrent Swarm</text>
          <text x="420" y="72" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">NostrFace + PirateFace peers</text>

          <rect x="308" y="114" width="224" height="68" rx="6" fill="var(--ow-panel)" stroke="var(--ow-warn)" />
          <text x="420" y="140" textAnchor="middle" fill="var(--ow-warn)" fontSize="12" fontWeight="700">Stateless BEP-19 WebSeed</text>
          <text x="420" y="162" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">/ws/model/... · 8× Range HTTP</text>

          <path d="M532 58 L596 98" fill="none" stroke="var(--ow-primary)" strokeWidth="1.8" />
          <path d="M532 148 L596 108" fill="none" stroke="var(--ow-warn)" strokeWidth="1.8" />

          <rect x="598" y="42" width="198" height="122" rx="6" fill="var(--ow-panel)" stroke="var(--ow-info)" strokeWidth="1.5" />
          <text x="697" y="74" textAnchor="middle" fill="var(--ow-info)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">MERKLE VERIFIED</text>
          <text x="697" y="102" textAnchor="middle" fill="var(--ow-ink)" fontSize="13.5" fontWeight="700">Local NVMe Disk</text>
          <text x="697" y="126" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">.part.chunks bitmap</text>
          <text x="697" y="146" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10">0 B central storage</text>
        </svg>
      );

    case "python-hf":
      return (
        <svg viewBox="0 0 820 206" className="w-full h-auto block" role="img" aria-label="HF_ENDPOINT proxy architecture">
          <rect x="1" y="1" width="818" height="204" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <rect x="22" y="38" width="188" height="130" rx="6" fill="var(--ow-panel)" stroke="var(--ow-edge-strong)" />
          <text x="116" y="64" textAnchor="middle" fill="var(--ow-ink-faint)" fontSize="10" fontWeight="700" fontFamily="var(--font-mono)">YOUR PYTHON CODE</text>
          <text x="116" y="92" textAnchor="middle" fill="var(--ow-ink)" fontSize="13" fontWeight="700">transformers / vLLM</text>
          <text x="116" y="114" textAnchor="middle" fill="var(--ow-ink-dim)" fontSize="11.5">diffusers · SGLang</text>
          <rect x="42" y="130" width="148" height="24" rx="4" fill="var(--ow-primary-tint)" />
          <text x="116" y="146" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="600">Zero code changes</text>

          <line x1="210" y1="103" x2="296" y2="103" stroke="var(--ow-primary)" strokeWidth="2" />
          <polygon points="296,98 306,103 296,108" fill="var(--ow-primary)" />
          <text x="256" y="91" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="9.5">HF_ENDPOINT</text>
          <text x="256" y="121" textAnchor="middle" fill="var(--ow-ink-faint)" fontFamily="var(--font-mono)" fontSize="9.5">127.0.0.1:8787</text>

          <rect x="308" y="32" width="214" height="142" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.6" />
          <text x="415" y="58" textAnchor="middle" fill="var(--ow-primary)" fontSize="10.5" fontWeight="700" fontFamily="var(--font-mono)">LOCAL PROXY</text>
          <text x="415" y="84" textAnchor="middle" fill="var(--ow-ink)" fontSize="15" fontWeight="700" fontFamily="var(--font-mono)">nf serve</text>
          <text x="415" y="110" textAnchor="middle" fill="var(--ow-ink-dim)" fontSize="11">1. Resolves kind:2003 event</text>
          <text x="415" y="130" textAnchor="middle" fill="var(--ow-ink-dim)" fontSize="11">2. Verifies SHA-256 hashes</text>
          <text x="415" y="150" textAnchor="middle" fill="var(--ow-ink-dim)" fontSize="11">3. Streams + caches locally</text>

          <path d="M522 82 C558 82, 558 58, 594 58" fill="none" stroke="var(--ow-info)" strokeWidth="1.8" />
          <path d="M522 124 C558 124, 558 148, 594 148" fill="none" stroke="var(--ow-primary)" strokeWidth="1.8" />

          <rect x="596" y="26" width="202" height="66" rx="6" fill="var(--ow-panel)" stroke="var(--ow-info)" />
          <text x="697" y="52" textAnchor="middle" fill="var(--ow-info)" fontSize="12" fontWeight="700">Nostr Relays (kind:2003)</text>
          <text x="697" y="74" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Signed manifests + hashes</text>

          <rect x="596" y="114" width="202" height="66" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" />
          <text x="697" y="140" textAnchor="middle" fill="var(--ow-primary)" fontSize="12" fontWeight="700">BitTorrent + WebSeeds</text>
          <text x="697" y="162" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">P2P peers + BEP-19 HTTP</text>
        </svg>
      );

    case "ollama-llamacpp":
      return (
        <svg viewBox="0 0 820 206" className="w-full h-auto block" role="img" aria-label="GGUF single-quant download flow">
          <rect x="1" y="1" width="818" height="204" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <rect x="22" y="34" width="212" height="138" rx="6" fill="var(--ow-panel)" stroke="var(--ow-edge-strong)" />
          <text x="128" y="58" textAnchor="middle" fill="var(--ow-ink-faint)" fontSize="10" fontWeight="700" fontFamily="var(--font-mono)">MULTI-QUANT GGUF REPO</text>
          <rect x="38" y="70" width="180" height="20" rx="3" fill="var(--ow-panel-elevated)" />
          <text x="48" y="84" fill="var(--ow-ink-faint)" fontFamily="var(--font-mono)" fontSize="10">Q2_K · Q3_K_M (skipped)</text>
          <rect x="38" y="96" width="180" height="24" rx="3" fill="var(--ow-primary-tint)" stroke="var(--ow-primary)" />
          <text x="48" y="112" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">✓ *Q4_K_M*.gguf (pulled)</text>
          <rect x="38" y="126" width="180" height="20" rx="3" fill="var(--ow-panel-elevated)" />
          <text x="48" y="140" fill="var(--ow-ink-faint)" fontFamily="var(--font-mono)" fontSize="10">Q6_K · Q8_0 · F16 (skipped)</text>

          <line x1="234" y1="108" x2="314" y2="108" stroke="var(--ow-primary)" strokeWidth="2" />
          <polygon points="314,103 324,108 314,113" fill="var(--ow-primary)" />
          <text x="276" y="95" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="9.5">--include</text>
          <text x="276" y="126" textAnchor="middle" fill="var(--ow-ink-faint)" fontFamily="var(--font-mono)" fontSize="9.5">−90% GB</text>

          <rect x="326" y="54" width="176" height="104" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.5" />
          <text x="414" y="84" textAnchor="middle" fill="var(--ow-ink)" fontSize="13" fontWeight="700">Verified Local File</text>
          <text x="414" y="106" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="11">SHA-256 Checked</text>
          <text x="414" y="130" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">./gguf/*Q4_K_M*.gguf</text>

          <path d="M502 82 C540 82, 540 44, 578 44" fill="none" stroke="var(--ow-edge-strong)" strokeWidth="1.6" />
          <path d="M502 106 L578 106" fill="none" stroke="var(--ow-primary)" strokeWidth="2" />
          <path d="M502 130 C540 130, 540 164, 578 164" fill="none" stroke="var(--ow-edge-strong)" strokeWidth="1.6" />

          <rect x="580" y="22" width="218" height="44" rx="6" fill="var(--ow-panel)" stroke="var(--ow-edge)" />
          <text x="689" y="42" textAnchor="middle" fill="var(--ow-ink)" fontSize="12" fontWeight="700">llama.cpp (llama-server)</text>
          <text x="689" y="57" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="9.5">-ngl 99 · OpenAI /v1 API</text>

          <rect x="580" y="82" width="218" height="48" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" />
          <text x="689" y="103" textAnchor="middle" fill="var(--ow-primary)" fontSize="12" fontWeight="700">Ollama (Modelfile)</text>
          <text x="689" y="120" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="9.5">ollama create &amp;&amp; run</text>

          <rect x="580" y="144" width="218" height="44" rx="6" fill="var(--ow-panel)" stroke="var(--ow-edge)" />
          <text x="689" y="164" textAnchor="middle" fill="var(--ow-ink)" fontSize="12" fontWeight="700">LM Studio &amp; Apple MLX</text>
          <text x="689" y="179" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="9.5">Drop-in local model folder</text>
        </svg>
      );

    case "airgapped-cluster":
      return (
        <svg viewBox="0 0 820 206" className="w-full h-auto block" role="img" aria-label="Air-gapped offline verification workflow">
          <rect x="1" y="1" width="818" height="204" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <rect x="24" y="36" width="210" height="134" rx="6" fill="var(--ow-panel)" stroke="var(--ow-info)" />
          <text x="129" y="62" textAnchor="middle" fill="var(--ow-info)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">STAGING BASTION</text>
          <text x="129" y="90" textAnchor="middle" fill="var(--ow-ink)" fontSize="13" fontWeight="700">nf pull + nf info --json</text>
          <text x="129" y="114" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">weights/*.safetensors</text>
          <text x="129" y="136" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10">+ signed kind:2003 JSON</text>

          <line x1="234" y1="103" x2="348" y2="103" stroke="var(--ow-warn)" strokeWidth="2" strokeDasharray="6 4" />
          <rect x="256" y="76" width="76" height="54" rx="4" fill="var(--ow-warn-tint)" stroke="var(--ow-warn)" />
          <text x="294" y="99" textAnchor="middle" fill="var(--ow-warn)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">AIR GAP</text>
          <text x="294" y="116" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="9">NVMe / Diode</text>

          <rect x="352" y="32" width="218" height="142" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.6" />
          <text x="461" y="58" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">OFFLINE VERIFY</text>
          <text x="461" y="84" textAnchor="middle" fill="var(--ow-ink)" fontSize="13.5" fontWeight="700">nf verify --manifest</text>
          <text x="461" y="108" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">1. Schnorr sig check</text>
          <text x="461" y="128" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">2. Full SHA-256 sweep</text>
          <text x="461" y="150" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10">0 network packets</text>

          <line x1="570" y1="103" x2="612" y2="103" stroke="var(--ow-primary)" strokeWidth="2" />
          <polygon points="612,98 622,103 612,108" fill="var(--ow-primary)" />

          <rect x="624" y="42" width="172" height="122" rx="6" fill="var(--ow-panel)" stroke="var(--ow-ok)" />
          <text x="710" y="76" textAnchor="middle" fill="var(--ow-ok)" fontSize="13" fontWeight="700">Air-Gapped GPUs</text>
          <text x="710" y="102" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">HF_HUB_OFFLINE=1</text>
          <text x="710" y="124" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">vLLM / SGLang</text>
          <text x="710" y="146" textAnchor="middle" fill="var(--ow-ok)" fontFamily="var(--font-mono)" fontSize="10">Tamper-Free Boot</text>
        </svg>
      );

    case "cross-seed":
      return (
        <svg viewBox="0 0 820 206" className="w-full h-auto block" role="img" aria-label="Zero-copy cross-seed architecture">
          <rect x="1" y="1" width="818" height="204" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <rect x="22" y="28" width="224" height="150" rx="6" fill="var(--ow-panel)" stroke="var(--ow-edge-strong)" />
          <text x="134" y="54" textAnchor="middle" fill="var(--ow-ink-faint)" fontSize="10" fontWeight="700" fontFamily="var(--font-mono)">EXISTING LOCAL WEIGHTS</text>
          <text x="40" y="82" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="11">~/.cache/huggingface/hub</text>
          <text x="40" y="106" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="11">~/.ollama/models</text>
          <text x="40" y="130" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="11">~/.cache/lm-studio</text>
          <text x="40" y="154" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="11">/mnt/nvme/weights (:ro)</text>

          <line x1="246" y1="103" x2="314" y2="103" stroke="var(--ow-primary)" strokeWidth="2" />
          <polygon points="314,98 324,103 314,108" fill="var(--ow-primary)" />
          <text x="282" y="90" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="9.5">0 GB copy</text>

          <rect x="326" y="38" width="212" height="130" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.6" />
          <text x="432" y="65" textAnchor="middle" fill="var(--ow-primary)" fontSize="11" fontWeight="700" fontFamily="var(--font-mono)">nf cross-seed --auto</text>
          <text x="432" y="92" textAnchor="middle" fill="var(--ow-ink)" fontSize="12" fontWeight="600">SHA-256 Piece Match</text>
          <text x="432" y="114" textAnchor="middle" fill="var(--ow-ink-dim)" fontSize="11">Packing Standard v1.1</text>
          <rect x="358" y="130" width="148" height="24" rx="4" fill="var(--ow-ok-tint)" />
          <text x="432" y="146" textAnchor="middle" fill="var(--ow-ok)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">Read-Only Safe</text>

          <line x1="538" y1="103" x2="594" y2="103" stroke="var(--ow-ok)" strokeWidth="2" />
          <polygon points="594,98 604,103 594,108" fill="var(--ow-ok)" />

          <rect x="606" y="34" width="192" height="138" rx="6" fill="var(--ow-panel)" stroke="var(--ow-ok)" />
          <text x="702" y="64" textAnchor="middle" fill="var(--ow-ok)" fontSize="12.5" fontWeight="700">Unified Global Swarm</text>
          <text x="702" y="92" textAnchor="middle" fill="var(--ow-ink)" fontSize="11.5">NostrFace Peers</text>
          <text x="702" y="114" textAnchor="middle" fill="var(--ow-ink)" fontSize="11.5">+ PirateFace Peers</text>
          <text x="702" y="144" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Same btih + btmh</text>
        </svg>
      );

    case "publish-archive":
      return (
        <svg viewBox="0 0 820 206" className="w-full h-auto block" role="img" aria-label="Archive and publish pipeline">
          <rect x="1" y="1" width="818" height="204" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <rect x="22" y="36" width="176" height="134" rx="6" fill="var(--ow-panel)" stroke="var(--ow-edge-strong)" />
          <text x="110" y="64" textAnchor="middle" fill="var(--ow-ink-faint)" fontSize="10" fontWeight="700" fontFamily="var(--font-mono)">SOURCE WEIGHTS</text>
          <text x="110" y="94" textAnchor="middle" fill="var(--ow-ink)" fontSize="12.5" fontWeight="700">HF Repo URL</text>
          <text x="110" y="116" textAnchor="middle" fill="var(--ow-ink-dim)" fontSize="11">or Local Directory</text>
          <text x="110" y="144" textAnchor="middle" fill="var(--ow-info)" fontFamily="var(--font-mono)" fontSize="10">safetensors / GGUF</text>

          <line x1="198" y1="103" x2="246" y2="103" stroke="var(--ow-primary)" strokeWidth="2" />
          <polygon points="246,98 256,103 246,108" fill="var(--ow-primary)" />

          <rect x="258" y="30" width="246" height="146" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.6" />
          <text x="381" y="56" textAnchor="middle" fill="var(--ow-primary)" fontSize="10.5" fontWeight="700" fontFamily="var(--font-mono)">PACKING STANDARD V1.1</text>
          <text x="381" y="82" textAnchor="middle" fill="var(--ow-ink)" fontSize="12.5" fontWeight="700">Zero-Disk Stream Hasher</text>
          <text x="381" y="106" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">SHA-1 pieces + SHA-256 Merkle</text>
          <text x="381" y="126" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Indexed .pad/N · Sorted UTF-8</text>
          <text x="381" y="150" textAnchor="middle" fill="var(--ow-ok)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="600">→ Deterministic btih + btmh</text>

          <line x1="504" y1="103" x2="552" y2="103" stroke="var(--ow-primary)" strokeWidth="2" />
          <polygon points="552,98 562,103 552,108" fill="var(--ow-primary)" />

          <rect x="564" y="30" width="234" height="146" rx="6" fill="var(--ow-panel)" stroke="var(--ow-info)" strokeWidth="1.5" />
          <text x="681" y="56" textAnchor="middle" fill="var(--ow-info)" fontSize="10.5" fontWeight="700" fontFamily="var(--font-mono)">NOSTR NIP-35 EVENT</text>
          <text x="681" y="82" textAnchor="middle" fill="var(--ow-ink)" fontSize="13" fontWeight="700">Signed kind:2003</text>
          <text x="681" y="106" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">x: btih · btmh · file hashes</text>
          <text x="681" y="126" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">base: parent → 3D Forest</text>
          <text x="681" y="150" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10">Broadcast to all relays</text>
        </svg>
      );

    case "verify-trust":
      return (
        <svg viewBox="0 0 820 218" className="w-full h-auto block" role="img" aria-label="Three-layer verification stack">
          <rect x="1" y="1" width="818" height="216" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <rect x="28" y="20" width="764" height="50" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.5" />
          <rect x="42" y="33" width="76" height="24" rx="4" fill="var(--ow-primary-tint)" />
          <text x="80" y="49" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">LAYER 1</text>
          <text x="136" y="43" fill="var(--ow-ink)" fontSize="13" fontWeight="700">Nostr Schnorr Signature + Clock-Skew Guard</text>
          <text x="136" y="60" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Verifies kind:2003 event id &amp; sig · rejects created_at &gt; now + 600s · pubkey-checked deletions</text>

          <rect x="28" y="84" width="764" height="50" rx="6" fill="var(--ow-panel)" stroke="var(--ow-info)" strokeWidth="1.5" />
          <rect x="42" y="97" width="76" height="24" rx="4" fill="var(--ow-info-tint)" />
          <text x="80" y="113" textAnchor="middle" fill="var(--ow-info)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">LAYER 2</text>
          <text x="136" y="107" fill="var(--ow-ink)" fontSize="13" fontWeight="700">NIP-05 Identity, Web of Trust &amp; --author Pinning</text>
          <text x="136" y="124" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Default preference for verified _@nostrface.co · nostr-social-graph WoT distance · overmute filter</text>

          <rect x="28" y="148" width="764" height="50" rx="6" fill="var(--ow-panel)" stroke="var(--ow-warn)" strokeWidth="1.5" />
          <rect x="42" y="161" width="76" height="24" rx="4" fill="var(--ow-warn-tint)" />
          <text x="80" y="177" textAnchor="middle" fill="var(--ow-warn)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">LAYER 3</text>
          <text x="136" y="171" fill="var(--ow-ink)" fontSize="13" fontWeight="700">BitTorrent v2 SHA-256 Merkle Piece Verification</text>
          <text x="136" y="188" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Every downloaded block verified against piece hashes + per-file SHA-256 before final rename</text>
        </svg>
      );

    case "zaps-bounties":
      return (
        <svg viewBox="0 0 820 206" className="w-full h-auto block" role="img" aria-label="NIP-57 Lightning Zap settlement flow">
          <rect x="1" y="1" width="818" height="204" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <rect x="24" y="42" width="184" height="122" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" />
          <text x="116" y="70" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">SUPPORTER</text>
          <text x="116" y="96" textAnchor="middle" fill="var(--ow-ink)" fontSize="13" fontWeight="700">Signs kind:9734</text>
          <text x="116" y="118" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">NIP-07 or anon key</text>
          <text x="116" y="140" textAnchor="middle" fill="var(--ow-warn)" fontFamily="var(--font-mono)" fontSize="10">WebLN or local QR</text>

          <line x1="208" y1="103" x2="278" y2="103" stroke="var(--ow-warn)" strokeWidth="2" />
          <polygon points="278,98 288,103 278,108" fill="var(--ow-warn)" />
          <text x="246" y="90" textAnchor="middle" fill="var(--ow-warn)" fontFamily="var(--font-mono)" fontSize="9.5">LNURL-pay</text>

          <rect x="290" y="34" width="234" height="138" rx="6" fill="var(--ow-panel)" stroke="var(--ow-warn)" strokeWidth="1.6" />
          <text x="407" y="60" textAnchor="middle" fill="var(--ow-warn)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">PUBLISHER WALLET</text>
          <text x="407" y="88" textAnchor="middle" fill="var(--ow-ink)" fontSize="13.5" fontWeight="700">nostrface@cake.cash</text>
          <text x="407" y="112" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">allowsNostr: true · CORS *</text>
          <text x="407" y="134" textAnchor="middle" fill="var(--ow-ok)" fontFamily="var(--font-mono)" fontSize="10">100% direct to publisher</text>
          <text x="407" y="154" textAnchor="middle" fill="var(--ow-ink-faint)" fontFamily="var(--font-mono)" fontSize="9.5">Issues BOLT11 + kind:9735</text>

          <line x1="524" y1="103" x2="588" y2="103" stroke="var(--ow-info)" strokeWidth="2" />
          <polygon points="588,98 598,103 588,108" fill="var(--ow-info)" />

          <rect x="600" y="42" width="196" height="122" rx="6" fill="var(--ow-panel)" stroke="var(--ow-info)" />
          <text x="698" y="70" textAnchor="middle" fill="var(--ow-info)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">VERIFIED RECEIPT</text>
          <text x="698" y="96" textAnchor="middle" fill="var(--ow-ink)" fontSize="13" fontWeight="700">kind:9735 Tally</text>
          <text x="698" y="118" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Signed by nostrPubkey</text>
          <text x="698" y="140" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10">Displayed on model page</text>
        </svg>
      );

    case "lineage-3d-api":
      return (
        <svg viewBox="0 0 820 206" className="w-full h-auto block" role="img" aria-label="Model Lineage Graph and Open APIs">
          <rect x="1" y="1" width="818" height="204" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <rect x="24" y="48" width="194" height="110" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.6" />
          <text x="121" y="78" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">NOSTR RELAYS</text>
          <text x="121" y="104" textAnchor="middle" fill="var(--ow-ink)" fontSize="13.5" fontWeight="700">1,600+ kind:2003</text>
          <text x="121" y="128" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">base + quant + swarm tags</text>

          <path d="M218 82 C260 82, 260 44, 304 44" fill="none" stroke="var(--ow-primary)" strokeWidth="1.8" />
          <path d="M218 103 L304 103" fill="none" stroke="var(--ow-info)" strokeWidth="1.8" />
          <path d="M218 124 C260 124, 260 162, 304 162" fill="none" stroke="var(--ow-warn)" strokeWidth="1.8" />

          <rect x="306" y="20" width="490" height="48" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" />
          <text x="324" y="42" fill="var(--ow-primary)" fontSize="12" fontWeight="700">/discover/3d — 60fps Botanical Model Lineage Forest</text>
          <text x="324" y="59" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Sunlit Meadow &amp; Avatar Pandora Night · grows bigger trees for larger families</text>

          <rect x="306" y="79" width="490" height="48" rx="6" fill="var(--ow-panel)" stroke="var(--ow-info)" />
          <text x="324" y="101" fill="var(--ow-info)" fontSize="12" fontWeight="700">/swarm/3d — Real-Time Orbital Swarm Galaxy</text>
          <text x="324" y="118" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Live WebGL topology of healthy, vulnerable &amp; endangered BitTorrent swarms</text>

          <rect x="306" y="138" width="490" height="48" rx="6" fill="var(--ow-panel)" stroke="var(--ow-warn)" />
          <text x="324" y="160" fill="var(--ow-warn)" fontSize="12" fontWeight="700">Zero-Auth Public APIs &amp; Feeds</text>
          <text x="324" y="177" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">/api/stats.json · /api/catalog.json · /feed.xml · /api/torznab · /llms.txt</text>
        </svg>
      );

    case "seedbox-nas":
      return (
        <svg viewBox="0 0 820 206" className="w-full h-auto block" role="img" aria-label="24/7 seedbox and automation architecture">
          <rect x="1" y="1" width="818" height="204" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <rect x="22" y="34" width="212" height="138" rx="6" fill="var(--ow-panel)" stroke="var(--ow-info)" />
          <text x="128" y="58" textAnchor="middle" fill="var(--ow-info)" fontSize="10.5" fontWeight="700" fontFamily="var(--font-mono)">DISCOVERY FEEDS</text>
          <text x="128" y="86" textAnchor="middle" fill="var(--ow-ink)" fontSize="12" fontWeight="600">Nostr Relays (kind:2003)</text>
          <text x="128" y="110" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10.5">/feed.xml (RSS 2.0)</text>
          <text x="128" y="132" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10.5">/api/torznab (Prowlarr)</text>
          <text x="128" y="154" textAnchor="middle" fill="var(--ow-warn)" fontFamily="var(--font-mono)" fontSize="10">Endangered &lt;3 seeders</text>

          <line x1="234" y1="103" x2="296" y2="103" stroke="var(--ow-primary)" strokeWidth="2" />
          <polygon points="296,98 306,103 296,108" fill="var(--ow-primary)" />

          <rect x="308" y="28" width="234" height="150" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.6" />
          <text x="425" y="54" textAnchor="middle" fill="var(--ow-primary)" fontSize="10.5" fontWeight="700" fontFamily="var(--font-mono)">YOUR 24/7 BOX / NAS</text>
          <text x="425" y="80" textAnchor="middle" fill="var(--ow-ink)" fontSize="13.5" fontWeight="700">nf pledge / qBittorrent</text>
          <text x="425" y="106" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10.5">--disk 500G · --upload-limit</text>
          <text x="425" y="128" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10.5">Docker · systemd · Port 51413</text>
          <rect x="348" y="142" width="154" height="22" rx="4" fill="var(--ow-primary-tint)" />
          <text x="425" y="157" textAnchor="middle" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">Set-and-Forget Guard</text>

          <line x1="542" y1="103" x2="600" y2="103" stroke="var(--ow-ok)" strokeWidth="2" />
          <polygon points="600,98 610,103 600,108" fill="var(--ow-ok)" />

          <rect x="612" y="42" width="186" height="122" rx="6" fill="var(--ow-panel)" stroke="var(--ow-ok)" />
          <text x="705" y="76" textAnchor="middle" fill="var(--ow-ok)" fontSize="13" fontWeight="700">Immortal Weights</text>
          <text x="705" y="102" textAnchor="middle" fill="var(--ow-ink-dim)" fontSize="11">Uncensored &amp; rare</text>
          <text x="705" y="120" textAnchor="middle" fill="var(--ow-ink-dim)" fontSize="11">models stay online</text>
          <text x="705" y="144" textAnchor="middle" fill="var(--ow-ok)" fontFamily="var(--font-mono)" fontSize="10">24/7 DHT + Trackers</text>
        </svg>
      );

    case "relay-mirror":
    default:
      return (
        <svg viewBox="0 0 820 206" className="w-full h-auto block" role="img" aria-label="Multi-transport relay, Tor, and Nsite mirror architecture">
          <rect x="1" y="1" width="818" height="204" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <rect x="22" y="48" width="194" height="110" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.6" />
          <text x="119" y="78" textAnchor="middle" fill="var(--ow-primary)" fontSize="11" fontWeight="700" fontFamily="var(--font-mono)">SIGNED METADATA</text>
          <text x="119" y="104" textAnchor="middle" fill="var(--ow-ink)" fontSize="13" fontWeight="700">~60 MB RAM</text>
          <text x="119" y="126" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Zero weight binaries</text>
          <text x="119" y="144" textAnchor="middle" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">kind:2003 + kind:0</text>

          <path d="M216 82 C260 82, 260 44, 304 44" fill="none" stroke="var(--ow-primary)" strokeWidth="2" />
          <path d="M216 103 L304 103" fill="none" stroke="var(--ow-info)" strokeWidth="2" />
          <path d="M216 124 C260 124, 260 164, 304 164" fill="none" stroke="var(--ow-warn)" strokeWidth="2" />

          <rect x="306" y="20" width="492" height="48" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" />
          <text x="324" y="42" fill="var(--ow-primary)" fontSize="12" fontWeight="700">1. Clearnet Nostr Relays (wss://)</text>
          <text x="324" y="59" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">wss://relay.nostrface.co · wss://relay2.nostrface.co · your own nf-relay</text>

          <rect x="306" y="79" width="492" height="48" rx="6" fill="var(--ow-panel)" stroke="var(--ow-info)" />
          <text x="324" y="101" fill="var(--ow-info)" fontSize="12" fontWeight="700">2. Tor v3 Hidden Service (.onion)</text>
          <text x="324" y="118" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Zero-DNS web mirror + ws://nostrfacer765...v5ityd.onion/relay</text>

          <rect x="306" y="138" width="492" height="48" rx="6" fill="var(--ow-panel)" stroke="var(--ow-warn)" />
          <text x="324" y="160" fill="var(--ow-warn)" fontSize="12" fontWeight="700">3. Nsite Decentralized Static Hosting (Blossom + NIP-5A)</text>
          <text x="324" y="177" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">nsyte run npub14w4hlvvr3fa2v88dkyuczpm9r2azrxmeckp4avx8pdv2vak5vapq8fyd3c</text>
        </svg>
      );

    case "lab-self-publishing":
      return (
        <svg viewBox="0 0 820 206" className="w-full h-auto block" role="img" aria-label="Zero-gatekeeper Official Lab claim and 3-tier publisher precedence">
          <rect x="1" y="1" width="818" height="204" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />

          <rect x="20" y="22" width="224" height="70" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.6" />
          <text x="34" y="45" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">1. UPSTREAM REPO PROOF</text>
          <text x="34" y="64" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="11.5" fontWeight="700">HF README Badge</text>
          <text x="34" y="81" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">…badge.svg?npub=npub1…</text>

          <rect x="20" y="114" width="224" height="70" rx="6" fill="var(--ow-panel)" stroke="var(--ow-info)" strokeWidth="1.6" />
          <text x="34" y="137" fill="var(--ow-info)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">2. LAB SIGNED RELEASE</text>
          <text x="34" y="156" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="11.5" fontWeight="700">kind:2003 (Packing v1.1)</text>
          <text x="34" y="173" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Exact BEP-52 v1+v2 infohash</text>

          <path d="M244 57 C278 57, 278 88, 312 88" fill="none" stroke="var(--ow-primary)" strokeWidth="2" />
          <path d="M244 149 C278 149, 278 118, 312 118" fill="none" stroke="var(--ow-info)" strokeWidth="2" />

          <rect x="314" y="22" width="224" height="162" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.8" />
          <text x="328" y="45" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">3-TIER PRECEDENCE</text>
          <rect x="328" y="57" width="196" height="32" rx="4" fill="var(--ow-bg)" stroke="var(--ow-primary)" />
          <text x="338" y="77" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">T1 · OFFICIAL LAB (#1)</text>
          <rect x="328" y="97" width="196" height="32" rx="4" fill="var(--ow-bg)" stroke="var(--ow-info)" />
          <text x="338" y="117" fill="var(--ow-info)" fontFamily="var(--font-mono)" fontSize="10.5">T2 · WoT TRUSTED</text>
          <rect x="328" y="137" width="196" height="32" rx="4" fill="var(--ow-bg)" stroke="var(--ow-edge)" />
          <text x="338" y="157" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10.5">T3 · COMMUNITY</text>

          <path d="M538 103 L582 103" fill="none" stroke="var(--ow-primary)" strokeWidth="2" />

          <rect x="584" y="22" width="214" height="162" rx="6" fill="var(--ow-panel)" stroke="var(--ow-edge)" />
          <text x="598" y="45" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">AUTOMATIC RESULT</text>
          <text x="598" y="74" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="11" fontWeight="700">✓ Official Lab badge</text>
          <text x="598" y="100" fill="var(--ow-warn)" fontFamily="var(--font-mono)" fontSize="11">⚡ Zaps → Lab lud16</text>
          <text x="598" y="126" fill="var(--ow-info)" fontFamily="var(--font-mono)" fontSize="11">✓ Indexer co-signs</text>
          <text x="598" y="154" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="9.5">Same unified P2P swarm,</text>
          <text x="598" y="170" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="9.5">zero timestamp hijacking</text>
        </svg>
      );

    case "beginners":
      return (
        <svg viewBox="0 0 820 206" className="w-full h-auto block" role="img" aria-label="Zero-terminal beginner workflow to run open-weight AI offline">
          <rect x="1" y="1" width="818" height="204" rx="8" fill="var(--ow-bg)" stroke="var(--ow-edge)" />

          <rect x="20" y="34" width="174" height="138" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.6" />
          <text x="34" y="60" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">1. PICK A .GGUF</text>
          <text x="34" y="84" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="12" fontWeight="700">Starter Pack</text>
          <text x="34" y="106" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">0.6 GB – 4.2 GB</text>
          <text x="34" y="124" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Single file for</text>
          <text x="34" y="140" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">normal laptops</text>

          <path d="M194 103 L226 103" fill="none" stroke="var(--ow-primary)" strokeWidth="2" />

          <rect x="228" y="34" width="174" height="138" rx="6" fill="var(--ow-panel)" stroke="var(--ow-info)" strokeWidth="1.6" />
          <text x="242" y="60" fill="var(--ow-info)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">2. DOWNLOAD</text>
          <text x="242" y="84" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="12" fontWeight="700">No Terminal</text>
          <text x="242" y="106" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">Files tab in browser</text>
          <text x="242" y="124" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">or qBittorrent</text>
          <text x="242" y="140" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">(Win / Mac / Linux)</text>

          <path d="M402 103 L434 103" fill="none" stroke="var(--ow-info)" strokeWidth="2" />

          <rect x="436" y="34" width="174" height="138" rx="6" fill="var(--ow-panel)" stroke="var(--ow-primary)" strokeWidth="1.6" />
          <text x="450" y="60" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">3. OPEN IN APP</text>
          <text x="450" y="84" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="12" fontWeight="700">100% Open Source</text>
          <text x="450" y="106" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">• KoboldCpp</text>
          <text x="450" y="124" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">• Jan Desktop</text>
          <text x="450" y="142" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">• GPT4All</text>

          <path d="M610 103 L642 103" fill="none" stroke="var(--ow-primary)" strokeWidth="2" />

          <rect x="644" y="34" width="156" height="138" rx="6" fill="var(--ow-panel)" stroke="var(--ow-warn)" strokeWidth="1.6" />
          <text x="658" y="60" fill="var(--ow-warn)" fontFamily="var(--font-mono)" fontSize="10.5" fontWeight="700">4. CHAT OFFLINE</text>
          <text x="658" y="84" fill="var(--ow-ink)" fontFamily="var(--font-mono)" fontSize="12" fontWeight="700">Zero Cloud</text>
          <text x="658" y="106" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10">✓ Works with</text>
          <text x="658" y="122" fill="var(--ow-primary)" fontFamily="var(--font-mono)" fontSize="10">  Wi-Fi turned off</text>
          <text x="658" y="142" fill="var(--ow-ink-dim)" fontFamily="var(--font-mono)" fontSize="10">✓ Zero accounts</text>
        </svg>
      );
  }
}
