import type { Child } from "../../../shared/api.ts";
import { instant, local } from "../../../shared/time.ts";
import { teethWhen, trackerOf } from "../../../shared/trackers.ts";
import { slotTime, type DayContext } from "../../../shared/today.ts";
import type { NewEntry } from "../../sync/entries";
import { inSchool, type TodayTile } from "./tiles";

/** What a tap on this tile would save, right now. */
export function newEntry(
  tile: Pick<TodayTile, "trackerKey" | "slot" | "state">,
  who: { familyId: string; userId: string },
  child: Child,
  day: string,
  ctx: DayContext,
): NewEntry {
  const at = Date.now();
  let start = at;
  let minutes = local(at, ctx.timezone).minutes;
  if (tile.slot) {
    minutes = slotTime(ctx, tile.slot);
    // Logging a meal after it was missed: assume it happened at its usual time.
    if (tile.state === "missed") start = instant(day, minutes, ctx.timezone);
  }
  return {
    family_id: who.familyId,
    child_id: child.id,
    logged_by: who.userId,
    tracker_key: tile.trackerKey,
    slot_key: tile.slot?.key ?? null,
    start_at: new Date(start).toISOString(),
    place: inSchool(child, day, minutes, ctx) ? "school" : "home",
    attrs: {
      ...trackerOf(tile.trackerKey)?.defaults,
      ...(tile.trackerKey === "teeth" ? { when: teethWhen(minutes) } : {}),
    },
  };
}
