# 15. Security review

Original review done 12 December 2026, before implementation, against a Supabase-Cloud-backed design for a product other families and kindergartens might join. On the same day, the owner decided instead to self-host on their own server, plain Postgres, for their own family and a handful of invited friends. This file is the result of re-reviewing against that decision. **Where this file conflicts with an earlier spec file, this file wins.**

Severity: **Critical** = a stranger or a low-privilege member can read or change another family's data or take over a family. **High** = privilege escalation inside a family, or a likely data leak. **Medium** = needs unusual conditions or has limited impact. **Low** = hardening.

## 1. Threat model

### What we protect
1. Children's data: names, photos, routines, location pattern, health-like data (toilet, illness, medicine, mood — GDPR Article 9 territory even for a small, private deployment).
2. Family membership and roles (who can see a child).
3. Accounts (now: possession of a signed-in device, or an unused invite/sign-in-code token).
4. The server the app runs on.

### Who might attack
| Actor | Realistic goal |
|---|---|
| Stranger on the internet | Read any child's data, take over the server, abuse it as a stepping stone to the server's other apps |
| Someone who gets hold of an invite or sign-in code | Join a family, or sign in as someone else |
| A legitimate low-privilege member (grandparent, removed member, ex-partner) | See more than allowed, keep access after removal, falsify entries |
| A malicious or buggy client | Call the API with forged ids or fields it shouldn't control |
| Anyone who can read a device | Read cached data on a shared or lost phone |

There is deliberately no "fake teacher" or "public sign-up abuse" row any more — there is no public sign-up at all, and a teacher is invited individually by a parent who knows them (file 09).

### Trust boundaries — how this changed

**The old boundary:** the Supabase anon key was public, so any signed-in browser could call every table and function directly through PostgREST. Every rule had to live in Postgres (RLS, grants, triggers) because the browser could bypass the UI entirely and still reach the database.

**The new boundary:** Postgres is never reachable from outside the `app` container (confirmed by `run.sh`'s confinement proof at every deploy). **The only thing a browser, honest or malicious, can ever reach is the route table in `server/routes.ts`.** The browser is still fully untrusted — it can send any body, any ids, any `Origin` — so every route still has to check the caller's session, their membership, and validate their input, exactly as carefully as before. What's different is *where* that enforcement lives (application code, checked by route-table and role-matrix tests) rather than *how many layers* of it there are (previously: RLS, grants, triggers and client checks, each a chance to forget one).

If the `app` container itself were ever compromised, the attacker has the database credentials — contained by: the firewall allowing no outbound connections except `app`→`db` (so nothing reachable from inside even helps an attacker get data out except through normal HTTP responses), a read-only filesystem, a non-superuser database role, and a small, deliberately short dependency list.

## 2. Findings: disposition against the self-hosted design

### Kept — still worth doing at this scale

| # | What | How it's done now |
|---|---|---|
| SEC-03 | A client can't grant itself ownership or move a child between families. | `zod .strict()` schemas on every update endpoint list only the fields a client may send; `family_id`, `logged_by`, `created_at`, `source`, `id` are never accepted from a request body. The composite FK `entries(child_id, family_id) → children(id, family_id)` makes a mismatched pair a database error, not just a missed check. |
| SEC-04 | Entry attribution can't be forged. | `logged_by` is always taken from the session, never the request body; the same `.strict()` schemas as above. |
| SEC-06 | Unbounded input sizes (cost and abuse). | `zod` limits on every field; CHECK constraints as a second net (`attrs` ≤ 4096 bytes, `note` ≤ 1000 chars); batches capped at 50 entries; per-route body size limits (64 KB default, 256 KB for the entry batch, 3 MB for a photo upload). |
| SEC-07 | Race on single-use invites. | One atomic `update … where used_at is null … returning *`; only a returned row counts as success. |
| SEC-08 | Open redirect after sign-in. | Redirects accepted only as same-origin paths starting with `/` and not `//`. |
| SEC-12 | Invite tokens leaking through logs/history/Referer. | Token stays in the URL fragment, never sent to the server in the path; `Referrer-Policy: no-referrer` app-wide. Every invite is single-use, so there is no "multi-use link, approve the joiner later" step needed at all. |
| SEC-13 / SEC-35 | Visibility into membership changes; audit log integrity. | `audit_log` rows are written inside the same transaction as the change they record, by the one function that makes that change — never from a client-writable endpoint. |
| SEC-14 | Removed members keep what's already on their device. | The client wipes a family's local Dexie data on any 403/404 for that family. Documented honestly in the removal confirmation screen (what's already been seen may still be on their device). |
| SEC-15 | Client-controlled clocks winning forever. | The entry batch endpoint clamps any field clock more than 2 minutes ahead of server time. |
| SEC-21 | Teachers backdating into outside their grant. | `shared/policy.ts`'s `canCreateEntry` checks both "now" and the entry's `start_at` against the grant window, in the family's time zone — used from M12. |
| SEC-23 | CSV/Excel formula injection. | Any cell starting with `=`, `+`, `-`, `@`, tab or CR is prefixed with `'`; XLSX writes user text as string cells only. Unit-tested with these payloads. |
| SEC-25 | Cross-site scripting through user text. | React text nodes only; `dangerouslySetInnerHTML` is already banned by an ESLint rule (in place since M0). |
| SEC-26 | Photos. | Re-encoded client-side (strips EXIF/GPS) before upload; the server checks the JPEG magic bytes; served only after the same `canSeeChild` check as any other read; not cached beyond 7 days; signed with no separate token — the session cookie is enough, since serving is same-origin. |
| SEC-27 | URL-triggered logging (`?log=`). | Unchanged: honoured only in standalone display mode with `source=shortcut`. |
| SEC-29 | Unencrypted local data and sessions. | Dexie keyed by user, wiped on sign-out. The session itself moved from a bearer token in `localStorage` (Supabase's default) to an `HttpOnly` cookie — strictly better, since page script can no longer read it at all. |
| SEC-30 | Supply chain. | Lockfile committed, `npm ci` in CI, `npm audit --audit-level=high` in CI (add `npm audit signatures`), few runtime dependencies (`hono`, `postgres`, `zod` on the server — no ORM, no ws library, no ferried ids), GitHub Actions pinned to commit SHAs. |

### Changed — same concern, different mechanism

| # | What changed |
|---|---|
| SEC-10 (sessions on shared devices) | No shared-tablet "wipe on tab close" mode (there's no kindergarten tablet any more). Device list and "sign out everywhere" in `/me` cover the realistic case (a lost phone). |
| SEC-11 (single factor) | The factor is now "a device that's already signed in," not an email inbox. A sign-in code made for someone else by an owner/parent is written to the audit log, so it's visible if misused. |
| SEC-18 / SEC-19 / SEC-20 / SEC-22 (school-mode specific) | A teacher is a family member invited individually by someone who knows them, not a stranger who created a public class. The grant lives on `family_members`, editable only by owner/parent, in the family's own time zone — there's no separate `classes.timezone` a teacher could ever control. |

### Dropped — the thing they protected against no longer exists

| # | Why it's gone |
|---|---|
| SEC-01, SEC-02 | No PostgREST, no public anon key, no database views exposed as an API — there is nothing for a `security definer` function or a view to leak through. |
| SEC-05 | No 30-day deletion grace period; family deletion is immediate, so there's no "pending deletion but still readable" window. |
| SEC-09 | No email sign-in at all, so no email-bombing or OTP-guessing surface. |
| SEC-16, SEC-17 | No Supabase Realtime; the SSE stream (file 06) carries no row data at all, only "go pull," so there is nothing for a DELETE event to leak and no per-subscriber RLS evaluation cost. |
| SEC-24 | No read-only share links. |
| SEC-31 | No edge functions, no service-role key anywhere near the client. |
| SEC-33 | No DPIA, no second controller, no school as a separate data processor (file 13). |
| File 15 §4, original test 7 (Supabase Security Advisor) | Nothing Supabase to run an advisor against. |

### New — specific to the self-hosted design

| # | Severity | Finding | Fix |
|---|---|---|---|
| SEC-36 | High | Session cookie handling. | `__Host-cm`, 32 random bytes, `HttpOnly; Secure; SameSite=Strict; Path=/`; only its SHA-256 hash is ever stored server-side. In development/e2e (plain HTTP origin) the cookie is `cm` without `Secure`, never in production. |
| SEC-37 | High | Cross-site request forgery, now that there's no separate API key check. | Every non-`GET` request must have an `Origin` header matching `DOMAIN`; a mismatch is a 403. `SameSite=Strict` on the session cookie is the first line of defence; the origin check is the second, since some old browsers and some proxies don't send `SameSite` reliably. Request bodies are JSON-only (the one exception, the photo upload, requires exactly `Content-Type: image/jpeg`), which also rules out classic HTML-form CSRF. |
| SEC-38 | High | A route added later without a permission check. | `server/routes.ts` is one table, closed by default (`guard: 'public' \| 'user' \| 'member'`, defaulting to `'user'`); a test (`routes.test.ts`) asserts every route not explicitly listed as `public` returns 401 without a session, and every `member` route returns 404 (not 403, so family ids aren't probeable) for someone who isn't a member of that family. |
| SEC-39 | Medium | Invite and sign-in-code guessing. | `/api/auth/*` and `/api/invites/*accept` are rate-limited to 10 requests/minute per IP (IPv6 counted by /64, address taken from `X-Forwarded-For` as set by the trusted Caddy in front); across all callers, 30 failed sign-in codes in an hour pauses code sign-in for the rest of that hour. Kept in memory — restarting the server resets the counters, which is an acceptable trade at this scale. |
| SEC-40 | Medium | Database hardening now that it's self-hosted instead of managed. | The app's own Postgres role is not a superuser, has a `statement_timeout`, and is the only role with login; the superuser is used only over the local socket for `pg_dump`/`pg_restore`. No `sql.unsafe()` outside the migration runner (an ESLint rule enforces this). Postgres itself is never published to the host. |
| SEC-41 | Medium | Container confinement actually holding. | `run.sh`'s `check_confined` step proves, from inside the `app` container on every deploy, that it can reach `db:5432` and, outside, nothing but HTTPS on public addresses (opened at M13 for Web Push; not the server, not DNS or any other port); if that check fails, the container is deleted rather than left running half-open. Each container gets only the secrets it needs, passed by name in `docker-compose.yml`, never a blanket `env_file`. |
| SEC-42 | Medium | Backups are also an attack surface and a single point of failure. | Nightly `pg_dump` and a tar of the photos volume, both encrypted with `age` to a key the owner holds (not on the server), 30 kept. A restore drill is a required acceptance criterion at M7, not just a script nobody has run. |
| SEC-43 | Low | Logs leaking entry contents or secrets. | Request logs record method, route pattern, status and duration only — never bodies, cookies, tokens or codes. Invite and sign-in tokens never appear in a URL path or query string (fragment or POST body only), so they can't land in an access log by accident. |

## 3. What's already good

- A single, small dependency list on the server (`hono`, `postgres`, `zod`, and `web-push` from M13), bundled with esbuild — nothing left in the runtime image to misuse (no npm, no shell).
- Soft deletes plus `entry_history` make tampering visible and reversible, same as the original design.
- Everything the app does happens on infrastructure the owner runs and already understands (a standard Caddy, firewall and backup pattern).
- No third-party analytics, no advertising, no data leaving the owner's own server except encrypted backups and, from M13, Web Push payloads containing only reminder text.

## 4. Security tests to add (CI)

1. **Route-table test**: for every route in `server/routes.ts` not marked `public`, a request with no session cookie gets 401; for every `member` route, a request from a signed-in stranger (not a member of that family) gets 404.
2. **Origin test**: every non-`GET` route gets 403 when `Origin` doesn't match `DOMAIN`.
3. **Role-matrix test** (Vitest, through Hono's `app.request()`, against a real seeded Postgres): for each role in file 04 × each route × method, the expected status. Includes: stranger, removed member, grandparent outside their history window, teacher (in window, out of window, wrong tracker, grant without home summary, past `valid_until`).
4. **Forgery tests**: insert an entry with someone else's `logged_by`; try to change `child_id`/`family_id` on update; try to set a `family_members.role` to `owner` through a member-edit endpoint; a far-future field clock.
5. **Invite/code tests**: concurrent accept of one invite (exactly one succeeds); expired/used/revoked all return the same error; a sign-in code works once and then fails.
6. **Export tests**: formula-injection payloads are neutralised in CSV and XLSX.
7. **Web tests**: open redirect rejected; `?log=` ignored outside a standalone shortcut; security headers present on the live deployment (curl check against the real site).
8. **Confinement proof**: `run.sh`'s `check_confined` step, run as part of every deploy (not just CI) — see SEC-41.

## 5. Summary for the build

Before M1 is accepted: the deployment-skeleton items (SEC-40, 41) and the confinement proof.
Before M2: SEC-03, 04, 06, 07, 08, 12, 13, 35, 36, 37, 38, 39 and tests 1–5.
Before M4: SEC-14, 15.
Before M6: SEC-26.
Before M7 (first real use, `ALLOW_FROM` cleared): SEC-10, 23, 25, 29, 30, 42, 43 and tests 6–7.
Phase 2: SEC-11, 18–22 (M12).
Phase 3 therapy support: SEC-44 to SEC-50, defined in `16-therapy-support.md` (M15–M18).
