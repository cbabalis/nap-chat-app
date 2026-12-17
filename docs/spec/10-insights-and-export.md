# 10. Insights and export

## Insights (Phase 2)

### Sentence builder

> Δείξε **[μέτρο]** για **[καταγραφή]** ανά **[ιδιότητα]** στις **[περίοδος]** (+ φίλτρα)

Each bracket is a chip that opens a picker sheet. The query is a JSON object (stored in `saved_queries.query`):

```json
{
  "tracker": "meal",
  "slot": "lunch",                       
  "measure": { "op": "avg", "field": "attrs.amount" },
  "groupBy": "place",
  "period": { "last": 56, "unit": "day" },
  "filters": [ { "field": "day_tag", "op": "not_in", "value": ["sick"] } ],
  "dayMode": "child"                     
}
```

**Measures**: `count`, `avg`, `sum`, `min`, `max`, `share` (share of entries where field in values, e.g. amount ∈ {3,4}), and derived measures: `duration` (end−start, minutes), `time_of_day` (average clock time, computed circularly around midnight for bedtimes), `daily_total` (sum per child-day, then averaged).

**Group-by attributes**:
- Time: day of week, school day vs weekend, week, month, time-of-day bucket (morning/noon/afternoon/evening).
- Context: place, logged by, day tag.
- Tracker fields: meal slot, foods (one entry counts for each food), amount, snack kind, activity type (own activities group by `custom.key` and show their current label), indoor/outdoor, with whom, mood.
- Cross-tracker buckets (the interesting ones): "night sleep before" (< 9.5h, 9.5–10.5h, > 10.5h), "had nap/rest", "screen time that day" (none, < 1h, ≥ 1h), "sweet snacks that day" (0, 1, 2+). Implemented by computing per-child-day features first, then joining.

**Periods**: last 7/14/28/56/90 days, this month, custom range; optional "compare with previous period".

### Engine

Client-side, in a Web Worker (`src/features/insights/engine.ts`), over entries in Dexie (fetching older ones from `GET /api/families/:fid/entries?from&to&childId` if the period exceeds local cache). Steps: filter → assign child-day → compute day features → explode multi-value fields → group → aggregate. Pure functions, unit-tested with fixtures.

### Charts
- Group-by categorical → horizontal bars sorted logically (weekday order) or by value.
- Over time (week/month) → line or column chart.
- Two groups → side-by-side big numbers with the difference.
- Day × week → heat grid (like the desktop reference).
- Always show `n` (number of days or entries) per group.

### Findings text
Generate one Greek sentence when the largest group differs from the overall mean by > 15% and each compared group has n ≥ 4, e.g. "Τις Παρασκευές κοιμάται περίπου 1,5 ώρα λιγότερο από το Σάββατο. Με βάση 8 Παρασκευές." If n < 4: "Λίγα δεδομένα ακόμα για συμπέρασμα." Never claim causes.

### Saved questions (defaults)
1. Βραδινός ύπνος ανά ημέρα εβδομάδας (8 εβδ.)
2. Μεσημεριανό: σπίτι ή σχολείο
3. Γλυκά σνακ ανά εβδομάδα
4. Οθόνη και ώρα ύπνου
5. Ύπνος και διάθεση (if mood enabled)
6. Ποια φαγητά τελειώνει (share of Όλο/Πολύ by food)

## Export

Available to owner and parent. Phase 1: CSV. Phase 2: XLSX, JSON, PDF summary. There are no read-only share links in this design — everyone who should see anything is already an invited member (file 04).

### Options
Period (this week, month, 3 months, all, custom), trackers (all or chosen), child (current or all), format. Exports respect the current insights filters when started from Τάσεις.

### CSV / XLSX layout (one row per entry)

| Column | Example |
|---|---|
| entry_id | 0193b0c2-… |
| child | Νίκος |
| child_day | 2026-12-12 |
| weekday | Σάββατο |
| tracker | meal |
| tracker_label | Γεύμα |
| slot | lunch |
| slot_label | Μεσημεριανό |
| start | 2026-12-12 12:40 (family time zone) |
| end | |
| duration_min | |
| place | Σχολείο |
| logged_by | κ. Κατερίνα |
| amount | 2 |
| amount_label | Μισό |
| foods | Μακαρόνια; Μπρόκολο |
| … one column per attribute key across selected trackers … | |
| day_tags | sick |
| note | |

- **Formula injection (SEC-23):** any cell starting with `=`, `+`, `-`, `@`, tab or carriage return is prefixed with `'`; XLSX writes user text as string cells only.
- CSV: UTF-8 **with BOM** (so Excel opens Greek correctly), comma separated, RFC 4180 quoting. File name `routine_<child>_<from>_<to>.csv` (transliterate Greek in file names).
- XLSX: sheet "Καταγραφές" (above), sheet "Ημέρες" (one row per child-day: wake, bedtime, sleep total, meals done, amounts per slot, snack count, sweets, activity minutes, screen minutes, mood avg, tags) — this sheet is what most people pivot — and sheet "Πληροφορίες" (export date, filters, field legend).
- JSON: full backup `{ version, exported_at, family, children, child_trackers, members(names only), entries, day_tags }`. Can be re-imported in Phase 3.
- PDF summary: print-styled route `/export/summary?child&from&to`, A4, one page: averages (sleep, wake, bedtime), meals eaten per slot, snacks per week, activity and screen minutes, notable findings. "Αποθήκευση ως PDF" uses `window.print()`.
- Downloads: create a Blob and use an `<a download>`; in installed iOS PWAs use the Web Share API with files where download is unreliable.
