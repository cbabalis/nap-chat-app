# 16. Therapy support: occupational, speech and other specialists (Phase 3)

Many preschoolers see an occupational therapist (Εργοθεραπευτής), a speech therapist (Λογοθεραπευτής), a child psychologist, a special educator (Ειδικός παιδαγωγός) or a physiotherapist for a period. Therapy works best when the family practises at home between sessions and the therapist knows how the week really went. Today that happens on paper handouts and in a rushed five minutes at pickup.

This file adds a **specialist role** that fits the existing model: a specialist is **a family member with role `specialist` and a `grant`**, invited individually by a parent who already knows them, exactly like a teacher (file 09). No new kind of account, no directory of professionals, no public sign-up.

## What it gives the family and the specialist

1. **Goals** (Στόχοι) the specialist sets with the parents, in plain words, each with a review date.
2. **Home exercises** (Ασκήσεις για το σπίτι) attached to goals. They appear as one-tap tiles on Today, like meals. Tap = "done"; details = how much help he needed, a count, a short note.
3. **Observation packs** for each discipline (speech, OT, behaviour), so parents can capture what the specialist asked them to watch for, in the same one-tap way.
4. **Session notes** (Συνεδρίες) written by the specialist after each session, visible to the parents, with "questions for next time" from the parents.
5. **A report before each session** (Αναφορά για τη συνεδρία): practice done, help-level trend per goal, observations, and the daily context the parents chose to share (sleep, mood, sick days). Printable.
6. **Transparency for parents**: what each specialist can see, and when they last looked.

## Disciplines

`discipline` is one of:

| key | Greek label | Typical goals |
|---|---|---|
| `ot` | Εργοθεραπεία | Self-care (dressing, utensils, buttons), fine motor (pencil grip, scissors), sensory regulation, feeding (new foods) |
| `speech` | Λογοθεραπεία | Vocabulary, sentence length, specific sounds (/ρ/, /σ/), understanding instructions, fluency |
| `psych` | Ψυχολογία | Emotional regulation, tantrums, separation, sleep routines |
| `special_ed` | Ειδική αγωγή | Attention, pre-school skills, following routines |
| `physio` | Φυσικοθεραπεία | Gross motor (stairs, balance, jumping) |
| `paediatric` | Παιδίατρος | Read-only: receives the printed report; no goals |
| `other` | Άλλο | Free label (e.g., "Μουσικοθεραπεία") |

## Roles and permissions (adds a column to file 04's table)

| Action | Specialist (via grant) |
|---|---|
| Log entries | Only practice and observation entries for their own goals and granted packs |
| See timeline | Only their own goals' practice entries, their packs' observations, and the daily trackers listed in `grant.see_trackers`, within `grant.history_days` (default 30) |
| See other specialists' goals and notes | Only if the parents switched on "Κοινή ομάδα φροντίδας" (shared care team) for both specialists |
| Create/edit goals and home exercises | ✓ their own (`discipline` must match their grant) |
| Write session notes | ✓ their own |
| Print the session report | ✓ for their own goals |
| Export raw data, insights, week view | – |
| Invite, manage members or children | – |
| Leave the family | ✓ (their goals and notes stay with the family, marked "αρχείο") |

Parents (owner/parent) can see, edit, pause and archive every goal and exercise, whoever created it. Grandparents and teachers see and log exercises **only** when a parent marks an exercise "και για <role>" (e.g., an exercise also practised at school); they never see goals' clinical wording, session notes or observations.

### Grant shape for `specialist`

```json
{
  "discipline": "speech",
  "title": "Λογοθεραπεύτρια",
  "packs": ["speech"],
  "see_trackers": ["sleep", "mood"],
  "history_days": 30,
  "care_team": false,
  "valid_until": "2027-06-30"
}
```

Defaults when inviting: the discipline's own pack only, `see_trackers` empty except the obvious one per discipline, offered as pre-ticked suggestions the parent confirms: speech → none; OT → `meal`, `snack` (feeding goals); psych → `sleep`, `mood`; physio → `activity`. `valid_until` 6 months from today. The invite sheet shows a plain-language summary of exactly what the specialist will see, which the parent must confirm (see "Consent" below).

## Goals

```
Goal
- title (≤ 80): "Να λέει προτάσεις 3 λέξεων"
- discipline
- description (≤ 500, optional): what and why, in parent-friendly words
- measure: 'help_level' | 'count' | 'yes_no' | 'scale5'
- baseline (optional): "Σήμερα: προτάσεις 1–2 λέξεων"
- target (optional): "3 λέξεις, 5 φορές τη μέρα"
- review_on: date
- status: 'active' | 'paused' | 'achieved' | 'archived'
- created_by, created_at
```

### Help level (Επίπεδο βοήθειας)

The standard measure in OT and speech practice. Stored 0–4, shown with the existing `Seg5` component:

| value | Greek label | Meaning |
|---|---|---|
| 4 | Μόνος/η | Did it independently |
| 3 | Με υπόδειξη | Needed a verbal reminder |
| 2 | Με δείξιμο | Needed a gesture or a model to copy |
| 1 | Με βοήθεια | Needed hands-on help |
| 0 | Δεν το έκανε | Didn't do it or refused |

## Home exercises

```
HomeExercise
- goal_id
- title (≤ 60): "Κουμπιά στη ζακέτα"
- instructions (≤ 1000): step by step, written by the specialist
- attachment (optional): one image or short video from the specialist (same storage and checks as photos)
- frequency: { per: 'day' | 'week', times: 1..14 }
- suggested_time (optional): 'morning' | 'afternoon' | 'evening' | 'HH:MM'
- duration_min (optional)
- who: ['parent','grandparent','teacher'] — who sees the tile (parents always do)
- log_fields: measure from the goal (+ optional count label, e.g., "λέξεις", "επαναλήψεις")
- status: 'active' | 'paused' | 'archived'
```

### On Today

A new section **"Ασκήσεις"** appears under "Γεύματα" when the child has active exercises due today:
- Each due exercise is a tile in the specialist's discipline colour, with the title and "2/5 αυτή την εβδομάδα".
- **Tap = done** with the default help level (Μόνος/η is not assumed; the default is the last value logged, or "Με υπόδειξη" the first time). The toast offers Λεπτομέρειες · Αναίρεση as everywhere else.
- **Details sheet**: help level (Seg5), count (if the exercise has one), how it went (scale5: Τέλεια … Κλάματα), note, "Δες οδηγίες" (opens the instructions and attachment).
- Exercises already done enough times this week move to a collapsed "Έγιναν" row. Nothing turns red: missing practice is not shown as failure (see guardrails).
- Practice entries are ordinary entries: `tracker_key = 'practice'`, `attrs = { exercise_id, goal_id, help, count, how }`, so they sync, merge, export and group-by like everything else.

## Observation packs

Packs are pre-made sets of trackers built on the custom-tracker engine from M14. A parent or specialist turns a pack on per child. Each observation is an ordinary entry.

**Λόγος (speech)**
- `speech_word` Νέα λέξη: word (text), context (enum: παιχνίδι, φαγητό, βιβλίο, βόλτα, άλλο), spontaneous or repeated (bool).
- `speech_sentence` Πρόταση: what he said (text ≤ 120), word count (auto-counted, editable).
- `speech_sound` Ήχος: target sound (from the specialist's list), result (scale: σωστά / σχεδόν / όχι).
- `speech_comm` Επικοινωνία: initiated a conversation, asked a question, answered (multi).

**Εργοθεραπεία (OT)**
- `ot_selfcare` Αυτοεξυπηρέτηση: task (ντύσιμο, παπούτσια, κουμπιά, κουτάλι/πιρούνι, τουαλέτα, πλύσιμο χεριών), help level.
- `ot_fine` Λεπτή κινητικότητα: activity (ζωγραφική, ψαλίδι, παζλ, πλαστελίνη, χάντρες), help level, minutes.
- `ot_sensory` Αισθητηριακή αντίδραση: trigger (θόρυβος, υφή ρούχου, υφή φαγητού, πολύς κόσμος, κούνια/κίνηση, άλλο), intensity (scale5), duration (min), what helped (text).
- `ot_newfood` Νέα τροφή: food, step on the ladder (κοίταξε → ακούμπησε → μύρισε → έγλειψε → δάγκωσε → έφαγε). It is offered from the meal details sheet too ("Νέα τροφή;"), so feeding work doesn't need separate logging.

**Συμπεριφορά (behaviour, for psych/special_ed)**
- `behav_abc` Δύσκολη στιγμή (ABC): πριν (antecedent: enum + text), τι έγινε (behaviour: enum + text), μετά (consequence: enum + text), intensity (scale5), duration (min).
- `behav_calm` Ηρέμησε μόνος/η: what strategy (ανάσες, αγκαλιά, γωνιά ηρεμίας, άλλο).

Because they are entries with typed fields, the existing insights engine (file 10) answers questions such as "Δύσκολες στιγμές ανά ύπνο της προηγούμενης νύχτας" or "Νέες λέξεις ανά εβδομάδα" without new code beyond the pack definitions.

## Session notes

```
SessionNote
- specialist (user), discipline, date, attended (bool; "ακυρώθηκε" otherwise)
- worked_on: goal ids
- progress: per goal, one line + optional help-level estimate
- for_home (≤ 1000): recommendations for the family
- exercise changes: links to exercises added/paused/edited in this session
- visibility: parents always; care team if enabled
```

Parents can add **"Ερώτηση για την επόμενη συνεδρία"** (≤ 300 chars) to a specialist at any time. Open questions appear at the top of the next report and are marked answered when the specialist writes the next session note. This is deliberately not a chat (file 01 non-goals).

Session notes appear in the parents' Day timeline as "Συνεδρία λογοθεραπείας · σημείωση από κ. Μαρία".

## Report before each session

`/care/report/:specialistId` (and a print-styled version for PDF), covering "since the last session note" or a chosen period:

1. Open questions from the parents.
2. Per goal: practice count vs plan (e.g., 4 of 5), help-level trend (small line of the last 10 values), best and hardest moments (notes).
3. Observations from the specialist's packs: counts per week and the latest examples (e.g., new words list).
4. Daily context the parents shared (`see_trackers`): average night sleep, mood average, sick days, notable changes. Only these trackers, only within `history_days`.
5. A footer stating what the specialist can see and who generated the report.

The report is computed in the browser from data the viewer is already allowed to read; there is no separate server-side reporting path that could leak more.

## Specialist screens

- **`/care`** (if the person is a specialist in any family): their children across families, each with next review date, practice this week (e.g., 12/15), open questions count. Each family's data is loaded only through that family's membership; nothing is joined across families.
- **`/care/child/:id`**: goals (with status chips), exercises under each goal, recent practice and observations, session notes, "Νέα σημείωση συνεδρίας", "Αναφορά".
- **Goal and exercise editor**: title, description, measure, baseline, target, review date; exercises with instructions, attachment, frequency, suggested time, who sees it.
- If the specialist is also a parent somewhere, the top switch becomes "Οικογένεια / Συνεδρίες" (and "Σχολείο" if also a teacher).

## Parent screens

- Οικογένεια → **"Ομάδα φροντίδας"** (care team) section: each specialist with discipline, what they see (one line), valid until, last viewed, and actions: Επεξεργασία πρόσβασης, Παύση, Αφαίρεση.
- Child → **"Στόχοι"** tab (owner/parent): all goals by discipline, exercises, session notes, questions.
- Invite sheet gets a role **"Ειδικός (θεραπευτής)"** with discipline, title, packs, shared trackers, history window and expiry, and the consent summary.

## Consent and privacy (adds to files 13 and 15)

Therapy goals, observations and notes are health data (GDPR Art. 9), and in practice the most sensitive data in the app.

- **Explicit consent screen** when a parent invites a specialist or widens a grant: a plain list of what the specialist will see and do, and a checkbox "Συμφωνώ να βλέπει ο/η <name> αυτά τα στοιχεία του/της <child>". Stored in `audit_log` with the grant snapshot.
- **Default deny**: a specialist sees nothing but their own goals, exercises, practice and pack observations unless a parent ticks more.
- **Access transparency**: the server records when a specialist opens a child's care page or report (`specialist_views`: who, child, when; kept 12 months) and parents see "Τελευταία προβολή: 18/1, 17:40".
- **Separation from school and grandparents**: teachers and grandparents never see goals' text, observations or notes, only exercise tiles explicitly shared with them.
- **Media**: specialist attachments (instructional images/videos) follow photo storage rules. Recording the child (e.g., audio of speech practice) is **off** in this design; if ever added, it must be opt-in per family, auto-deleted after 90 days unless a parent keeps it, and excluded from exports and backups by default.
- **Ending**: when `valid_until` passes or the specialist is removed, access ends at once; their goals and notes stay with the family (the family owns the record) and are marked "αρχείο". Specialists keep their own clinical records outside the app; the app is not their record system.

## Guardrails (what this is not)

- Not a diagnostic or screening tool. No developmental norms, percentiles, "behind/ahead" labels or automated advice. Exercise content comes only from the specialist.
- No streaks, badges or red "missed" states for exercises: practice should stay playful, and the parents shouldn't feel judged. The report shows plan vs done neutrally.
- No messaging, no video calls, no payments or appointment booking (a single optional "next session" date field per specialist is fine).
- No directory or marketplace of therapists. Specialists join only through a parent's invite.

## Data model additions (Phase 3, migration after M14)

```sql
alter type member_role add value 'specialist';

create table care_goals (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null,
  child_id uuid not null,
  discipline text not null check (discipline in ('ot','speech','psych','special_ed','physio','other')),
  title text not null check (char_length(title) <= 80),
  description text check (char_length(description) <= 500),
  measure text not null check (measure in ('help_level','count','yes_no','scale5')),
  baseline text check (char_length(baseline) <= 200),
  target text check (char_length(target) <= 200),
  review_on date,
  status text not null default 'active' check (status in ('active','paused','achieved','archived')),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (child_id, family_id) references children (id, family_id) on delete cascade
);

create table care_exercises (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references care_goals(id) on delete cascade,
  family_id uuid not null references families(id) on delete cascade,
  title text not null check (char_length(title) <= 60),
  instructions text check (char_length(instructions) <= 1000),
  attachment_id uuid references photos(id),
  freq_per text not null check (freq_per in ('day','week')),
  freq_times int not null check (freq_times between 1 and 14),
  suggested_time text check (char_length(suggested_time) <= 10),
  duration_min int check (duration_min between 1 and 120),
  visible_to text[] not null default '{}',       -- subset of {'grandparent','teacher'}; parents always see
  count_label text check (char_length(count_label) <= 20),
  status text not null default 'active' check (status in ('active','paused','archived')),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table care_sessions (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null,
  child_id uuid not null,
  specialist_id uuid not null references users(id),
  discipline text not null,
  session_on date not null,
  attended boolean not null default true,
  worked_on uuid[] not null default '{}',        -- goal ids
  progress jsonb not null default '{}' check (octet_length(progress::text) <= 4096),
  for_home text check (char_length(for_home) <= 1000),
  next_session_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (child_id, family_id) references children (id, family_id) on delete cascade
);

create table care_questions (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null,
  child_id uuid not null,
  specialist_id uuid not null references users(id),
  asked_by uuid not null references users(id),
  text text not null check (char_length(text) <= 300),
  answered_in uuid references care_sessions(id),
  created_at timestamptz not null default now(),
  foreign key (child_id, family_id) references children (id, family_id) on delete cascade
);

create table specialist_views (
  id bigint generated always as identity primary key,
  family_id uuid not null references families(id) on delete cascade,
  child_id uuid not null,
  specialist_id uuid not null references users(id),
  what text not null check (what in ('care_page','report')),
  at timestamptz not null default now()
);  -- purged after 12 months
```

Practice and observations need no new tables: they are `entries` (`tracker_key` `practice`, `speech_word`, `ot_sensory`, `behav_abc`, …). Exercises and goals sync through the same pull/SSE mechanism as entries (add them to the family pull), so they work offline on Today.

The `grant` jsonb on `family_members` gains the specialist shape above; `shared/policy.ts` gets `canSeeGoal`, `canEditGoal`, `canSeeSession`, `canReadEntry` extended for `practice` and pack trackers.

## Security findings for this feature (continue file 15)

| ID | Severity | Concern | Required fix |
|---|---|---|---|
| SEC-44 | High | Specialist scope creep: a specialist reading daily trackers, other specialists' goals or other children by guessing ids. | Default-deny policy in `shared/policy.ts`: specialist reads are allowed only for (a) goals/exercises/sessions they created or of their discipline, (b) entries with `tracker_key` = `practice` linked to those goals, (c) entries of their granted packs, (d) `grant.see_trackers` within `history_days`, (e) other specialists' items only if both have `care_team: true`. Every care route checks child membership (`child_ids`) and returns 404 otherwise. Role-matrix tests cover each case. |
| SEC-45 | High | Over-broad consent: parents granting more than they realise. | Consent screen listing exact data and history window; grant changes that widen access require re-confirmation and write an audit row with before/after; grant expiry default 6 months. |
| SEC-46 | Medium | No visibility into specialist access. | `specialist_views` log, shown to parents; no way for the specialist to suppress it. |
| SEC-47 | Medium | Cross-family leakage in the `/care` caseload view. | The view fetches each family separately through that family's membership; no server endpoint aggregates across families beyond the list of `(family, child, display name)` the specialist is a member of. Test: specialist in families A and B can't read A's child through B's routes. |
| SEC-48 | Medium | Clinical text visible to the wrong caregivers. | Teachers and grandparents get exercise tiles only when `visible_to` includes their role, and receive only `title` and `instructions` — never goal text, observations or session notes. Serializer test per role. |
| SEC-49 | Medium | Specialist attachments as a malware or tracking vector. | Same upload checks as photos (re-encode images; video only mp4/webm ≤ 20 MB, served with `Content-Disposition: inline`, correct `Content-Type`, `X-Content-Type-Options: nosniff`); no external links auto-opened; links in instructions shown as plain text. |
| SEC-50 | Low | Report printing leaks more than the screen. | Report is rendered from the same policy-filtered data as the screen; a test compares the print view's data with the screen's. |
