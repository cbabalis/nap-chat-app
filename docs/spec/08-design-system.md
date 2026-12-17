# 08. Design system

Visual reference: `design/reference.html` → "Design system" section.

## Tokens (`src/styles/tokens.css`)

```css
:root{
  color-scheme: light dark;
  --bg:    light-dark(#fffaf0, #13151d);
  --ink:   light-dark(#1d1b2e, #f3efe6);
  --muted: light-dark(#5d5a70, #aaa6b8);
  --card:  light-dark(#ffffff, #1d2030);
  --line:  light-dark(#ece4d4, #2c3044);
  --soft:  light-dark(#f3eee4, #262a3b);
  --brand: light-dark(#2747b8, #1a2766);   /* headers, primary surfaces */
  --sun:   #ffc531;                          /* suggestion ring, highlights */
  --coral: #ff6b4a;                          /* missed, warnings */
  --night: #141633;                          /* bedtime screen */

  /* tracker colours: used for tile icon, timeline dot, chart series, export legend */
  --t-wake:#f29d00; --t-sleep:#6a5ae0; --t-meal:#ff7a45; --t-snack:#e0a100;
  --t-activity:#2fa84f; --t-mood:#e5559a; --t-toilet:#2e96f0; --t-teeth:#13a89e;
  --t-health:#e0453a; --t-water:#2e96f0;

  --r-sm:12px; --r-md:18px; --r-lg:24px; --r-pill:999px;
  --s-1:4px; --s-2:8px; --s-3:12px; --s-4:16px; --s-5:24px; --s-6:32px;
}
```

Added in the pre-release design pass (`tokens.css` is the reference for values):

- `--accent`, `--accent-2`, `--on-accent`: primary buttons (a gradient of the two), selected chips, the active tab, focus rings.
- `--coral-ink`: coral used as text.
- `--shadow-1`, `--shadow-2`: resting and raised surfaces. `--ease`, `--spring`: movement.

Gradients and tints are mixed from the tokens with `color-mix()`, never from new colours.

Dark theme follows the system setting. The bedtime screen always uses the night palette. After 20:00 local time the app switches to dark automatically unless the user chose light in `/me`.

## Typography

- Font: **Manrope** (Google Fonts, has Greek), self-hosted in `public/fonts` for offline use; fallback `"Noto Sans", system-ui, sans-serif`.
- `font-variant-numeric: tabular-nums` on all times and numbers.

| Use | Size / weight |
|---|---|
| Screen title | 26–28 / 800 |
| Sheet title | 20 / 800 |
| Tile label | 12–13 / 800 |
| Body | 15–16 / 600 |
| Meta (subtitles, "από …") | 11–12 / 600, `--muted` |

Simple mode multiplies font sizes and tile sizes by 1.2.

## Components (`src/components`)

| Component | Spec |
|---|---|
| `Tile` | Tinted by its tracker colour, radius 24, 50 px icon square with a white icon; label; subtitle. States: default, suggested (3 px `--sun` outline with a slow glow), done (stronger tint, ✓ badge in activity green that pops in, icon dimmed), missed (subtitle in a coral pill), disabled. Tap = save (with a short vibration where supported); long-press 450 ms = details; `aria-label` includes state. |
| `Sheet` | Bottom sheet, radius 24 top, grab handle, dim backdrop 45%; tapping the backdrop, dragging down and Escape all close it. Focus-trapped, but never auto-focuses a text field. Max height 90 vh, content scrolls. Opens within 100 ms of the tap that saved. |
| `Chip` / `ChipGroup` | Pill 44 px min height, single or multi select, selected = `--accent`. Weekdays sit in one row of seven. |
| `Seg5` | Five equal segments for scale5; selected uses the tracker colour. |
| `Toast` | Dark pill above tab bar, text + up to two actions in `--sun`, 5 s, pauses on touch. Used for deletes and updates, not after a save (the details sheet opens instead). |
| `TimerBar` | Tinted card with label, starter, live elapsed (updates every second only while visible), Stop button. |
| `Avatar` | Circle with initial (Greek capital) on member/child colour; photo if present. |
| `Switch`, `Button` (primary accent gradient, secondary soft, destructive coral text) | 48 px min height. |
| `Hero` | Top of Today: avatar, greeting, date and age, a bar of the day's meals. Morning (until 13:00), day and evening (from 18:00) gradients; white text. |
| `TabBar` | Icon over label, pill behind the active icon; pinned to the bottom; floats as a pill from 600 px wide. |
| Timeline | Tracker-coloured icon circles joined by a thread; the day summary is a grid of stat tiles. |
| `Art` | Original drawings for the welcome screen and empty screens. |
| `QR` | Generated client-side (e.g. `qrcode` package), 220 px, with the link under it. |
| `Bars`, `HeatGrid`, `Line` | Insight charts, HTML/CSS based (see file 10). |

## Icons

Simple line icons, 24 px grid, stroke 2.2, round caps. Use Lucide icons where a match exists (sun, moon, coffee/cup, apple, cookie, bike, book, music, droplet, smile, heart, plus, users) and the custom ones from the reference file (bowl, tooth, nap). No emoji in the UI.

## Accessibility

- Contrast ≥ 4.5:1 for text; tracker colours are only used behind white icons or as dots next to text.
- State is never colour-only (✓, words such as "πέρασε 1ώ").
- All tap targets ≥ 44×44 px; primary actions in the lower two thirds of the screen.
- Respect `prefers-reduced-motion` (no sheet spring, no toast slide).
- Screen-reader labels in Greek; `lang="el"` on `<html>`.

## Motion

Screens rise in (≤ 0.36 s), sheets slide up, toasts and ✓ badges pop, the suggested tile glows, drawings and the night moon drift slowly. All of it stops under `prefers-reduced-motion`.
