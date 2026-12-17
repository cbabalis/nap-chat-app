# 09. Teacher role (Phase 2, M12)

The original design had standalone classes, join codes and a separate teacher-grant table shared across families. At this scale a class made of a handful of this group's children doesn't need its own entity — a teacher is simply **a family member with role `teacher`**, invited the same way a grandparent is, scoped by a `grant` column on their `family_members` row instead of full access.

## Concepts

- A teacher is invited by a parent, like anyone else (file 04), with role `teacher`.
- **Grant** (`family_members.grant`, jsonb): `{ trackers: string[], weekdays: int[], start: "08:00", end: "16:00", valid_until: "2027-06-30", home_summary: boolean }`. Edited only by the owner or a parent, in the family's own time zone (not a value the teacher controls — this is the fix for the original design's SEC-18 finding).
- Defaults when inviting as teacher: school-relevant trackers only (Δεκατιανό, Μεσημεριανό, Σνακ, Δραστηριότητα, Ξεκούραση), weekdays/hours from the child's school schedule, `home_summary: false`.
- A teacher invited to a family only ever sees the children listed in their `child_ids` (same mechanism as a limited grandparent).

## What a teacher can do

- Log and edit only their own entries, only for a tracker in `grant.trackers`, only when both the current time and the entry's `start_at` fall inside `grant.weekdays`/`start`/`end` **and** before `grant.valid_until` — checked in `shared/policy.ts` the same way every other write is checked (`canCreateEntry`), not by a separate rule system.
- See the timeline, but only today's entries for the granted trackers (same shape as a grandparent's `history_days`, but windowed to "today, within the grant hours" instead of a day count).
- If `grant.home_summary` is true, see a one-line summary of the child's home trackers for today (sleep total, meals so far) — still just a normal read, filtered by the grant.

## `/school` screen

If a person's only family role anywhere is `teacher` in one or more families, `/school` lists the children they're granted, across those families, with the same tile grid as Today but limited to the grant. If they're also a parent somewhere, a switch at the top toggles "Σχολείο / Οικογένεια".

**Bulk entry** (`/school/bulk/:tracker/:slot?`): for logging several children's lunch (say) at once. One request, `POST /api/families/:fid/entries/batch`, with one entry per selected child, `source: 'bulk'`, same `start_at`. The duplicate guard (file 05) still applies per child — if a parent already logged it, that child shows "υπάρχει ήδη" and is skipped by default.

## Reuse for specialists (Phase 3)

Implement the grant check in `shared/policy.ts` generically ("scoped member with a grant"), not as teacher-only special cases, so the Phase 3 `specialist` role (file 16) reuses the same window, `valid_until`, `child_ids` and tracker filtering, adding only its own rules for goals, exercises and packs.

## Dropped from the original design

Standalone `classes`/`class_teachers`/`class_children`/`teacher_grants` tables, join codes, cross-family class membership, "unverified class" email-domain checks, and attendance tracking — none of it is needed when every teacher is invited individually into each family they help with, by someone who already knows them. If this ever needs to scale to an actual kindergarten with many unrelated families, the original design in the project's git history is the place to pick this back up from.
