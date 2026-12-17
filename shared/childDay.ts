// A child-day runs from one wake to the next, not from midnight (docs/spec/05).
import { addDays, local } from "./time.ts";

const DAY_STARTS = 4 * 60;

/**
 * The date of the child-day that `ms` belongs to. `wakes` are the start times of wake entries.
 * From 04:00 on it is the calendar date, even before a wake that is logged later: a wake tapped
 * late must not push breakfast back to yesterday. Before 04:00 it is still the previous day,
 * unless the child has already woken.
 */
export function childDayOf(ms: number, wakes: number[], timezone: string): string {
  const at = local(ms, timezone);
  if (at.minutes >= DAY_STARTS) return at.date;
  const awake = wakes.some((w) => w <= ms && local(w, timezone).date === at.date);
  return awake ? at.date : addDays(at.date, -1);
}
