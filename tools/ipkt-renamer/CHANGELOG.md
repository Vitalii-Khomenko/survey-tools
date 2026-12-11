# Changelog

## 2.0.1 — 2026-12-11

### Added
- **Link back to the start page.** A small `← Tools` button left of the brand mark opens the survey-tools hub (`index.html`, also at <https://vitalii-khomenko.github.io/survey-tools/>). On a phone it shows only `←`. Nothing else in the tool changed.

## 2.0.0 — 2026-12-10

Rewrite of the IPKT Group Path Renamer (Punkt-Name-Changer 1.x) as `tools/ipkt-renamer` in the [survey-tools](https://github.com/Vitalii-Khomenko/survey-tools) repository. The renaming rules are unchanged: the sample file renames byte for byte as with 1.x.

### Changed
- **Technical UI** shared with the other survey tools: status line, numbered steps 01–05, group cards with a live name preview, an MQ line per group (measured, missing, bridge), stat tiles, problem and note lists, a 50-row preview. Dark and light theme; one column on phones.
- **Live workflow.** The separate *Discover*, *Analyze* and *Build* buttons are gone. Every change replans at once, and the downloads are enabled only while the result is valid, so a download always matches the screen.
- **Better defaults.** Groups starting with `G` default to rail (G), the others to prism (P), with unique path numbers per type. 1.x set every group to G, and path numbers collided after 10 groups.
- **Project prefix** applies to every group in one step and is remembered with the duplicate tolerance.
- Code split into `core.js` (rules, no DOM) and `app.js` (DOM). Node-only build and tests; Python is no longer needed. The GeoField header, footer and fonts were removed.

### Added
- A note when the same Point ID appears twice in one group (both copies get the same new name).
- Decimal comma in every number field.
- Unit tests for every rule and worked example, byte-exact golden files, and E2E tests in Chromium and Firefox.
