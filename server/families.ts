import type { Context } from "hono";
import type postgres from "postgres";
import type { Child, Family, FamilyMember } from "../shared/api.ts";
import { parseGrant } from "../shared/grant.ts";
import { parseSpecialistGrant } from "../shared/specialist.ts";
import { can, canSeeChild } from "../shared/policy.ts";
import { createFamilySchema } from "../shared/schemas.ts";
import { requireAction, todayIn } from "./access.ts";
import { audit } from "./audit.ts";
import { body } from "./http.ts";
import type { AppEnv } from "./types.ts";

const isManager = (m: { role: string }) => m.role === "owner" || m.role === "parent";

/** Family, owner membership, first child and its trackers, in one transaction. */
export async function createFamily(c: Context<AppEnv>): Promise<Response> {
  const input = await body(c, createFamilySchema);
  const { userId } = c.get("user");
  const enabled = [...new Set(input.trackers)];

  const familyId = await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    const [family] = await tx`
      insert into families (name, timezone) values (${input.familyName}, ${input.timezone})
      returning id`;
    const id = family!.id as string;
    await tx`
      insert into family_members (family_id, user_id, role) values (${id}, ${userId}, 'owner')`;
    const [child] = await tx`
      insert into children (family_id, name, birth_date, school)
      values (${id}, ${input.child.name}, ${input.child.birthDate},
              ${input.child.school ? tx.json(input.child.school) : null})
      returning id`;
    for (const [order, key] of enabled.entries()) {
      await tx`
        insert into child_trackers (child_id, tracker_key, sort_order)
        values (${child!.id}, ${key}, ${order})`;
    }
    await tx`update users set last_family_id = ${id} where id = ${userId}`;
    await audit(tx, { familyId: id, actor: userId, action: "family.created" });
    return id;
  });

  return c.json({ id: familyId }, 201);
}

export async function getFamily(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const [f] = await c.get("sql")`
    select id, name, timezone, places from families where id = ${m.familyId}`;
  return c.json({
    id: f!.id,
    name: f!.name,
    timezone: f!.timezone,
    role: m.role,
    childIds: m.childIds,
    grant: parseGrant(m.grant),
    care: parseSpecialistGrant(m.grant),
    places: f!.places,
  } satisfies Family);
}

export async function listChildren(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const rows = await c.get("sql")`
    select c.id, c.name, to_char(c.birth_date, 'YYYY-MM-DD') as birth_date, c.color, c.school,
      c.photo_id,
      coalesce(
        (select json_agg(json_build_object('key', t.tracker_key, 'enabled', t.enabled,
                                           'config', t.config) order by t.sort_order)
         from child_trackers t where t.child_id = c.id), '[]') as trackers
    from children c where c.family_id = ${m.familyId} and c.archived_at is null
    order by c.sort_order, c.created_at`;
  const today = todayIn(m.timezone);
  return c.json(
    rows
      .filter((r) => canSeeChild(m, r.id as string, today))
      .map((r): Child => ({
        id: r.id,
        name: r.name,
        birthDate: r.birth_date,
        color: r.color,
        photoId: r.photo_id,
        school: r.school,
        // the clinical trackers of an observation pack are for the parents (M17)
        trackers: isManager(m)
          ? r.trackers
          : (r.trackers as { key: string }[]).filter((t) => !m.packs?.has(t.key)),
      })),
  );
}

export async function listMembers(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "viewMembers");
  const rows = await c.get("sql")`
    select u.id, u.display_name, u.color, m.role, m.label, m.history_days, m.child_ids
    from family_members m join users u on u.id = m.user_id
    where m.family_id = ${m.familyId} and m.status = 'active'
    order by m.joined_at, u.id`;
  // What others can see is only for those who manage access (and for yourself).
  const manages = can(m, "invite");
  return c.json(
    rows
      // the care team is for the parents: nobody else is told who the specialists are (docs/spec/16)
      .filter((r) => r.role !== "specialist" || can(m, "viewCare"))
      .map((r): FamilyMember => {
        const full = manages || r.id === m.userId;
        return {
          userId: r.id,
          displayName: r.display_name,
          color: r.color,
          role: r.role,
          label: r.label,
          historyDays: full ? r.history_days : null,
          childIds: full ? r.child_ids : null,
        };
      }),
  );
}
