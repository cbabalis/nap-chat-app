// Running entries (docs/spec/05): a sleep, a rest, or an activity started with the stopwatch.
import type { Entry } from "./entries.ts";

/** A sleep left open longer than this was forgotten: not running, and wake leaves it alone. */
export const SLEEP_FORGOTTEN_MS = 18 * 3_600_000;
/** The same for a nap or rest. */
export const REST_FORGOTTEN_MS = 6 * 3_600_000;

/** What the server also knows as running: anyone who sees it may stop it. */
export const runsUntilStopped = (e: Pick<Entry, "tracker_key" | "attrs">) =>
  e.tracker_key === "sleep" ||
  e.tracker_key === "rest" ||
  (e.tracker_key === "activity" && e.attrs.timer === true);

export function isRunning(e: Entry, now: number): boolean {
  if (e.deleted_at || e.end_at || !runsUntilStopped(e)) return false;
  const age = now - Date.parse(e.start_at);
  if (e.tracker_key === "sleep") return age < SLEEP_FORGOTTEN_MS;
  if (e.tracker_key === "rest") return age < REST_FORGOTTEN_MS;
  return true;
}

/** What stopping it writes. */
export function stopPatch(e: Entry, now: number) {
  const end = Math.max(now, Date.parse(e.start_at));
  const minutes = Math.min(1440, Math.round((end - Date.parse(e.start_at)) / 60_000));
  return {
    end_at: new Date(end).toISOString(),
    ...(e.tracker_key === "activity" ? { attrs: { duration_min: minutes } } : {}),
  };
}
