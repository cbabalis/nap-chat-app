// What Today shows: slot states, usual times and suggestions (docs/spec/05). Pure functions.
import { childDayOf } from "./childDay.ts";
import type { Entry } from "./entries.ts";
import { addDays, instant, local, toMinutes, weekday } from "./time.ts";
import { teethWhen, type MealSlot } from "./trackers.ts";

const MINUTE = 60_000;
const LEARNING_DAYS = 14;

export interface DayContext {
  /** Entries of one child, not deleted: at least the last 14 days. */
  entries: Entry[];
  now: number;
  timezone: string;
}

export const wakesOf = (entries: Entry[]) =>
  entries.filter((e) => e.tracker_key === "wake").map((e) => Date.parse(e.start_at));

export function currentDay({ entries, now, timezone }: DayContext): string {
  return childDayOf(now, wakesOf(entries), timezone);
}

export function entriesOfDay(ctx: DayContext, day: string): Entry[] {
  const wakes = wakesOf(ctx.entries);
  return ctx.entries.filter((e) => childDayOf(Date.parse(e.start_at), wakes, ctx.timezone) === day);
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2);
}

/** Minutes after midnight of matching entries on the 14 days before today. */
function recentTimes(ctx: DayContext, match: (e: Entry) => boolean): number[] {
  const today = currentDay(ctx);
  const from = addDays(today, -LEARNING_DAYS);
  const wakes = wakesOf(ctx.entries);
  return ctx.entries.filter(match).flatMap((e) => {
    const ms = Date.parse(e.start_at);
    const day = childDayOf(ms, wakes, ctx.timezone);
    return day >= from && day < today ? [local(ms, ctx.timezone).minutes] : [];
  });
}

/** True once the child has been logged for two weeks: from then on, habits beat settings. */
function hasTwoWeeks(ctx: DayContext): boolean {
  const limit = ctx.now - LEARNING_DAYS * 86_400_000;
  return ctx.entries.some((e) => Date.parse(e.start_at) <= limit);
}

/** The slot's usual time: the median of what was logged, else the configured one. */
export function slotTime(ctx: DayContext, slot: MealSlot): number {
  if (hasTwoWeeks(ctx)) {
    const times = recentTimes(ctx, (e) => e.tracker_key === "meal" && e.slot_key === slot.key);
    if (times.length) return median(times);
  }
  return toMinutes(slot.time);
}

export const slotsFor = (day: string, slots: MealSlot[]) =>
  slots.filter((s) => !s.hidden && s.days.includes(weekday(day)));

export type SlotState = "waiting" | "suggested" | "done" | "missed";

/** `minutes` is the time the slot is due: the configured one, or the usual one once learned. */
export function slotState(
  ctx: DayContext,
  day: string,
  minutes: number,
  entry: Entry | undefined,
): SlotState {
  if (entry) return "done";
  const due = instant(day, minutes, ctx.timezone);
  if (ctx.now > due + 60 * MINUTE) return "missed";
  return ctx.now >= due - 30 * MINUTE ? "suggested" : "waiting";
}

/** The usual wake-up of the last two weeks, from at least three mornings; else null. */
export function usualWake(ctx: DayContext): number | null {
  const times = recentTimes(ctx, (e) => e.tracker_key === "wake");
  return times.length >= 3 ? median(times) : null;
}

/** Past midnight counts as late in the same evening, not as early morning. */
const evening = (minutes: number) => (minutes < 12 * 60 ? minutes + 24 * 60 : minutes);

/** The usual bedtime of the last two weeks, in minutes of the evening; null if never logged. */
export function usualBedtime(ctx: DayContext): number | null {
  const bedtimes = recentTimes(ctx, (e) => e.tracker_key === "sleep");
  return bedtimes.length ? median(bedtimes.map(evening)) : null;
}

/** How many minutes later (negative: earlier) than usual `ms` is as a bedtime. */
export function bedtimeDelta(ctx: DayContext, ms: number): number | null {
  const usual = usualBedtime(ctx);
  return usual === null ? null : evening(local(ms, ctx.timezone).minutes) - usual;
}

export type Suggestion = "wake" | "sleep" | "teeth" | `meal:${string}`;

/** A habit counts as one once it was logged on this many of the last 14 days. */
const HABIT_DAYS = 3;
const HABIT_WINDOW = 45;

/**
 * Teeth (docs/spec/05): suggested within 45 minutes of the time they are usually brushed, morning
 * or evening, when that one is not logged yet today.
 */
function teethDue(ctx: DayContext, today: Entry[], minutes: number): boolean {
  const when = teethWhen(minutes);
  if (today.some((e) => e.tracker_key === "teeth" && e.attrs.when === when)) return false;
  const times = recentTimes(ctx, (e) => e.tracker_key === "teeth" && e.attrs.when === when);
  if (times.length < HABIT_DAYS) return false;
  return Math.abs(minutes - median(times)) <= HABIT_WINDOW;
}

/** Up to three things worth a tap right now. */
export function suggest(
  ctx: DayContext,
  enabled: ReadonlySet<string>,
  slots: MealSlot[],
): Suggestion[] {
  const day = currentDay(ctx);
  const today = entriesOfDay(ctx, day);
  const minutes = local(ctx.now, ctx.timezone).minutes;
  const logged = (key: string) => today.some((e) => e.tracker_key === key);
  const out: Suggestion[] = [];

  if (enabled.has("wake") && !logged("wake") && minutes >= 5 * 60 && minutes < 11 * 60) {
    out.push("wake");
  }
  if (enabled.has("meal")) {
    for (const slot of slotsFor(day, slots)) {
      const entry = today.find((e) => e.tracker_key === "meal" && e.slot_key === slot.key);
      if (slotState(ctx, day, slotTime(ctx, slot), entry) === "suggested") {
        out.push(`meal:${slot.key}`);
      }
    }
  }
  if (enabled.has("teeth") && teethDue(ctx, today, minutes)) out.push("teeth");
  if (enabled.has("sleep") && !logged("sleep")) {
    const usual = usualBedtime(ctx);
    if (usual !== null && evening(minutes) >= usual - 30) out.push("sleep");
  }
  return out.slice(0, 3);
}

/** The most frequent foods for this slot (or tracker) over the last 60 days. */
export function frequentFoods(
  ctx: DayContext,
  trackerKey: string,
  slotKey: string | null,
  limit = 8,
): { key: string; label: string }[] {
  const since = ctx.now - 60 * 86_400_000;
  const counts = new Map<string, { label: string; n: number }>();
  for (const e of ctx.entries) {
    if (e.tracker_key !== trackerKey || e.slot_key !== slotKey) continue;
    if (Date.parse(e.start_at) < since) continue;
    for (const food of (e.attrs.foods ?? []) as { key: string; label: string }[]) {
      counts.set(food.key, { label: food.label, n: (counts.get(food.key)?.n ?? 0) + 1 });
    }
  }
  return [...counts]
    .sort((a, b) => b[1].n - a[1].n)
    .slice(0, limit)
    .map(([key, v]) => ({ key, label: v.label }));
}
