# Technical Specification

> Geopoint · v2.0.1 · Code, comments, UI text and documents are in English.

## 1. Goal

**One function:** turn a total-station quality protocol into usable point data and check it — extract observations and coordinates, compute a free station, and find naming errors by coordinates. One HTML file, offline.

The tool joins the three 1.x pages of the Geopoint-extractor-and-triangulator repository (`geopoint_extractor.html`, `geopoint_triangulator.html`, `fixpoint_name_checker.html`) as three tabs of one workflow.

**Non-goals:** a full network adjustment, other protocol formats than the SmartWorx `.lqp` layout, coordinate transformations, editing the protocol.

## 2. Architecture

```
.lqp ─▶ decodeText() ─▶ parseProtocol() ─▶ measurements[], points[], outliers[], station
                              │
                              ├─▶ formatFile1() / formatFile2() ─▶ File1, File2 (downloads)
                              └─▶ compareFile2(points, parseFile2Text(file), tolerance)
File1 + File2 ─▶ parseObservations() / parseKnownPoints() ─▶ references ─▶ solveStation() ─▶ computePoints() ─▶ formatComputed()
FixPoint + computed ─▶ parsePointList() ×2 ─▶ matchByCoordinates(tolerance) ─▶ table, formatMatches()
```

- `src/core.js`: all parsing, solving and output formats. No DOM; unit-tested in Node.
- `src/app.js`: tabs, drop zones, tables, hand-over between tabs.
- Build, CSP and layout: root `scripts/build.mjs` and [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §10.

## 3. Extract (01) — rules of the 1.x extractor, output byte-identical

| ID | Requirement |
|---|---|
| E1 | Sections by heading: *Anschlusspunkte(Messungen)* → station observations; *alle TS-Messungen* → observations; *Anschlusspunkte(Restklaffen/…)* → residuals; *Standpkt-Nr.*, *Berechnungsergebnis*, *alle Applikationen*, *Programm …* → other. |
| E2 | Observation: `^\s*(\S+)\s+n\s+n\s+n(\s+n)?\b` with non-negative numbers, only in the two observation sections, Hz ≤ 400. Every occurrence is kept, in file order. |
| E3 | Coordinates: `[2D|3D] east(5+ digits).d north(5+ digits).d height` anywhere in a line. Skipped when `Standpkt-Nr.` is on this line or up to 2 lines above. |
| E4 | The ID of a coordinate triple is the last token before it on the line that is an observed ID (or `digits+letters` whose digits are an observed ID); else the same search on up to 6 lines above; else the triple is dropped. |
| E5 | An ID seen again with identical coordinates is skipped; with other coordinates it becomes `ID_1`, `ID_2`, … Source: residual block → design, TS list → measured. |
| E6 | Outliers: median east/north; distance to it; MAD of the distances; keep ≤ max(median + 10·MAD, 100 m); if that keeps < 60 %, use 40·MAD when it keeps more, else keep all. Needs ≥ 3 points. |
| E7 | File1: header `# for File 1 - Point-ID     Hz           V       Distance    Ref.H`; rows 13 spaces + ID padded to 13 + Hz (4 dp, 12) + V (4 dp, 13) + distance (3 dp, 12) + Ref.H (3 dp, 12 or blank); CRLF. |
| E8 | File2: header `# for File 2 - Point-ID       East          North        Height`; rows 13 spaces + ID padded to 13 + space + east (15) + space + north (14) + space + height (12), 3 dp; CRLF. |
| E9 | Station: the first `id east north height [instrument height]` line within 4 lines after the `Standpkt-Nr. Ost …` header. |
| E10 | File2 check: rows `ID east(6+).d north(7+).d height`; each is looked up as ID, ID without `_n`, numeric prefix; match when all three differ ≤ tolerance (default 0.005 m). |
| E11 | Input decoded as UTF-8 when valid, else Windows-1252; files up to 5 MB. |

## 4. Triangulate (02)

| ID | Requirement |
|---|---|
| T1 | File1 rows `ID Hz V distance [Ref.H] …` (the last row of an ID wins); File2 rows `ID east(6+).d north(7+).d height`. A `.lqp` dropped as File1 is extracted first (E1–E7). |
| T2 | References: points observed and known, ticked by the user. Default: the protocol's design points after **Triangulate →**, otherwise all known points. At least 3. |
| T3 | Reduction: elevation = 100 gon (90°) − V for zenith angles, V for elevation angles; horizontal = d·cos, rise = d·sin; direction = ±Hz (sense). |
| T4 | Station (closed-form least squares, the optimum of the 1.x Gauss-Newton model for any start): local x = h·sin φ, y = h·cos φ; centred sums A = Σ(dE·dx + dN·dy), B = Σ(dE·dy − dN·dx); θ = atan2(B, A); east/north from the centroids; axis height = mean(H + Ref.H − rise). |
| T5 | Hz sense: clockwise (default), counter-clockwise, or auto (the lower RMS of both). Orientation reported in [0, 400) gon or [0, 360)°. |
| T6 | Residuals per reference (computed − known, mm), RMS over the 3 components, and with ≥ 4 references the RMS without each one; a reference whose removal halves an RMS above 5 mm is flagged. |
| T7 | Points: east = E0 + x·cos θ + y·sin θ, north = N0 − x·sin θ + y·cos θ, height = axis + rise − Ref.H. Known points keep their known coordinates; computed − known is shown. File order. |
| T8 | `computed_coords.txt`: `Point-ID\tEast\tNorth\tHeight` header, 3 dp, LF (as 1.x). With a protocol, the solved station is compared with the protocol's station + instrument height. |

## 5. Name check (03)

| ID | Requirement |
|---|---|
| N1 | Line parsing as 1.x: tabs → spaces; decimal comma allowed; east = first decimal number, north = second, height = next number < 10 000 after them; name = tokens before east. Without decimals the first three numbers. Lines with `East`, `#` and `//` lines are skipped; at most 20 000 lines. |
| N2 | A pair: |ΔE|, |ΔN| and |ΔH| each ≤ tolerance (+1e-9); both heights present. All pairs are listed (a point may pair more than once); identical computed rows count once. |
| N3 | Tolerance > 0, limited to 0.075 m (with a warning); default 0.02 m. |
| N4 | Counts: pairs, pairs with different names (trimmed comparison), reference points without a partner (including those without a height). |
| N5 | Export `fixpoint_matches.txt` and copy: header `Fix name … NameMatch`, tab-separated, 3 dp, CRLF; the filter "only name differences" applies. |

## 6. Security and quality

| ID | Requirement |
|---|---|
| S1 | CSP from the build: no network, forms, frames, objects or workers; script and style only by SHA-256 hash. |
| S2 | File-derived text is inserted with `textContent` only; no `innerHTML`, inline handlers or `eval` (build test). |
| S3 | `localStorage` key `surveyTools.geopoint.settings`: tab, angle options, tolerances. File contents are not stored. |
| S4 | UI per [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md); tabs with arrow-key navigation; no horizontal page scroll at 375 px. |

## 7. Tests

```bash
node scripts/test.mjs unit geopoint   # 1.x golden File1/File2/computed, sections, outliers, station recovery at any orientation, name check
node scripts/test.mjs e2e geopoint    # Chromium + Firefox: extract + downloads = golden files, File2 check, triangulation, name check, 375 px
```

The golden files were produced by the 1.x pages on `samples/synthetic.lqp`. The station solver was also compared with the 1.x Gauss-Newton solver on a real protocol (not in the repository): identical to 0.1 mm.
