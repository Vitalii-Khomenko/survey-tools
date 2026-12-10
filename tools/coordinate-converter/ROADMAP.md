# Roadmap

The tool stays **one function, offline and dependency-free**, with the map as its only online part (see the root `AGENTS.md`). Every item below needs the owner's approval before work starts.

## ✅ Done in 2.0.0

- Exact WGS84 → GK inverse; Technical UI; live conversion; built-in map without a CDN
- Unit tests with 1.x baselines, E2E tests in Chromium and Firefox

## Next

- [ ] **BeTA2007 (NTv2) for DHDN** as an option, for sub-metre accuracy in Germany. Needs the grid file inlined or loaded locally; size to be checked.
- [ ] **ETRS89 / UTM zones 32 and 33**, the current German standard.
- [ ] **Decimal comma** as an input option (today rejected on purpose).

## Later

- [ ] Other SWEREF99 zones (TM and the local zones).
- [ ] CSV export with a chosen separator.

## Out of scope

Height transformation (geoid), online geocoding, cloud storage, analytics.
