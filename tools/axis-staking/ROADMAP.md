# Roadmap

The tool stays **one function, offline and dependency-free** (see the root `AGENTS.md`). Every item below needs the owner's approval before work starts.

## ✅ Done in 0.4.0

- Standard repository layout and Node-only toolchain (`DESIGN_SYSTEM.md` §10), shared with IPKT-to-txt and Point-Grouping
- E2E in Chromium and Firefox, with download and 375 px mobile checks

## ✅ Done in 0.3.0

- Technical UI redesign following `DESIGN_SYSTEM.md`: status line, numbered panels, stat tiles, colour-coded plan and table, dark/light theme toggle
- CSP with SHA-256 hashes instead of `'unsafe-inline'`
- Build check, real-browser E2E test, and CI

## Next — waiting for the office

- [ ] **Instrument format.** Confirm the exact TXT format the office needs: separator, column order, line ending, point-name rules, decimal places. The current default is `Nr E N H`.
- [ ] **Point naming.** Currently numeric and sequential. A possible alternative puts the axis in the name (e.g. `L5_1`).

## Later

- [ ] Both carriageway halves in one session (currently a separate run with a new file).
- [ ] Language switch for the UI, if the office needs one (only English today; there is a German summary in `README.de.md`).
- [ ] Optional extras, only on request: DXF/KML export, JSON save/load of parameters.

## Out of scope

Comparing epochs, settlement analysis, stakeout checks, processing later monitoring data, cloud storage, telemetry.
