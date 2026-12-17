/**
 * Overlay translated field-manual copy onto the English source in guides.ts.
 * A missing key keeps the English sentence, so partial catalogs still render.
 */
import type { GuideCategory, GuideItem, HeroMissionGoal } from "./guides";
import { t } from "./i18n";

function tr(key: string, fallback: string): string {
  const value = t(key);
  return value === key ? fallback : value;
}

export function localizeCategoryLabel(id: GuideCategory, fallback: string): string {
  return tr(`guide.category.${id}`, fallback);
}

export function localizeGuide(guide: GuideItem): GuideItem {
  const p = `guide.${guide.slug}`;
  return {
    ...guide,
    shortTitle: tr(`${p}.shortTitle`, guide.shortTitle),
    badge: tr(`${p}.badge`, guide.badge),
    readTime: tr(`${p}.readTime`, guide.readTime),
    title: tr(`${p}.title`, guide.title),
    summary: tr(`${p}.summary`, guide.summary),
    oneLiner: tr(`${p}.oneLiner`, guide.oneLiner),
    schematicTitle: tr(`${p}.schematicTitle`, guide.schematicTitle),
    schematicFigure: tr(`${p}.schematicFigure`, guide.schematicFigure),
    schematicTransport: tr(`${p}.schematicTransport`, guide.schematicTransport),
    diagramCaption: tr(`${p}.diagramCaption`, guide.diagramCaption),
    highlights: guide.highlights.map((text, i) => tr(`${p}.highlight.${i}`, text)),
    steps: guide.steps.map((step, i) => ({
      ...step,
      shortLabel: tr(`${p}.step.${i}.shortLabel`, step.shortLabel),
      title: tr(`${p}.step.${i}.title`, step.title),
      body: tr(`${p}.step.${i}.body`, step.body),
      commands: step.commands?.map((command, j) => ({
        ...command,
        label: command.label ? tr(`${p}.step.${i}.cmd.${j}.label`, command.label) : command.label,
        note: command.note ? tr(`${p}.step.${i}.cmd.${j}.note`, command.note) : command.note,
      })),
      tabs: step.tabs?.map((tab, j) => ({
        ...tab,
        label: tr(`${p}.step.${i}.tab.${j}.label`, tab.label),
        description: tab.description
          ? tr(`${p}.step.${i}.tab.${j}.description`, tab.description)
          : tab.description,
        commands: tab.commands.map((command, k) => ({
          ...command,
          label: command.label
            ? tr(`${p}.step.${i}.tab.${j}.cmd.${k}.label`, command.label)
            : command.label,
          note: command.note
            ? tr(`${p}.step.${i}.tab.${j}.cmd.${k}.note`, command.note)
            : command.note,
        })),
      })),
      callout: step.callout
        ? {
            ...step.callout,
            title: tr(`${p}.step.${i}.callout.title`, step.callout.title),
            body: tr(`${p}.step.${i}.callout.body`, step.callout.body),
          }
        : step.callout,
    })),
    quickRefTitle: guide.quickRefTitle
      ? tr(`${p}.quickRefTitle`, guide.quickRefTitle)
      : guide.quickRefTitle,
    quickRef: guide.quickRef?.map((row, i) => ({
      ...row,
      description: tr(`${p}.quickRef.${i}`, row.description),
    })),
    cta: { ...guide.cta, label: tr(`${p}.cta`, guide.cta.label) },
  };
}

export function localizeHeroGoal(goal: HeroMissionGoal): HeroMissionGoal {
  const p = `guide.hero.${goal.id}`;
  return {
    ...goal,
    label: tr(`${p}.label`, goal.label),
    badges: goal.badges.map((badge, i) => ({
      ...badge,
      label: tr(`${p}.badge.${i}`, badge.label),
    })),
  };
}
