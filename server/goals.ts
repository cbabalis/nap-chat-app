// Goals and home exercises (docs/spec/16, M16). The rules are in shared/policy.ts; which goals a
// member reads is decided once, in server/exerciseAccess.ts (SEC-44, SEC-48).
import type { Context } from "hono";
import type postgres from "postgres";
import {
  exerciseInputSchema,
  exerciseUpdateSchema,
  goalInputSchema,
  goalUpdateSchema,
  type CarePlan,
  type Goal,
  type PlanExercise,
} from "../shared/care.ts";
import {
  canCreateGoal,
  canEditGoal,
  canSeeChild,
  canShareExercise,
  type Member,
} from "../shared/policy.ts";
import { todayIn } from "./access.ts";
import { audit } from "./audit.ts";
import { specialistGoalIds } from "./exerciseAccess.ts";
import { body, HttpError, isUuid } from "./http.ts";
import type { AppEnv, Membership } from "./types.ts";

type Row = postgres.Row;
const iso = (d: unknown) => (d as Date).toISOString();

const toGoal = (r: Row): Goal => ({
  id: r.id,
  childId: r.child_id,
  discipline: r.discipline,
  title: r.title,
  description: r.description,
  measure: r.measure,
  baseline: r.baseline,
  target: r.target,
  reviewOn: r.review_on,
  status: r.status,
  createdBy: r.created_by,
  createdAt: iso(r.created_at),
});

const goalColumns = (sql: postgres.Sql | postgres.TransactionSql) => sql`
  g.id, g.child_id, g.discipline, g.title, g.description, g.measure, g.baseline, g.target,
  to_char(g.review_on, 'YYYY-MM-DD') as review_on, g.status, g.created_by,
  g.created_at`;

/** An exercise as a parent or a specialist who may read its goal sees it: everything. */
const toFull = (r: Row): PlanExercise => ({
  ...toMinimal(r),
  goalId: r.goal_id,
  discipline: r.discipline,
  visibleTo: r.visible_to,
  createdBy: r.created_by,
});

/** What anyone else is given: the title and how to do it (SEC-48). */
const toMinimal = (r: Row): PlanExercise => ({
  id: r.id,
  childId: r.child_id,
  title: r.title,
  instructions: r.instructions,
  freqPer: r.freq_per,
  freqTimes: r.freq_times,
  suggestedTime: r.suggested_time,
  durationMin: r.duration_min,
  countLabel: r.count_label,
  status: r.status,
  goalId: null,
  discipline: null,
  visibleTo: null,
  createdBy: null,
});

const exerciseColumns = (sql: postgres.Sql | postgres.TransactionSql) => sql`
  e.id, e.goal_id, e.title, e.instructions, e.freq_per, e.freq_times, e.suggested_time,
  e.duration_min, e.visible_to, e.count_label, e.status, e.created_by, g.child_id, g.discipline`;

const isManager = (m: Member) => m.role === "owner" || m.role === "parent";

/** What this member reads of the family's goals and exercises. */
export async function getPlan(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const sql = c.get("sql");
  const today = todayIn(m.timezone);
  const seen = (r: Row) => canSeeChild(m, r.child_id as string, today);

  if (isManager(m) || m.role === "specialist") {
    const ids = isManager(m) ? null : await specialistGoalIds(sql, m);
    if (ids !== null && ids.length === 0) return c.json({ goals: [], exercises: [] } as CarePlan);
    const goals = await sql`
      select ${goalColumns(sql)} from care_goals g
      where g.family_id = ${m.familyId} ${ids ? sql`and g.id in ${sql(ids)}` : sql``}
      order by g.created_at, g.id`;
    const exercises = await sql`
      select ${exerciseColumns(sql)} from care_exercises e
      join care_goals g on g.id = e.goal_id and g.family_id = e.family_id
      where e.family_id = ${m.familyId} ${ids ? sql`and g.id in ${sql(ids)}` : sql``}
      order by e.created_at, e.id`;
    return c.json({
      goals: goals.filter(seen).map(toGoal),
      exercises: exercises.filter(seen).map(toFull),
    } satisfies CarePlan);
  }

  // A grandparent or a teacher: no goals, and only the exercises shared with them.
  const ids = [...(m.exercises ?? [])];
  const rows =
    ids.length === 0
      ? []
      : await sql`
          select ${exerciseColumns(sql)} from care_exercises e
          join care_goals g on g.id = e.goal_id and g.family_id = e.family_id
          where e.family_id = ${m.familyId} and e.id in ${sql(ids)}
          order by e.created_at, e.id`;
  return c.json({ goals: [], exercises: rows.filter(seen).map(toMinimal) } satisfies CarePlan);
}

async function loadGoal(sql: postgres.Sql | postgres.TransactionSql, m: Membership, id: string) {
  if (!isUuid(id)) throw new HttpError(404, "not_found");
  const [row] = await sql`
    select ${goalColumns(sql)} from care_goals g
    where g.id = ${id} and g.family_id = ${m.familyId} for update`;
  if (!row) throw new HttpError(404, "not_found");
  return row;
}

/**
 * A goal the member may change. One they cannot read at all is not there (404); one they read but
 * may not change is refused (403).
 */
async function editableGoal(sql: postgres.TransactionSql, m: Membership, id: string) {
  // A grandparent or a teacher reads no goals at all: for them there is none to change.
  if (!isManager(m) && m.role !== "specialist") throw new HttpError(404, "not_found");
  const row = await loadGoal(sql, m, id);
  const today = todayIn(m.timezone);
  if (!canSeeChild(m, row.child_id, today)) throw new HttpError(404, "not_found");
  if (m.role === "specialist" && !(await specialistGoalIds(sql, m)).includes(row.id)) {
    throw new HttpError(404, "not_found");
  }
  const goal = { childId: row.child_id as string, createdBy: (row.created_by as string) ?? null };
  if (!canEditGoal(m, m.userId, goal, today)) throw new HttpError(403, "forbidden");
  return row;
}

export async function createGoal(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const input = await body(c, goalInputSchema);
  const today = todayIn(m.timezone);
  // A child they are not given is not there; one they see but may not set goals for is refused.
  if (!canSeeChild(m, input.childId, today)) throw new HttpError(404, "not_found");
  if (!canCreateGoal(m, input.childId, input.discipline, today)) {
    throw new HttpError(403, "forbidden");
  }
  const goal = await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    const [child] = await tx`
      select 1 from children where id = ${input.childId} and family_id = ${m.familyId}`;
    if (!child) throw new HttpError(404, "not_found");
    const [made] = await tx`
      insert into care_goals (family_id, child_id, discipline, title, description, measure,
                              baseline, target, review_on, created_by)
      values (${m.familyId}, ${input.childId}, ${input.discipline}, ${input.title},
              ${input.description}, ${input.measure}, ${input.baseline}, ${input.target},
              ${input.reviewOn}, ${m.userId})
      returning id`;
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "goal.created",
      target: made!.id as string,
    });
    const [row] = await tx`
      select ${goalColumns(tx)} from care_goals g where g.id = ${made!.id as string}`;
    return toGoal(row!);
  });
  c.get("events").notify(m.familyId, "family");
  return c.json(goal, 201);
}

export async function updateGoal(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const input = await body(c, goalUpdateSchema);
  const id = c.req.param("goalId") ?? "";
  const goal = await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    const row = await editableGoal(tx, m, id);
    const next = {
      ...toGoal(row),
      ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)),
    } as Goal;
    await tx`
      update care_goals set title = ${next.title}, description = ${next.description},
        measure = ${next.measure}, baseline = ${next.baseline}, target = ${next.target},
        review_on = ${next.reviewOn}, status = ${next.status}, updated_at = now()
      where id = ${id}`;
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "goal.changed",
      target: id,
      meta: { status: next.status },
    });
    return next;
  });
  c.get("events").notify(m.familyId, "family");
  return c.json(goal);
}

export async function createExercise(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const input = await body(c, exerciseInputSchema);
  const visibleTo = input.visibleTo ?? [];
  if (visibleTo.length > 0 && !canShareExercise(m)) throw new HttpError(403, "forbidden");
  const made = await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    await editableGoal(tx, m, input.goalId);
    const [row] = await tx`
      insert into care_exercises (goal_id, family_id, title, instructions, freq_per, freq_times,
                                  suggested_time, duration_min, visible_to, count_label, created_by)
      values (${input.goalId}, ${m.familyId}, ${input.title}, ${input.instructions ?? null},
              ${input.freq.per}, ${input.freq.times}, ${input.suggestedTime},
              ${input.durationMin}, ${visibleTo}, ${input.countLabel ?? null}, ${m.userId})
      returning id`;
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "exercise.created",
      target: row!.id as string,
    });
    const [full] = await tx`
      select ${exerciseColumns(tx)} from care_exercises e
      join care_goals g on g.id = e.goal_id and g.family_id = e.family_id
      where e.id = ${row!.id as string}`;
    return toFull(full!);
  });
  c.get("events").notify(m.familyId, "family");
  return c.json(made, 201);
}

export async function updateExercise(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const input = await body(c, exerciseUpdateSchema);
  const id = c.req.param("exerciseId") ?? "";
  if (!isUuid(id)) throw new HttpError(404, "not_found");
  if (input.visibleTo !== undefined && !canShareExercise(m)) throw new HttpError(403, "forbidden");
  const updated = await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    const [found] = await tx`
      select goal_id from care_exercises where id = ${id} and family_id = ${m.familyId} for update`;
    if (!found) throw new HttpError(404, "not_found");
    await editableGoal(tx, m, found.goal_id as string);
    const [row] = await tx`
      select ${exerciseColumns(tx)} from care_exercises e
      join care_goals g on g.id = e.goal_id and g.family_id = e.family_id where e.id = ${id}`;
    const cur = toFull(row!);
    const next = {
      title: input.title ?? cur.title,
      instructions: input.instructions === undefined ? cur.instructions : input.instructions,
      per: input.freq?.per ?? cur.freqPer,
      times: input.freq?.times ?? cur.freqTimes,
      suggestedTime: input.suggestedTime === undefined ? cur.suggestedTime : input.suggestedTime,
      durationMin: input.durationMin === undefined ? cur.durationMin : input.durationMin,
      countLabel: input.countLabel === undefined ? cur.countLabel : input.countLabel,
      visibleTo: input.visibleTo ?? cur.visibleTo ?? [],
      status: input.status ?? cur.status,
    };
    await tx`
      update care_exercises set title = ${next.title}, instructions = ${next.instructions},
        freq_per = ${next.per}, freq_times = ${next.times}, suggested_time = ${next.suggestedTime},
        duration_min = ${next.durationMin}, count_label = ${next.countLabel},
        visible_to = ${next.visibleTo}, status = ${next.status}, updated_at = now()
      where id = ${id}`;
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "exercise.changed",
      target: id,
      meta: { status: next.status, visibleTo: next.visibleTo },
    });
    const [after] = await tx`
      select ${exerciseColumns(tx)} from care_exercises e
      join care_goals g on g.id = e.goal_id and g.family_id = e.family_id where e.id = ${id}`;
    return toFull(after!);
  });
  c.get("events").notify(m.familyId, "family");
  return c.json(updated);
}
