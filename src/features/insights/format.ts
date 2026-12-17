// Words and numbers for insights: values in their unit, group names, the finding sentence.
import type { TFunction } from "i18next";
import type { GroupKey, Unit } from "../../../shared/insights.ts";
import { hhmm } from "../../../shared/time.ts";
import { mondayOf } from "../../../shared/week.ts";
import type { MealSlot } from "../../../shared/trackers.ts";
import { formatMinutes } from "../../lib/duration";
import { slotName } from "../today/tiles";
import type { Finding, Group, InsightResult } from "./engine";

export function formatValue(t: TFunction, lang: string, unit: Unit, value: number | null): string {
  if (value === null) return "–";
  const number = (v: number, digits = 1) =>
    new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(v);
  switch (unit) {
    case "minutes":
      return formatMinutes(t, Math.round(value));
    case "clock":
      return hhmm(Math.round(value) % 1440);
    case "amount":
    case "mood":
      return t("insights.outOf4", { value: number(value) });
    case "share":
      return new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 0 }).format(
        value,
      );
    case "number":
      return number(value);
  }
}

export interface LabelContext {
  t: TFunction;
  lang: string;
  memberName: (id: string) => string;
  slots: MealSlot[];
}

/** What a group is called. */
export function groupLabel(groupBy: GroupKey, g: Group, c: LabelContext): string {
  const { t } = c;
  if (g.label) return g.label;
  const k = g.key;
  switch (groupBy) {
    case "weekday":
      return t(`export.weekdays.${k}`);
    case "week": {
      const monday = mondayOf(k);
      return monday
        ? t("insights.weekOf", { date: `${Number(monday.slice(8))}/${Number(monday.slice(5, 7))}` })
        : k;
    }
    case "month":
      return new Intl.DateTimeFormat(c.lang, {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${k}-15T12:00:00Z`));
    case "day_tag":
      return k === "none" ? t("insights.values.noTag") : t(`fields.dayTags.${k}`);
    case "place":
      return t(`fields.places.${k}`, { defaultValue: k });
    case "logged_by":
      return c.memberName(k) || t("family.formerMember");
    case "slot": {
      const slot = c.slots.find((s) => s.key === k);
      return (slot ? slotName(t, slot) : t(`trackers.slots.${k}`)).replaceAll("­", "");
    }
    case "amount":
      return t(`fields.amount.${k}`);
    case "snack_kind":
      return k === "none" ? "–" : t(`fields.snackKind.${k}`);
    case "activity_type":
      return t(`fields.activityType.${k}`);
    case "where":
      return k === "none" ? "–" : t(`fields.${k}`);
    case "with":
      return c.memberName(k) || t(`fields.with.${k}`, { defaultValue: k });
    default:
      return t(`insights.values.${groupBy}.${k}`);
  }
}

/** One sentence, never a cause (docs/spec/10). */
export function findingText(
  f: Finding,
  result: InsightResult,
  groupBy: GroupKey,
  c: LabelContext,
): string {
  const { t } = c;
  if (f.kind === "few") return t("insights.finding.few");
  if (f.kind === "flat") return t("insights.finding.flat");
  const value = (g: Group) => formatValue(t, c.lang, result.unit, g.value);
  return t(result.nKind === "days" ? "insights.finding.diffDays" : "insights.finding.diffEntries", {
    low: groupLabel(groupBy, f.low, c),
    lowValue: value(f.low),
    high: groupLabel(groupBy, f.high, c),
    highValue: value(f.high),
    lowN: f.low.n,
    highN: f.high.n,
  });
}
