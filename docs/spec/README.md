# Family routine tracker: implementation spec

This folder is the full specification for building the family routine tracker, a Greek-language web app (PWA) where parents, grandparents and teachers log a preschooler's day: wake-up, sleep, 5 meals, snacks and activities, with one tap per entry. Self-hosted by the owner (plain Postgres + a small Node API server, no third-party backend) for their own family and a handful of invited friends — not a product other families sign up to on their own.

It is written for an AI coding agent (Claude Sonnet) or a developer. Read the files in order. Everything needed to build Phase 1 and Phase 2 is here. Phase 3 is described so the architecture doesn't block it.

**History:** the spec was originally written around Supabase Cloud as the backend. That was replaced on 2026-12-12 (before any backend milestone shipped) with a self-hosted design, to keep the deployment simple and to avoid an external dependency and recurring cost that a few-friends app doesn't need. See `docs/decisions.md` for the reasoning and `15-security-review.md` §2 for exactly what changed. The spec files below already reflect the self-hosted design.

## Files

| File | What it covers |
|---|---|
| `../../CLAUDE.md` | Rules for the coding agent (at the repository root). |
| `01-product.md` | Goals, users, scope, phases, non-goals |
| `02-architecture.md` | Tech stack (self-hosted Postgres + Node/Hono API server), project structure, environments |
| `03-data-model.md` | Database schema (SQL); permissions are enforced in code, not in the database |
| `04-accounts-and-families.md` | Sign-in by invite link and device codes (no email), creating a family, children, members, roles, invites, ownership, leaving, deletion |
| `05-trackers-and-logging.md` | Built-in trackers, fields, meal slots, one-tap logging, sheets, timers, duplicates, the "child day" |
| `06-sync-and-offline.md` | Local-first storage, outbox, a lightweight Server-Sent Events signal, conflict rules |
| `07-screens.md` | Every screen and route, layout, components, states |
| `08-design-system.md` | Colours, type, spacing, components, accessibility |
| `09-school-mode.md` | Teacher role: a family member with a grant, invited individually; bulk entry |
| `10-insights-and-export.md` | Group-by query builder, charts, CSV/XLSX/JSON/PDF export |
| `11-pwa-and-notifications.md` | Manifest, service worker, install guide, push reminders |
| `12-i18n-greek.md` | Greek copy rules and the starting `el.json` string catalogue |
| `13-security-privacy.md` | Child data, permissions, audit, deletion — proportionate to a few-friends, self-hosted app |
| `14-build-plan.md` | Ordered milestones with tasks and acceptance criteria |
| `15-security-review.md` | Threat model and the findings' disposition against the self-hosted design: kept, changed, dropped, new. Overrides earlier files where they differ. |
| `16-therapy-support.md` | Phase 3: specialists (occupational, speech, psychology, special education, physio), goals, home exercises, observation packs, session notes, reports, consent, SEC-44 to SEC-50 |
| `i18n/el.json` | Starting Greek string catalogue (copy to `src/i18n/el.json`) |
| `design/reference.html` | The visual design (open in a browser). Screens there are the source of truth for look and copy. |

## How to use this with Sonnet

This repository is already laid out: `CLAUDE.md` at the root, this spec in `docs/spec/`, and `docs/decisions.md` for decisions made during the build.

1. Open Claude Code (Sonnet) in the repository root.
2. Ask: "Read docs/spec/README.md and docs/spec/14-build-plan.md, then implement milestone M0. Stop when its acceptance criteria pass."
3. Review, then continue one milestone at a time (M1, M2, …). Each milestone is small enough to review in one sitting.
4. When something in the spec is ambiguous, Sonnet should choose the option that keeps entry fastest and data safest, write the decision in `docs/decisions.md`, and carry on.

## Decisions already made by the owner

- For the owner's own family and a handful of invited friends — self-hosted, not a product other families sign up to on their own.
- Self-hosted on the owner's own server: plain Postgres, no Supabase or other managed backend.
- Interface language: Greek (English added later through the same translation files).
- Day-one trackers: wake-up, sleep, at least 5 meals (Πρωινό, Δεκατιανό, Μεσημεριανό, Απογευματινό, Βραδινό), snacks (extra, any number per day), activities. Optional trackers suggested by design: mood, rest/nap, toilet, teeth, health, water.
- Teachers log entries (not only notes), as an invited family member with a grant.
- Phase 3 adds support for the child's therapists (occupational, speech and similar), as invited family members with a grant (file 16).
- Website that installs as an app (PWA), works on iPhone, Android and desktop.
- Data export and group-by-attribute analytics are core, and export is always free.
