/**
 * Terms (`/terms`) — Open-source protocol & index terms for NostrFace.co.
 */
import { Link } from "react-router-dom";
import { ExternalLink, FileText, Scale, ServerOff, ShieldAlert } from "lucide-react";
import { Panel } from "../components/ui";
import { usePageTitle, useT } from "../lib/i18n";

export default function Terms() {
  const t = useT();
  usePageTitle(t("home.terms.metaTitle"));

  return (
    <main className="mx-auto max-w-[860px] px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-2">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">
          {t("home.terms.kicker")}
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink">
          {t("home.terms.title")}
        </h1>
        <p className="font-mono text-xs text-ink-dim">
          {t("home.terms.subtitle")}
        </p>
      </div>

      <Panel className="p-5 sm:p-6 space-y-5">
        <section className="space-y-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <ServerOff className="w-4 h-4 text-primary" aria-hidden="true" />
            {t("home.terms.hostTitle")}
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            <code className="font-mono text-xs text-ink">nostrface.co</code>{" "}
            {t("home.terms.host.mid")}{" "}
            <code className="font-mono text-xs text-ink">wss://relay.nostrface.co</code>{" "}
            {t("home.terms.host.after")}{" "}
            <code className="font-mono text-xs text-ink">kind:2003</code>{" "}
            {t("home.terms.host.end")}
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-edge">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <FileText className="w-4 h-4 text-primary" aria-hidden="true" />
            {t("home.terms.licTitle")}
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            {t("home.terms.lic.a")}{" "}
            <code className="font-mono text-xs text-ink">npub</code>{" "}
            {t("home.terms.lic.b")}{" "}
            <code className="font-mono text-xs text-ink">nf pull</code>
            {" "}
            {t("home.terms.lic.c")}
            {" "}
            <code className="font-mono text-xs text-ink">nf verify</code>{" "}
            {t("home.terms.lic.d")}{" "}
            <code className="font-mono text-xs text-ink">.safetensors</code>{t("home.terms.lic.e")}{" "}
            <code className="font-mono text-xs text-ink">.gguf</code>{t("home.terms.lic.f")}
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-edge">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <ShieldAlert className="w-4 h-4 text-warn" aria-hidden="true" />
            {t("home.terms.modTitle")}
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            {t("home.terms.mod.a")}{" "}
            <Link to="/settings" className="text-primary hover:underline">
              {t("home.terms.mod.settings")}
            </Link>{t("home.terms.mod.b")}<code className="font-mono text-xs text-ink">wss://relay.nostrface.co</code>{t("home.terms.mod.c")}{" "}
            <a
              href="https://x.com/nostrface"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
            >
              {t("home.terms.mod.link")}
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>{" "}
            {t("home.terms.mod.d")}
          </p>
        </section>

        <section className="space-y-2 pt-4 border-t border-edge">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <Scale className="w-4 h-4 text-primary" aria-hidden="true" />
            {t("home.terms.warTitle")}
          </h2>
          <p className="text-sm text-ink-dim leading-relaxed">
            {t("home.terms.war.a")}{" "}
            <code className="font-mono text-xs text-ink">nf</code>{" "}
            {t("home.terms.war.b")}{" "}
            <code className="font-mono text-xs text-ink">nf-relay</code>{" "}
            {t("home.terms.war.c")}<a
              href="https://github.com/nostrface/nostrface"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
            >
              github.com/nostrface/nostrface
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>{t("home.terms.war.d")}
          </p>
        </section>
      </Panel>
    </main>
  );
}
