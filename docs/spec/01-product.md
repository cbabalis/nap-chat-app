# 01. Product

## Problem

Parents of a 4-year-old want to know how he sleeps, eats and spends his day, and to spot patterns ("does he sleep less on Fridays?", "does he eat better at home or at school?"). The information is spread across two parents, grandparents and a kindergarten teacher. Existing apps are either newborn trackers (feeds, diapers) or one-way daycare reports, with slow entry, unreliable sync between caregivers, paywalled export and data loss on phone changes.

## Goal

A shared, live, Greek-language log of a child's day where:

1. Any caregiver logs an event in **one tap** (under 2 seconds), and adds details only if they want.
2. Everyone in the family sees each entry within about a second, even when two people log at the same time.
3. Parents can ask **group-by questions** of the data and **export everything** at any time.
4. It installs from the browser like an app and works offline.

## Users and roles

| Role (Greek label) | Who | Main needs |
|---|---|---|
| Owner (Γονέας, διαχειριστής) | The parent who created the family | Everything, including deleting the family and transferring ownership |
| Parent (Γονέας) | The other parent | Everything except deleting the family |
| Grandparent (Παππούδες) | Grandparents, nanny, other relatives | Fast logging, big buttons, see the last 7 days, no settings or analytics |
| Teacher (Νηπιαγωγός) | Kindergarten teacher, invited individually by a parent who knows them | Log for a few granted children, only during school hours, only allowed trackers (file 09) |
| Specialist (Ειδικός) — Phase 3 | Occupational therapist, speech therapist, child psychologist, special educator, physiotherapist, invited individually by a parent | Set goals and home exercises, see practice and the observations they asked for, write session notes, print a report before each session (file 16) |

There is no Guest role and no public read-only summary link — everyone who should see anything is an invited member.

Full permissions are in `04-accounts-and-families.md`.

## Scope by phase

### Phase 1: our family and a few friends (MVP)
- Sign-in by invite link; a sign-in code to add a second device, no email or password.
- Create family, add one or more children, invite parent and grandparents (link + QR).
- Family and member management (see file 04).
- Today screen with the built-in trackers: wake-up, sleep, 5 meals, snack, activity.
- Detail sheets for each tracker, undo, backdating with time chips.
- Day timeline, running timers (sleep, activity), duplicate guard for meals.
- Local-first offline storage and realtime sync.
- PWA install, iPhone install guide.
- CSV export of all entries.
- Greek UI.

### Phase 2: teacher role and insights
- Optional trackers (mood, rest, toilet, teeth, health, water) and day tags (sick, holiday, travel).
- Teacher role: invite a teacher into a family with a grant (allowed trackers, hours), bulk entry for a few children at once (file 09).
- Week view.
- Insights: sentence-builder group-by queries, saved questions.
- Excel and JSON export.
- Push reminders.
- Grandparent simple mode.

### Phase 3
- Custom trackers (user-defined fields).
- Therapy support (file 16): specialist role, goals, home exercises as one-tap tiles, observation packs (speech, OT, behaviour), session notes, parents' questions, pre-session report, access transparency.
- English UI.
- JSON import.
- Optional app-store wrap (Capacitor).

This project is not meant to grow into a product other families sign up to on their own — it stays self-hosted by the owner for people they know. There is no public sign-up, no self-serve onboarding funnel, and no Guest role.

## Non-goals
- No ads, no selling or sharing data, no social feed.
- No medical advice, diagnosis, screening, developmental norms or growth percentiles. Therapy content comes only from the family's own specialists (file 16).
- No in-app chat beyond short teacher notes in Phase 2.
- No native apps before Phase 3.

## Success measures (for the owner's family, after 4 weeks)
- At least 90% of meals and both sleep events logged on at least 5 days a week.
- Median time from opening the app to a saved entry under 3 seconds.
- Zero lost entries and zero confusing duplicates reported.
