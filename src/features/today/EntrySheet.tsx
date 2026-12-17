// The details sheet of one entry, with what this person may do to it.
import { useTranslation } from "react-i18next";
import { customOf, renamePlan, type CustomActivity } from "../../../shared/activities.ts";
import type { Entry } from "../../../shared/entries.ts";
import { isRunning, stopPatch } from "../../../shared/timers.ts";
import { childDayOf } from "../../../shared/childDay.ts";
import { SICK_KINDS } from "../../../shared/trackers.ts";
import { wakesOf, type DayContext } from "../../../shared/today.ts";
import type { LocalDb } from "../../sync/db";
import { queueRename } from "../../sync/engine";
import { activityEntries, rewriteActivity, updateEntry, type NewEntry } from "../../sync/entries";
import { activityName, builtInNames } from "../activity/names";
import type { Renaming } from "../details/DetailsHeader";
import { DayTagChips } from "../details/DayTagChips";
import { DetailsSheet } from "../details/DetailsSheet";
import { EntryPhoto } from "../details/EntryPhoto";
import { NewFoodOffer } from "../details/NewFoodOffer";
import { useFamily } from "../../lib/queries";
import { TimerControl } from "../timers/TimerControl";

/** A stopwatch is for something going on now, not for yesterday's entry. */
const STOPWATCH_WITHIN_MS = 3_600_000;

export function EntrySheet(props: {
  db: LocalDb;
  entry?: Entry;
  draft?: NewEntry;
  title: string;
  ctx: DayContext;
  people: { value: string; label: string }[];
  own: CustomActivity[];
  editable: boolean;
  mayRename: boolean;
  /** Who logged it, shown when it cannot be changed. */
  loggedBy: string;
  /** An entry added to a past day: the time is asked first. */
  pickTime?: boolean;
  onCreate: (input: NewEntry) => void;
  onDelete: () => void;
  onUndo?: () => void;
  onClose: () => void;
}) {
  const { db, entry, ctx, editable, mayRename, loggedBy, ...rest } = props;
  const { t } = useTranslation();
  const family = useFamily(entry?.family_id ?? props.draft?.family_id);

  const activity = entry?.tracker_key === "activity" ? customOf(entry.attrs) : null;
  const renaming: Renaming | undefined =
    activity && mayRename
      ? {
          name: activity.label,
          plan: async (next) =>
            renamePlan(
              await activityEntries(db, entry!.family_id),
              activity.key,
              next,
              builtInNames(),
            ),
          apply: async (plan) => {
            if (!("ids" in plan)) return;
            // The server renames what this device no longer holds.
            await queueRename(db, {
              familyId: entry!.family_id,
              from: activity.key,
              to: plan.custom.label,
            });
            await rewriteActivity(db, plan.ids, plan.custom);
          },
        }
      : undefined;

  const now = ctx.now;
  const timed = entry?.tracker_key === "activity" || entry?.tracker_key === "rest";
  const running = !!entry && timed && isRunning(entry, now);
  const startable =
    !!entry &&
    editable &&
    entry.tracker_key === "activity" &&
    !entry.end_at &&
    Math.abs(now - Date.parse(entry.start_at)) < STOPWATCH_WITHIN_MS;
  const value = entry ?? props.draft!;
  const day = childDayOf(
    Date.parse(value.start_at ?? new Date(now).toISOString()),
    wakesOf(ctx.entries),
    ctx.timezone,
  );
  const other = ctx.entries.find(
    (e) => e.tracker_key === "activity" && e.id !== entry?.id && isRunning(e, now),
  );

  return (
    <DetailsSheet
      {...rest}
      entry={entry}
      ctx={ctx}
      places={family.data?.places}
      photo={entry && <EntryPhoto db={db} entry={entry} editable={editable} />}
      dayTags={
        <DayTagChips
          db={db}
          familyId={value.family_id}
          childId={value.child_id}
          day={day}
          offerSick={
            !!entry &&
            editable &&
            entry.tracker_key === "health" &&
            SICK_KINDS.includes(String(entry.attrs.kind))
          }
        />
      }
      offers={
        entry?.tracker_key === "meal" && editable ? <NewFoodOffer db={db} meal={entry} /> : null
      }
      renaming={renaming}
      readOnlyNote={editable ? undefined : t("sync.readOnly", { name: loggedBy })}
      stopwatch={
        (running || startable) && (
          <TimerControl
            running={running}
            other={other && activityName(t, other.attrs)}
            onStart={() => {
              if (other) void updateEntry(db, other.id, stopPatch(other, Date.now()));
              void updateEntry(db, entry!.id, { attrs: { timer: true } });
            }}
            onStop={() => void updateEntry(db, entry!.id, stopPatch(entry!, Date.now()))}
          />
        )
      }
      onSave={(patch) => void updateEntry(db, entry!.id, patch)}
    />
  );
}
