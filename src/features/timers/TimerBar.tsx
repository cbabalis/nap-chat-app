// What is running right now, on every screen, for everyone (docs/spec/05).
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import type { Entry } from "../../../shared/entries.ts";
import { isRunning, stopPatch } from "../../../shared/timers.ts";
import { TIMED } from "../../../shared/trackers.ts";
import { useChildren, useMe, useMembers } from "../../lib/queries";
import { useNow } from "../../lib/useNow";
import { localDb } from "../../sync/db";
import { updateEntry } from "../../sync/entries";
import { activityName } from "../activity/names";

export function TimerBar() {
  const { t } = useTranslation();
  const me = useMe().data;
  const familyId = me?.lastFamilyId;
  const children = useChildren(familyId).data ?? [];
  const members = useMembers(familyId).data ?? [];
  const now = useNow();
  const db = me ? localDb(me.user.id) : null;
  const timed = useLiveQuery(
    () =>
      db && familyId
        ? db.entries
            .where("family_id")
            .equals(familyId)
            .filter((e) => (TIMED as readonly string[]).includes(e.tracker_key))
            .toArray()
        : [],
    [db, familyId],
  );
  const running = (timed ?? []).filter((e) => isRunning(e, now));
  if (!db || running.length === 0) return null;

  const elapsed = (e: Entry) => {
    const minutes = Math.max(0, Math.floor((now - Date.parse(e.start_at)) / 60_000));
    const h = Math.floor(minutes / 60);
    return t(h ? "timer.hours" : "timer.minutes", { h, m: minutes % 60 });
  };
  const nameOf = (e: Entry) =>
    e.tracker_key === "activity"
      ? activityName(t, e.attrs)
      : t(`trackers.${e.tracker_key}`).replaceAll("­", "");
  const who = (id: string) => {
    const m = members.find((x) => x.userId === id);
    return m?.label ?? m?.displayName ?? "";
  };

  return (
    <ul className="timers" aria-label={t("timer.label")}>
      {running.map((e) => (
        <li key={e.id}>
          <span>
            <strong>{nameOf(e)}</strong> · {elapsed(e)}
            <span className="timers__meta">
              {[
                children.length > 1 && children.find((c) => c.id === e.child_id)?.name,
                who(e.logged_by),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => void updateEntry(db, e.id, stopPatch(e, Date.now()))}
          >
            {t("timer.stop")}
          </button>
        </li>
      ))}
    </ul>
  );
}
