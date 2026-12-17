// Session notes and the parents' questions (docs/spec/16, M17). Parents read every note and ask
// questions; a specialist writes notes and reads the questions put to them. A grandparent or a
// teacher has neither: for them the routes are not there.
import type { Context } from "hono";
import type postgres from "postgres";
import {
  questionInputSchema,
  sessionInputSchema,
  sessionUpdateSchema,
  type CareNotes,
  type CareQuestion,
  type CareSession,
} from "../shared/sessions.ts";
import { canSeeChild, type Member } from "../shared/policy.ts";
import { parseSpecialistGrant } from "../shared/specialist.ts";
import { todayIn } from "./access.ts";
import { audit } from "./audit.ts";
import { specialistGoalIds } from "./exerciseAccess.ts";
import { body, HttpError, isUuid } from "./http.ts";
import type { AppEnv, Membership } from "./types.ts";

type Row = postgres.Row;
type Sql = postgres.Sql | postgres.TransactionSql;

const isManager = (m: Member) => m.role === "owner" || m.role === "parent";

const toSession = (r: Row): CareSession => ({
  id: r.id,
  childId: r.child_id,
  specialistId: r.specialist_id,
  specialistName: r.specialist_name ?? null,
  discipline: r.discipline,
  sessionOn: r.session_on,
  attended: r.attended,
  workedOn: r.worked_on,
  progress: r.progress,
  forHome: r.for_home,
  nextSessionOn: r.next_session_on,
});

const toQuestion = (r: Row): CareQuestion => ({
  id: r.id,
  childId: r.child_id,
  specialistId: r.specialist_id,
  askedBy: r.asked_by,
  text: r.text,
  answeredIn: r.answered_in,
  createdAt: (r.created_at as Date).toISOString(),
});

const sessionColumns = (sql: Sql) => sql`
  s.id, s.child_id, s.specialist_id, u.display_name as specialist_name, s.discipline,
  to_char(s.session_on, 'YYYY-MM-DD') as session_on, s.attended, s.worked_on, s.progress,
  s.for_home, to_char(s.next_session_on, 'YYYY-MM-DD') as next_session_on`;

/**
 * Which notes a specialist reads (SEC-44): their own, those of their field, and, when both they
 * and the author have the shared care team on, those of other specialists.
 */
function specialistMay(sql: Sql, m: Membership) {
  const grant = parseSpecialistGrant(m.grant);
  if (!grant) return sql`false`;
  return sql`(s.specialist_id = ${m.userId} or s.discipline = ${grant.discipline}
    or (${grant.care_team} and exists (
      select 1 from family_members c
      where c.family_id = s.family_id and c.user_id = s.specialist_id
        and c.role = 'specialist' and c.status = 'active'
        and c."grant"->>'care_team' = 'true')))`;
}

function requireCare(m: Membership): void {
  if (!isManager(m) && m.role !== "specialist") throw new HttpError(404, "not_found");
}

export async function getNotes(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireCare(m);
  const sql = c.get("sql");
  const today = todayIn(m.timezone);
  const seen = (r: Row) => canSeeChild(m, r.child_id as string, today);
  const sessions = await sql`
    select ${sessionColumns(sql)} from care_sessions s
    left join users u on u.id = s.specialist_id
    where s.family_id = ${m.familyId} and ${isManager(m) ? sql`true` : specialistMay(sql, m)}
    order by s.session_on desc, s.created_at desc`;
  const questions = await sql`
    select q.* from care_questions q
    where q.family_id = ${m.familyId} ${isManager(m) ? sql`` : sql`and q.specialist_id = ${m.userId}`}
    order by q.created_at desc`;
  return c.json({
    sessions: sessions.filter(seen).map(toSession),
    questions: questions.filter(seen).map(toQuestion),
  } satisfies CareNotes);
}

/** The goals a note may name: the specialist's own readable goals, for this child. */
async function checkGoals(sql: Sql, m: Membership, childId: string, ids: string[]) {
  if (ids.length === 0) return;
  const readable = new Set(await specialistGoalIds(sql, m));
  const rows = await sql`
    select id from care_goals
    where family_id = ${m.familyId} and child_id = ${childId} and id in ${sql(ids)}`;
  if (rows.length !== ids.length || !ids.every((id) => readable.has(id))) {
    throw new HttpError(400, "invalid");
  }
}

function requireSpecialist(m: Membership) {
  requireCare(m);
  if (m.role !== "specialist") throw new HttpError(403, "forbidden");
  const grant = parseSpecialistGrant(m.grant);
  if (!grant) throw new HttpError(403, "forbidden");
  return grant;
}

export async function createSession(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const grant = requireSpecialist(m);
  const input = await body(c, sessionInputSchema);
  const today = todayIn(m.timezone);
  if (!canSeeChild(m, input.childId, today)) throw new HttpError(404, "not_found");
  if (input.sessionOn > today) throw new HttpError(400, "invalid");
  const made = await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    const [child] = await tx`
      select 1 from children where id = ${input.childId} and family_id = ${m.familyId}`;
    if (!child) throw new HttpError(404, "not_found");
    await checkGoals(tx, m, input.childId, input.workedOn);
    const [row] = await tx`
      insert into care_sessions (family_id, child_id, specialist_id, discipline, session_on,
        attended, worked_on, progress, for_home, next_session_on)
      values (${m.familyId}, ${input.childId}, ${m.userId}, ${grant.discipline}, ${input.sessionOn},
        ${input.attended}, ${input.workedOn}, ${tx.json(input.progress)}, ${input.forHome || null},
        ${input.nextSessionOn})
      returning id`;
    // The parents' open questions to this specialist are answered by the note that follows.
    if (input.attended) {
      await tx`
        update care_questions set answered_in = ${row!.id as string}
        where family_id = ${m.familyId} and child_id = ${input.childId}
          and specialist_id = ${m.userId} and answered_in is null`;
    }
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "session.created",
      target: row!.id as string,
    });
    const [full] = await tx`
      select ${sessionColumns(tx)} from care_sessions s
      left join users u on u.id = s.specialist_id where s.id = ${row!.id as string}`;
    return toSession(full!);
  });
  c.get("events").notify(m.familyId, "family");
  return c.json(made, 201);
}

export async function updateSession(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireSpecialist(m);
  const input = await body(c, sessionUpdateSchema);
  const id = c.req.param("sessionId") ?? "";
  if (!isUuid(id)) throw new HttpError(404, "not_found");
  const today = todayIn(m.timezone);
  if (input.sessionOn > today) throw new HttpError(400, "invalid");
  const made = await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    const [row] = await tx`
      select s.* from care_sessions s
      where s.id = ${id} and s.family_id = ${m.familyId} and ${specialistMay(tx, m)} for update`;
    if (!row || !canSeeChild(m, row.child_id as string, today)) {
      throw new HttpError(404, "not_found");
    }
    // another specialist's note may be read, never changed
    if (row.specialist_id !== m.userId) throw new HttpError(403, "forbidden");
    await checkGoals(tx, m, row.child_id as string, input.workedOn);
    await tx`
      update care_sessions set session_on = ${input.sessionOn}, attended = ${input.attended},
        worked_on = ${input.workedOn}, progress = ${tx.json(input.progress)},
        for_home = ${input.forHome || null}, next_session_on = ${input.nextSessionOn},
        updated_at = now()
      where id = ${id}`;
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "session.changed",
      target: id,
    });
    const [full] = await tx`
      select ${sessionColumns(tx)} from care_sessions s
      left join users u on u.id = s.specialist_id where s.id = ${id}`;
    return toSession(full!);
  });
  c.get("events").notify(m.familyId, "family");
  return c.json(made);
}

export async function createQuestion(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireCare(m);
  if (!isManager(m)) throw new HttpError(403, "forbidden");
  const input = await body(c, questionInputSchema);
  const today = todayIn(m.timezone);
  if (!canSeeChild(m, input.childId, today)) throw new HttpError(404, "not_found");
  const made = await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    const [child] = await tx`
      select 1 from children where id = ${input.childId} and family_id = ${m.familyId}`;
    // The specialist must be someone who can read it now: active, not paused, this child's.
    const [who] = await tx`
      select role, child_ids, "grant" from family_members
      where family_id = ${m.familyId} and user_id = ${input.specialistId}
        and role = 'specialist' and status = 'active'`;
    const grant = parseSpecialistGrant(who?.grant);
    const kids = (who?.child_ids as string[] | null) ?? null;
    if (
      !child ||
      !who ||
      !grant ||
      grant.paused ||
      grant.valid_until < today ||
      (kids !== null && !kids.includes(input.childId))
    ) {
      throw new HttpError(404, "not_found");
    }
    const [row] = await tx`
      insert into care_questions (family_id, child_id, specialist_id, asked_by, text)
      values (${m.familyId}, ${input.childId}, ${input.specialistId}, ${m.userId}, ${input.text})
      returning *`;
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "question.asked",
      target: row!.id as string,
    });
    return toQuestion(row!);
  });
  c.get("events").notify(m.familyId, "family");
  return c.json(made, 201);
}
