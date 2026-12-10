# Roadmap

The tool stays **offline and dependency-free** (see the root `AGENTS.md`). Every item below needs the owner's approval before work starts.

## ✅ Done in 2.0.0

- Extract, triangulate and name check as three tabs with hand-over between them
- Closed-form free station with diagnostics; correct Windows-1252 decoding; Technical UI

## Next

- [ ] **Several stations in one protocol:** extract and solve per *Neue Stationierung* block.
- [ ] Option to write File1 with one row per point (the last observation) instead of every observation.
- [ ] Scale as an optional fifth unknown of the station (Helmert with scale), reported in ppm.

## Later

- [ ] Rename suggestions from the name check as a TXT mapping (old name → new name) for the IPKT tools.
- [ ] Other protocol layouts (Trimble, Topcon) once real samples are available.

## Out of scope

Network adjustment, coordinate transformation (see the coordinate converter), online services.
