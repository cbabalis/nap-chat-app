// Sessions and sign-in codes (docs/spec/04, SEC-36).
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type postgres from "postgres";
import { signInSchema } from "../shared/schemas.ts";
import { audit } from "./audit.ts";
import type { Config } from "./config.ts";
import type { Sql } from "./db.ts";
import { body, HttpError } from "./http.ts";
import { hashToken, newSigninCode, newToken } from "./tokens.ts";
import type { AppEnv, SessionUser } from "./types.ts";

const SESSION_DAYS = 365;
const CODE_MINUTES = 10;

export const cookieName = (config: Config) => (config.production ? "__Host-cm" : "cm");

function writeCookie(c: Context<AppEnv>, token: string): void {
  const config = c.get("config");
  setCookie(c, cookieName(config), token, {
    httpOnly: true,
    secure: config.production,
    sameSite: "Strict",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
}

/** A short, human description of the device, for the list in /me. */
function device(userAgent: string | undefined): string | null {
  if (!userAgent) return null;
  const os = /iPhone|iPad|Android|Windows|Mac OS X|Linux/.exec(userAgent)?.[0];
  const browser = /Edg|Firefox|Chrome|Safari/.exec(userAgent)?.[0];
  return [os, browser].filter(Boolean).join(" · ").slice(0, 80) || null;
}

export async function startSession(
  c: Context<AppEnv>,
  userId: string,
  /** Set when the code that opened it was made by someone else. */
  issuedBy: string | null = null,
): Promise<void> {
  const token = newToken();
  await c.get("sql")`
    insert into sessions (token_hash, user_id, device, issued_by)
    values (${hashToken(token)}, ${userId}, ${device(c.req.header("user-agent"))}, ${issuedBy})`;
  writeCookie(c, token);
}

export async function authenticate(c: Context<AppEnv>): Promise<SessionUser | null> {
  const token = getCookie(c, cookieName(c.get("config")));
  if (!token) return null;
  const sql = c.get("sql");
  const tokenHash = hashToken(token);
  const [row] = await sql`
    select s.user_id, s.issued_by, s.last_seen_at < now() - interval '1 day' as stale
    from sessions s join users u on u.id = s.user_id
    where s.token_hash = ${tokenHash} and u.deleted_at is null
      and s.last_seen_at > now() - make_interval(days => ${SESSION_DAYS})`;
  if (!row) return null;
  // "365 days of use": push both the server and the cookie expiry forward, at most daily.
  if (row.stale) {
    await sql`update sessions set last_seen_at = now() where token_hash = ${tokenHash}`;
    writeCookie(c, token);
  }
  return {
    userId: row.user_id as string,
    issuedBy: (row.issued_by as string | null) ?? null,
    tokenHash,
  };
}

/** Makes a single-use code for `userId`, replacing any earlier unused one. */
export async function createSigninCode(
  sql: Sql,
  userId: string,
  createdBy: string | null,
  /** So that a code made for someone else shows in that family's history. */
  familyId: string | null = null,
): Promise<string> {
  const code = newSigninCode();
  await sql.begin(async (tx: postgres.TransactionSql) => {
    await tx`delete from signin_codes where expires_at < now() or user_id = ${userId}`;
    await tx`
      insert into signin_codes (code_hash, user_id, created_by, expires_at)
      values (${hashToken(code)}, ${userId}, ${createdBy},
              now() + make_interval(mins => ${CODE_MINUTES}))`;
    await audit(tx, { familyId, actor: createdBy, action: "signin_code.created", target: userId });
  });
  return code;
}

export async function signInWithCode(c: Context<AppEnv>): Promise<Response> {
  const { code } = await body(c, signInSchema);
  const limiter = c.get("limiter");
  if (limiter.codesPaused()) throw new HttpError(429, "too_many");
  const sql = c.get("sql");
  const [row] = await sql`
    update signin_codes s set used_at = now()
    from users u
    where s.code_hash = ${hashToken(code)} and s.used_at is null and s.expires_at > now()
      and u.id = s.user_id and u.deleted_at is null
    returning s.user_id, s.created_by`;
  if (!row) {
    limiter.codeFailed();
    throw new HttpError(410, "bad_code");
  }
  const maker = row.created_by as string | null;
  await startSession(c, row.user_id as string, maker === row.user_id ? null : maker);
  return c.json({ ok: true });
}

export async function signOut(c: Context<AppEnv>): Promise<Response> {
  await c.get("sql")`delete from sessions where token_hash = ${c.get("user").tokenHash}`;
  const config = c.get("config");
  deleteCookie(c, cookieName(config), { path: "/", secure: config.production });
  return c.json({ ok: true });
}
