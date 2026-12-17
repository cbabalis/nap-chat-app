# 13. Security and privacy

The app stores data about a young child, used by the owner's family and a small number of invited friends. Treat it as sensitive personal data, but proportionately: this is not a product other families sign up to. **The detailed security review with findings and their disposition is `15-security-review.md`; it overrides this file where they differ.**

## Principles

- Private by default. Data is visible only to invited members (file 04) — there is no public sign-up, no share links, no anonymous read path at all.
- No advertising, no third-party analytics or trackers, no selling or sharing data.
- Everything runs on the owner's own server, in a database that is never reachable from outside the app's own container.
- Export is always available and free; deletion is immediate (no 30-day grace period at this scale).

## What's deliberately *not* here, because the scale doesn't call for it

- No CAPTCHA (there's no public sign-up form to abuse).
- No DPIA or formal data-processing agreements (there's no second controller, no school, no processor besides the owner's own server provider).
- No multi-region hosting, no SLA, no incident-response runbook beyond "the owner has shell access to their own server."
- No GDPR self-service export/erasure UI beyond what's already in file 04 (export, account deletion) — appropriate for a handful of people the owner knows personally, not a public product.

If this project ever grows to serve people the owner doesn't know, file 15 §9 and `docs/decisions.md` record what was dropped and why, as a starting point for adding it back.

## Technical controls that do still matter

- The database is reachable only from the app's own container, over a private Docker network, never published to the host or the internet (`docker-compose.yml`, file 02).
- The app's database login is not a superuser and has a `statement_timeout`.
- Every permission rule from file 04 is enforced once, in `shared/policy.ts` and `server/access.ts`, on every route — tested with a role-matrix test (file 15 §4) rather than relying on the database to catch what the server forgot.
- Invite and sign-in tokens: random bytes, only SHA-256 hashes stored, expiry enforced server-side, rate-limited (file 15, SEC-39).
- Photos: re-encoded (and EXIF/GPS stripped) on the client before upload; served only after the same permission check as any other read; not cached beyond 7 days.
- Security headers and a strict Content Security Policy (file 15, SEC-28/SEC-37).
- Sign out clears that user's Dexie database.
- Nightly encrypted backups (`age`), tested by an actual restore drill at M7.


## Therapy data (Phase 3)

Goals, observations, practice notes and session notes are health data and the most sensitive data in the app. File 16 defines explicit consent per specialist, default-deny access, an access log parents can see (`specialist_views`), separation from teachers and grandparents, and findings SEC-44 to SEC-50.
