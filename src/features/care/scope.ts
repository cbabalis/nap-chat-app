// What a specialist's grant lets them see, in the words the parents read it in (docs/spec/16).
import type { TFunction } from "i18next";
import type { SpecialistGrant } from "../../../shared/specialist.ts";
import { TRACKERS } from "../../../shared/trackers.ts";

/** Soft hyphens in tracker names are for narrow tiles, not for a sentence. */
const clean = (s: string) => s.replaceAll("\u00ad", "");

export const trackerList = (t: TFunction, keys: readonly string[]) =>
  keys
    .map((k) => (k in TRACKERS ? clean(t(TRACKERS[k as keyof typeof TRACKERS].labelKey)) : k))
    .join(", ");

/** "2027-06-15" as a date in the reader's language; the day is not shifted by any time zone. */
export const formatDay = (locale: string, day: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );

/** One line for the care team list. */
export function scopeLine(t: TFunction, g: SpecialistGrant): string {
  return g.see_trackers.length === 0
    ? t("care.scopeNone")
    : t("care.scope", { list: trackerList(t, g.see_trackers), count: g.history_days });
}

/** The full list the consent screen shows: exactly what the specialist will see and do. */
export function willSee(
  t: TFunction,
  g: SpecialistGrant,
  childNames: string[],
  locale: string,
): string[] {
  return [
    t("care.will.children", { names: childNames.join(", ") }),
    g.see_trackers.length === 0
      ? t("care.will.noTrackers")
      : t("care.will.trackers", { list: trackerList(t, g.see_trackers) }),
    ...(g.see_trackers.length > 0 ? [t("care.will.history", { count: g.history_days })] : []),
    ...(g.packs.length > 0
      ? [
          t("care.will.packs", {
            list: g.packs.map((p) => t(`care.packs.${p}`)).join(", "),
          }),
        ]
      : []),
    g.care_team ? t("care.will.careTeam") : t("care.will.noCareTeam"),
    t("care.will.until", { date: formatDay(locale, g.valid_until) }),
    t("care.will.never"),
  ];
}
