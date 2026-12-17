# 02. Architecture

Self-hosted on the owner's own server. No third-party backend service: everything the app needs is two containers the owner runs themselves.

## Stack

| Concern | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) everywhere | One language front to back |
| UI | React + Vite | Already built in M0; no reason to change it |
| Routing | React Router | Plain client-side routes |
| PWA | `vite-plugin-pwa` (Workbox) | Already built in M0 |
| Local storage | Dexie (IndexedDB) | Local-first entries and outbox; unchanged from the original design |
| Server state (non-entry data) | TanStack Query | Caching and refetching families, members, children, settings |
| UI state | Zustand | Sheets, toasts, current child |
| Server | Node 24, `hono` for the HTTP app, `postgres` (postgres.js) for the database, `zod` for validation | A handful of pure-JS dependencies, bundled with esbuild into one `dist/server.js`; no framework to patch, no PostgREST, no Auth service |
| Database | Postgres 17, one container, not exposed to the host | Plain SQL, no row-level security — permissions are code (see file 04) |
| Realtime | Server-Sent Events (`GET /api/events`) carrying only "something changed in family F"; the client then pulls | Much lighter than a logical-replication-based realtime service, and all the data stays behind the same permission checks as a normal read |
| i18n | i18next + react-i18next, Greek default | Unchanged (file 12) |
| Dates | `date-fns` + `@date-fns/tz` | Unchanged |
| Charts | Plain HTML/CSS bars + a small SVG line chart; no heavy chart library | Unchanged |
| Export | CSV hand-written; XLSX with `exceljs`; JSON native; PDF via a print-styled route | Unchanged |
| Push (Phase 2) | Web Push with VAPID, sent by an in-process scheduler (`setInterval`, no cron service) | No edge functions or `pg_cron` to run it |
| Tests | Vitest (two projects: `web` and `server`), Playwright | Server tests run against a real Postgres, started by CI as a service container |
| Hosting | The owner's own server, behind the Caddy already running there | One import line in that Caddy's config |

Use current stable versions of all packages at the time of implementation.

## Why not Supabase

The original plan used Supabase Cloud (managed Postgres, Auth, Realtime, Storage, Edge Functions) so that every permission rule could be enforced once, in Postgres row-level security, and trusted even if the browser called the database directly through a public key. That design made sense for a product meant for other families and kindergartens to sign up to.

The product is now for the owner's own family and a couple of friends, self-hosted on infrastructure the owner runs. Supabase Cloud would be a recurring bill and an external dependency for a problem the owner can solve with one more small container; self-hosting the *full* Supabase stack (Postgres + GoTrue + PostgREST + Realtime + Storage, around eight containers) would be heavier than the whole rest of this app, for no benefit at this scale. Plain Postgres reached only by the app's own server is simpler and has a smaller attack surface: nothing public ever talks to the database directly. See `docs/decisions.md` for the date this was decided.

## Project structure

```
/
├─ CLAUDE.md
├─ docs/spec/…            (this folder)
├─ docs/decisions.md
├─ shared/                 pure TypeScript used by both the server and the browser:
│  │                       merge.ts, hlc.ts, trackers.ts, policy.ts, schemas.ts (zod), childDay.ts
├─ server/
│  ├─ index.ts             subcommands: serve | migrate | new-family-link [--if-none] |
│  │                        signin-code --user <id> | healthcheck | probe <server-ip>
│  ├─ app.ts                Hono app and middleware (headers, origin check, body limits, session, logging)
│  ├─ routes.ts             the one table of every URL, closed by default (file 04)
│  ├─ db.ts, migrate.ts, migrations/0001_init.sql, …
│  ├─ auth.ts, access.ts, limiter.ts, events.ts (the SSE hub)
│  ├─ families.ts, members.ts, children.ts, entries.ts, photos.ts, static.ts
│  └─ *.test.ts
├─ deploy/
│  ├─ Caddyfile, firewall.nft, child-monitor-firewall.service
│  ├─ db-init.sh            creates the app's own, non-superuser database role
│  └─ backup.sh, child-monitor-backup.service, child-monitor-backup.timer
├─ public/                 (icons, manifest assets, apple-touch-icon)
├─ src/
│  ├─ app/, features/, trackers/ (re-exports `shared/trackers.ts`), sync/ (Dexie db, outbox, SSE subscriber, merge)
│  ├─ lib/                 api.ts (the fetch wrapper that replaces supabase.ts), time, child-day, ids, permissions
│  ├─ i18n/, styles/, components/
├─ scripts/build-server.mjs
├─ Dockerfile, docker-compose.yml, compose.dev.yml, .dockerignore
├─ install.sh, run.sh, uninstall.sh, DEPLOY.md, SECURITY.md
└─ tests/e2e/
```

## Environments

- **Local**: `npm run dev:db` (Postgres only, via `compose.dev.yml`, published on `127.0.0.1:54329`), `npm run dev:server` (the API on `127.0.0.1:8080`), `npm run dev` (Vite, proxying `/api` to the server). A demo-data command (`seed-demo`) is planned but not built.
- **Production**: the owner's server. One Docker Compose project (`child-monitor`), two containers (`app`, `db`), deployed with `./install.sh` once and `git pull && ./run.sh` to update. See `DEPLOY.md`.
- There is no separate preview environment at this scale; `ALLOW_FROM` in `.env` restricts the live site to a private network while a milestone is being built, and is cleared (`./install.sh --reconfigure`) at M7.

Environment variables: `DOMAIN`, `APP_PORT`, `ALLOW_FROM`, `DB_PASSWORD`, `DB_ADMIN_PASSWORD` (all in `.env`, root-only, never in git); `AGE_RECIPIENT` and optionally `BACKUP_RCLONE_REMOTE` for backups. The frontend needs no build-time environment variables at all — the API is always same-origin.

## Key flows at a glance

```
tap tile ──► create entry in Dexie (uuid v7 id, status=pending) ──► UI updates instantly
         └─► outbox worker ──► POST /api/families/:fid/entries/batch ──► status=synced
other device ◄── GET /api/events (SSE: "family F's entries changed") ◄── client pulls ◄──┘
```

Everything else (families, members, children, settings) goes through TanStack Query directly to the API, cached in IndexedDB for offline reading. Only entries and timers are writable offline.
