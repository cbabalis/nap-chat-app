// What the logging screens need from the server (cached for offline) and from the device, and
// what this person may change. The server holds the same rules.
import { useLiveQuery } from "dexie-react-hooks";
import { ownActivities } from "../../../shared/activities.ts";
import type { Entry } from "../../../shared/entries.ts";
import {
  can,
  canCreateEntry,
  canEditEntry,
  isScoped,
  type Member,
} from "../../../shared/policy.ts";
import { local } from "../../../shared/time.ts";
import { pickChild, usePickedChild } from "../../lib/pickedChild";
import {
  useCarePlan,
  useChildren,
  useCustomTrackers,
  useFamily,
  useMe,
  useMembers,
} from "../../lib/queries";
import { useNow } from "../../lib/useNow";
import { localDb } from "../../sync/db";
import { activityEntries, recentEntries } from "../../sync/entries";
import { grantView } from "../school/grantView";

export function useToday() {
  const me = useMe().data;
  const familyId = me?.lastFamilyId;
  const family = useFamily(familyId);
  const children = useChildren(familyId);
  const members = useMembers(familyId);
  // Also teaches this device the family's own trackers, so their entries are named (M14).
  useCustomTrackers(familyId);
  // Home exercises (docs/spec/16): what is shown on Today, and which practice a grandparent may
  // edit. A teacher's screens have none yet.
  const teacher = family.data?.role === "teacher";
  const plan = useCarePlan(familyId, !teacher);
  const picked = usePickedChild();
  const shown = children.data?.find((c) => c.id === picked) ?? children.data?.[0];
  // A teacher's screens show only what the grant allows (docs/spec/09).
  const grant = family.data?.grant ?? null;
  const scoped = !!family.data && isScoped(family.data);
  const child = shown && scoped && grant ? grantView(shown, grant) : shown;
  const db = me ? localDb(me.user.id) : null;
  const entries = useLiveQuery(
    () => (db && child ? recentEntries(db, child.id) : undefined),
    [db, child?.id],
  );
  // The whole family's, any child, for the last 120 days (docs/spec/05).
  const own = useLiveQuery(async () => {
    if (!db || !familyId) return [];
    const since = new Date(Date.now() - 120 * 86_400_000).toISOString();
    const all = await activityEntries(db, familyId);
    return ownActivities(all.filter((e) => e.start_at >= since));
  }, [db, familyId]);
  const now = useNow();

  const member: Member | undefined = family.data && {
    role: family.data.role,
    childIds: family.data.childIds,
    grant,
    exercises: new Set((plan.data?.exercises ?? []).map((x) => x.id)),
  };
  const at = (ms: number) => local(ms, family.data!.timezone);
  const mayEdit = (e: Entry) => {
    if (!member) return false;
    const start = at(Date.parse(e.start_at));
    const current = at(now);
    return canEditEntry(
      member,
      me!.user.id,
      {
        childId: e.child_id,
        date: start.date,
        minutes: start.minutes,
        trackerKey: e.tracker_key,
        slotKey: e.slot_key,
        loggedBy: e.logged_by,
        ...(typeof e.attrs.exercise_id === "string" ? { exerciseId: e.attrs.exercise_id } : {}),
      },
      current.date,
      current.minutes,
    );
  };
  /** May this person add an entry to that day? Not a teacher, who logs only within the grant's hours. */
  const mayAdd = (date: string) => {
    if (!member || !child || scoped || member.role === "specialist") return false;
    const current = at(now);
    return canCreateEntry(member, { childId: child.id, date }, current.date, current.minutes);
  };
  const nameOf = (id: string) => {
    const m = members.data?.find((x) => x.userId === id);
    return m?.label ?? m?.displayName ?? (id === me?.user.id ? me.user.displayName : "");
  };

  return {
    me,
    db,
    family,
    children,
    child,
    pickChild,
    people: (members.data ?? []).map((m) => ({ value: m.userId, label: m.label ?? m.displayName })),
    entries,
    plan: plan.data,
    own: own ?? [],
    now,
    mayEdit,
    mayAdd,
    mayRename: !!member && can(member, "renameActivity"),
    /** Set for a teacher: the grant this screen is limited to. */
    grant: scoped ? grant : null,
    nameOf,
  };
}
