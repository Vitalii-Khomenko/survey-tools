# Changelog

## 2.0.1 — 2026-12-11

### Added
- **Link back to the start page.** A small `← Tools` button left of the brand mark opens the survey-tools hub (`index.html`, also at <https://vitalii-khomenko.github.io/survey-tools/>). On a phone it shows only `←`. Nothing else in the tool changed.

## 2.0.0 — 2026-12-10

Rewrite of the Universal Coordinate Converter (1.x) as `tools/coordinate-converter` in the [survey-tools](https://github.com/Vitalii-Khomenko/survey-tools) repository.

### Fixed
- **WGS84 → GK was off by up to about 7 m.** 1.x used a separate 3-parameter shift and a non-iterative latitude for this direction, so a point converted GK → WGS84 → GK did not come back to where it started. 2.0 uses the exact inverse of the GK → WGS84 transformation; the round trip is within 1 mm. GK → WGS84 and SWEREF99 results are unchanged.

### Changed
- **Technical UI** shared with the other survey tools: direction tabs, status line, numbered steps, stat tiles, problem and note lists with line numbers, live conversion while you type. Dark and light theme; one column on phones.
- **No OpenLayers and no CDN.** The map is a small built-in tile viewer. It loads nothing until you press **Load map**, and the CSP allows only the two tile hosts as images (`connect-src` stays `'none'`).
- One input box with three directions, each keeping its own text; one result table per direction.
- TXT export has a header row and is tab-separated.
- Code split into `core.js` (formulas, parsing, export; no DOM) and `app.js`. Node-only build and tests; Python is no longer needed. The GeoField header, footer and fonts were removed.
- Examples and samples use synthetic points only.

### Added
- Import summary (comments, unreadable lines, extra fields, default heights) and notes for points outside the GK area or the SWEREF99 18 00 strip.
- Unit tests with the 1.x baselines and round trips, and E2E tests in Chromium and Firefox.
