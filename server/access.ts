// Who the caller is within a family. Every 'member' route goes through here (docs/spec/04, 15).
import type { Action, Grant, Role } from "../shared/policy.ts";
import { can, isActive } from "../shared/policy.ts";
import type { Sql } from "./db.ts";
import { packMap, visibleExerciseIds } from "./exerciseAccess.ts";
import { HttpError, isUuid } from "./http.ts";
import type { Membership } from "./types.ts";

/** "YYYY-MM-DD" now, in the given time zone. */
export function todayIn(timezone: string): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(new Date());
}

/** The active membership, or null: strangers, removed members and expired grants alike. */
export async function loadMembership(
  sql: Sql,
  userId: string,
  familyId: string,
): Promise<Membership | null> {
  if (!isUuid(familyId)) return null;
  const [row] = await sql`
    select m.role, m.child_ids, m.history_days, m."grant", f.timezone
    from family_members m join families f on f.id = m.family_id
    where m.family_id = ${familyId} and m.user_id = ${userId} and m.status = 'active'`;
  if (!row) return null;
  const member: Membership = {
    familyId,
    userId,
    role: row.role as Role,
    childIds: (row.child_ids as string[] | null) ?? null,
    historyDays: (row.history_days as number | null) ?? null,
    grant: (row.grant as Grant | null) ?? null,
    timezone: row.timezone as string,
  };
  if (!isActive(member, todayIn(member.timezone))) return null;
  // The exercises this member may see, for the rules about practice entries (M16).
  if (member.role !== "owner" && member.role !== "parent") {
    member.exercises = await visibleExerciseIds(sql, member);
    // and which of the family's trackers are clinical, for the rules about their entries (M17)
    member.packs = await packMap(sql, familyId);
  }
  return member;
}

/** A member who may not do this gets 403: they already know the family exists. */
export function requireAction(member: Membership, action: Action): void {
  if (!can(member, action)) throw new HttpError(403, "forbidden");
}
