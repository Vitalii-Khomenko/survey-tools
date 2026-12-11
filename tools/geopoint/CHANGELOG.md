# Changelog

## 2.0.1 — 2026-12-11

### Added
- **Link back to the start page.** A small `← Tools` button left of the brand mark opens the survey-tools hub (`index.html`, also at <https://vitalii-khomenko.github.io/survey-tools/>). On a phone it shows only `←`. Nothing else in the tool changed.

## 2.0.0 — 2026-12-10

The three 1.x pages of the Geopoint-extractor-and-triangulator repository — extractor, triangulator and FixPoint name checker — joined as one tool with three tabs, `tools/geopoint` in the [survey-tools](https://github.com/Vitalii-Khomenko/survey-tools) repository.

### Kept
- Extractor rules and output: File1 and File2 byte-identical to 1.x on the synthetic protocol and on a real one (golden tests).
- Name-check matching: the same pairs as 1.x at every tolerance; the same TXT export.
- `computed_coords.txt` format and the rule that known points keep their coordinates.

### Fixed
- **Free station for any orientation.** 1.x started Gauss-Newton at orientation 0 and converged to a wrong station when the instrument was oriented near 200 gon (8.2 m off in the test case of `tests/core.test.mjs`); the separate auto-detect only wrote to the log, and its result was not used by *Solve*. 2.0 computes the least-squares station in closed form (the same optimum when 1.x converged, checked to 0.1 mm) and lets you choose the Hz sense or pick it automatically.
- `.lqp` files are Windows-1252: 1.x read them as UTF-8, so umlauts became replacement characters. 2.0 decodes them correctly.
- *Show only name mismatches* in 1.x replaced the stored result, so a later export contained only that subset; 2.0 filters the view and the export together, without losing the full result.

### Changed
- **Technical UI** shared with the other survey tools: tabs, status line, stat tiles, tables, dark and light theme, one column on phones. `alert` dialogs replaced by the status line.
- The extracted files can be handed to triangulation, and the computed points to the name check, without saving and loading files.
- File2 check works against the loaded protocol instead of asking for it again.
- Diagnostics: residuals per reference, RMS without each reference, difference to the protocol's station, computed − known for every known point.
- Name check: text areas instead of rich editors; points without a partner and without a height are counted.
- `computed_coords.txt` keeps the file order (1.x put numeric IDs first, a side effect of JavaScript objects).

### Added
- A synthetic `.lqp` with the real layout (`scripts/make-synthetic-lqp.mjs`), golden files from the 1.x pages, unit tests and E2E tests in Chromium and Firefox.
