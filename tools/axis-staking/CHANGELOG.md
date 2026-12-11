# Changelog

## 0.5.1 — 2026-12-11

### Added
- **Link back to the start page.** A small `← Tools` button left of the brand mark opens the survey-tools hub (`index.html`, also at <https://vitalii-khomenko.github.io/survey-tools/>). On a phone it shows only `←`. Nothing else in the tool changed.

## 0.5.0 — 2026-12-10

### Changed
- **Moved into the [survey-tools](https://github.com/Vitalii-Khomenko/survey-tools) repository** as `tools/axis-staking`. The app is now `apps/axis-staking.html` (was `axis_staking.html` in the retired Autobahn-Axis-Staking repository).
- Theme toggle, status line, downloads, clipboard, drop zone and saved settings come from the shared `shared/ui.js`; base styles from `shared/ui.css`; the E2E browser drivers from `shared/test-kit.mjs`. One build (`scripts/build.mjs`) and one CI for all tools. The page looks and behaves as before.
- Saved settings now use the key `surveyTools.axis-staking.settings` and the theme `surveyTools.theme`. Settings saved by the old page are not carried over.
- The footer shows `survey-tools · axis-staking v0.5.0`.

## 0.4.0 — 2026-12-10

### Changed
- **Standard repository layout** (`DESIGN_SYSTEM.md` §10), the same as in IPKT-to-txt and Point-Grouping. The release file moved from `dist/axis-staking.html` to **`axis_staking.html`** at the repository root. Download the new file; the old path no longer exists.
- Sources renamed: `geometry.js` → `core.js` (now an ES module), `ui.js` → `app.js`, `style.css` → `styles.css`, `index.html` → `template.html`. The app itself is unchanged.
- **Node.js only.** `build.py` → `scripts/build.mjs`, `make_copy.py` → `npm run copy -- NAME` (copies go to `copies/`), `test/make_sample.js` → `npm run sample`. Python is no longer needed.
- Tests moved to `tests/` and run with `node:test`: `core.test.mjs`, `build.test.mjs`, `e2e.test.mjs`. `sample/` → `samples/`.
- CI is the shared workflow: `npm run verify`, unit + build tests, E2E in Chromium and Firefox.
- `.gitignore` ignores all `*.txt` / `*.csv` survey data except `samples/`.

### Added
- E2E: Firefox (WebDriver BiDi), file picker, download content checked against `samples/output_example.txt`, drag and drop, 375 px mobile layout, CSS applied under the CSP.
- Unit test: `samples/input.txt` with the default parameters gives exactly `samples/output_example.txt`.
- Phone screenshot `docs/screenshot-mobile.png`.

## 0.3.0 — 2026-11-27

### Changed
- **Technical UI redesign** following `DESIGN_SYSTEM.md`, shared with the other survey tools. It adds a topbar with an offline badge, a status line, numbered panels `01–03`, monospace data, stat tiles with a highlighted key count, axes colour-coded by side in the plan and table, an empty state, and a mobile layout.
- **Dark/light theme toggle.** It follows the system setting until you choose, and the choice is remembered.
- The drop zone is now a full button (click to browse, or drop), and there is a *Clear* button.
- `SPEC.md` was renamed to `TECHNICAL_SPECIFICATION.md` and restructured with requirement IDs. The open points moved to `ROADMAP.md`.
- Documentation was rewritten in the shared technical style. Screenshots use synthetic data.

### Security
- **CSP without `'unsafe-inline'`.** `build.py` now pins the inline script and style blocks with SHA-256 hashes.

### Added
- `python3 build.py --check` fails when `dist/` is stale (stale hashes would block the app).
- `test/e2e.js` is a real-browser test with no dependencies (headless Chromium via CDP).
- CI on GitHub Actions: unit tests, build check, E2E.

## 0.2.0 — 2026-11-23

- Redesigned UI: two-column layout, stat tiles, grouped parameters, drag and drop, dark-mode plan, legend.
- German summary for colleagues (`README.de.md`).
- `make_copy.py` builds a single-file copy under a custom name.
- Separate edge insets for the first and last point of each axis.
- E/N position outlier check, CSP and input limits, excluded points shown in the plan.
- Automatic exclusions capped at 20 % of the points.
- Gross height errors rejected automatically, and a separate road-surface report.

## 0.1.0 — 2026-11-20

- Initial release: monitoring point positions on a fitted road plane.
