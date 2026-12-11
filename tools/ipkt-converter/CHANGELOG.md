# Changelog

## 3.2.1 — 2026-12-11

### Added
- **Link back to the start page.** A small `← Tools` button left of the brand mark opens the survey-tools hub (`index.html`, also at <https://vitalii-khomenko.github.io/survey-tools/>). On a phone it shows only `←`. Nothing else in the tool changed.

## 3.2.0 — 2026-12-10

### Changed
- **Moved into the [survey-tools](https://github.com/Vitalii-Khomenko/survey-tools) repository** as `tools/ipkt-converter`. The app is now `apps/ipkt-converter.html` (was `ipkt_to_txt.html` in the retired IPKT-to-txt repository).
- Theme toggle, status line, downloads, clipboard, drop zone and saved settings come from the shared `shared/ui.js`; base styles from `shared/ui.css`; the E2E browser drivers from `shared/test-kit.mjs`. One build (`scripts/build.mjs`) and one CI for all tools. The page looks and behaves as before.
- Saved settings now use the key `surveyTools.ipkt-converter.settings` and the theme `surveyTools.theme`. Settings saved by the old page are not carried over.
- The footer shows `survey-tools · ipkt-converter v3.2.0`.
- The E2E ZIP check reads the archive in Node; Python is no longer needed for the tests.

## 3.1.2 — 2026-12-10

### Added
- **`DESIGN_SYSTEM.md` 1.1, §10 Repository layout**: one tree, file names, npm scripts, build script, CI and `.gitignore` for every tool repository (IPKT-to-txt, Point-Grouping, Autobahn-Axis-Staking).
- `samples/SITE_A.ipkt` and `samples/SITE_B.ipkt` (synthetic) and `npm run sample` to regenerate them. The E2E tests now use these files.
- E2E: 375 px phone layout check and a check that the CSS applies under the CSP.
- Phone screenshot `docs/screenshot-mobile.png`.

### Changed
- `scripts/build.mjs` is the shared standard build: it exports `buildHtml()`, rejects external `href`/`src`, escapes `</script` and allows `blob:` images.
- `.gitignore` also covers `*.csv` and `private/`, and re-includes `samples/`.

## 3.1.1 — 2026-11-27

### Added
- **`DESIGN_SYSTEM.md`**: the Technical UI standard (tokens, layout, components, behaviour, docs). This repo is its reference implementation.
- `AGENTS.md` with the rules for coding agents.

### Changed
- `EXTENSIONS.md` renamed to `ROADMAP.md` (the standard document set).

## 3.1.0 — 2026-11-27

### Added
- **Point range export.** The new *Points to export* field accepts `1-20`, `21-30`, `1, 5, 9`, `30-` (to the end), or a mix like `1-10, 15, 40-`. There are quick buttons for All / 1–20 / 21–30. The file name gets a range suffix (`site_1-20.txt`).
- **Batch mode.** Drop up to 20 `.ipkt` files. Merge them into one TXT or download one TXT per file as a ZIP (built-in ZIP writer, no dependencies).
- **Output options.** Separator (space / tab / comma / semicolon), column order (`P X Y Z` / `P Y X Z`), line endings (LF / CRLF). Saved automatically.
- **Data checks.** Duplicate point names are always flagged. An optional coordinate check covers Gauss–Krüger (DE), UTM, UTM with zone prefix, or custom bounds. Flagged rows are highlighted in the preview.
- **E2E tests** in real browsers: Chromium (CDP) and Firefox (WebDriver BiDi), also in CI.
- New *Warnings* and *To export* counters.

## 3.0.0 — 2026-11-27

### Fixed
- **App did nothing when opened.** The committed `ipkt_to_txt.html` had stale CSP hashes, so the browser blocked all scripts and styles. Rebuilt the file, and added `npm run verify` to catch this before it is committed again.
- The encoding fallback used Windows-1251 (Cyrillic) for every non-UTF-8 file, which garbled German umlauts (`Höhe` → `Hцhe`). Auto-detect now tells Windows-1252 and Windows-1251 apart.
- A UTF-8 character cut at the 512 KB sample boundary no longer triggers the wrong encoding guess.
- A UTF-8 BOM is stripped.

### Added
- One-drop workflow: loading a file auto-detects the encoding and columns and converts immediately.
- Live re-conversion when you change a column number or the encoding.
- Color-coded sample row that shows which column is mapped to Point / X / Y / Z. The assign target moves to the next field after each click.
- Stats panel (points, skipped, without Z) and a skipped-rows report with line numbers.
- Preview table with columns and a sticky header.
- Copy-to-clipboard button.
- Windows-1252 encoding option.
- File info panel (name, size, detected encoding).
- The theme follows the system preference by default.

### Changed
- Complete visual redesign: technical dark/light theme, monospace data, step-based layout (01 Source → 02 Mapping → 03 Output).
- The "Save settings" button was removed. The mapping and encoding are now saved automatically.
- Documentation rewritten.

## 2.0.0
- Hardened converter: CSP, input limits, strict decimals, safe DOM rendering.
