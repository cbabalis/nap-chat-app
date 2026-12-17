# 05. Trackers and logging

## Principles

1. **One tap saves.** Tapping a tile creates the entry immediately with defaults. No form opens first.
2. **Details come straight after, and stay optional** (owner decision, M3.1). Once a tap has saved, the details sheet opens by itself on the saved entry, so adding details takes no extra tap. Every choice in it saves at once; closing it (tap outside, drag down, Escape or "Έτοιμο") keeps the entry as it is. Logging with no details is therefore tap, then close. The entry can also be opened later from its tile or the timeline.
3. **Undo is always available**: "Αναίρεση" in the open sheet deletes the entry and closes it; afterwards, open the entry and use "Διαγραφή" (which shows a toast with its own "Αναίρεση" for 5 s).
4. **Long-press** a tile opens the details sheet without saving first (for backdated or detailed entries); closing it without "Έτοιμο" saves nothing.
5. Every field is typed, so it can be grouped and exported (file 10).

## Built-in tracker definitions

Defined in code (`src/trackers/builtin.ts`), versioned, not in the database. `child_trackers` stores only enabled/config/order per child.

```ts
type FieldType = 'enum' | 'multi' | 'scale5' | 'number' | 'duration' | 'bool' | 'text' | 'foods';
interface FieldDef { key: string; type: FieldType; options?: string[]; labelKey: string; default?: unknown }
interface TrackerDef {
  key: string; kind: 'instant' | 'range'; color: string; icon: string; labelKey: string;
  defaultEnabled: boolean; suggested?: boolean; fields: FieldDef[]; phase: 1 | 2;
}
```

| key | kind | Fields (attrs) | Notes |
|---|---|---|---|
| `wake` | instant | `mood_on_wake?: scale5` | Closes the open `sleep` entry (sets its `end_at` = wake time). Only one per child-day; a second tap asks "Ξύπνησε ξανά;" (treat as night waking). |
| `sleep` | range | `fell_asleep_at?: time`, `night_wakings: number` (default 0), `routine: multi ['bath','teeth','story','screen']` | Starts at tap ("Στο κρεβάτι"). Running until `wake`. Bedtime screen (night theme) shown while running and after 20:00. |
| `meal` | instant | `amount: scale5` (default `most`), `foods: foods`, `photo?` | Has `slot_key`. One per slot per child-day expected (duplicate guard). |
| `snack` | instant | `kind: enum ['fruit','sweet','salty','drink','dairy']`, `foods: foods`, `quantity: enum ['little','normal','lot']` (default normal), `given_by?: enum(member ids + 'school')` | Unlimited per day. |
| `activity` | range or instant | `type: enum ['playground','bike','swim','drawing','book','blocks','music','walk','screen','other','custom']`, `custom?: {key, label}` (only when `type='custom'`, see "Own activities"), `duration_min?: number`, `with: multi (member ids + 'friends','alone','school')`, `where: enum ['outdoor','indoor']`, `how: scale5` | Tap = the activity sheet opens with the list of activities (exception to rule 1: an activity without a type is useless). Choosing one, or typing a new name, saves, and the same sheet carries on as the details sheet. "Χρονόμετρο" makes it a running range. `screen` is how screen time is tracked. The built-in types are fixed: they are never renamed or hidden. |
| `mood` | instant | `score: scale5`, `note?` | Phase 2, suggested. |
| `rest` | range | – | Nap or rest at school. Phase 2. |
| `toilet` | instant | `kind: enum ['pee','poo','accident','dry_night']` | Phase 2. |
| `teeth` | instant | `when: enum ['morning','evening']` (auto from time) | Phase 2. |
| `health` | instant | `kind: enum ['fever','medicine','symptom','doctor']`, `temp_c?: number`, `medicine?: text`, `dose?: text` | Logging `fever` or `symptom` offers to tag the day "sick". Phase 2. |
| `water` | instant | `glasses: number` (each tap +1) | Phase 2. |

Common fields on every entry: `start_at`, `end_at`, `place`, `note`, `photo_id`, `logged_by`, `tags` via `day_tags`.

### Scale5 values (amount eaten, mood, "how it went")

Stored as integers 0–4, labels per context:

| value | amount (γεύμα) | how (δραστηριότητα) | mood (διάθεση) |
|---|---|---|---|
| 4 | Όλο | Τέλεια | Πολύ καλή |
| 3 | Πολύ | Καλά | Καλή |
| 2 | Μισό | Οκ | Μέτρια |
| 1 | Λίγο | Δύσκολα | Κακή |
| 0 | Τίποτα | Κλάματα | Πολύ κακή |

## Meal slots

Default config for `child_trackers(tracker_key='meal').config`:

```json
{ "slots": [
  { "key": "breakfast",     "label": "Πρωινό",       "time": "07:45", "days": [1,2,3,4,5,6,7] },
  { "key": "morning_snack", "label": "Δεκατιανό",    "time": "10:00", "days": [1,2,3,4,5] },
  { "key": "lunch",         "label": "Μεσημεριανό",  "time": "13:00", "days": [1,2,3,4,5,6,7] },
  { "key": "afternoon",     "label": "Απογευματινό", "time": "17:00", "days": [1,2,3,4,5,6,7] },
  { "key": "dinner",        "label": "Βραδινό",      "time": "20:00", "days": [1,2,3,4,5,6,7] }
] }
```

Each slot is its own tile on Today. Slot state for the current child-day:
- **waiting**: no entry, before `time + 60 min`.
- **suggested**: within −30/+60 min of `time` (yellow ring).
- **done**: an entry exists (tick, subtle background, subtitle shows time and who).
- **missed**: no entry and now > `time + 60 min` (subtitle in coral "πέρασε 1ώ"). Tapping still logs it, with time chip defaulting to the slot time.
- **not today**: slot not active on this weekday → hidden.

Default place: if the slot's time falls inside the child's school hours on a school day → `school`, else `home`.

## The child-day

A child-day runs from one `wake` to the next, not midnight to midnight.
- An entry belongs to the child-day whose wake time is the latest one ≤ its `start_at`.
- If no wake has been logged yet today and it's after 04:00, entries belong to today's calendar date.
- Night sleep belongs to the child-day in which it started (bedtime).
- The child-day's date is the calendar date of its wake-up.
- Implement in `src/lib/childDay.ts` as a pure function with thorough unit tests (midnight bedtime, missing wake, late wake at 10:00, night waking, DST change).

Insights can switch to calendar days.

## Own activities

People do things the built-in list doesn't have ("Πατίνι", "Κολυμβητήριο με τον παππού"), and they do them again. So the activity list has the built-ins first, unchanged, then the family's own activities, then a field to name a new one.

- **Stored in the entry, no new table.** An own activity is `attrs.type = 'custom'` plus `attrs.custom = { key, label }`. The family's list is worked out from its entries, the same way frequent foods are: every activity entry of the family (any child) that is not deleted, from the last 120 days on the device, grouped by `key`, most used first, newest `label` per key. So it works offline, reaches other devices through normal entry sync, and a typo that is undone disappears from the list by itself.
- **The key is the name, normalised**: `activityKey(label)` = trimmed, inner spaces collapsed, accents removed (NFD, drop marks), lower case (`el`). Always `custom.key === activityKey(custom.label)`; the server recomputes it from the label and never trusts a key sent by a client (M4). Because of this, "Πατίνι" typed on two phones, or "πατινι" typed later, is the same activity.
- **Naming a new one is choosing it**: type the name in "Νέα δραστηριότητα" and press Enter (or "Πρόσθεσε"): the entry is saved at once with that activity, and the sheet goes on to its details. Names are 1–40 characters after trimming. If the name matches a built-in label (in any loaded language, by `activityKey`), the built-in type is used instead; if it matches an own activity, that one is reused.
- **Renaming** (owner and parent only, `can(m, 'renameActivity')`): in the details sheet of an entry with an own activity, "Μετονομασία" turns the title into a text field; Enter saves. It rewrites `attrs.custom` on **every** entry with that key, through the normal write path (field clocks, outbox), so the whole history and every device follow. Renaming to a name that is already another own activity asks "Υπάρχει ήδη «{{name}}». Να ενωθούν;" and, if confirmed, merges them; renaming to a built-in name is refused ("Υπάρχει ήδη στη λίστα"). Others (grandparents, teachers) can pick and add own activities but not rename them. From M4 the rename also runs on the server for entries older than the device's 120 days (`POST /api/families/:fid/activities/rename`).
- **Not custom trackers.** This is a list of values for one field of the built-in `activity` tracker. User-defined trackers with their own fields are M14 (`shared/custom.ts`, `server/customTrackers.ts`; decisions in `docs/decisions.md`).
- Logic in `shared/activities.ts` (pure, unit-tested): `activityKey`, `ownActivities(entries)`, `resolveActivity(name, own, builtInLabels)`, `renamePlan(entries, fromKey, newLabel)` (returns the entry ids to rewrite, and whether it is a merge or a clash with a built-in).

## One-tap behaviour by tile

| Tile | Single tap | Then |
|---|---|---|
| Ξύπνησε | `wake` now; closes running sleep | Details sheet (mood on waking) |
| Meal slot | `meal` with slot, `amount=3` (Πολύ), now, default place | Details sheet (amount first) |
| Σνακ | `snack` now, `quantity=normal` | Details sheet (kind first) |
| Δραστηριότητα | opens the activity sheet; choosing or naming an activity saves | The same sheet shows that activity's details |
| Ύπνος | starts `sleep` range | Details sheet until M5; from M5 the bedtime screen instead |
| Optional trackers | save with defaults; `mood` opens a 5-face scale sheet (choice saves) | Details sheet |
| A tile already done (a meal slot, wake, a running sleep) | nothing new is saved | Opens that entry's details |

Haptic feedback (`navigator.vibrate(10)` where supported) on save. When the duplicate guard (below) applies, its sheet is shown instead of saving, as before. No toast after a save: the sheet already says "Αποθηκεύτηκε ✓" and holds "Αναίρεση".

## Details sheet

Bottom sheet, opened **automatically after every tap that saves**, and from long-press, a done tile, or the timeline. Every change saves immediately (notes debounced 300 ms, and flushed on close or when the app is hidden) — there is no Save button; "Έτοιμο" and tapping outside just close it.

Built to need as few taps as possible:
- **Header**: the title (slot name, or the activity's name), the time ("07:50"), "Αποθηκεύτηκε ✓" when saved, and a text button "Αναίρεση" (deletes and closes) on an entry saved by this tap.
- **The field most often filled comes first**, right under the header: amount for a meal, kind for a snack, mood for a wake, duration for an activity, "fell asleep" for sleep. One tap on it is the whole job in the common case.
- Then, in this order: **Πότε** (chips Τώρα · πριν 10′ · πριν 30′ · πριν 1ώ · Άλλη ώρα…, 24-hour pickers; a date too if >12h ago; for ranges start and end), the remaining tracker fields (for an activity, "Τι έκανε" with the same list as the activity sheet, so the activity can be changed), **Πού** (Σπίτι · Σχολείο · Παππούδες, + family custom places; preset from school hours), **Πρόσθεσε**: Φωτογραφία (M6), Σημείωση, Ετικέτα ημέρας (M8).
- Defaults are already filled in, never asked for. No text field is focused automatically (the keyboard would cover the sheet); text fields open only when tapped.
- Footer: "Διαγραφή" (text button, entries that existed before this tap) and "Έτοιμο".
- Long-press is unchanged: it opens the sheet **without** saving, and closing it without "Έτοιμο" saves nothing.
- A per-device switch in `/me` (M6), "Λεπτομέρειες μετά από κάθε καταγραφή", on by default, turns the automatic opening off for people who want pure one-tap logging (it then falls back to the toast with "Λεπτομέρειες · Αναίρεση").

### Foods chips

`foods` field shows the 8 most frequent foods for this child **and this slot** in the last 60 days, then "+ τροφή" (text input with autocomplete from the family's food list). Foods are stored as normalised lowercase strings with the display text kept: `[{"key":"γιαούρτι","label":"Γιαούρτι"}]`. New foods are added to a per-family list (`child_trackers(meal).config.foods` or a small `foods` table in Phase 2).

## Duplicate guard

When a tap would create a `meal` for a slot that already has an entry on this child-day **by someone else**, or any entry of the same tracker by someone else within the last 20 minutes (except snack/water), show a sheet instead of saving:

> **Μεσημεριανό υπάρχει ήδη**
> Η κ. Κατερίνα το κατέγραψε στις 12:40 · Μισό · Μακαρόνια, μπρόκολο
> [Πρόσθεσε λεπτομέρειες σε αυτό] [Κι άλλη μερίδα (νέα καταγραφή)] [Άκυρο]

If the existing entry is the person's own, tapping opens it (no duplicate). Detection runs on local data, so it works offline; if two offline devices both create the meal, both are kept and the timeline shows a small "πιθανό διπλό" badge with a merge action (keep one, delete other).

## Running timers

`sleep`, `rest` and timed `activity` entries have `end_at = null` while running.
- A timer bar is pinned under the header on every screen for every member: name, who started it, elapsed time, "Τέλος".
- Anyone can stop it. Stopping sets `end_at = now` (editable).
- Only one running entry per tracker per child; starting another stops the previous one first (ask).
- Timers survive app close (they're just entries) and are computed from `start_at`.

## Suggestions ("Προτείνεται τώρα")

Pure function `suggest(childConfig, todayEntries, history, now)` returns up to 3 tiles:
1. `wake` if no wake today and 05:00–11:00.
2. Meal slots in their suggested window and not done.
3. Habit trackers (teeth) usually logged within ±45 min of now in the last 14 days and not yet logged.
4. `sleep` from 30 minutes before the median bedtime of the last 14 days.

After 14 days of data, slot `time` used for suggestions is the median logged time for that slot (the configured time remains the fallback).

## Editing and deleting

- Timeline item tap → details sheet.
- Owner/parent can edit anyone's entries; others only their own. Teachers only their own, same day.
- Delete = soft delete (`deleted_at`), with Undo toast. Deleted entries are excluded everywhere except `entry_history`.
