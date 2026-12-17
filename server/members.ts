// Managing people (docs/spec/04). Every rule is in shared/policy.ts.
import type { Context } from "hono";
import type postgres from "postgres";
import type { MemberDetail } from "../shared/api.ts";
import {
  can,
  canGrantChildren,
  canIssueSigninCode,
  canLeave,
  canManageMember,
  canRemoveMember,
  canTransferTo,
  type Target,
} from "../shared/policy.ts";
import { transferSchema, updateMemberSchema } from "../shared/schemas.ts";
import { parseGrant } from "../shared/grant.ts";
import { parseSpecialistGrant, widening } from "../shared/specialist.ts";
import { requireAction, todayIn } from "./access.ts";
import { audit } from "./audit.ts";
import { createSigninCode } from "./auth.ts";
import { body, HttpError, isUuid } from "./http.ts";
import type { AppEnv, Membership } from "./types.ts";

type Tx = postgres.TransactionSql | postgres.Sql;

async function load(sql: Tx, familyId: string, userId: string) {
  if (!isUuid(userId)) throw new HttpError(404, "not_found");
  const [row] = await sql`
    select u.id, u.display_name, u.color, m.role, m.label, m.history_days, m.child_ids,
           m."grant", m.joined_at, i.display_name as invited_by
    from family_members m join users u on u.id = m.user_id
    left join users i on i.id = m.invited_by
    where m.family_id = ${familyId} and m.user_id = ${userId} and m.status = 'active'`;
  if (!row) throw new HttpError(404, "not_found");
  const target: Target = {
    userId,
    role: row.role,
    childIds: row.child_ids,
    historyDays: row.history_days,
    grant: row.grant,
  };
  return { row, target };
}

/**
 * What someone set in motion stops when their standing changes: an open invite of theirs must not
 * let them, or anyone, back in with what they may no longer give.
 */
export async function revokeTheirs(tx: postgres.TransactionSql, familyId: string, userId: string) {
  await tx`
    update invites set revoked_at = now()
    where family_id = ${familyId} and created_by = ${userId}
      and used_at is null and revoked_at is null`;
  await tx`delete from signin_codes where created_by = ${userId} and user_id <> ${userId}`;
}

/** The devices they opened as other members of this family, when they may no longer do that. */
export async function revokeSessions(
  tx: postgres.TransactionSql,
  familyId: string,
  userId: string,
) {
  await tx`
    delete from sessions
    where issued_by = ${userId} and user_id <> ${userId}
      and user_id in (select user_id from family_members where family_id = ${familyId})`;
}

export async function getMember(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "viewMembers");
  const sql = c.get("sql");
  const { row, target } = await load(sql, m.familyId, c.req.param("userId") ?? "");
  // the care team is for the parents (docs/spec/16)
  if (target.role === "specialist" && !can(m, "viewCare")) throw new HttpError(404, "not_found");
  const full = can(m, "invite") || target.userId === m.userId;
  const [count] = await sql`
    select count(*)::int as n from entries
    where family_id = ${m.familyId} and logged_by = ${target.userId} and deleted_at is null`;
  return c.json({
    userId: target.userId,
    displayName: row.display_name,
    color: row.color,
    role: row.role,
    label: row.label,
    historyDays: full ? row.history_days : null,
    childIds: full ? row.child_ids : null,
    grant: full ? parseGrant(row.grant) : null,
    care: full ? parseSpecialistGrant(row.grant) : null,
    joinedAt: (row.joined_at as Date).toISOString(),
    invitedBy: row.invited_by,
    entryCount: full ? (count!.n as number) : 0,
  } satisfies MemberDetail);
}

async function requireFamilyChildren(sql: Tx, m: Membership, ids: string[] | null) {
  if (!ids) return;
  const [n] = await sql`
    select count(*)::int as n from children
    where family_id = ${m.familyId} and id in ${sql(ids)}`;
  if (n!.n !== new Set(ids).size) throw new HttpError(400, "invalid");
}

/**
 * What a change to a specialist's access gives them beyond what they had: nothing listed means it
 * only keeps or narrows. Pausing is kept: a change never resumes a paused access by itself.
 */
function specialistChange(
  target: Target,
  input: { role: string; childIds: string[] | null },
  grant: unknown,
) {
  if (input.role !== "specialist") return [];
  const after = parseSpecialistGrant(grant);
  if (!after) throw new HttpError(400, "invalid");
  const before = parseSpecialistGrant(target.grant);
  return widening(before && { grant: before, childIds: target.childIds }, {
    grant: after,
    childIds: input.childIds,
  });
}

export async function updateMember(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const input = await body(c, updateMemberSchema);
  const userId = c.req.param("userId") ?? "";
  await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    const { target } = await load(tx, m.familyId, userId);
    if (!canManageMember(m, m.userId, target) || !canGrantChildren(m, input.childIds)) {
      throw new HttpError(403, "forbidden");
    }
    if (input.role === "parent" && input.historyDays !== null) {
      throw new HttpError(400, "invalid");
    }
    // Nobody becomes a specialist, or stops being one, by a role change: that is a new invite,
    // with the consent that goes with it.
    if ((target.role === "specialist") !== (input.role === "specialist")) {
      throw new HttpError(400, "invalid");
    }
    let grant = input.grant ?? null;
    if (grant?.valid_until && grant.valid_until < todayIn(m.timezone)) {
      throw new HttpError(400, "invalid");
    }
    // The pause is a parent's own switch (the care screen), not part of editing the access.
    if (grant && target.role === "specialist" && parseSpecialistGrant(grant)) {
      const paused = parseSpecialistGrant(target.grant)?.paused;
      grant = { ...grant, paused: paused || undefined } as typeof grant;
    }
    await requireFamilyChildren(tx, m, input.childIds);
    // Giving a specialist more than they had needs the parents' agreement again (SEC-45).
    const wider = specialistChange(target, input, grant);
    if (wider.length > 0 && input.consent !== true) throw new HttpError(400, "consent_required");
    await tx`
      update family_members set role = ${input.role}, label = ${input.label},
        child_ids = ${input.childIds}, history_days = ${input.historyDays},
        "grant" = ${grant ? tx.json(grant) : null}
      where family_id = ${m.familyId} and user_id = ${userId}`;
    if (wider.length > 0) {
      await audit(tx, {
        familyId: m.familyId,
        actor: m.userId,
        action: "access.widened",
        target: userId,
        meta: {
          widened: wider,
          consent: true,
          before: { childIds: target.childIds, grant: parseSpecialistGrant(target.grant) },
          after: { childIds: input.childIds, grant },
        },
      });
    }
    await revokeTheirs(tx, m.familyId, userId);
    // Only parents make codes for others; someone no longer one loses what theirs opened.
    if (input.role !== "parent" || input.childIds) await revokeSessions(tx, m.familyId, userId);
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "member.changed",
      target: userId,
      meta: {
        role: input.role,
        childIds: input.childIds,
        historyDays: input.historyDays,
        grant,
      },
    });
  });
  c.get("events").notify(m.familyId, "family");
  return c.json({ ok: true });
}

export async function removeMember(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const userId = c.req.param("userId") ?? "";
  await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    const { target } = await load(tx, m.familyId, userId);
    if (!canRemoveMember(m, m.userId, target)) throw new HttpError(403, "forbidden");
    await tx`
      update family_members set status = 'removed'
      where family_id = ${m.familyId} and user_id = ${userId}`;
    await revokeTheirs(tx, m.familyId, userId);
    await revokeSessions(tx, m.familyId, userId);
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "member.removed",
      target: userId,
    });
  });
  // Their open app pulls, is told 404, and forgets the family (SEC-14).
  c.get("events").notify(m.familyId, "family");
  return c.json({ ok: true });
}

export async function leaveFamily(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  if (!canLeave(m)) throw new HttpError(409, "owner_cannot_leave");
  await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    await tx`
      update family_members set status = 'left'
      where family_id = ${m.familyId} and user_id = ${m.userId}`;
    await revokeTheirs(tx, m.familyId, m.userId);
    await revokeSessions(tx, m.familyId, m.userId);
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "member.left",
      target: m.userId,
    });
  });
  c.get("events").notify(m.familyId, "family");
  return c.json({ ok: true });
}

export async function transferOwnership(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const { userId } = await body(c, transferSchema);
  await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    const { target } = await load(tx, m.familyId, userId);
    if (!canTransferTo(m, target)) throw new HttpError(403, "forbidden");
    // Demote first: there is never more than one owner.
    await tx`
      update family_members set role = 'parent'
      where family_id = ${m.familyId} and user_id = ${m.userId}`;
    await tx`
      update family_members set role = 'owner', child_ids = null, history_days = null
      where family_id = ${m.familyId} and user_id = ${userId}`;
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "ownership.transferred",
      target: userId,
    });
  });
  c.get("events").notify(m.familyId, "family");
  return c.json({ ok: true });
}

/** A code to sign someone back in, e.g. after a lost phone. It is in the family's history. */
export async function issueCode(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const sql = c.get("sql");
  const { target } = await load(sql, m.familyId, c.req.param("userId") ?? "");
  if (!canIssueSigninCode(m, m.userId, target)) throw new HttpError(403, "forbidden");
  // A code opens the whole account. One family's parent must not reach into another family.
  const [elsewhere] = await sql`
    select 1 from family_members
    where user_id = ${target.userId} and family_id <> ${m.familyId} and status = 'active'`;
  if (elsewhere) throw new HttpError(409, "other_families");
  const code = await createSigninCode(sql, target.userId, m.userId, m.familyId);
  return c.json({ code }, 201);
}
