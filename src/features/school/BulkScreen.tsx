// Class-wide entry (docs/spec/09): one meal, snack or activity for several children at once. Each
// child gets an ordinary entry, saved on this device first and sent with the others in one batch.
// A child who already has it today is left out unless the teacher ticks them.
import { useState, type FormEvent } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import type { ActivityChoice } from "../../../shared/activities.ts";
import { ownActivities } from "../../../shared/activities.ts";
import { inWindow } from "../../../shared/grant.ts";
import { isScoped } from "../../../shared/policy.ts";
import { hhmm, instant, local, toMinutes } from "../../../shared/time.ts";
import { TRACKERS, trackerOf } from "../../../shared/trackers.ts";
import { Avatar } from "../../components/Avatar";
import { Chips } from "../../components/Chips";
import { ClockPicker } from "../../components/ClockPicker";
import { Loading } from "../../components/Status";
import { useChildren, useFamily, useMe } from "../../lib/queries";
import { useNow } from "../../lib/useNow";
import { localDb } from "../../sync/db";
import { activityEntries, createEntry } from "../../sync/entries";
import { ActivityPicker } from "../activity/ActivityPicker";
import { activityName } from "../activity/names";
import { mealSlots, slotName } from "../today/tiles";
import { bulkTargets, grantView } from "./grantView";
import "./school.css";

const AMOUNTS = ["4", "3", "2", "1", "0"] as const;
type Amount = (typeof AMOUNTS)[number];
/** Another of these this close in time is taken for the same thing. */
const SAME_MS = 30 * 60_000;

export function BulkScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { tracker = "", slot } = useParams();
  const me = useMe().data;
  const familyId = me?.lastFamilyId;
  const family = useFamily(familyId);
  const children = useChildren(familyId);
  const now = useNow();
  const db = me ? localDb(me.user.id) : null;
  const timezone = family.data?.timezone ?? "UTC";
  const [time, setTime] = useState(() => hhmm(local(Date.now(), timezone).minutes));
  const [amount, setAmount] = useState<Amount>("4");
  const [differs, setDiffers] = useState<Record<string, Amount>>({});
  const [activity, setActivity] = useState<ActivityChoice>();
  const [picked, setPicked] = useState<Set<string>>();
  const [busy, setBusy] = useState(false);
  const entries = useLiveQuery(async () => {
    if (!db || !familyId) return undefined;
    const since = new Date(Date.now() - 86_400_000).toISOString();
    return (await db.entries.where("family_id").equals(familyId).toArray()).filter(
      (e) => !e.deleted_at && e.start_at >= since,
    );
  }, [db, familyId]);
  const own = useLiveQuery(
    async () => (db && familyId ? ownActivities(await activityEntries(db, familyId)) : []),
    [db, familyId],
  );

  if (!me || !db || !family.data || !children.data || !entries || !own) return <Loading />;
  const grant = family.data.grant;
  if (!isScoped(family.data) || !grant) return <Navigate to="/" replace />;
  const kids = children.data.map((c) => grantView(c, grant));
  const slots = [...new Map(kids.flatMap(mealSlots).map((s) => [s.key, s] as const)).values()];
  const allowed = bulkTargets(grant, slots).some(
    (x) => x.tracker === tracker && (x.slot ?? null) === (slot ?? null),
  );
  if (!allowed) return <Navigate to="/school" replace />;

  const today = local(now, timezone).date;
  const slotDef = slots.find((s) => s.key === slot);
  const title = (
    slotDef ? slotName(t, slotDef) : t(TRACKERS[tracker as keyof typeof TRACKERS].labelKey)
  ).replaceAll("­", "");
  const at = instant(today, toMinutes(time), timezone);
  // Same rules as the server: inside the grant's hours, and not later than now.
  const timeOk = inWindow(grant, today, toMinutes(time)) && at <= now + 60_000;
  // Who has it already: a parent, or another teacher.
  const already = new Set(
    entries
      .filter(
        (e) =>
          e.tracker_key === tracker &&
          (slot
            ? e.slot_key === slot && local(Date.parse(e.start_at), timezone).date === today
            : Math.abs(Date.parse(e.start_at) - at) < SAME_MS),
      )
      .map((e) => e.child_id),
  );
  const chosen = picked ?? new Set(kids.filter((k) => !already.has(k.id)).map((k) => k.id));
  const meal = tracker === "meal";
  const needsActivity = tracker === "activity" && !activity;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const base = trackerOf(tracker)?.defaults ?? {};
    for (const child of kids.filter((k) => chosen.has(k.id))) {
      await createEntry(db!, {
        family_id: family.data!.id,
        child_id: child.id,
        logged_by: me!.user.id,
        tracker_key: tracker,
        slot_key: slot ?? null,
        start_at: new Date(at).toISOString(),
        place: "school",
        attrs: {
          ...base,
          ...(meal ? { amount: Number(differs[child.id] ?? amount) } : {}),
          ...(activity
            ? { type: activity.type, ...(activity.custom ? { custom: activity.custom } : {}) }
            : {}),
        },
      });
    }
    void navigate("/school", { state: { logged: chosen.size } });
  }

  return (
    <form className="page school" onSubmit={(e) => void submit(e)}>
      <Link className="btn btn--text" to="/school">
        {t("school.title")}
      </Link>
      <h1>{t("school.bulkTitle", { what: title })}</h1>
      <ClockPicker label={t("fields.when")} value={time} onChange={setTime} />
      {!timeOk && (
        <p className="error" role="alert">
          {t("school.outsideHoursAt", { from: grant.start, to: grant.end })}
        </p>
      )}
      {tracker === "activity" &&
        (activity ? (
          <p>
            <strong>{activityName(t, { ...activity })}</strong>{" "}
            <button type="button" className="btn btn--text" onClick={() => setActivity(undefined)}>
              {t("school.change")}
            </button>
          </p>
        ) : (
          <ActivityPicker own={own} onPick={setActivity} />
        ))}
      {meal && (
        <Chips<Amount>
          legend={t("school.forEveryone")}
          value={amount}
          onChange={setAmount}
          options={AMOUNTS.map((v) => ({ value: v, label: t(`fields.amount.${v}`) }))}
        />
      )}
      <fieldset className="stack school__who">
        <legend>{t("school.who")}</legend>
        {meal && <p className="meta">{t("school.onlyExceptions")}</p>}
        <ul className="list">
          {kids.map((child) => (
            <li key={child.id} className="card school__row">
              <label className="check">
                <input
                  type="checkbox"
                  checked={chosen.has(child.id)}
                  onChange={() => {
                    const next = new Set(chosen);
                    if (next.has(child.id)) next.delete(child.id);
                    else next.add(child.id);
                    setPicked(next);
                  }}
                />
                <Avatar child={child} familyId={family.data!.id} />
                <span>
                  {child.name}
                  {already.has(child.id) && (
                    <span className="meta"> · {t("school.alreadyLogged")}</span>
                  )}
                </span>
              </label>
              {meal && chosen.has(child.id) && (
                <label className="field school__amount">
                  <span className="visually-hidden">
                    {t("school.amountFor", { name: child.name })}
                  </span>
                  <select
                    value={differs[child.id] ?? amount}
                    onChange={(e) =>
                      setDiffers({ ...differs, [child.id]: e.target.value as Amount })
                    }
                  >
                    {AMOUNTS.map((v) => (
                      <option key={v} value={v}>
                        {t(`fields.amount.${v}`)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </li>
          ))}
        </ul>
      </fieldset>
      <p className="meta">{t("school.parentsSeeIt")}</p>
      <button className="btn" disabled={busy || chosen.size === 0 || !timeOk || needsActivity}>
        {t("school.submitBulk", { count: chosen.size })}
      </button>
    </form>
  );
}
