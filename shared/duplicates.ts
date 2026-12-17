// Two people logging the same thing (docs/spec/05, "Duplicate guard").
import type { Entry } from "./entries.ts";

const RECENT_MS = 20 * 60_000;

/**
 * Somebody else's entry that a new one would probably repeat. `today` holds one child's live
 * entries of the current child-day. A meal slot counts all day; other trackers for 20 minutes;
 * snacks and water are meant to repeat.
 */
export function duplicateOf(
  today: Entry[],
  userId: string,
  next: { trackerKey: string; slotKey?: string | null },
  now: number,
): Entry | undefined {
  if (next.trackerKey === "snack" || next.trackerKey === "water") return undefined;
  return today.find((e) => {
    if (e.tracker_key !== next.trackerKey || e.logged_by === userId) return false;
    if (next.trackerKey === "meal") return e.slot_key === next.slotKey;
    return Math.abs(now - Date.parse(e.start_at)) <= RECENT_MS;
  });
}
