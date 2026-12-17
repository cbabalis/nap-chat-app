# 07. Screens and routes

Visual reference: `design/reference.html` (open in a browser; the "Screens" section shows each phone screen). Copy (Greek text) on those screens is the default copy. Mobile first: design for 360–430 px width; on ≥ 900 px use a centred 480 px column for logging screens and a two-pane layout for insights/export/family.

## Navigation

Bottom tab bar (family members): **Σήμερα** `/` · **Ημέρα** `/day` · **Τάσεις** `/insights` · **Οικογένεια** `/family`.
- Grandparents in simple mode: Σήμερα · Ημέρα · Οικογένεια (read-only list).
- Someone whose only role anywhere is `teacher` sees **Τάξη** `/school` instead of Σήμερα/Ημέρα/Τάσεις/Οικογένεια (Phase 2, file 09); if they're also a parent somewhere, a switch at the top toggles "Σχολείο / Οικογένεια".

Header on member screens: child avatar + name + age (tap → child switcher), member avatars (tap → presence/family), sync status dot.

## Route list

| Route | Screen | Phase | Notes |
|---|---|---|---|
| `/welcome` | Welcome | 1 | Create family (via a link) / sign in. Signed-out landing. |
| `/signin` | Enter an 8-digit sign-in code | 1 | `redirect` param accepted only as a same-origin path starting with `/` and not `//` (SEC-08). |
| `/join` (token in `#fragment`) | Accept invite | 1 | Works signed-in or signed-out. |
| `/onboarding/child` | Step 1: child + school hours | 1 | |
| `/onboarding/trackers` | Step 2: choose trackers | 1 | |
| `/onboarding/invite` | Step 3: invite people, QR | 1 | |
| `/` | Σήμερα (Today) | 1 | Suggested row, meal slots grid, others grid, toast, timer bar. |
| `/entry/:id` | Details sheet (also opened as overlay without route change) | 1 | Deep-linkable for notifications. |
| `/bedtime` | Night screen while sleep is running | 1 | Auto-shown after starting sleep; dark theme. |
| `/day/:date?` | Ημέρα: timeline for a child-day | 1 | Swipe/arrows for previous/next day; running timer at top. |
| `/week/:isoWeek?` | Week grid + sleep bars | 2 | Reached from Ημέρα header toggle "Ημέρα / Εβδομάδα". |
| `/insights` | Τάσεις: sentence builder, chart, finding, saved questions | 2 | |
| `/export` | Εξαγωγή | 1 (CSV) / 2 (rest) | From Τάσεις and Οικογένεια. |
| `/family` | Οικογένεια: children, members, pending invites, class connection, family settings | 1 | |
| `/family/invite` | Invite sheet: role, label, children, history, expiry → link + QR | 1 | |
| `/family/members/:userId` | Member detail and actions | 1 | |
| `/family/children/new` | Add child | 1 | Same form as onboarding. |
| `/family/children/:id` | Child settings: profile, school, meal slots, trackers, archive, delete | 1 | |
| `/family/settings` | Family name, time zone, places, leave, transfer, delete | 1 | |
| `/me` | Account: name, colour, language, simple mode, notifications, devices, sign-in codes, "Λεπτομέρειες μετά από κάθε καταγραφή" (per device), delete | 1 | |
| `/install` | Install guide (iOS/Android/desktop) | 1 | Also shown as a dismissible card on Today until installed. |
| `/school` | A teacher's granted children, across families (file 09) | 2 | The grant itself is edited from `/family/members/:userId` by the owner/parent who invited them. |
| `/school/bulk/:tracker/:slot?` | Bulk entry for several granted children at once | 2 | |

### Phase 3 routes: therapy support (file 16)

| Route | Screen | Notes |
|---|---|---|
| `/care` | Specialist caseload: their children across families | Each family loaded separately (SEC-47). |
| `/care/child/:id` | Goals, exercises, practice, observations, session notes | Specialist and parents. |
| `/care/goal/:id` | Goal and exercise editor | Specialist (own discipline) and parents. |
| `/care/session/new` | New session note | Specialist. |
| `/care/report/:specialistId` | Pre-session report, print-styled | Specialist and parents. |
| `/family/care` | Ομάδα φροντίδας: specialists, scope, last viewed, consent | Parents. |

Today gains an "Ασκήσεις" section (due home exercises as tiles) under "Γεύματα" when a child has active exercises.

## Screen specs

### Σήμερα (Today)
- Sections: "Προτείνεται τώρα" (max 3 tiles, yellow ring), "Γεύματα" (meal slots in order, then Σνακ, Δραστηριότητα), "Υπόλοιπα" (sleep, enabled optional trackers, "Άλλο" → opens list of all trackers incl. disabled for one-off logging).
- Grid: 3 columns on phones, 4 on ≥ 600 px. Tile min 88×84 px.
- Tile shows icon, label, subtitle (usual time / last logged time + who / count today).
- After a tap saves, the details sheet opens by itself on the new entry (file 05, "Details sheet"); there is no toast after a save. Δραστηριότητα opens the activity list first (built-ins, then the family's own activities, then "Νέα δραστηριότητα"), and the same sheet carries on to the details. The design reference still shows the older toast; file 05 wins.
- Toast at bottom above tab bar only for deletes ("Διαγράφηκε" · "Αναίρεση", 5 s), and for saves when the automatic sheet is switched off in `/me`.
- Empty/first-day state: short line "Πάτα ένα κουμπί όταν συμβαίνει κάτι. Αυτό είναι όλο." above the grid for the first 3 days.
- Install card (until installed), dismissible.

### Ημέρα (Day timeline)
- Header: date "Σάββατο 12/12", prev/next arrows, toggle Ημέρα/Εβδομάδα (Phase 2).
- Running timer card at top.
- List: time, coloured dot, title "<Tracker> · <main value>", secondary line (foods / note / place), "από <name>". Day tags as chips at top ("Άρρωστος").
- Summary strip at the end of the day: sleep total, meals done n/5, snacks count, activity minutes, screen minutes.
- Tap item → details sheet. Possible duplicates show a badge.

### Εβδομάδα (Week) — Phase 2
- Grid rows: Ξύπνημα, each meal slot, Σνακ (count shading), Οθόνη (minutes shading); columns Mon–Sun. Cell colour intensity = amount; coral = missed; grey = not applicable; dashed = future.
- Below: night sleep bars per day with hh:mm.
- One plain-language finding (from insights engine) if a sufficiently strong difference exists.

### Τάσεις (Insights) — Phase 2
See file 10.

### Οικογένεια (Family)
Sections in order: Παιδιά (cards with avatar, name, age; "+ Προσθήκη"), Μέλη (avatar, name/label, role chip, scope line — a teacher's row shows their grant summary, Phase 2), Εκκρεμείς προσκλήσεις, Ρυθμίσεις οικογένειας, Εξαγωγή. Button: "Πρόσκληση με σύνδεσμο ή QR" (role choices include Νηπιαγωγός from M12).

### Bedtime (night)
Dark indigo theme. Big "Στο κρεβάτι από 21:15", who, delta from usual. "Πότε αποκοιμήθηκε;" chips. Bedtime routine chips (Μπάνιο, Δόντια, Παραμύθι, Οθόνη). Buttons: "Ξύπνησε τη νύχτα (+1)", "Ξύπνησε για τη μέρα". Screen should not be bright: no white surfaces.

## States every screen must handle
Loading (skeleton tiles, not spinners), offline (banner only if an action needs the network), empty, error (retry), permission denied (explain role), and long Greek words (labels use `hyphens: manual` with `&shy;` points defined in i18n for long meal names, never break mid-syllable automatically).
