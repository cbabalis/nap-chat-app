# 12. Greek interface and i18n

## Setup

- i18next with `react-i18next`, default and fallback language `el`. English (`en`) is added in Phase 3 with the same keys.
- Starting catalogue: `i18n/el.json` in this folder. Copy it to `src/i18n/el.json`. Add keys as needed; never hard-code UI text.
- Use i18next plurals (`_one`, `_other`) for counts.
- `<html lang="el">`.

## Copy rules

- Friendly, informal second person ("εσύ"): "Πάτα", "Στείλε", "Δες".
- Short past-tense verbs for logs: "Ξύπνησε", "Έφαγε μισό", "Κοιμήθηκε 9ώ 50′".
- Use the child's name, not "το παιδί": "Ο Νίκος έφαγε μισό". Gendered articles: store the child's grammatical gender (`children.gender`: `m` | `f` | `n`, asked as "Αγόρι / Κορίτσι / Χωρίς προτίμηση" in the child form) and use helper `article(child, case)` for "ο/η", "του/της", "τον/την". Fall back to "του/της" forms when unknown.
- Meal names: Πρωινό, Δεκατιανό, Μεσημεριανό, Απογευματινό, Βραδινό. Families can rename slots; the export keeps the slot key too.
- Never use all caps (Greek capitals drop accents and become hard to read).

## Formats

- Time: 24-hour `HH:mm` (13:00). Durations: `9ώ 50′` (hours "ώ", minutes "′"). Long form in sentences: "περίπου 1,5 ώρα".
- Dates: short `12/12`, with weekday `Σάββατο 12/12`, full `12 Δεκεμβρίου 2026` (use `date-fns/locale/el`, genitive month names).
- Weekday abbreviations: Δευ, Τρι, Τετ, Πεμ, Παρ, Σαβ, Κυρ; single letters in tight grids: Δ Τ Τ Π Π Σ Κ.
- Weeks start on Monday.
- Decimal comma: `10,4ώ`, thousands with dot: `1.284` (use `Intl.NumberFormat('el-GR')`).

## Long words

Greek labels are long ("Μεσημεριανό", "Απογευματινό", "Δραστηριότητα"). Tiles use `hyphens: manual` and the catalogue contains soft hyphens (`­`) at good break points for tile labels (`trackers.slots.*`, `trackers.activityShort`). Do not use `overflow-wrap: anywhere` on tiles. Test every label at 360 px width.

## Search and sorting

Foods and names are compared accent-insensitively and case-insensitively: normalise with `str.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('el')`, and handle final sigma (ς → σ) when matching. Sort with `Intl.Collator('el')`.

## File names

Transliterate Greek to Latin for export file names (simple ELOT 743 mapping in `src/lib/translit.ts`), e.g. `routine_nikos_2026-12-01_2026-12-31.csv`.
