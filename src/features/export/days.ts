// One row per child-day (docs/spec/10, sheet "Ημέρες"): the sheet most people pivot, and the
// numbers behind the printable summary. Pure functions over the exported entries.
import type { ServerEntry } from "../../../shared/entries.ts";
import { sleepMinutes } from "../../../shared/day.ts";
import type { MealSlot } from "../../../shared/trackers.ts";
import { local, weekday } from "../../../shared/time.ts";
import { clockMean } from "../insights/engine";
import { inRange, withDays, type ExportContext, type Table, type Value } from "./csv";

export interface DayRow {
  childId: string;
  day: string;
  tags: string[];
  /** Minutes after midnight, family time. */
  wake: number | null;
  bedtime: number | null;
  /** The night: the longest sleep that started on this child-day. */
  sleep: number | null;
  rest: number;
  /** Highest amount (0–4) per meal slot eaten; null when no amount was given. */
  meals: Map<string, number | null>;
  snacks: number;
  sweets: number;
  /** Activity minutes other than screen. */
  activity: number;
  screen: number;
  outdoor: number;
  mood: number | null;
  water: number;
  logged: Set<string>;
}

const minutesOf = (e: ServerEntry): number => {
  if (e.end_at)
    return Math.max(0, Math.round((Date.parse(e.end_at) - Date.parse(e.start_at)) / 60_000));
  return typeof e.attrs.duration_min === "number" ? e.attrs.duration_min : 0;
};
const num = (v: unknown) => (typeof v === "number" ? v : null);

/** Every child-day with an entry or a tag, oldest first, within `from`–`to`. */
export function dayRows(
  entries: ServerEntry[],
  ctx: Pick<ExportContext, "timezone" | "dayTags" | "from" | "to">,
): DayRow[] {
  const rows = new Map<string, DayRow>();
  const row = (childId: string, day: string) => {
    const k = `${childId}/${day}`;
    let r = rows.get(k);
    if (!r) {
      r = {
        childId,
        day,
        tags: [],
        wake: null,
        bedtime: null,
        sleep: null,
        rest: 0,
        meals: new Map(),
        snacks: 0,
        sweets: 0,
        activity: 0,
        screen: 0,
        outdoor: 0,
        mood: null,
        water: 0,
        logged: new Set(),
      };
      rows.set(k, r);
    }
    return r;
  };
  const moods = new Map<DayRow, number[]>();
  for (const { e, day } of withDays(entries, ctx.timezone)) {
    if (!inRange(day, ctx)) continue;
    const r = row(e.child_id, day);
    r.logged.add(e.tracker_key);
    const at = local(Date.parse(e.start_at), ctx.timezone).minutes;
    switch (e.tracker_key) {
      case "wake":
        if (r.wake === null || at < r.wake) r.wake = at;
        break;
      case "sleep": {
        const m = sleepMinutes({ ...e, sync_state: "synced" }, ctx.timezone);
        if (m !== null && (r.sleep === null || m > r.sleep)) {
          r.sleep = m;
          r.bedtime = at;
        }
        break;
      }
      case "rest":
        r.rest += minutesOf(e);
        break;
      case "meal": {
        if (!e.slot_key) break;
        const amount = num(e.attrs.amount);
        const before = r.meals.get(e.slot_key);
        r.meals.set(
          e.slot_key,
          before === undefined ? amount : amount === null ? before : Math.max(before ?? 0, amount),
        );
        break;
      }
      case "snack":
        r.snacks++;
        if (e.attrs.kind === "sweet") r.sweets++;
        break;
      case "activity": {
        const m = minutesOf(e);
        if (e.attrs.type === "screen") r.screen += m;
        else r.activity += m;
        if (e.attrs.where === "outdoor") r.outdoor += m;
        break;
      }
      case "mood": {
        const s = num(e.attrs.score);
        if (s !== null) moods.set(r, [...(moods.get(r) ?? []), s]);
        break;
      }
      case "water":
        r.water += num(e.attrs.glasses) ?? 1;
        break;
    }
  }
  for (const [r, list] of moods) r.mood = list.reduce((a, b) => a + b, 0) / list.length;
  for (const x of ctx.dayTags ?? []) {
    if (x.tags.length && inRange(x.day, ctx)) row(x.child_id, x.day).tags = x.tags;
  }
  return [...rows.values()].sort(
    (a, b) => a.day.localeCompare(b.day) || a.childId.localeCompare(b.childId),
  );
}

/** The meal slots that are columns: each child's in its own order, then any no longer in use. */
export function slotColumns(
  rows: DayRow[],
  slotsOf: (childId: string) => MealSlot[],
): { key: string; childId: string }[] {
  const seen = new Map<string, string>();
  for (const id of new Set(rows.map((r) => r.childId))) {
    for (const s of slotsOf(id)) if (!seen.has(s.key)) seen.set(s.key, id);
  }
  for (const r of rows) for (const k of r.meals.keys()) if (!seen.has(k)) seen.set(k, r.childId);
  return [...seen].map(([key, childId]) => ({ key, childId }));
}

/** Sheet "Ημέρες". Mood, rest and water appear only when some exported day has them. */
export function dayTable(
  entries: ServerEntry[],
  ctx: ExportContext & { slotsOf: (childId: string) => MealSlot[] },
): Table {
  const { t } = ctx;
  const rows = dayRows(entries, ctx);
  const slots = slotColumns(rows, ctx.slotsOf);
  const has = (tracker: string) => rows.some((r) => r.logged.has(tracker));
  const optional = (["mood", "rest", "water"] as const).filter(has);
  const slotLabel = (s: { key: string; childId: string }) =>
    (ctx.mealName?.(s.childId, s.key) ?? t(`trackers.slots.${s.key}`)).replaceAll("­", "");
  const header = [
    t("export.columns.child"),
    t("export.columns.day"),
    t("export.columns.weekday"),
    t("export.columns.dayTags"),
    t("export.days.wake"),
    t("export.days.bedtime"),
    t("export.days.sleep"),
    t("export.days.meals"),
    ...slots.map(slotLabel),
    t("export.days.snacks"),
    t("export.days.sweets"),
    t("export.days.activity"),
    t("export.days.outdoor"),
    t("export.days.screen"),
    ...optional.map((k) => t(`export.days.${k}`)),
  ];
  const clock = (m: number | null): Value => (m === null ? null : { clock: m });
  const body = rows.map((r): Value[] => [
    ctx.childName(r.childId),
    { date: r.day },
    t(`export.weekdays.${weekday(r.day)}`),
    r.tags.map((tag) => t(`fields.dayTags.${tag}`)).join("; "),
    clock(r.wake),
    clock(r.bedtime),
    r.sleep,
    r.meals.size,
    ...slots.map((s) => (r.meals.has(s.key) ? (r.meals.get(s.key) ?? "✓") : null)),
    r.snacks,
    r.sweets,
    r.activity,
    r.outdoor,
    r.screen,
    ...optional.map((k) =>
      k === "mood" ? (r.mood === null ? null : Math.round(r.mood * 10) / 10) : r[k],
    ),
  ]);
  return { header, rows: body };
}

export interface Averages {
  days: number;
  sleep: number | null;
  bedtime: number | null;
  wake: number | null;
  /** Per slot: on how many logged days it was eaten, and the average amount given. */
  meals: Map<string, { days: number; amount: number | null }>;
  snacksPerWeek: number;
  sweetsPerWeek: number;
  activityPerDay: number;
  outdoorPerDay: number;
  screenPerDay: number;
  restPerDay: number | null;
  mood: number | null;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** The printable summary's numbers, over the days that have something logged. */
export function averages(rows: DayRow[]): Averages {
  const logged = rows.filter((r) => r.logged.size > 0);
  const days = logged.length;
  const meals = new Map<string, { days: number; amount: number | null }>();
  const amounts = new Map<string, number[]>();
  for (const r of logged) {
    for (const [k, a] of r.meals) {
      meals.set(k, { days: (meals.get(k)?.days ?? 0) + 1, amount: null });
      if (a !== null) amounts.set(k, [...(amounts.get(k) ?? []), a]);
    }
  }
  for (const [k, m] of meals) m.amount = mean(amounts.get(k) ?? []);
  const nonNull = (xs: (number | null)[]) => xs.filter((x): x is number => x !== null);
  const perDay = (f: (r: DayRow) => number) =>
    days ? logged.reduce((s, r) => s + f(r), 0) / days : 0;
  const clocks = (xs: number[]) => (xs.length ? clockMean(xs) : null);
  return {
    days,
    sleep: mean(nonNull(logged.map((r) => r.sleep))),
    bedtime: clocks(nonNull(logged.map((r) => r.bedtime))),
    wake: clocks(nonNull(logged.map((r) => r.wake))),
    meals,
    snacksPerWeek: perDay((r) => r.snacks) * 7,
    sweetsPerWeek: perDay((r) => r.sweets) * 7,
    activityPerDay: perDay((r) => r.activity),
    outdoorPerDay: perDay((r) => r.outdoor),
    screenPerDay: perDay((r) => r.screen),
    restPerDay: logged.some((r) => r.logged.has("rest")) ? perDay((r) => r.rest) : null,
    mood: mean(nonNull(logged.map((r) => r.mood))),
  };
}
