# Roadmap

The app stays **offline and dependency-free**. Every item below must keep that privacy and security model.

## ✅ Done in 3.1.2

- Standard repository layout shared by all tool repositories (`DESIGN_SYSTEM.md` §10): `samples/`, shared `build.mjs` and E2E drivers, phone screenshot

## ✅ Done in 3.1.0

- **Browser E2E tests.** Headless Chromium (CDP) and Firefox (WebDriver BiDi): file pick, drag and drop, mapping clicks, range selection, options, and download/ZIP checks. No dependencies.
- **Output options.** Separator (space / tab / comma / semicolon), column order (`P X Y Z` / `P Y X Z`), LF / CRLF.
- **Batch mode.** Up to 20 files, merged into one TXT or one TXT per file in a ZIP.
- **Data checks.** Duplicate point names, plus optional coordinate bounds (Gauss–Krüger, UTM, UTM with zone prefix, custom).
- **Point range export.** `1-20`, `21-30`, `1, 5, 9`, `30-`.

## ✅ Done in 3.0.0

- Skipped-row report with line numbers
- Western (Windows-1252) encoding detection
- Live preview and automatic conversion
- Stale-artifact guard (`npm run verify`)
- CI: GitHub Action runs `check` + `verify` on every push

## Next

- [ ] Per-file column auto-detect in batch mode (currently the first file's layout is used for all files).
- [ ] Point *name* filters (e.g. `MQ*`) in addition to position ranges.

## Later

- [ ] CSV / GeoJSON export (needs coordinate-system metadata and spreadsheet-injection safety).
- [ ] Mapping presets (save, name, import and export).
- [ ] Streaming parser for files over 10 MB, in a worker with a reviewed CSP change.
- [ ] Installable PWA for offline use on tablets in the field.

## Out of scope (needs a new security review)

Cloud storage, telemetry, analytics, server-side conversion, user-defined scripts or regular expressions.
