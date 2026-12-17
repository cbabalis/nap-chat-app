# Nap Chat

A Greek-language family app, installable on a phone like any app, for logging a young child's day with one tap per entry: waking up, sleep, meals, snacks, activities, mood, toilet, teeth and more. Parents, grandparents, a teacher and the child's therapists each see and log only what they are allowed to, and everything is shared live.

It is built to be **self-hosted** for one family and a few people they invite. It is not a service other families sign up to: there is no public sign-up, no analytics and no third-party backend. The child's data lives in a database on your own server.

## What it does

- **One tap, then details.** Every tile saves first and opens a details sheet afterwards, so logging stays fast. It works offline and syncs later.
- **A day from waking to waking.** A night is one sleep entry that the morning wake-up closes. Day and week views show meals, sleep and activities.
- **Roles.** Owner, parent, grandparent, teacher and specialist, each with a clear set of permissions that the server enforces on every request. Teachers and specialists get a time-limited grant that lists exactly what they may see.
- **Insights and export.** Ask questions such as "does he sleep less on Fridays?" and get an answer, then export everything as CSV, Excel, JSON or a printable summary.
- **Own trackers.** Make your own tracker with typed fields, or turn on a ready-made observation pack (speech, occupational therapy, behaviour).
- **Therapy support.** Specialists can set goals and home exercises, which show up on the parents' Today screen. They can also write session notes, and parents can leave them questions.
- **Reminders** by Web Push, "who is here now", and nightly encrypted backups.

The interface is in Greek. English strings exist for most of it and the text is kept in translation files, so adding a language means adding a file.

## Technology

React, TypeScript and Vite on the client, as an installable web app with local-first storage (Dexie) and an outbox that syncs. The server is Node with Hono, on plain PostgreSQL. Permissions live in one place in `shared/policy.ts` and `server/access.ts`. There is no row-level security and no external backend service. Tests are Vitest for units and the server, and Playwright for the main flows.

## Run it on your computer

You need Node 22 or later and Docker (only for the development database).

```sh
npm ci
npm run dev:db        # a throwaway Postgres on 127.0.0.1
npm run dev:server    # the API server, in one terminal
npm run dev           # the web app, in another
```

Open the address Vite prints. The first time, create a family with the one-time link that `node dist/server.js new-family-link` prints (after `npm run build`).

Other commands:

| Command                                | What it does                                           |
| -------------------------------------- | ------------------------------------------------------ |
| `npm test`                             | Unit and server tests (needs `npm run dev:db`)         |
| `npm run e2e`                          | Browser tests; builds and starts the real server first |
| `npm run lint` and `npm run typecheck` | Static checks                                          |
| `npm run build`                        | Production build of the client and the server          |

## Put it on a server

`DEPLOY.md` describes installing it on a Linux server that already runs Docker and Caddy: one `./install.sh` to set it up and `git pull && ./run.sh` to update. The app listens only on the loopback interface, Caddy provides HTTPS, the database is never published, and the containers are confined by firewall rules. Backups are encrypted with a key that never leaves your own computer.

## Security and privacy

The app holds data about a child, so it is built defensively: invite links and short device codes instead of passwords, every permission checked on the server, a strict Content-Security-Policy, rate limits, an audit log, and no analytics. `SECURITY.md` explains what is protected and how, and how to report a problem. Nothing in this repository is a secret: all addresses and keys in the documentation are placeholders, and real values live in a `.env` file that is never committed.

## Documentation

- [docs/spec/README.md](docs/spec/README.md): the full specification, in numbered files, from product goals to the data model and screens
- [docs/spec/14-build-plan.md](docs/spec/14-build-plan.md): the milestones and what each one delivered
- [docs/decisions.md](docs/decisions.md): decisions taken while building, with the reasons
- [docs/spec/design/reference.html](docs/spec/design/reference.html): the visual design, to open in a browser
- [CLAUDE.md](CLAUDE.md): working rules for an AI coding assistant on this repository

## Licence

MIT, see [LICENSE](LICENSE).
