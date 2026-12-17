// What one child-day adds up to (docs/spec/07, Ημέρα). Pure functions.
import type { Entry } from "./entries.ts";
import { duplicateOf } from "./duplicates.ts";
import { instant, local, toMinutes } from "./time.ts";

const MINUTE = 60_000;
const WAKE_ONCE_MS = 60 * MINUTE;

/** Minutes from bed (or from falling asleep, when noted) to waking; null while still asleep. */
export function sleepMinutes(e: Entry, timezone: string): number | null {
  if (!e.end_at) return null;
  let from = Date.parse(e.start_at);
  const asleep = e.attrs.fell_asleep_at;
  if (typeof asleep === "string" && asleep) {
    let at = instant(local(from, timezone).date, toMinutes(asleep), timezone);
    if (at < from)
      at = instant(local(from + 86_400_000, timezone).date, toMinutes(asleep), timezone);
    if (at < Date.parse(e.end_at)) from = at;
  }
  return Math.max(0, Math.round((Date.parse(e.end_at) - from) / MINUTE));
}

/** How long an entry took: its range, else the chosen duration. */
export function durationMinutes(e: Entry): number | null {
  if (e.end_at) {
    return Math.max(0, Math.round((Date.parse(e.end_at) - Date.parse(e.start_at)) / MINUTE));
  }
  return typeof e.attrs.duration_min === "number" ? e.attrs.duration_min : null;
}

/** `entries`: one child's, one child-day, not deleted. `slotKeys`: the meals due that day. */
export function daySummary(entries: Entry[], slotKeys: string[], timezone: string) {
  const of = (key: string) => entries.filter((e) => e.tracker_key === key);
  const total = (list: Entry[]) => list.reduce((n, e) => n + (durationMinutes(e) ?? 0), 0);
  const eaten = new Set(of("meal").map((e) => e.slot_key));
  const slept = of("sleep")
    .map((e) => sleepMinutes(e, timezone))
    .filter((m) => m !== null);
  return {
    sleep: slept.length ? slept.reduce((a, b) => a + b, 0) : null,
    meals: slotKeys.filter((k) => eaten.has(k)).length,
    mealsDue: slotKeys.length,
    snacks: of("snack").length,
    activity: total(of("activity").filter((e) => e.attrs.type !== "screen")),
    screen: total(of("activity").filter((e) => e.attrs.type === "screen")),
  };
}

/**
 * Entries that look like two people logging one thing, as made on two phones offline: the later
 * one of each pair.
 */
export function possibleDuplicates(entries: Entry[]): Set<string> {
  const sorted = [...entries].sort((a, b) => a.start_at.localeCompare(b.start_at));
  const found = new Set<string>();
  for (const [i, e] of sorted.entries()) {
    // A child wakes once: a second wake-up within the hour is the same one, whoever logged it
    // (two devices of one person included).
    if (
      e.tracker_key === "wake" &&
      sorted
        .slice(0, i)
        .some(
          (o) =>
            o.tracker_key === "wake" &&
            Date.parse(e.start_at) - Date.parse(o.start_at) <= WAKE_ONCE_MS,
        )
    ) {
      found.add(e.id);
      continue;
    }
    const match = duplicateOf(
      sorted.slice(0, i),
      e.logged_by,
      { trackerKey: e.tracker_key, slotKey: e.slot_key },
      Date.parse(e.start_at),
    );
    if (match) found.add(e.id);
  }
  return found;
}
