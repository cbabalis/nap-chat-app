# 14. Build plan

Implement one milestone at a time. Each ends with its acceptance criteria passing and a short summary of what changed. Milestones M0–M7 are Phase 1 (usable by the family and a couple of friends). M8–M13 are Phase 2. M14+ is Phase 3.

Security: each milestone also includes the SEC items listed for it in `15-security-review.md` §5 (and, for Phase 3 therapy support, SEC-44 to SEC-50 in file 16), and their tests.

Testing defaults for every milestone: unit tests for new pure logic, Playwright e2e for the listed flows at 390×844 (iPhone) and 1280×800, `npm run typecheck` and `npm run lint` clean.

**Deploy from M1 onward.** Every milestone from M1 ships with `git pull && ./run.sh` on the real server and gets tried on real phones, not just locally — there's no separate staging environment at this scale. Keep `ALLOW_FROM` (in `.env`) set to a private network until M7, so the site isn't reachable by anyone else while it's still being built.

---

## Phase 1

### M0. Project skeleton — done
Vite + React + TypeScript (strict), React Router, ESLint, Prettier, Vitest, Playwright, `vite-plugin-pwa`, design tokens, i18n, app shell with placeholder screens, CI. (Built against the original Supabase-based plan; M1 below removes the Supabase leftovers.)

### M1. Server, database and deployment skeleton — code done; server acceptance pending
- Remove `supabase/`, `src/lib/supabase.ts`, the `@supabase/supabase-js` dependency, `VITE_SUPABASE_*`.
- `server/` with Hono: static file serving, security headers, `/api/health`, the migration runner, and the first migration (`server/migrations/0001_init.sql`, the Phase 1 tables from file 03).
- `shared/` (merge.ts, hlc.ts stubs for now; filled in at M4).
- `compose.dev.yml` (Postgres only, for local dev), the Vite dev proxy (`/api` → `127.0.0.1:8080`), two Vitest projects (`web`, `server`), CI updated to run a Postgres service container.
- `Dockerfile`, `docker-compose.yml`, `deploy/` (Caddyfile, firewall.nft, the firewall systemd unit, `db-init.sh`, `backup.sh` + its systemd service/timer), `install.sh`, `run.sh`, `uninstall.sh`, `DEPLOY.md`, `SECURITY.md` — (own uid, own port, own Caddy file, own firewall table, own Docker bridge).
- **Accept when:**
  - `node dist/server.js serve` serves the app shell with the CSP and other security headers (checked with `curl -I`).
  - Locally, `docker compose up` brings up a healthy `app` and `db`.
  - On the server, `./install.sh` ends with "✓ Up". `run.sh`'s confinement proof passes, and deliberately breaking the firewall rules gets the container deleted rather than left half-open.
  - `systemctl start child-monitor-backup` produces an encrypted `.dump.age` and an encrypted photos `.tar.age`.

### M2. Accounts, families and invites
- `users`, `sessions`, `invites`, `signin_codes` tables and migration.
- `server/index.ts` subcommands `new-family-link [--if-none]` and `signin-code --user <id>`.
- `/welcome`, `/signin` (code entry), `/join#token` (signed in and signed out), the auth guard, the session cookie.
- `/onboarding/child`, `/onboarding/trackers`, `/onboarding/invite` using `POST /api/families`.
- Invite create, list, revoke sheet with share sheet and QR.
- `server/routes.ts` (the route table), `server/access.ts`, `shared/policy.ts`, audit-log writes, TanStack Query wired up for families/members/children.
- **Accept when**, as Playwright e2e against the real running server:
  - The CLI-printed link creates an owner, a family and a child; a parent invite from there, opened in a second browser context, lands the invitee on the same family's Today.
  - A grandparent invite with the 7-day history window works.
  - Used, expired and revoked invites all give the same error.
  - Of two concurrent accepts of the same invite, exactly one succeeds.
  - A sign-in code works once, in a fresh browser context, and fails the second time.
  - The route-table test, the "every non-GET route needs a matching Origin" test, and the open-redirect test all pass.

### M3. Today and one-tap logging (local only)
- Built-in tracker definitions moved to `shared/trackers.ts` (file 05) and icons.
- Dexie schema (file 06); entries written locally; live queries.
- Today screen: suggested row, meal slot tiles with states, snack, activity type sheet, sleep tile; toast with undo; long-press details.
- Details sheet with time chips, fields, place, note; photo deferred to M6.
- Child-day function and suggestion function with unit tests.
- **Accept when:** e2e: tap Πρωινό → toast appears within 100 ms and tile shows done; undo removes it; set amount "Μισό" in details; backdate 30 min; logging works with network disabled.

### M3.1. Details after every tap, and own activities (owner request, 2026-12-12)
Not in the original plan; it changes how M3's Today works before sync builds on it. File 05 "Own activities", "One-tap behaviour by tile" and "Details sheet" are the spec.
- After every tap that saves, open the details sheet on the new entry instead of the toast: header with time, "Αποθηκεύτηκε ✓" and "Αναίρεση"; the most-used field first; backdrop tap closes; no auto-focus.
- Activity sheet: built-in types (unchanged), then the family's own activities (most used first), then "Νέα δραστηριότητα" (text field + "Πρόσθεσε"); choosing or naming saves, and the same sheet carries on with the details. The activity tile's subtitle shows the last activity's name, own ones included.
- `shared/activities.ts` with `activityKey`, `ownActivities`, `resolveActivity`, `renamePlan`, and unit tests: accents and case, two spellings → one key, a built-in name → the built-in type, an undone typo vanishes from the list, merge on rename, clash with a built-in.
- Rename (owner/parent): "Μετονομασία" in the details of an own activity; rewrites every local entry with that key through `updateEntry`; merge confirmation; `renameActivity` added to `shared/policy.ts`'s actions.
- Strings in `el.json`/`en.json`: "Δικές σας", "Νέα δραστηριότητα", "Μετονομασία", "Υπάρχει ήδη «{{name}}». Να ενωθούν;", "Υπάρχει ήδη στη λίστα", "Διαγράφηκε" (exists).
- **Accept when** (e2e, both viewports, replaces M3's toast criterion):
  - Tap Πρωινό → the details sheet is open within 100 ms with the tile done behind it; tap "Μισό", tap outside → closed, amount Μισό kept after a reload.
  - "Αναίρεση" in that sheet removes the entry and closes the sheet.
  - Tap Δραστηριότητα, type "Πατίνι", Enter → saved and the sheet shows duration; tap 30′; close. Next time "Πατίνι" is in the list; choosing it saves in one tap; typing "πατινι" reuses it (still one item in the list).
  - Typing "ποδήλατο" logs the built-in Ποδήλατο.
  - The owner renames "Πατίνι" to "Πατίνι με κράνος": every earlier Πατίνι entry shows the new name. A grandparent sees no "Μετονομασία".
  - Long-press still opens the sheet without saving; everything above works with the network off.

### M4. Sync and live updates
- `POST /api/families/:fid/entries/batch` with the shared merge rule and the hybrid-logical-clock clamp (SEC-15). Its `zod` schema allows `attrs.type = 'custom'` only with `attrs.custom.label` (1–40 chars) and recomputes `attrs.custom.key` from the label (file 05, "Own activities").
- `POST /api/families/:fid/activities/rename` (owner/parent, `member` guard): renames an own activity on all the family's entries, older ones included, in one transaction, with `entry_history` rows and an audit row.
- `GET /api/families/:fid/entries?since=` with the 10-second overlap.
- `GET /api/events` (SSE) and its in-memory hub; the client subscriber that debounces and pulls on a signal.
- The outbox worker, the rejected state, SEC-14's "wipe local data on 403/404".
- Running timers (sleep, activity) with the pinned timer bar; wake closes sleep.
- Duplicate guard for meals and other trackers.
- Sync status dot.
- **Accept when:**
  - All of file 06's two-browser e2e tests pass (B sees A's entry within 2 s).
  - A 3-minute offline session with 10 entries syncs fully on reconnect.
  - The role-matrix tests pass: grandparent history window, removed member, stranger, forged `logged_by`/`child_id`, a far-future clock.

### M5. Day timeline and bedtime
- `/day/:date?` timeline with child-day grouping, summary strip, prev/next.
- Edit/delete from timeline with permissions.
- Bedtime night screen (file 07).
- **Accept when:** e2e: bedtime at 21:15, wake at 07:05 next morning → one sleep entry of 9ώ 50′ on the correct child-day; grandparent can't edit a parent's entry.

### M6. Family management and photos
- `/family` page: children, members, pending invites, settings.
- Member detail: change role, edit label/children/history, remove, issue a sign-in code for someone else. Leave family. Transfer ownership.
- Child settings: profile, photo, school schedule, meal slots edit/reorder/hide/add, trackers enable/reorder, archive, delete.
- Family settings: name, time zone, custom places, delete family (immediate, with an export offer first).
- `/me` account page (name, colour, simple mode toggle, the per-device "Λεπτομέρειες μετά από κάθε καταγραφή" switch, devices, sign-out-everywhere, delete account rules).
- `POST /api/families/:fid/photos` and `GET …/photos/:pid` with the same permission check as any other read.
- The "Ιστορικό ασφαλείας" audit view.
- **Accept when:** e2e for each row of file 04's permission table, including a removed member losing access live (while the app is open), the owner being blocked from leaving, and a member limited to one child getting 404 for the other child's photo.

### M7. PWA polish, CSV export and first real use (Phase 1 release)
- Install card and `/install` guide by platform, including the iOS pairing-code step; update toast; manifest shortcuts with `?log=`.
- CSV export (file 10) with BOM and transliterated file name.
- Empty states, loading skeletons, offline banner, error states.
- Accessibility pass (labels, focus, contrast).
- `./install.sh --reconfigure` to clear `ALLOW_FROM` — the site is now reachable by anyone with a link, i.e. the friends it's meant for.
- First dated entry in `SECURITY.md`.
- **Accept when:**
  - Installed on an iPhone (iOS 16.4+, pairing code tested for real) and an Android phone, a full day can be logged by two parents and a grandparent without issues.
  - CSV opens in Excel with Greek intact.
  - The security headers are present on the live site (curl check).
  - **A restore drill**: last night's backup restores cleanly into a scratch `docker compose` project.

---

## Phase 2

### M8. Optional trackers and day tags — done
Mood, rest, toilet, teeth, health, water; day tags (sick, holiday, travel); `health` offers to tag sick. Unchanged from the original design.

### M9. Week view — done
`/week/:isoWeek?` grid and sleep bars (file 07). Unchanged.

### M10. Insights — done
Query model, Web Worker engine, sentence builder UI, charts, findings, saved questions (file 10, `saved_queries` table). Runs entirely in the browser against data already pulled through the sync API. Unit tests with fixtures for every measure and group-by.

### M11. Export formats — done
XLSX (3 sheets), JSON backup, PDF summary route. No share links (file 10).

### M12. Teacher role — done
- Teacher invites with a `grant` (file 09); a grant editor in the member detail screen.
- `/school` listing a teacher's granted children across families, `/school/bulk/:tracker/:slot?` bulk entry.
- Policy tests: outside the grant hours, wrong tracker, backdating attempt, a non-granted child.
- Implement the grant logic generically ("scoped member with a grant") so the Phase 3 specialist role reuses it (file 09, file 16).

### M13. Notifications and simple mode — done
- `push_subscriptions`, `reminder_prefs`, `sent_reminders`; the in-process reminder scheduler using `web-push` (no cron service, no edge functions); reminder prefs UI; badges.
- Firewall rule for the `app` container changes from "no outbound at all" to "DNS and HTTPS to public addresses only" (needed for the Web Push endpoints); `probe` in `run.sh` is updated to check this.
- Grandparent simple mode (file 08); presence avatars from the SSE hub (file 06).

---

## Phase 3 (outline)

### M14. Custom trackers — done
User-defined trackers with typed fields, stored in a `custom_trackers` table and merged with built-ins. Also the engine for observation packs (M17), so design packs as pre-made custom tracker definitions.

Built: family-level instant trackers (owner and parent make them in Οικογένεια → Δικοί μου καταγραφείς), logged from Today, shown in Day, exported (CSV, Excel, JSON backup). **Not yet:** insights over custom trackers (their fields as subjects and groups) and sharing one with specialists or teachers: both come with the packs in M17 and the care team in M15/M16.

### M15. Specialist role and care team (file 16) — done
- `specialist` role, its grant shape, invite sheet with discipline, packs, shared trackers, history window, expiry and the consent summary.
- `/family/care` (Ομάδα φροντίδας) with scope, last viewed, pause, remove; `specialist_views` access log.
- `/care` caseload and `/care/child/:id` (read-only shell for now).
- **Accept when:** role-matrix tests for SEC-44 (every case listed there), SEC-45 (widening a grant needs re-consent and writes an audit row), SEC-47 (specialist in two families can't cross over) pass.

### M16. Goals and home exercises — done
- `care_goals`, `care_exercises` tables and API; goal and exercise editor; sync of goals/exercises into the family pull.
- "Ασκήσεις" section on Today: due-exercise tiles, tap = done, details sheet with help level, count, how it went, instructions; weekly progress "2/5"; no red/missed states.
- `practice` entries; specialist attachments (SEC-49).
- Exercise tiles for grandparents/teachers only when `visible_to` allows, with title and instructions only (SEC-48).
- **Accept when:** e2e: specialist creates a goal and an exercise (5×/week); a parent logs it from Today in one tap and adds help level "Με δείξιμο"; a grandparent sees the tile only after the parent shares it; a teacher never sees goal text.
Built: goals and exercises (migration 0009), the care plan route each role reads through, practice entries (`tracker_key` practice), the Ασκήσεις section on Today, Στόχοι for parents (Οικογένεια → child) and for the specialist (/care/child/:id). **Not yet:** attachments (SEC-49), goals and exercises in the JSON backup, and exercise tiles for teachers (they are served the shared exercises but there is no school screen for them); a specialist logs no practice.

### M17. Observation packs and session notes — done
- Packs Λόγος, Εργοθεραπεία, Συμπεριφορά as custom-tracker definitions; "Νέα τροφή;" shortcut from the meal sheet.
- `care_sessions`, `care_questions`; session note editor; parents' questions; session notes in the Day timeline.
- **Accept when:** insights can group pack observations by existing attributes (e.g., `behav_abc` by night sleep bucket); a question asked by a parent appears in the next report and is marked answered by the next session note.
Built: the three packs as custom-tracker definitions (`shared/packs.ts`; a parent turns one on under Οικογένεια → Δικοί μου καταγραφείς), migration 0010 (`pack`/`pack_key` on `custom_trackers`, `care_sessions`, `care_questions`), session notes (specialist writes, parents read, shown in the Day), the parents' question answered by the next attended note, "Νέα τροφή;" under a meal, and Insights over any own or pack tracker (count per day, grouped by any day attribute such as the night before), and an "Add entry" button on the Day screen for something not logged at the time (pick what it was, then the time on the viewed day). **Not yet:** a specialist logging observations themselves, per-child pack switches at the moment of turning on (a pack is on for every child and each child's tracker settings turn it off), goals/notes/questions in the JSON backup, auto word count for Πρόταση, the specialist's own sound list for Ήχος.

### M18. Pre-session report
- `/care/report/:specialistId` and its print view (file 16 "Report before each session"), computed in the browser from policy-filtered data.
- **Accept when:** the report for a specialist shows only their goals, packs and the parents' shared trackers within the history window (SEC-50 test comparing print and screen data).

### Later in Phase 3
- M19 English UI.
- M20 JSON import.
- M21 Optional Capacitor wrap.

The Guest role, standalone classes, join codes and public read-only share links from the original design are gone for good — see `docs/decisions.md` for when and why, and `15-security-review.md` §9 for what to reconsider first if the project ever needs to serve people outside this group.
