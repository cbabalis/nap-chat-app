import type { TFunction } from "i18next";
import { exerciseTitle } from "../../../shared/care.ts";
import { trackerName, trackerOf, type MealSlot } from "../../../shared/trackers.ts";
import { activityName } from "../activity/names";
import { slotName } from "./tiles";

/** What an entry is called: the activity, the meal, or the tracker. */
export function entryTitle(
  t: TFunction,
  e: { tracker_key: string; slot_key?: string | null; attrs?: Record<string, unknown> },
  slots: MealSlot[],
): string {
  if (e.tracker_key === "activity" && e.attrs?.type) return activityName(t, e.attrs);
  // a home exercise is named after the exercise, when this device knows it
  if (e.tracker_key === "practice") {
    return exerciseTitle(e.attrs?.exercise_id) ?? t("care.practice");
  }
  const slot = slots.find((x) => x.key === e.slot_key);
  const name = slot
    ? slotName(t, slot)
    : e.slot_key
      ? t(`trackers.slots.${e.slot_key}`)
      : trackerName(t, trackerOf(e.tracker_key));
  // soft hyphens are only for the narrow tiles
  return name.replaceAll("­", "");
}
