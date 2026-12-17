// Family name, time zone, places; deleting the family; and its security history.
import { rm } from "node:fs/promises";
import type { Context } from "hono";
import type postgres from "postgres";
import type { AuditRow } from "../shared/api.ts";
import { confirmSchema, updateFamilySchema } from "../shared/schemas.ts";
import { requireAction } from "./access.ts";
import { audit } from "./audit.ts";
import { body, HttpError } from "./http.ts";
import { photoDir } from "./photos.ts";
import type { AppEnv } from "./types.ts";

export async function updateFamily(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "editFamily");
  const input = await body(c, updateFamilySchema);
  await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    if (input.name !== undefined) {
      await tx`update families set name = ${input.name} where id = ${m.familyId}`;
    }
    if (input.timezone !== undefined) {
      await tx`update families set timezone = ${input.timezone} where id = ${m.familyId}`;
    }
    if (input.places !== undefined) {
      const places = [...new Set(input.places)];
      await tx`update families set places = ${places} where id = ${m.familyId}`;
    }
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "family.changed",
      meta: { fields: Object.keys(input) },
    });
  });
  c.get("events").notify(m.familyId, "family");
  return c.json({ ok: true });
}

/** At once, with everything in it: the owner types the family's name (docs/spec/04). */
export async function deleteFamily(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "deleteFamily");
  const { confirm } = await body(c, confirmSchema);
  const sql = c.get("sql");
  const [family] = await sql`select name from families where id = ${m.familyId}`;
  if (confirm.trim() !== family!.name) throw new HttpError(400, "confirm");
  await sql.begin(async (tx: postgres.TransactionSql) => {
    await audit(tx, { familyId: m.familyId, actor: m.userId, action: "family.deleted" });
    await tx`delete from families where id = ${m.familyId}`;
  });
  await rm(photoDir(c.get("config").photosDir, m.familyId), { recursive: true, force: true });
  c.get("events").notify(m.familyId, "family");
  return c.json({ ok: true });
}

export async function listHistory(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "viewHistory");
  const rows = await c.get("sql")`
    select a.id, a.at, a.action, u.display_name as actor,
           coalesce(
             t.display_name,
             -- a member limited to some children is not told the others' names
             case when ${m.childIds === null} or ch.id::text = any(${m.childIds ?? []}::text[])
                  then ch.name end
           ) as target
    from audit_log a
    left join users u on u.id = a.actor
    left join users t on t.id::text = a.target
    left join children ch on ch.id::text = a.target and ch.family_id = a.family_id
    where a.family_id = ${m.familyId}
    order by a.id desc limit 200`;
  return c.json(
    rows.map((r): AuditRow => ({
      id: String(r.id),
      at: (r.at as Date).toISOString(),
      action: r.action,
      actor: r.actor,
      target: r.target,
    })),
  );
}
