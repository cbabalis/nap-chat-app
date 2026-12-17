// The care team (docs/spec/16): which specialists the family has let in, what each can see, and
// the log of when they looked (SEC-44..47). The rules are in shared/policy.ts and
// shared/specialist.ts; a specialist's own reading of entries goes through the ordinary routes.
import type { Context } from "hono";
import type postgres from "postgres";
import type { CareMember } from "../shared/api.ts";
import { canManageMember, canSeeChild } from "../shared/policy.ts";
import { careStateSchema, careViewSchema } from "../shared/schemas.ts";
import { parseSpecialistGrant } from "../shared/specialist.ts";
import { requireAction, todayIn } from "./access.ts";
import { audit } from "./audit.ts";
import { body, HttpError, isUuid } from "./http.ts";
import type { AppEnv } from "./types.ts";

/** Opening the same page again within this many minutes is one look, not many. */
const SAME_LOOK_MINUTES = 10;
const KEEP_MONTHS = 12;

/** The care team: owners and parents, for the children they themselves see. */
export async function listCare(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "viewCare");
  const rows = await c.get("sql")`
    select u.id, u.display_name, u.color, f.label, f.child_ids, f."grant", f.joined_at,
      (select max(v.at) from specialist_views v
        where v.family_id = f.family_id and v.specialist_id = f.user_id) as last_viewed
    from family_members f join users u on u.id = f.user_id
    where f.family_id = ${m.familyId} and f.role = 'specialist' and f.status = 'active'
    order by f.joined_at, u.id`;
  const team: CareMember[] = [];
  for (const r of rows) {
    const grant = parseSpecialistGrant(r.grant);
    // A parent limited to some children is not told about a specialist who sees others too.
    const childIds = (r.child_ids as string[] | null) ?? null;
    const target = { userId: r.id as string, role: "specialist" as const, childIds, grant: null };
    if (!grant || !canManageMember(m, m.userId, target)) continue;
    team.push({
      userId: r.id,
      displayName: r.display_name,
      color: r.color,
      label: r.label,
      childIds,
      grant,
      joinedAt: (r.joined_at as Date).toISOString(),
      lastViewed: r.last_viewed ? (r.last_viewed as Date).toISOString() : null,
    });
  }
  return c.json(team);
}

/** Pause a specialist's access, or give it back. Their grant is otherwise untouched. */
export async function setCareState(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "viewCare");
  const input = await body(c, careStateSchema);
  const userId = c.req.param("userId") ?? "";
  if (!isUuid(userId)) throw new HttpError(404, "not_found");
  await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    const [row] = await tx`
      select child_ids, "grant" from family_members
      where family_id = ${m.familyId} and user_id = ${userId} and role = 'specialist'
        and status = 'active'
      for update`;
    const grant = parseSpecialistGrant(row?.grant);
    if (!row || !grant) throw new HttpError(404, "not_found");
    const target = {
      userId,
      role: "specialist" as const,
      childIds: (row.child_ids as string[] | null) ?? null,
      grant: null,
    };
    if (!canManageMember(m, m.userId, target)) throw new HttpError(403, "forbidden");
    const next = { ...grant, paused: input.paused || undefined };
    await tx`
      update family_members set "grant" = ${tx.json(next)}
      where family_id = ${m.familyId} and user_id = ${userId}`;
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: input.paused ? "access.paused" : "access.resumed",
      target: userId,
    });
  });
  c.get("events").notify(m.familyId, "family");
  return c.json({ ok: true });
}

/** A specialist opened a child's care page or report. They cannot skip or delete this (SEC-46). */
export async function logCareView(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  if (m.role !== "specialist") throw new HttpError(403, "forbidden");
  const input = await body(c, careViewSchema);
  // A child outside their list is not there at all (SEC-44).
  if (!canSeeChild(m, input.childId, todayIn(m.timezone))) throw new HttpError(404, "not_found");
  const sql = c.get("sql");
  await sql.begin(async (tx: postgres.TransactionSql) => {
    await tx`
      delete from specialist_views
      where family_id = ${m.familyId} and at < now() - make_interval(months => ${KEEP_MONTHS})`;
    const [child] = await tx`
      select 1 from children where id = ${input.childId} and family_id = ${m.familyId}`;
    if (!child) throw new HttpError(404, "not_found");
    await tx`
      insert into specialist_views (family_id, child_id, specialist_id, what)
      select ${m.familyId}, ${input.childId}, ${m.userId}, ${input.what}
      where not exists (
        select 1 from specialist_views
        where family_id = ${m.familyId} and child_id = ${input.childId}
          and specialist_id = ${m.userId} and what = ${input.what}
          and at > now() - make_interval(mins => ${SAME_LOOK_MINUTES}))`;
  });
  return c.json({ ok: true });
}
