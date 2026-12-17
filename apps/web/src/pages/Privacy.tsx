/**
 * Privacy (`/privacy`) — Honest, anti-KYC privacy policy for NostrFace.co.
 */
import { Link } from "react-router-dom";
import { ExternalLink, EyeOff, HardDrive, Radio, ShieldCheck } from "lucide-react";
import { Panel } from "../components/ui";
import { ONION_URL } from "../lib/store";
import { usePageTitle, useT } from "../lib/i18n";

export default function Privacy() {
  const t = useT();
  usePageTitle(t("home.privacy.metaTitle"));

  return (
    <main className="mx-auto max-w-[860px] px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-2">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">
          {t("home.privacy.kicker")}
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink">
          {t("home.privacy.title")}
        </h1>
        <p className="font-mono text-xs text-ink-dim">
          {t("home.privacy.effective")}
        </p>
      </div>

      <Panel className="p-5 sm:p-6 border-ok/40 bg-ok-tint/30 space-y-2">
        <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-ok">
          <EyeOff className="w-4 h-4" aria-hidden="true" />
          {t("home.privacy.tldrTitle")}
        </div>
        <p className="text-sm text-ink leading-relaxed">
          {t("home.privacy.tldrBody")}
        </p>
      </Panel>

      <Panel className="p-5 sm:p-6 space-y-5">
        <section className="space-y-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <HardDrive className="w-4 h-4 text-primary" aria-hidden="true" />
            {t("home.privacy.localTitle")}
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            {t("home.privacy.localBefore")}{" "}
            <code className="font-mono text-xs text-ink">localStorage</code>{" "}
            {t("home.privacy.localAfter")}
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-edge">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <Radio className="w-4 h-4 text-primary" aria-hidden="true" />
            {t("home.privacy.eventsTitle")}
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            {t("home.privacy.events.a")}<code className="font-mono text-xs text-ink">kind:2003</code>{t("home.privacy.events.b")}<code className="font-mono text-xs text-ink">kind:2004</code>{t("home.privacy.events.c")}<code className="font-mono text-xs text-ink">kind:2005</code>{t("home.privacy.events.d")}<code className="font-mono text-xs text-ink">kind:1984</code>{t("home.privacy.events.e")}{" "}
            <Link to="/settings" className="text-primary hover:underline">
              {t("home.privacy.events.settings")}
            </Link>{t("home.privacy.events.f")}<code className="font-mono text-xs text-ink">npub</code>{t("home.privacy.events.g")}
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-edge">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
            {t("home.privacy.netTitle")}
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            {t("home.privacy.net.a")}{" "}
            <code className="font-mono text-xs text-ink">nf</code>{" "}
            {t("home.privacy.net.b")}{" "}
            <code className="font-mono text-xs text-ink">relay.nostrface.co</code>{t("home.privacy.net.c")}{" "}
            <Link to="/cli" className="text-primary hover:underline">
              {t("home.privacy.net.guide")}
            </Link>{t("home.privacy.net.d")}{" "}
            <a href={ONION_URL} className="font-mono text-xs text-primary hover:underline break-all">
              {ONION_URL}
            </a>{" "}
            {t("home.privacy.net.e")}{" "}
            <code className="font-mono text-xs text-ink">.onion/relay</code>{" "}
            {t("home.privacy.net.f")}
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-edge">
          <h2 className="font-display text-lg font-bold text-ink">{t("home.privacy.contactTitle")}</h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            {t("home.privacy.contact.before")}{" "}
            <a
              href="https://x.com/nostrface"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
            >
              {t("home.privacy.contact.link")}
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>{t("home.privacy.contact.end")}
          </p>
        </section>
      </Panel>
    </main>
  );
}
