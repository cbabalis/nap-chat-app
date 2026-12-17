// "Πρόσθεσε καταγραφή": something that was not logged at the time, put on the day being looked at.
// It picks what it was; the details sheet then opens on a new entry for that day, with the time
// ready to set. Nothing is saved until "Έτοιμο".
import { useTranslation } from "react-i18next";
import type { Child } from "../../../shared/api.ts";
import { customDef } from "../../../shared/custom.ts";
import { instant, local } from "../../../shared/time.ts";
import { slotTime, slotsFor, type DayContext } from "../../../shared/today.ts";
import { TRACKERS, trackerOf } from "../../../shared/trackers.ts";
import { Sheet } from "../../components/Sheet";
import type { NewEntry } from "../../sync/entries";
import { inSchool, mealSlots, slotName } from "../today/tiles";

/** What it can be: the child's switched-on trackers, meals by their slot. */
export function AddEntrySheet({
  child,
  day,
  ctx,
  who,
  onPick,
  onClose,
}: {
  child: Child;
  day: string;
  ctx: DayContext;
  who: { familyId: string; userId: string };
  onPick: (draft: NewEntry) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const enabled = child.trackers.filter((x) => x.enabled).map((x) => x.key);

  function draft(trackerKey: string, minutes: number, slotKey: string | null): NewEntry {
    // never later than now: a day that is not over yet has no entries from the future
    const at = Math.min(instant(day, minutes, ctx.timezone), ctx.now);
    return {
      family_id: who.familyId,
      child_id: child.id,
      logged_by: who.userId,
      tracker_key: trackerKey,
      slot_key: slotKey,
      start_at: new Date(at).toISOString(),
      place: inSchool(child, day, local(at, ctx.timezone).minutes, ctx) ? "school" : "home",
      attrs: { ...trackerOf(trackerKey)?.defaults },
    };
  }

  const choices: { id: string; label: string; make: () => NewEntry }[] = [];
  for (const key of enabled) {
    if (key === "meal") {
      for (const slot of slotsFor(day, mealSlots(child))) {
        choices.push({
          id: `meal:${slot.key}`,
          label: slotName(t, slot),
          make: () => draft("meal", slotTime(ctx, slot), slot.key),
        });
      }
      continue;
    }
    const label =
      key in TRACKERS ? t(TRACKERS[key as keyof typeof TRACKERS].labelKey) : customDef(key)?.label;
    if (label) choices.push({ id: key, label, make: () => draft(key, 12 * 60, null) });
  }

  return (
    <Sheet title={t("day.addTitle")} onClose={onClose}>
      <p className="muted">{t("day.addHint")}</p>
      <ul className="list">
        {choices.map((c) => (
          <li key={c.id}>
            <button type="button" className="card card--link" onClick={() => onPick(c.make())}>
              {c.label}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
