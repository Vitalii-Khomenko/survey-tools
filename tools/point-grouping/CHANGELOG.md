# Changelog

## 4.1.1 — 2026-12-11

### Added
- **Link back to the start page.** A small `← Tools` button left of the brand mark opens the survey-tools hub (`index.html`, also at <https://vitalii-khomenko.github.io/survey-tools/>). On a phone it shows only `←`. Nothing else in the tool changed.

## 4.1.0 — 2026-12-10

### Changed
- **Moved into the [survey-tools](https://github.com/Vitalii-Khomenko/survey-tools) repository** as `tools/point-grouping`. The app is now `apps/point-grouping.html` (was `group_points.html` in the retired Point-Grouping repository).
- Theme toggle, status line, downloads, clipboard, drop zone and saved settings come from the shared `shared/ui.js`; base styles from `shared/ui.css`; the E2E browser drivers from `shared/test-kit.mjs`. One build (`scripts/build.mjs`) and one CI for all tools. The page looks and behaves as before.
- Saved settings now use the key `surveyTools.point-grouping.settings` and the theme `surveyTools.theme`. Settings saved by the old page are not carried over.
- The footer shows `survey-tools · point-grouping v4.1.0`.

## 4.0.1 — 2026-12-10

### Changed
- `DESIGN_SYSTEM.md` 1.1 with §10 Repository layout, the standard for all tool repositories.
- `scripts/build.mjs` is the shared standard build (exports `buildHtml()`, rejects external links, allows `blob:` images). `group_points.html` rebuilt; only its CSP line changed.
- `.gitignore` re-includes `samples/`.

## 4.0.0 — 2026-12-10

### Fixed
- **The app did nothing in the browser or on phones.** The committed `group_points.html` had been edited after the build, so its CSP hashes no longer matched the inline script and style. The browser blocked both, and the page showed unstyled, dead HTML. The file is rebuilt, and `npm run verify` (also in CI) now fails on a stale build.

### Changed
- **Technical UI redesign** following `DESIGN_SYSTEM.md`, shared with IPKT-to-txt and Autobahn-Axis-Staking. It adds a topbar with an offline badge, a status line, numbered panels `01–04`, monospace data, stat tiles with a highlighted *To export* count, coloured data roles (point, group, X, Y, Z), an empty state, and a mobile layout.
- **Dark theme by default**, following the system setting until you toggle it.
- **Groups as chips per file**, with a selection that survives filtering. *Select all / Select none* act on the matching groups.
- **Live output.** The preview table, counters and X/Y/Z extent update on every change; there is no separate export step before the download.
- The export settings are remembered.
- Repository layout and documents follow the shared standard: `TASK_SPECIFICATION.md` → `TECHNICAL_SPECIFICATION.md` (with F/S IDs), `FUTURE_IMPROVEMENTS.md` → `ROADMAP.md`, new `CHANGELOG.md`, `AGENTS.md`, `DESIGN_SYSTEM.md`, `docs/` screenshots, `samples/`.
- `.gitignore` ignores all `*.txt` / `*.csv` survey data instead of listing single file names.

### Added
- **Remove one file** (✕) without clearing the session.
- **Reasons for everything skipped:** each skipped file and line (with line number) and each duplicate name left out of the export is listed.
- **Download file name** field; Enter downloads. Default `<input>_groups.txt` / `.csv`.
- **Copy** to clipboard.
- A semicolon directly after the point name (`2001;500049.231;5399981.083;101.054`) is accepted.
- Files without `.txt` but with the `text/plain` type are accepted (some phone file pickers send these).
- `tests/e2e.test.mjs`: real-browser tests in Chromium (CDP) and Firefox (WebDriver BiDi), including a 375 px mobile layout check.
- CI on GitHub Actions: build check, unit tests, E2E.
- Synthetic sample files in `samples/`.

## 3.0.0 — 2026-08-05

- Hardened rewrite: `src/` sources with a build script, strict CSP with hashes, `textContent` only, `Map`-based grouping, CSV formula neutralisation, import limits, SHA-256 duplicate-file detection, unit and build tests.

## Earlier

- Dark/light theme, drag and drop, statistics, group search, optional Z coordinate, negative coordinates.
- Initial release: group points by name and export them.
