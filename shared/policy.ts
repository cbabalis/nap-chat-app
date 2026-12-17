// The permission table of docs/spec/04, as plain functions. The server uses them to decide; the UI
// uses them only to hide what the server would refuse anyway.
//
// Scoped roles (teacher, specialist) are handled generically as "member with a grant": no grant,
// or an expired or paused one, means no access (docs/spec/09, 16).

import { coversTracker, inWindow, parseGrant } from "./grant.ts";
import { parseSpecialistGrant, specialistSees, specialistStart } from "./specialist.ts";
import { PRACTICE_KEY } from "./care.ts";
import { addDays } from "./time.ts";

export type Role = "owner" | "parent" | "grandparent" | "teacher" | "specialist";

/** The part of a grant every scoped role shares. Role-specific fields ride along untouched. */
export interface Grant {
  /** Last day the grant is valid, "YYYY-MM-DD" in the family's time zone. */
  valid_until?: string;
  [key: string]: unknown;
}

export interface Member {
  role: Role;
  /** null = all children of the family. */
  childIds: string[] | null;
  grant: Grant | null;
  /** How many days back a grandparent sees, today included. null or absent = all. */
  historyDays?: number | null;
  /**
   * The home exercises this member may see and, for a grandparent, log (M16): the server loads
   * them with the membership. Practice entries of any other exercise are not theirs to read.
   */
  exercises?: ReadonlySet<string>;
  /**
   * The family's observation-pack trackers, by key, naming their pack (M17). Loaded for everyone
   * but owners and parents. An entry of one is clinical: only parents and a specialist given that
   * pack read it, never a grandparent or a teacher.
   */
  packs?: ReadonlyMap<string, string>;
}

export type Action =
  | "viewMembers"
  | "viewCare"
  | "invite"
  | "manageChildren"
  | "renameActivity"
  | "manageTrackers"
  | "export"
  | "viewInsights"
  | "editFamily"
  | "viewHistory"
  | "deleteChild"
  | "deleteFamily";
export type InvitableRole = "parent" | "grandparent" | "teacher" | "specialist";

const MANAGERS: ReadonlySet<Role> = new Set(["owner", "parent"]);
/** A teacher: logs the school day's things inside the grant's hours (docs/spec/09). */
const SCOPED: ReadonlySet<Role> = new Set(["teacher"]);
/** Everyone whose access is a grant: they need one, and it ends. */
const GRANTED: ReadonlySet<Role> = new Set(["teacher", "specialist"]);

const ACTIONS: Record<Action, ReadonlySet<Role>> = {
  // names, colours and roles only, for "who logged this" (the rest is for managers)
  viewMembers: new Set(["owner", "parent", "grandparent", "teacher"]),
  // the care team and when each specialist last looked (docs/spec/16)
  viewCare: MANAGERS,
  invite: MANAGERS,
  manageChildren: MANAGERS,
  renameActivity: MANAGERS,
  manageTrackers: MANAGERS,
  export: MANAGERS,
  // the week view too (docs/spec/04)
  viewInsights: MANAGERS,
  editFamily: MANAGERS,
  viewHistory: MANAGERS,
  deleteChild: new Set(["owner"]),
  deleteFamily: new Set(["owner"]),
};

/** A teacher (the school day, logging inside hours). */
export const isScoped = (m: Pick<Member, "role">) => SCOPED.has(m.role);
/** Anyone whose access is a grant: a teacher or a specialist. */
export const isGranted = (m: Pick<Member, "role">) => GRANTED.has(m.role);

/** `today` is "YYYY-MM-DD" in the family's time zone. */
export function isActive(m: Member, today: string): boolean {
  if (m.role === "specialist") {
    // paused and ended grants, and ones that no longer parse, are 404 like a stranger (SEC-14)
    const g = parseSpecialistGrant(m.grant);
    return !!g && !g.paused && today <= g.valid_until;
  }
  if (!SCOPED.has(m.role)) return true;
  if (!m.grant) return false;
  return !m.grant.valid_until || today <= m.grant.valid_until;
}

export function can(m: Member, action: Action): boolean {
  return ACTIONS[action].has(m.role);
}

export function canSeeChild(m: Member, childId: string, today: string): boolean {
  if (!isActive(m, today)) return false;
  return m.childIds === null || m.childIds.includes(childId);
}

/** Owners are never invited into an existing family. */
export function canInviteRole(m: Member, role: Role): role is InvitableRole {
  return (
    can(m, "invite") &&
    (role === "parent" || role === "grandparent" || role === "teacher" || role === "specialist")
  );
}

/** Nobody can hand out access to more children than they have themselves. */
export function canGrantChildren(m: Member, childIds: string[] | null): boolean {
  if (m.childIds === null) return true;
  return childIds !== null && childIds.every((id) => m.childIds!.includes(id));
}

/**
 * What the permission rules need to know about an entry. `date` and `minutes` are its start in the
 * family's time zone. A scoped member is refused anything that leaves out the tracker or the time
 * (a day tag, a photo): default deny.
 */
export interface EntryRef {
  childId: string;
  date: string;
  loggedBy: string;
  trackerKey?: string;
  slotKey?: string | null;
  minutes?: number;
  /** For a practice entry: the exercise it answers. */
  exerciseId?: string;
}

/** The first date a member with a history window sees, or null for everything. */
export function historyStart(m: Member, today: string): string | null {
  if (SCOPED.has(m.role)) return today;
  if (m.role === "specialist") {
    const grant = parseSpecialistGrant(m.grant);
    return grant ? specialistStart(grant, today) : today;
  }
  return m.historyDays ? addDays(today, 1 - m.historyDays) : null;
}

/** A scoped member sees today's entries for the granted trackers, inside the grant's hours. */
function grantCovers(m: Member, e: Omit<EntryRef, "loggedBy">, today: string): boolean {
  const grant = parseGrant(m.grant);
  if (!grant || e.date !== today || e.trackerKey === undefined || e.minutes === undefined) {
    return false;
  }
  return (
    coversTracker(grant, e.trackerKey, e.slotKey ?? null) && inWindow(grant, e.date, e.minutes)
  );
}

/**
 * A practice entry is read by owners and parents, by a grandparent for an exercise shared with
 * them (inside their window), and by a specialist for the exercises of goals they may see.
 * A teacher's grant lists no practice: not before the school side of exercises exists.
 */
function canReadPractice(m: Member, e: Omit<EntryRef, "loggedBy">, today: string): boolean {
  if (m.role === "owner" || m.role === "parent") return true;
  if (m.role === "teacher" || !e.exerciseId || !m.exercises?.has(e.exerciseId)) return false;
  if (m.role === "specialist") return true;
  const start = historyStart(m, today);
  return start === null || e.date >= start;
}

/** An observation-pack entry: parents see all; a specialist the packs they were given. */
function canReadPack(m: Member, pack: string, date: string, today: string): boolean {
  if (m.role === "owner" || m.role === "parent") return true;
  if (m.role !== "specialist") return false;
  const grant = parseSpecialistGrant(m.grant);
  return (
    !!grant &&
    (grant.packs as string[]).includes(pack) &&
    date >= specialistStart(grant, today) &&
    date <= today
  );
}

export function canReadEntry(m: Member, e: Omit<EntryRef, "loggedBy">, today: string): boolean {
  if (!canSeeChild(m, e.childId, today)) return false;
  if (e.trackerKey === PRACTICE_KEY) return canReadPractice(m, e, today);
  const pack = e.trackerKey === undefined ? undefined : m.packs?.get(e.trackerKey);
  if (pack !== undefined) return canReadPack(m, pack, e.date, today);
  if (SCOPED.has(m.role)) return grantCovers(m, e, today);
  if (m.role === "specialist") {
    const grant = parseSpecialistGrant(m.grant);
    return !!grant && specialistSees(grant, e, today);
  }
  const start = historyStart(m, today);
  return start === null || e.date >= start;
}

/**
 * Anyone who could read an entry may log it. A scoped member also only while the grant's hours
 * are on (`nowMinutes`, family time): no backdating into it, no logging from home (SEC-21).
 */
export function canCreateEntry(
  m: Member,
  e: Omit<EntryRef, "loggedBy">,
  today: string,
  nowMinutes?: number,
): boolean {
  // A specialist logs nothing yet: what they see, the parents log.
  if (m.role === "specialist" || !canReadEntry(m, e, today)) return false;
  if (!SCOPED.has(m.role)) return true;
  const grant = parseGrant(m.grant);
  return !!grant && nowMinutes !== undefined && inWindow(grant, today, nowMinutes);
}

export function canEditEntry(
  m: Member,
  userId: string,
  e: EntryRef,
  today: string,
  nowMinutes?: number,
): boolean {
  if (m.role === "specialist") return false;
  if (SCOPED.has(m.role)) return e.loggedBy === userId && canCreateEntry(m, e, today, nowMinutes);
  if (!canReadEntry(m, e, today)) return false;
  return MANAGERS.has(m.role) || e.loggedBy === userId;
}

/** What the member rules need to know about the person being managed. */
export interface Target extends Member {
  userId: string;
}

/**
 * Change someone's role, label, children or history window, or remove them. Owners manage everyone
 * else; parents manage neither the owner nor another parent, nor anyone who sees children they
 * do not.
 */
export function canManageMember(m: Member, userId: string, target: Target): boolean {
  if (target.userId === userId || target.role === "owner" || !can(m, "invite")) return false;
  if (m.role === "parent" && target.role === "parent") return false;
  return canGrantChildren(m, target.childIds);
}

export const canRemoveMember = canManageMember;
/** A code signs in as that person, so it follows the same rule. */
export const canIssueSigninCode = canManageMember;

/** The owner leaves only after handing the family over. */
export const canLeave = (m: Member) => m.role !== "owner";

export const canTransferTo = (m: Member, target: Target) =>
  m.role === "owner" && target.role === "parent";

/** Adding a child needs the whole family: one could not otherwise see what was added. */
export const canAddChild = (m: Member) => can(m, "manageChildren") && m.childIds === null;

/**
 * Writing goals (M16): owners and parents for any field; a specialist only in their own field, for
 * their children. Anyone else reads at most the exercises shared with them.
 */
export function canCreateGoal(
  m: Member,
  childId: string,
  discipline: string,
  today: string,
): boolean {
  if (!canSeeChild(m, childId, today)) return false;
  if (MANAGERS.has(m.role)) return true;
  return m.role === "specialist" && parseSpecialistGrant(m.grant)?.discipline === discipline;
}

/** Changing a goal and its exercises: a parent any, a specialist only what they wrote. */
export function canEditGoal(
  m: Member,
  userId: string,
  goal: { childId: string; createdBy: string | null },
  today: string,
): boolean {
  if (!canSeeChild(m, goal.childId, today)) return false;
  return MANAGERS.has(m.role) || (m.role === "specialist" && goal.createdBy === userId);
}

/** Only a parent decides who else is shown an exercise. */
export const canShareExercise = (m: Pick<Member, "role">) => MANAGERS.has(m.role);
