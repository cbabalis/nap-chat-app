// The entries table (docs/spec/10), one row per entry, and the CSV file made from it: safe to open
// in Excel. The Excel file writes the same table, with real dates and times (xlsx.ts).
import type { TFunction } from "i18next";
import { childDayOf } from "../../../shared/childDay.ts";
import { isCustomKey } from "../../../shared/custom.ts";
import type { Food, ServerEntry } from "../../../shared/entries.ts";
import { addDays, local, weekday } from "../../../shared/time.ts";
import type { DayTags } from "../../../shared/dayTags.ts";
import { TRACKERS, trackerName, trackerOf } from "../../../shared/trackers.ts";
import { activityName } from "../activity/names";
import { plain, type Table, type Value } from "./table";

export type { Table, Value } from "./table";

export interface ExportContext {
  /** Set for meals this child has renamed or added. */
  mealName?: (childId: string, slotKey: string) => string | undefined;
  t: TFunction;
  timezone: string;
  childName: (id: string) => string;
  memberName: (id: string) => string;
  /** Tagged child-days (sick, holiday, travel). */
  dayTags?: DayTags[];
  /** First and last child-day wanted, "YYYY-MM-DD"; empty = no limit. */
  from: string;
  to: string;
}

/** SEC-23: a cell must never be read as a formula. Then RFC 4180 quoting. */
export function cell(value: Value | undefined): string {
  let s = plain(value);
  // Excel set to another separator splits inside a cell, and each piece may then be a formula.
  s = s.replace(/([;,\t\r\n] *)(?=[=+\-@])/g, "$1'");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n;]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** An attribute in words. */
function words(
  t: TFunction,
  tracker: string,
  key: string,
  attrs: Record<string, unknown>,
  memberName: (id: string) => string,
) {
  const value = attrs[key];
  if (value === undefined || value === null || value === "") return "";
  if (tracker === "activity" && key === "type") return activityName(t, attrs);
  if (key === "foods") return (value as Food[]).map((f) => f.label).join("; ");
  const field = trackerOf(tracker)?.fields.find((f) => f.key === key);
  const one = (v: unknown) => {
    // a member is stored by id; the file should say who
    if (field?.type === "people") return memberName(String(v));
    // a family's own fields carry their words
    if (field?.optionLabels) return field.optionLabels[String(v)] ?? String(v);
    if (field?.type === "yesno") return t(v === true ? "app.yes" : "app.no");
    if (field?.scaleKey) return t(`${field.scaleKey}.${v}`);
    if (field?.optionKey) return t(`${field.optionKey}.${v}`);
    return String(v);
  };
  return Array.isArray(value) ? value.map(one).join("; ") : one(value);
}

export type Period = "week" | "month" | "quarter" | "all" | "range";

/** First and last child-day of a preset, up to today. Weeks start on Monday. */
export function periodRange(period: Exclude<Period, "all" | "range">, today: string) {
  const from =
    period === "week"
      ? addDays(today, 1 - weekday(today))
      : period === "month"
        ? `${today.slice(0, 8)}01`
        : addDays(today, -90);
  return { from, to: today };
}

const LATIN: Record<string, string> = {
  α: "a",
  β: "v",
  γ: "g",
  δ: "d",
  ε: "e",
  ζ: "z",
  η: "i",
  θ: "th",
  ι: "i",
  κ: "k",
  λ: "l",
  μ: "m",
  ν: "n",
  ξ: "x",
  ο: "o",
  π: "p",
  ρ: "r",
  σ: "s",
  ς: "s",
  τ: "t",
  υ: "y",
  φ: "f",
  χ: "ch",
  ψ: "ps",
  ω: "o",
};

/** A name that is safe in a file name anywhere: Latin letters, digits and dashes. */
export function transliterate(name: string): string {
  const plain = name.normalize("NFD").replace(/\p{M}/gu, "");
  const latin = [...plain]
    .map((c) => {
      const to = LATIN[c.toLowerCase()];
      if (!to) return c;
      return c === c.toLowerCase() ? to : to[0]!.toUpperCase() + to.slice(1);
    })
    .join("");
  return latin.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "child";
}

/** The text of a CSV file, with the BOM that makes Excel read Greek. */
export const csvOf = (table: Table): string =>
  "\uFEFF" + [table.header, ...table.rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

/** The child-day of every entry, from that child's wake-ups (docs/spec/06). */
export function withDays(entries: ServerEntry[], timezone: string) {
  const wakes = new Map<string, number[]>();
  for (const e of entries) {
    if (e.tracker_key !== "wake") continue;
    wakes.set(e.child_id, [...(wakes.get(e.child_id) ?? []), Date.parse(e.start_at)]);
  }
  return entries.map((e) => ({
    e,
    day: childDayOf(Date.parse(e.start_at), wakes.get(e.child_id) ?? [], timezone),
  }));
}

export const inRange = (day: string, ctx: { from: string; to: string }) =>
  (!ctx.from || day >= ctx.from) && (!ctx.to || day <= ctx.to);

/** The CSV file. `entries`: oldest first. */
export const toCsv = (entries: ServerEntry[], ctx: ExportContext): string =>
  csvOf(entryTable(entries, ctx));

/** One row per entry, in words. `entries`: oldest first. */
export function entryTable(entries: ServerEntry[], ctx: ExportContext): Table {
  const { t, timezone } = ctx;
  const rows = withDays(entries, timezone).filter(({ day }) => inRange(day, ctx));

  // One column for each thing some exported entry says.
  const attrKeys = [
    ...new Set(rows.flatMap(({ e }) => trackerOf(e.tracker_key)?.fields.map((f) => f.key) ?? [])),
  ];
  const labelOf = (key: string) => {
    const field = [
      ...Object.values(TRACKERS),
      ...rows.flatMap(({ e }) => (isCustomKey(e.tracker_key) ? [trackerOf(e.tracker_key)!] : [])),
    ]
      .filter(Boolean)
      .flatMap((x) => x.fields)
      .find((f) => f.key === key)!;
    // the same key in two trackers (snack and toilet "kind") is one column
    return field.label ?? t(field.labelKey);
  };
  const when = (iso: string | null): Value =>
    iso ? { at: local(Date.parse(iso), timezone) } : null;
  const header = [
    ...[
      "child",
      "day",
      "weekday",
      "dayTags",
      "tracker",
      "slot",
      "start",
      "end",
      "duration",
      "place",
      "by",
    ].map((k) => t(`export.columns.${k}`)),
    ...attrKeys.map(labelOf),
    t("export.columns.note"),
    t("export.columns.id"),
  ];
  const tagsOf = new Map(
    (ctx.dayTags ?? []).map((x) => [
      `${x.child_id}/${x.day}`,
      x.tags.map((tag) => t(`fields.dayTags.${tag}`)).join("; "),
    ]),
  );
  const lines = rows.map(({ e, day }): Value[] => {
    const tracker = e.tracker_key;
    const minutes = e.end_at
      ? Math.round((Date.parse(e.end_at) - Date.parse(e.start_at)) / 60_000)
      : typeof e.attrs.duration_min === "number"
        ? e.attrs.duration_min
        : null;
    return [
      ctx.childName(e.child_id),
      { date: day },
      t(`export.weekdays.${weekday(day)}`),
      tagsOf.get(`${e.child_id}/${day}`) ?? "",
      trackerName(t, trackerOf(tracker)).replaceAll("­", ""),
      // the child's own name for the meal, if they have one
      e.slot_key
        ? (ctx.mealName?.(e.child_id, e.slot_key) ?? t(`trackers.slots.${e.slot_key}`)).replaceAll(
            "\u00ad",
            "",
          )
        : "",
      when(e.start_at),
      when(e.end_at),
      minutes,
      // a family's own place is stored by its name
      e.place ? t(`fields.places.${e.place}`, { defaultValue: e.place }) : "",
      ctx.memberName(e.logged_by),
      ...attrKeys.map((k) => words(t, tracker, k, e.attrs, ctx.memberName)),
      e.note,
      e.id,
    ];
  });
  return { header, rows: lines };
}
