// The week at a glance (docs/spec/07, Εβδομάδα): ISO weeks, Monday first, and what each cell of
// the grid shows. Pure functions.
import { childDayOf } from "./childDay.ts";
import { sleepMinutes } from "./day.ts";
import type { Entry } from "./entries.ts";
import { addDays, weekday } from "./time.ts";
import { slotState, slotTime, slotsFor } from "./today.ts";
import type { MealSlot } from "./trackers.ts";

const WEEK = /^(\d{4})-W(\d{2})$/;

/** "2026-W51" for the ISO week holding `date` ("YYYY-MM-DD"). */
export function isoWeekOf(date: string): string {
  // The week belongs to the year of its Thursday.
  const thursday = addDays(date, 4 - weekday(date));
  const year = Number(thursday.slice(0, 4));
  const first = Date.UTC(year, 0, 1);
  const n = Math.floor((Date.parse(`${thursday}T00:00:00Z`) - first) / 86_400_000 / 7) + 1;
  return `${year}-W${String(n).padStart(2, "0")}`;
}

/** The Monday of an ISO week, or null if `week` is not one. */
export function mondayOf(week: string): string | null {
  const m = WEEK.exec(week);
  if (!m) return null;
  const year = Number(m[1]);
  const n = Number(m[2]);
  // 4 January is always in week 1.
  const jan4 = `${year}-01-04`;
  const monday = addDays(jan4, 1 - weekday(jan4) + (n - 1) * 7);
  return n >= 1 && isoWeekOf(monday) === week ? monday : null;
}

export const daysOfWeek = (monday: string) => [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i));

export const shiftWeek = (week: string, by: number) => isoWeekOf(addDays(mondayOf(week)!, by * 7));

/**
 * One cell. `level` 0–4 is how much (deeper colour = more). `na`: does not apply that day (a slot
 * not on that weekday); `future`: not yet; `missed`: a meal that was due and is not logged;
 * `open`: today, not logged yet.
 */
export type Cell =
  | { kind: "level"; level: number; value: number }
  | { kind: "na" | "future" | "missed" | "open" | "none" };

export interface WeekRow {
  /** "wake", "meal:<slot>", "snack", "screen". */
  id: string;
  trackerKey: string;
  slot?: MealSlot;
  cells: Cell[];
}

export interface WeekInput {
  /** One child's live entries: at least the week and the day before it. */
  entries: Entry[];
  timezone: string;
  /** Today's child-day. */
  today: string;
  now: number;
  enabled: ReadonlySet<string>;
  slots: MealSlot[];
}

/** Snacks: 0, 1, 2, 3, 4 or more. */
const snackLevel = (n: number) => Math.min(4, n);
/** Screen: none, up to 30′, up to 1h, up to 1h 30′, more. */
const screenLevel = (min: number) =>
  min === 0 ? 0 : min <= 30 ? 1 : min <= 60 ? 2 : min <= 90 ? 3 : 4;
const minutesOf = (e: Entry) =>
  e.end_at
    ? Math.max(0, Math.round((Date.parse(e.end_at) - Date.parse(e.start_at)) / 60_000))
    : typeof e.attrs.duration_min === "number"
      ? e.attrs.duration_min
      : 0;

/** Each child-day of the week with its entries. */
export function byDay(input: WeekInput, days: string[]): Map<string, Entry[]> {
  const wakes = input.entries
    .filter((e) => e.tracker_key === "wake")
    .map((e) => Date.parse(e.start_at));
  const out = new Map(days.map((d) => [d, [] as Entry[]]));
  for (const e of input.entries) {
    out.get(childDayOf(Date.parse(e.start_at), wakes, input.timezone))?.push(e);
  }
  return out;
}

/** The first child-day anything was logged for this child; nothing counts as missed before it. */
function firstDay(input: WeekInput): string | null {
  const first = input.entries.reduce<Entry | null>(
    (a, e) => (!a || e.start_at < a.start_at ? e : a),
    null,
  );
  const wakes = input.entries
    .filter((e) => e.tracker_key === "wake")
    .map((e) => Date.parse(e.start_at));
  return first && childDayOf(Date.parse(first.start_at), wakes, input.timezone);
}

export function weekGrid(input: WeekInput, days: string[]): WeekRow[] {
  const { today, enabled } = input;
  const grouped = byDay(input, days);
  const since = firstDay(input) ?? today;
  const rows: WeekRow[] = [];
  const cells = (cell: (day: string, list: Entry[]) => Cell) =>
    days.map((d) =>
      d > today
        ? ({ kind: "future" } as const)
        : d < since
          ? ({ kind: "none" } as const)
          : cell(d, grouped.get(d)!),
    );

  if (enabled.has("wake")) {
    rows.push({
      id: "wake",
      trackerKey: "wake",
      cells: cells((_, list) => {
        const wake = list.find((e) => e.tracker_key === "wake");
        return wake
          ? { kind: "level", level: 4, value: Date.parse(wake.start_at) }
          : { kind: "none" };
      }),
    });
  }
  if (enabled.has("meal")) {
    const shown = input.slots.filter((s) => !s.hidden);
    for (const slot of shown) {
      rows.push({
        id: `meal:${slot.key}`,
        trackerKey: "meal",
        slot,
        cells: cells((day, list) => {
          if (!slotsFor(day, shown).includes(slot)) return { kind: "na" };
          const meal = list.find((e) => e.tracker_key === "meal" && e.slot_key === slot.key);
          if (!meal) {
            if (day !== today) return { kind: "missed" };
            // today, only once it is overdue, as on Today
            const ctx = { entries: input.entries, now: input.now, timezone: input.timezone };
            const late = slotState(ctx, day, slotTime(ctx, slot), undefined) === "missed";
            return { kind: late ? "missed" : "open" };
          }
          const amount = typeof meal.attrs.amount === "number" ? meal.attrs.amount : 3;
          return { kind: "level", level: amount, value: amount };
        }),
      });
    }
  }
  if (enabled.has("snack")) {
    rows.push({
      id: "snack",
      trackerKey: "snack",
      cells: cells((_, list) => {
        const n = list.filter((e) => e.tracker_key === "snack").length;
        return { kind: "level", level: snackLevel(n), value: n };
      }),
    });
  }
  if (enabled.has("activity")) {
    rows.push({
      id: "screen",
      trackerKey: "activity",
      cells: cells((_, list) => {
        const min = list
          .filter((e) => e.tracker_key === "activity" && e.attrs.type === "screen")
          .reduce((n, e) => n + minutesOf(e), 0);
        return { kind: "level", level: screenLevel(min), value: min };
      }),
    });
  }
  return rows;
}

/** Each day's night sleep in minutes (the sleep that started that child-day), null if none. */
export function nightSleep(input: WeekInput, days: string[]): (number | null)[] {
  const grouped = byDay(input, days);
  return days.map((d) => {
    const sleeps = grouped
      .get(d)!
      .filter((e) => e.tracker_key === "sleep")
      .map((e) => sleepMinutes(e, input.timezone))
      .filter((m): m is number => m !== null);
    return sleeps.length ? sleeps.reduce((a, b) => Math.max(a, b), 0) : null;
  });
}
