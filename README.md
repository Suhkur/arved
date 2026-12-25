# Arved — installable PWA

Mobile app build of the meter calculator for Tallinn. Tailwind and the
Inter typeface are now compiled and self-hosted, so the app needs no CDN and runs
fully offline after the first load.

## What it does

- Three meters (cold water and hot water in m³, electricity in kWh) with
  editable tariffs. Hot water is optional: leave both readings empty if the
  flat has no hot-water meter, and old saved data/history without it keeps
  working unchanged.
- Electricity tariff can be a fixed package price or exchange-based
  (Nord Pool spot): in exchange mode you enter the period's average spot
  price plus seller margin and network fee (all €/kWh) and the effective
  tariff is their sum. The app is offline and never fetches live prices —
  check the monthly average at Elering / Nord Pool and type it in.
- A forecast for the next period under the total: the same month last year
  when that is in history, otherwise the average of the last up-to-3
  period totals. Hidden until at least two periods are saved. Next to it,
  the total of the last 12 saved periods as one number.
- Optional heating line (RU «Отопление» / ET «Küte»): by area
  (€/m² × apartment m², the usual housing-association way) or a fixed
  monthly sum, plus an optional "other costs" fixed line (waste,
  maintenance, …). Both are included in the total, history, CSV,
  forecast and split; old data and old CSV files without them keep
  working. CSV import accepts the current 26-column export and the
  older 25-, 21- and 12-column formats.
- "Readings at move-in" card: the base values the meters showed when the flat was
  taken over. They ship empty — you type them once from your handover act — and
  while the previous reading still mirrors the base, editing the base updates it
  too. The card also shows a running "since move-in" total. Once filled,
  the section collapses (expandable; the choice is remembered).
- No demo history is shipped: a fresh install starts with an empty history
  list, a three-step onboarding hint (tariffs → readings → save) and a
  friendly empty state; both disappear once the first period is saved.
- Live totals, and a trend line showing the change against the last saved period.
- Saving a reading moves the current value into the previous field and advances the
  period label to the next month.
- History is a card list that fits a phone screen, with load and delete per entry.
  Deleting shows an undo action in the toast for six seconds.
- "Export CSV" in the history header downloads the whole history, oldest
  period first: period, cold/hot water and electricity previous/current/diff, tariffs
  (including exchange components),
  per-meter costs and total. The file is UTF-8 with BOM, semicolon-delimited
  with comma decimals, so it opens correctly in Excel/LibreOffice under
  RU/ET locales; headers follow the current interface language.
- "Import CSV" next to it reads such a file back (button, or drag-and-drop
  onto the history section) to move history between devices or restore it.
  Existing history is never wiped: a period already present is updated, new
  periods are added, the rest stays; the toast reports added/updated/skipped
  counts and offers undo. Headers in RU, ET or EN are accepted regardless
  of interface language, as are comma-delimited files with dot decimals and
  old 12-column exports from before hot water existed.
- RU / ET / EN interface switch, all persisted.
- Three themes cycled by the header toggle: light, dark, and the signature
  Arved theme — deep dark-green forest with a rich emerald accent and a
  gradient total. The choice is remembered (and carried in the JSON backup)
  and applied before the first paint so the app never flashes. All share one
  minimal design: an airy sheet with hairline dividers, a single green accent
  and a huge total — near-white in light, deep neutral (`#14181f`) in dark.
- Simple / Advanced mode toggle. New users start in Simple: cold-water and
  electricity tariffs and readings, total, forecast and history, plus a
  first-run "do you have a hot water meter?" question that keeps the hot
  section visible if yes. Hot water, heating, other costs, exchange-tariff
  fields, bill split and move-in base hide in Simple, but filled values
  still count into the total, with an "including heating and other: X €"
  line under it. Existing users with data keep the full view by default;
  the mode and the hot-meter answer persist and travel in the backup.
- A bar chart of the last twelve periods, switchable between € and kWh.
- A sanity warning when a reading is several times the previous period or above a
  hard threshold, shown in the totals panel without blocking the save.
- Split the total between flatmates: equal shares by headcount or custom
  percentages, per-person amounts always sum exactly to the total, with a
  copy/share text summary (RU/ET/EN). The section is collapsed by default
  unless it was used before; the open/closed choice is remembered.
- Exchange-tariff fields stay collapsed while a fixed package is selected,
  and Reset lives in a danger zone at the bottom, away from CSV
  export/import.
- "Meter photo" per meter, shown only where the browser supports the
  native TextDetector API (Chrome/Android): digits are recognised and
  prefilled into the current-reading field for you to verify — never
  auto-saved. On iOS/Safari, where there is no OCR, the photo buttons are
  hidden. Tesseract.js is deliberately not bundled: its wasm + language
  data would add megabytes to the offline precache for unreliable accuracy
  on meter displays.
- One-button JSON backup/restore of ALL data (history, tariffs, current
  fields, move-in base readings, language, theme, reminder) for moving
  to a new phone; restore asks for confirmation and can be undone from
  the toast. The backup file carries a format version.
- Monthly reading reminder: pick a day (1–28); the app shows a banner
  when you open it on/after that day and a Notification if you granted
  permission. An offline PWA cannot send real background push without a
  server, so there is also an .ics download — a recurring calendar event
  on the phone is the reliable reminder.
- "Install app" button appears when the browser fires the install prompt.

## Project layout

```
index.html            app markup + UI logic
calc.js               pure calculation logic (shared with tests)
test/*.test.js        calculation + CSV export/import tests, run with `npm test`
manifest.json         install metadata, icons, colors
sw.js                 service worker: precache + offline navigation
css/app.css           compiled Tailwind output (committed, do not edit by hand)
src/input.css         Tailwind source: font-face, base tweaks, @tailwind layers
tailwind.config.js    design tokens (slate 850/900/950, Inter font stack)
fonts/*.woff2         Inter variable font, 4 subsets, ~184 KB total
icons/*.png           192/512 any + maskable, 180 apple-touch
scripts/make-icons.py regenerates icons from the droplet mark
```

Keep every file at the same level as `sw.js`. All precache paths are relative to
the service worker, so the app works from a domain root or from a subfolder — but
only if the folder structure stays intact.

## Quick start

```bash
npm install          # or: npm ci
npm run build        # src/input.css -> css/app.css (minified)
npm run serve        # http://localhost:4173
```

`npm run dev` rebuilds the CSS on save. The compiled `css/app.css` is committed,
so you can deploy without running a build at all.

## Deploy

Any static host works: GitHub Pages, Netlify, Cloudflare Pages, Vercel, a VPS.

- HTTPS is required for the service worker and for the install prompt.
- No build step is needed on the host; upload the folder as-is.
- Do not rename `sw.js` or move it into a subfolder unless you move `index.html`
  with it.

## Install on a phone

- Android / Chrome: open the site, menu → "Install app" (or the in-page prompt).
- iPhone / Safari: Share → "Add to Home Screen". iOS uses
  `apple-touch-icon-180.png` and the `apple-mobile-web-app-*` meta tags.
- Installed name is "Arved" (`short_name`); the droplet icon sits in the
  green accent on the A-dark sheet colour, maskable variants keep the
  artwork inside the Android safe zone, and manifest theme/background
  colours match the dark theme (`#0b0e13`).

## Releasing an update

The service worker answers from cache first, so a browser will keep showing the
old files until the cache version changes. That bump is automatic: `VERSION`
in `sw.js` is a content hash of the precached files, maintained by
`scripts/bump-sw.js` — never edit it by hand.

1. `npm run release` — rebuilds the CSS, bumps `VERSION` if any shipped
   file changed, and runs the tests. (`npm run build` alone does the first
   two; `npm run bump-sw` only the bump.)
2. Commit, including the updated `sw.js`.
3. Deploy.

If a shipped file changes without a bump, `npm test` fails with a
"stale VERSION" message, so a forgotten bump cannot slip through.

`index.html` registers the worker, and when a new version takes over it reloads
the page once so the fresh shell is shown. Old caches are deleted on activation.

## Tests

```bash
npm test              # calculation tests (plain Node, no dependencies)
```

## Testing offline

1. `npm run serve`, open the app, wait a second so the shell precaches.
2. DevTools → Application → Service Workers → tick "Offline".
3. Reload: the calculator, styles, font and saved readings all still work.

Readings, tariffs and history live in `localStorage` under
`tallinn_local_inputs_v2`, `tallinn_local_history_v2`, `tallinn_local_base_v3`,
`tallinn_local_theme_v3`, `tallinn_calc_lang_v2` and `tallinn_local_reminder_v1`.
They stay on the device and survive app updates. Clearing site data erases them.

## Wrapping it as an Android APK

- PWABuilder: paste the deployed HTTPS URL, generate the Android package.
- Capacitor: `npm i @capacitor/core @capacitor/cli @capacitor/android`,
  `npx cap init`, `npx cap add android`, copy this folder to `www/`, then
  `npx cap sync android`.

Both routes reuse the same files. Since nothing loads from a CDN any more, the
packaged app looks identical offline.

## Regenerating icons

```bash
pip install cairosvg
npm run icons
```
