// Single-use invite links (docs/spec/04; SEC-07, SEC-12).
import type { Context } from "hono";
import type postgres from "postgres";
import type { Accepted, CreatedInvite, InvitePreview, PendingInvite } from "../shared/api.ts";
import { canGrantChildren, canInviteRole } from "../shared/policy.ts";
import { acceptInviteSchema, createInviteSchema, previewInviteSchema } from "../shared/schemas.ts";
import { loadMembership, requireAction, todayIn } from "./access.ts";
import { audit } from "./audit.ts";
import { authenticate, startSession } from "./auth.ts";
import type { Sql } from "./db.ts";
import { body, HttpError, isUuid } from "./http.ts";
import { hashToken, newToken } from "./tokens.ts";
import type { AppEnv } from "./types.ts";

/** Token colours from src/styles/tokens.css; one is picked for each new account. */
const AVATAR_COLORS = ["#2747b8", "#6a5ae0", "#ff7a45", "#2fa84f", "#e5559a", "#2e96f0", "#13a89e"];
const OWNER_LINK_DAYS = 7;

/** One answer for unknown, expired, used and revoked alike. */
const gone = () => new HttpError(410, "invite_invalid");

export const inviteUrl = (origin: string, token: string) => `${origin}/join#${token}`;

export async function createInvite(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "invite");
  const input = await body(c, createInviteSchema);
  if (!canInviteRole(m, input.role) || !canGrantChildren(m, input.childIds)) {
    throw new HttpError(403, "forbidden");
  }
  if (input.role === "parent" && input.historyDays !== null) throw new HttpError(400, "invalid");
  // A grant that has already ended would make a member who can do nothing.
  const grant = input.grant ?? null;
  if (grant?.valid_until && grant.valid_until < todayIn(m.timezone)) {
    throw new HttpError(400, "invalid");
  }

  const sql = c.get("sql");
  const childIds = input.childIds && [...new Set(input.childIds)];
  if (childIds) {
    const [n] = await sql`
      select count(*)::int as n from children
      where family_id = ${m.familyId} and id in ${sql(childIds)}`;
    if (n!.n !== childIds.length) throw new HttpError(400, "invalid");
  }

  const token = newToken();
  const row = await sql.begin(async (tx: postgres.TransactionSql) => {
    const [invite] = await tx`
      insert into invites
        (family_id, token_hash, role, label, child_ids, history_days, "grant", expires_at,
         created_by)
      values (${m.familyId}, ${hashToken(token)}, ${input.role}, ${input.label},
              ${childIds}, ${input.historyDays}, ${grant ? tx.json(grant) : null},
              now() + make_interval(hours => ${input.expiresInHours}), ${m.userId})
      returning id, expires_at`;
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "invite.created",
      target: invite!.id as string,
      // For a specialist the consent and the exact grant are on record (SEC-45).
      meta: {
        role: input.role,
        childIds,
        historyDays: input.historyDays,
        grant,
        ...(input.role === "specialist" ? { consent: true } : {}),
      },
    });
    return invite!;
  });

  c.get("events").notify(m.familyId, "family");
  return c.json(
    {
      id: row.id,
      url: inviteUrl(c.get("config").origin, token),
      expiresAt: (row.expires_at as Date).toISOString(),
    } satisfies CreatedInvite,
    201,
  );
}

export async function listInvites(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "invite");
  const rows = await c.get("sql")`
    select id, role, label, child_ids, expires_at from invites
    where family_id = ${m.familyId} and used_at is null and revoked_at is null
      and expires_at > now()
    order by created_at desc`;
  return c.json(
    rows
      .filter((r) => canGrantChildren(m, r.child_ids as string[] | null))
      .map((r): PendingInvite => ({
        id: r.id,
        role: r.role,
        label: r.label,
        expiresAt: (r.expires_at as Date).toISOString(),
      })),
  );
}

export async function revokeInvite(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "invite");
  const id = c.req.param("inviteId") ?? "";
  if (!isUuid(id)) throw new HttpError(404, "not_found");

  await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    // family_id in the WHERE is what stops one family revoking another's invite by id.
    const [invite] = await tx`
      select child_ids from invites
      where id = ${id} and family_id = ${m.familyId} and used_at is null and revoked_at is null
      for update`;
    if (!invite || !canGrantChildren(m, invite.child_ids as string[] | null)) {
      throw new HttpError(404, "not_found");
    }
    await tx`update invites set revoked_at = now() where id = ${id}`;
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "invite.revoked",
      target: id,
    });
  });
  c.get("events").notify(m.familyId, "family");
  return c.json({ ok: true });
}

export async function previewInvite(c: Context<AppEnv>): Promise<Response> {
  const { token } = await body(c, previewInviteSchema);
  const sql = c.get("sql");
  const [invite] = await sql`
    select i.family_id, i.role, i.label, i.child_ids, f.name as family_name,
           u.display_name as inviter_name
    from invites i
    left join families f on f.id = i.family_id
    left join users u on u.id = i.created_by
    where i.token_hash = ${hashToken(token)} and i.used_at is null and i.revoked_at is null
      and i.expires_at > now()`;
  if (!invite) throw gone();

  const childIds = invite.child_ids as string[] | null;
  const children = invite.family_id
    ? await sql`
        select id, name from children
        where family_id = ${invite.family_id} and archived_at is null
        order by sort_order, created_at`
    : [];

  return c.json({
    kind: invite.family_id ? "family" : "new_family",
    role: invite.role,
    label: invite.label,
    familyName: invite.family_name,
    inviterName: invite.inviter_name,
    childNames: children
      .filter((ch) => !childIds || childIds.includes(ch.id as string))
      .map((ch) => ch.name as string),
  } satisfies InvitePreview);
}

export async function acceptInvite(c: Context<AppEnv>): Promise<Response> {
  const input = await body(c, acceptInviteSchema);
  const session = await authenticate(c);
  if (!session && !input.name) throw new HttpError(400, "name_required");
  const sql = c.get("sql");
  const tokenHash = hashToken(input.token);

  // Opening a link for a family you already belong to must neither use it up nor change your role.
  if (session) {
    const [own] = await sql`
      select family_id from invites
      where token_hash = ${tokenHash} and used_at is null and revoked_at is null
        and expires_at > now() and family_id is not null`;
    if (own && (await loadMembership(sql, session.userId, own.family_id as string))) {
      await sql`update users set last_family_id = ${own.family_id} where id = ${session.userId}`;
      return c.json({ familyId: own.family_id as string } satisfies Accepted);
    }
  }

  const result = await sql.begin(async (tx: postgres.TransactionSql) => {
    // SEC-07: the row lock makes a second caller wait, then match nothing.
    const [invite] = await tx`
      update invites set used_at = now()
      where token_hash = ${tokenHash} and used_at is null and revoked_at is null
        and expires_at > now()
      returning id, family_id, role, label, child_ids, history_days, "grant", created_by`;
    if (!invite) throw gone();

    let userId = session?.userId;
    if (!userId) {
      const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)]!;
      const [user] = await tx`
        insert into users (display_name, color) values (${input.name!}, ${color}) returning id`;
      userId = user!.id as string;
    }
    await tx`update invites set used_by = ${userId} where id = ${invite.id}`;

    const familyId = invite.family_id as string | null;
    if (familyId) {
      // A removed or departed member who is invited again gets exactly what the new invite says.
      await tx`
        insert into family_members
          (family_id, user_id, role, label, child_ids, history_days, "grant", invited_by)
        values (${familyId}, ${userId}, ${invite.role}, ${invite.label}, ${invite.child_ids},
                ${invite.history_days}, ${invite.grant ? tx.json(invite.grant) : null}, ${invite.created_by})
        on conflict (family_id, user_id) do update set
          role = excluded.role, label = excluded.label, child_ids = excluded.child_ids,
          history_days = excluded.history_days, "grant" = excluded."grant",
          invited_by = excluded.invited_by, joined_at = now(), status = 'active'
        where family_members.status <> 'active' or family_members."grant" is not null`;
      await tx`update users set last_family_id = ${familyId} where id = ${userId}`;
      // Whoever opened another of their devices for one family must not get this one with it.
      if (session) {
        await tx`
          delete from sessions
          where user_id = ${userId} and issued_by is not null
            and token_hash <> ${session.tokenHash}`;
      }
      await audit(tx, {
        familyId,
        actor: userId,
        action: "member.joined",
        target: userId,
        meta: { role: invite.role as string, invite: invite.id as string },
      });
    } else {
      await audit(tx, { actor: userId, action: "account.created", target: userId });
    }
    return { userId, familyId };
  });

  if (!session) await startSession(c, result.userId);
  if (result.familyId) c.get("events").notify(result.familyId, "family");
  return c.json({ familyId: result.familyId } satisfies Accepted);
}

/** The "create your own family" link (CLI only). Replaces any earlier unused one. */
export async function createOwnerLink(sql: Sql, origin: string): Promise<string> {
  const token = newToken();
  await sql.begin(async (tx: postgres.TransactionSql) => {
    await tx`
      update invites set revoked_at = now()
      where family_id is null and used_at is null and revoked_at is null`;
    await tx`
      insert into invites (token_hash, role, expires_at)
      values (${hashToken(token)}, 'owner', now() + make_interval(days => ${OWNER_LINK_DAYS}))`;
    await audit(tx, { action: "invite.created", meta: { role: "owner" } });
  });
  return inviteUrl(origin, token);
}
