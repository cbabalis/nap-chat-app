// Children and what is tracked for each (docs/spec/04). Archiving hides; deleting removes.
import type { Context } from "hono";
import type postgres from "postgres";
import type { ArchivedChild } from "../shared/api.ts";
import { canAddChild, canSeeChild } from "../shared/policy.ts";
import {
  childSchema,
  childTrackersSchema,
  confirmSchema,
  updateChildSchema,
} from "../shared/schemas.ts";
import { isCustomKey } from "../shared/custom.ts";
import { DEFAULT_TRACKERS } from "../shared/trackers.ts";
import { requireAction, todayIn } from "./access.ts";
import { audit } from "./audit.ts";
import { customDefsFor } from "./customTrackers.ts";
import { body, HttpError, isUuid } from "./http.ts";
import { removePhoto } from "./photos.ts";
import type { AppEnv } from "./types.ts";

/** The child in this family that the caller can see; 404 otherwise, so ids cannot be probed. */
async function visibleChild(c: Context<AppEnv>) {
  const m = c.get("member");
  const id = c.req.param("childId") ?? "";
  const [child] = isUuid(id)
    ? await c.get("sql")`
        select id, name, photo_id from children where id = ${id} and family_id = ${m.familyId}`
    : [];
  if (!child || !canSeeChild(m, id, todayIn(m.timezone))) throw new HttpError(404, "not_found");
  return child as unknown as { id: string; name: string; photo_id: string | null };
}

export async function createChild(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  if (!canAddChild(m)) throw new HttpError(403, "forbidden");
  const input = await body(c, childSchema);
  const id = await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    const [child] = await tx`
      insert into children (family_id, name, birth_date, school, sort_order)
      values (${m.familyId}, ${input.name}, ${input.birthDate},
              ${input.school ? tx.json(input.school) : null},
              (select count(*) from children where family_id = ${m.familyId}))
      returning id`;
    for (const [order, key] of DEFAULT_TRACKERS.entries()) {
      await tx`
        insert into child_trackers (child_id, tracker_key, sort_order)
        values (${child!.id}, ${key}, ${order})`;
    }
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "child.added",
      target: child!.id as string,
    });
    return child!.id as string;
  });
  c.get("events").notify(m.familyId, "family");
  return c.json({ id }, 201);
}

export async function listArchivedChildren(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "manageChildren");
  const rows = await c.get("sql")`
    select id, name from children
    where family_id = ${m.familyId} and archived_at is not null order by archived_at`;
  const today = todayIn(m.timezone);
  return c.json(
    rows
      .filter((r) => canSeeChild(m, r.id as string, today))
      .map((r): ArchivedChild => ({ id: r.id, name: r.name })),
  );
}

export async function updateChild(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "manageChildren");
  const child = await visibleChild(c);
  const input = await body(c, updateChildSchema);
  const sql = c.get("sql");
  if (input.photoId) {
    const [photo] = await sql`
      select 1 from photos where id = ${input.photoId} and child_id = ${child.id}`;
    if (!photo) throw new HttpError(400, "invalid");
  }
  await sql.begin(async (tx: postgres.TransactionSql) => {
    if (input.name !== undefined) {
      await tx`update children set name = ${input.name} where id = ${child.id}`;
    }
    if (input.birthDate !== undefined) {
      await tx`update children set birth_date = ${input.birthDate} where id = ${child.id}`;
    }
    if (input.school !== undefined) {
      await tx`
        update children set school = ${input.school ? tx.json(input.school) : null}
        where id = ${child.id}`;
    }
    if (input.color !== undefined) {
      await tx`update children set color = ${input.color} where id = ${child.id}`;
    }
    if (input.photoId !== undefined) {
      await tx`update children set photo_id = ${input.photoId} where id = ${child.id}`;
    }
    if (input.archived !== undefined) {
      await tx`
        update children set archived_at = ${input.archived ? new Date() : null}
        where id = ${child.id}`;
      await audit(tx, {
        familyId: m.familyId,
        actor: m.userId,
        action: input.archived ? "child.archived" : "child.restored",
        target: child.id,
      });
    }
  });
  // The picture that was replaced is not used anywhere else.
  if (input.photoId !== undefined && child.photo_id && child.photo_id !== input.photoId) {
    const [gone] = await sql`
      delete from photos where id = ${child.photo_id}
        and not exists (select 1 from entries where photo_id = ${child.photo_id})
      returning id`;
    if (gone) await removePhoto(c.get("config").photosDir, m.familyId, child.photo_id);
  }
  c.get("events").notify(m.familyId, "family");
  return c.json({ ok: true });
}

export async function updateChildTrackers(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "manageChildren");
  const child = await visibleChild(c);
  const { trackers } = await body(c, childTrackersSchema);
  // A family's own tracker must be this family's (M14).
  const own = trackers.map((t) => t.key).filter(isCustomKey);
  if (own.length > 0 && (await customDefsFor(c.get("sql"), m.familyId, own)).size !== own.length) {
    throw new HttpError(400, "invalid");
  }
  await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    for (const [order, t] of trackers.entries()) {
      const config = t.key === "meal" && t.slots ? tx.json({ slots: t.slots }) : null;
      await tx`
        insert into child_trackers (child_id, tracker_key, enabled, sort_order, config)
        values (${child.id}, ${t.key}, ${t.enabled}, ${order}, coalesce(${config}, '{}'::jsonb))
        on conflict (child_id, tracker_key) do update set
          enabled = excluded.enabled, sort_order = excluded.sort_order,
          config = coalesce(${config}, child_trackers.config)`;
    }
  });
  c.get("events").notify(m.familyId, "family");
  return c.json({ ok: true });
}

/** The child and everything logged about them, at once. The nightly backup is the undo. */
export async function deleteChild(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "deleteChild");
  const child = await visibleChild(c);
  const { confirm } = await body(c, confirmSchema);
  if (confirm.trim() !== child.name) throw new HttpError(400, "confirm");
  const photos = await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    const rows = await tx`select id from photos where child_id = ${child.id}`;
    await tx`delete from children where id = ${child.id}`;
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "child.deleted",
      target: child.id,
    });
    return rows.map((r) => r.id as string);
  });
  for (const id of photos) await removePhoto(c.get("config").photosDir, m.familyId, id);
  c.get("events").notify(m.familyId, "family");
  return c.json({ ok: true });
}
