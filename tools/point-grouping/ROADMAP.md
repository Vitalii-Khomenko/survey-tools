# Roadmap

The tool stays **one function, offline and dependency-free** (see the root `AGENTS.md`). Every item below needs the owner's approval before work starts.

## ✅ Done in 4.0.0

- Fixed the stale CSP hashes that stopped the app in every browser; `npm run verify` in CI
- Technical UI redesign following `DESIGN_SYSTEM.md`, mobile layout, dark/light theme
- Live output with preview, counters, X/Y/Z extent and reasons for every skipped line, file and duplicate
- Remove a single file, download file name, copy to clipboard
- Real-browser E2E tests (Chromium, Firefox) and CI

## Next

- [ ] **Line endings and separator for TXT.** CRLF for Windows instruments and a plain single-space layout, if the office needs them (today: aligned columns, LF).
- [ ] **Paste input.** A text field for points copied from another program, next to the drop zone.
- [ ] **Merge equal groups across files.** One `Pxx` chip for all files, as an option.

## Later

- [ ] Configurable coordinate precision and an optional coordinate-range check (Gauss–Krüger / UTM), as in IPKT-to-txt.
- [ ] Parsing in a hash-pinned worker and streaming for files above the current limits, after browser benchmarks.
- [ ] GeoJSON or DXF export, only on request and with dedicated tests.
- [ ] User-defined grouping rules, as validated data (no code, no unbounded regular expressions).

## Out of scope

Cloud storage, analytics, telemetry, external conversion services, editing or transforming coordinates.
