// Which goals and exercises a member may read (docs/spec/16, SEC-44, SEC-48). One place, because
// the plan route, the entry rules and the editing rules must all agree.
import { parseSpecialistGrant } from "../shared/specialist.ts";
import type postgres from "postgres";

type Sql = postgres.Sql | postgres.TransactionSql;

interface Who {
  familyId: string;
  userId: string;
  role: string;
  childIds: string[] | null;
  grant: unknown;
}

/**
 * The goals a specialist may read: their own, those of their field, and, when both they and the
 * goal's author have the shared care team on, those of other specialists. Only for children they
 * are given.
 */
export async function specialistGoalIds(sql: Sql, m: Who): Promise<string[]> {
  const grant = parseSpecialistGrant(m.grant);
  if (!grant) return [];
  const rows = await sql`
    select g.id from care_goals g
    where g.family_id = ${m.familyId}
      and (${m.childIds === null} or g.child_id::text = any(${m.childIds ?? []}::text[]))
      and (g.created_by = ${m.userId} or g.discipline = ${grant.discipline}
        or (${grant.care_team} and exists (
          select 1 from family_members c
          where c.family_id = g.family_id and c.user_id = g.created_by
            and c.role = 'specialist' and c.status = 'active'
            and c."grant"->>'care_team' = 'true')))`;
  return rows.map((r) => r.id as string);
}

/**
 * The exercises someone who is not a parent may see: a specialist's from the goals above, a
 * grandparent's or teacher's only the active ones a parent shared with their role, for their
 * children. Owners and parents need no list: they see all.
 */
export async function visibleExerciseIds(sql: Sql, m: Who): Promise<Set<string>> {
  if (m.role === "specialist") {
    const goals = await specialistGoalIds(sql, m);
    if (goals.length === 0) return new Set();
    const rows = await sql`
      select id from care_exercises where family_id = ${m.familyId} and goal_id in ${sql(goals)}`;
    return new Set(rows.map((r) => r.id as string));
  }
  if (m.role !== "grandparent" && m.role !== "teacher") return new Set();
  const rows = await sql`
    select e.id from care_exercises e
    join care_goals g on g.id = e.goal_id and g.family_id = e.family_id
    where e.family_id = ${m.familyId} and ${m.role} = any(e.visible_to)
      and e.status = 'active' and g.status = 'active'
      and (${m.childIds === null} or g.child_id::text = any(${m.childIds ?? []}::text[]))`;
  return new Set(rows.map((r) => r.id as string));
}

/** Tracker key → pack, for the family's pack trackers (archived ones too: their entries stay). */
export async function packMap(sql: Sql, familyId: string) {
  const rows = await sql`
    select key, pack from custom_trackers where family_id = ${familyId} and pack is not null`;
  return new Map(rows.map((r) => [r.key as string, r.pack as string]));
}
