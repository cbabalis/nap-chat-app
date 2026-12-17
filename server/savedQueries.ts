// Saved questions of Τάσεις (docs/spec/10): owners and parents of the family, like the insights.
import type { Context } from "hono";
import type postgres from "postgres";
import { savedQuerySchema, type SavedQuery } from "../shared/insights.ts";
import { requireAction } from "./access.ts";
import { body, HttpError, isUuid } from "./http.ts";
import type { AppEnv } from "./types.ts";

/** Plenty for a family; keeps one member from filling the table. */
const MAX_PER_FAMILY = 50;

const toSaved = (r: postgres.Row): SavedQuery => ({
  id: r.id,
  name: r.name,
  query: r.query,
  createdBy: r.created_by,
  createdAt: (r.created_at as Date).toISOString(),
});

export async function listSavedQueries(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "viewInsights");
  const rows = await c.get("sql")`
    select * from saved_queries where family_id = ${m.familyId} order by created_at`;
  return c.json(rows.map(toSaved));
}

export async function createSavedQuery(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "viewInsights");
  const input = await body(c, savedQuerySchema);
  const saved = await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    // one at a time per family, so the limit holds
    await tx`select 1 from families where id = ${m.familyId} for update`;
    const [count] = await tx`
      select count(*)::int as n from saved_queries where family_id = ${m.familyId}`;
    if (count!.n >= MAX_PER_FAMILY) throw new HttpError(409, "too_many");
    const [row] = await tx`
      insert into saved_queries (family_id, created_by, name, query)
      values (${m.familyId}, ${m.userId}, ${input.name},
              ${tx.json(input.query as unknown as postgres.JSONValue)})
      returning *`;
    return toSaved(row!);
  });
  c.get("events").notify(m.familyId, "family");
  return c.json(saved, 201);
}

export async function deleteSavedQuery(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "viewInsights");
  const id = c.req.param("queryId") ?? "";
  const [gone] = isUuid(id)
    ? await c.get("sql")`
        delete from saved_queries where id = ${id} and family_id = ${m.familyId} returning id`
    : [];
  if (!gone) throw new HttpError(404, "not_found");
  c.get("events").notify(m.familyId, "family");
  return c.json({ ok: true });
}
