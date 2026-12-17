# CLAUDE.md

Project: family routine tracker. A Greek-language PWA for logging a preschooler's day with one tap per entry. Self-hosted (plain Postgres + a small Node API server, no third-party backend) for the owner's family and a few invited friends — not a product other families sign up to. The full spec is in `docs/spec/`. Read `docs/spec/README.md` first, then the files relevant to your task.

## Rules

- Work one milestone from `docs/spec/14-build-plan.md` at a time. Finish its acceptance criteria before starting the next.
- The UI is in Greek. Never hard-code user-facing strings: add them to `src/i18n/el.json` (and the same key to `en.json` with an English value).
- Every user action that creates data must work offline and must save locally before any network call. See `06-sync-and-offline.md`.
- Logging must never open a form before saving. A tap saves first; then the details sheet opens by itself on the saved entry (file 05). The only exception is the activity list: choosing or naming an activity is the tap that saves.
- Security: `docs/spec/15-security-review.md` overrides other spec files. Implement the SEC items listed for each milestone and their tests. The browser is untrusted: Postgres is never reachable from outside the app's own server, so every permission check lives once, in `shared/policy.ts` and `server/access.ts`, enforced on every route in `server/routes.ts` — never only in React, and never assumed from a database constraint alone.
- `server/routes.ts` is closed by default: a new route needs an explicit `guard`. Write SQL only as `postgres.js` tagged-template queries; never `sql.unsafe(...)` outside `server/migrate.ts`. Never give the client a way to set `family_id`, `logged_by`, `created_at`, `source` or `id` on a write.
- Times are stored as UTC `timestamptz`; display in the family's time zone (default `Europe/Athens`). Use 24-hour time and Monday-first weeks.
- Keep components small. Use the design tokens in `src/styles/tokens.css`; do not invent new colours.
- Tests: unit tests for pure logic (child-day calculation, suggestions, duplicate detection, merge rules, export) and Playwright tests for the main flows listed in the build plan. Server-side tests run against a real Postgres (started by `npm run dev:db` locally, a service container in CI). Run the tests for what you changed before finishing.
- Record any decision the spec doesn't cover in `docs/decisions.md` (date, decision, reason).
- Don't add analytics, ads or third-party trackers. Don't send child data to any service other than this app's own database and its own `photos` volume.

## Commands

- `npm run dev:db`: start a local Postgres only (Docker), published on `127.0.0.1:54329`.
- `npm run dev:server`: run the API server locally against it, with `--watch`.
- `npm run dev`: Vite dev server (proxies `/api` to the local server above).
- `npm run build` / `npm run preview`: production build (client + bundled server) and a local preview of it.
- `npm run test`: unit tests (Vitest; `web` and `server` projects — the `server` project needs `dev:db` running).
- `npm run e2e`: Playwright tests (builds and runs the real server first).
- `npm run lint` / `npm run typecheck`
- `node dist/server.js migrate`: apply pending migrations by hand (`serve` also does this on start).
- On the server: `./install.sh` (first time) / `git pull && ./run.sh` (every update) — see `DEPLOY.md`.
