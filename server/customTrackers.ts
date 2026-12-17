// A family's own trackers (M14, docs/decisions.md): owners and parents define them, everyone who
// logs for the children uses them. A tracker is never deleted, only put away, because entries made
// with it stay in the history and the exports.
import type { Context } from "hono";
import type postgres from "postgres";
import {
  CUSTOM_LIMITS,
  attrsSchemaFor,
  customInputSchema,
  customUpdateSchema,
  editKeepsEntries,
  newTrackerKey,
  type CustomTracker,
} from "../shared/custom.ts";
import { parseSpecialistGrant } from "../shared/specialist.ts";
import { requireAction } from "./access.ts";
import { audit } from "./audit.ts";
import { body, HttpError, isUuid } from "./http.ts";
import type { AppEnv } from "./types.ts";

export const toCustom = (r: postgres.Row): CustomTracker => ({
  id: r.id,
  key: r.key,
  label: r.label,
  color: r.color,
  icon: r.icon,
  fields: r.fields,
  archived: r.archived_at !== null,
  pack: r.pack ?? null,
  packKey: r.pack_key ?? null,
});

/**
 * A teacher is not given the family's own trackers, nor a grandparent the clinical ones of an
 * observation pack; a specialist is given only the trackers of the packs they were given, so
 * that what they may read can be named.
 */
export async function listCustomTrackers(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  if (m.role === "teacher") return c.json([]);
  const rows = await c.get("sql")`
    select * from custom_trackers where family_id = ${m.familyId} order by created_at`;
  const all = rows.map(toCustom);
  if (m.role === "owner" || m.role === "parent") return c.json(all);
  if (m.role === "specialist") {
    const grant = parseSpecialistGrant(m.grant);
    const mine = new Set<string>(grant?.packs ?? []);
    return c.json(all.filter((t) => t.pack && mine.has(t.pack)));
  }
  return c.json(all.filter((t) => !t.pack));
}

export async function createCustomTracker(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "manageTrackers");
  const input = await body(c, customInputSchema);
  const made = await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    // one at a time per family, so the limit holds
    await tx`select 1 from families where id = ${m.familyId} for update`;
    const [count] = await tx`
      select count(*)::int as n from custom_trackers
      where family_id = ${m.familyId} and archived_at is null and pack is null`;
    if (count!.n >= CUSTOM_LIMITS.trackers) throw new HttpError(409, "too_many");
    const [row] = await tx`
      insert into custom_trackers (family_id, key, label, color, icon, fields, created_by)
      values (${m.familyId}, ${newTrackerKey()}, ${input.label}, ${input.color}, ${input.icon},
              ${tx.json(input.fields as unknown as postgres.JSONValue)}, ${m.userId})
      returning *`;
    // On for every child to start with; each child's own settings can turn it off.
    await tx`
      insert into child_trackers (child_id, tracker_key, sort_order)
      select c.id, ${row!.key}, coalesce((select max(sort_order) + 1 from child_trackers
                                          where child_id = c.id), 0)
      from children c where c.family_id = ${m.familyId}`;
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "tracker.created",
      target: row!.key as string,
    });
    return toCustom(row!);
  });
  c.get("events").notify(m.familyId, "family");
  return c.json(made, 201);
}

export async function updateCustomTracker(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "manageTrackers");
  const id = c.req.param("trackerId") ?? "";
  const { archived, ...input } = await body(c, customUpdateSchema);
  const saved = await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    await tx`select 1 from families where id = ${m.familyId} for update`;
    const [row] = isUuid(id)
      ? await tx`select * from custom_trackers where id = ${id} and family_id = ${m.familyId}`
      : [];
    if (!row) throw new HttpError(404, "not_found");
    // a pack's trackers come and go with the pack (server/packs.ts)
    if (row.pack) throw new HttpError(400, "invalid");
    const before = toCustom(row);
    if (!editKeepsEntries(before, input)) throw new HttpError(400, "invalid");
    if (archived === false && before.archived) {
      const [count] = await tx`
        select count(*)::int as n from custom_trackers
        where family_id = ${m.familyId} and archived_at is null and pack is null`;
      if (count!.n >= CUSTOM_LIMITS.trackers) throw new HttpError(409, "too_many");
    }
    const [next] = await tx`
      update custom_trackers set label = ${input.label}, color = ${input.color},
        icon = ${input.icon}, fields = ${tx.json(input.fields as unknown as postgres.JSONValue)},
        archived_at = ${archived === undefined ? row.archived_at : archived ? new Date() : null}
      where id = ${id} returning *`;
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "tracker.changed",
      target: row.key as string,
    });
    return toCustom(next!);
  });
  c.get("events").notify(m.familyId, "family");
  return c.json(saved);
}

/** The definitions an entry batch needs, by key; entries of other families' trackers find none. */
export async function customDefsFor(
  sql: postgres.Sql | postgres.TransactionSql,
  familyId: string,
  keys: string[],
): Promise<Map<string, CustomTracker>> {
  if (keys.length === 0) return new Map();
  const rows = await sql`
    select * from custom_trackers where family_id = ${familyId} and key in ${sql(keys)}`;
  return new Map(rows.map((r) => [r.key as string, toCustom(r)]));
}

/** The attrs of an entry against its tracker's definition: `undefined` if they do not fit. */
export function customAttrs(
  def: CustomTracker | undefined,
  attrs: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!def) return undefined;
  const parsed = attrsSchemaFor(def).safeParse(attrs);
  return parsed.success ? (parsed.data as Record<string, unknown>) : undefined;
}
