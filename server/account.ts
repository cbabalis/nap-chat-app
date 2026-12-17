// One's own account: name, devices, sign-in codes, deletion (docs/spec/04).
import type { Context } from "hono";
import { deleteCookie } from "hono/cookie";
import type postgres from "postgres";
import type { Device } from "../shared/api.ts";
import { updateMeSchema } from "../shared/schemas.ts";
import { loadMembership } from "./access.ts";
import { audit } from "./audit.ts";
import { cookieName, createSigninCode } from "./auth.ts";
import { body, HttpError } from "./http.ts";
import { revokeSessions, revokeTheirs } from "./members.ts";
import { photoDir } from "./photos.ts";
import { rm } from "node:fs/promises";
import type { AppEnv } from "./types.ts";

/** The name an account keeps after deletion, so that what it logged stays attributed (SEC-34). */
const FORMER = "Πρώην μέλος";

export async function updateMe(c: Context<AppEnv>): Promise<Response> {
  const input = await body(c, updateMeSchema);
  const { userId } = c.get("user");
  const sql = c.get("sql");
  if (input.lastFamilyId && !(await loadMembership(sql, userId, input.lastFamilyId))) {
    throw new HttpError(404, "not_found");
  }
  await sql`
    update users set
      display_name = coalesce(${input.displayName ?? null}, display_name),
      color = coalesce(${input.color ?? null}, color),
      simple_mode = coalesce(${input.simpleMode ?? null}, simple_mode),
      last_family_id = coalesce(${input.lastFamilyId ?? null}, last_family_id)
    where id = ${userId}`;
  return c.json({ ok: true });
}

/** A device is named by the hash of its session token, which cannot be turned back into it. */
export async function listDevices(c: Context<AppEnv>): Promise<Response> {
  const { userId, tokenHash } = c.get("user");
  const rows = await c.get("sql")`
    select encode(s.token_hash, 'hex') as id, s.device, s.last_seen_at, u.display_name as issuer
    from sessions s left join users u on u.id = s.issued_by
    where s.user_id = ${userId} order by s.last_seen_at desc`;
  return c.json(
    rows.map((r): Device => ({
      id: r.id,
      device: r.device,
      lastSeenAt: (r.last_seen_at as Date).toISOString(),
      current: r.id === tokenHash.toString("hex"),
      codeFrom: r.issuer,
    })),
  );
}

export async function signOutDevice(c: Context<AppEnv>): Promise<Response> {
  const id = c.req.param("deviceId") ?? "";
  if (!/^[0-9a-f]{64}$/.test(id)) throw new HttpError(404, "not_found");
  const rows = await c.get("sql")`
    delete from sessions
    where token_hash = ${Buffer.from(id, "hex")} and user_id = ${c.get("user").userId}
    returning 1`;
  if (rows.length === 0) throw new HttpError(404, "not_found");
  return c.json({ ok: true });
}

function forgetCookie(c: Context<AppEnv>) {
  const config = c.get("config");
  deleteCookie(c, cookieName(config), { path: "/", secure: config.production });
}

export async function signOutAll(c: Context<AppEnv>): Promise<Response> {
  await c.get("sql")`delete from sessions where user_id = ${c.get("user").userId}`;
  forgetCookie(c);
  return c.json({ ok: true });
}

export async function createMyCode(c: Context<AppEnv>): Promise<Response> {
  // A session that someone else opened passes that on: it cannot make itself a clean one.
  const { userId, issuedBy } = c.get("user");
  return c.json({ code: await createSigninCode(c.get("sql"), userId, issuedBy) }, 201);
}

export async function deleteAccount(c: Context<AppEnv>): Promise<Response> {
  const { userId } = c.get("user");
  const sql = c.get("sql");
  const emptied = await sql.begin(async (tx: postgres.TransactionSql) => {
    const mine = await tx`
      select family_id, role,
        (select count(*)::int from family_members o
         where o.family_id = m.family_id and o.status = 'active' and o.user_id <> ${userId}) as others
      from family_members m where user_id = ${userId} and status = 'active'`;
    // A family must not be left without someone in charge.
    if (mine.some((r) => r.role === "owner" && r.others > 0)) {
      throw new HttpError(409, "transfer_first");
    }
    const alone: string[] = [];
    for (const r of mine) {
      const familyId = r.family_id as string;
      await revokeTheirs(tx, familyId, userId);
      await revokeSessions(tx, familyId, userId);
      if (r.role === "owner") {
        // Nobody else is in it: the child's data would be left with no one to see or delete it.
        await audit(tx, { familyId, actor: userId, action: "family.deleted" });
        await tx`delete from families where id = ${familyId}`;
        alone.push(familyId);
      } else {
        await tx`
          update family_members set status = 'left'
          where family_id = ${familyId} and user_id = ${userId}`;
        await audit(tx, { familyId, actor: userId, action: "member.left", target: userId });
      }
    }
    await tx`delete from sessions where user_id = ${userId}`;
    await tx`delete from signin_codes where user_id = ${userId}`;
    await tx`
      update users set deleted_at = now(), display_name = ${FORMER}, last_family_id = null
      where id = ${userId}`;
    await audit(tx, { actor: userId, action: "account.deleted", target: userId });
    return alone;
  });
  for (const familyId of emptied) {
    await rm(photoDir(c.get("config").photosDir, familyId), { recursive: true, force: true });
  }
  forgetCookie(c);
  return c.json({ ok: true });
}
