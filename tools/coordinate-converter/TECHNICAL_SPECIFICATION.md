# Technical Specification

> GK ⇄ WGS84 (Coordinate converter) · v2.0.1 · Code, comments, UI text and documents are in English.

## 1. Goal

**One function:** convert point lists between Gauss-Krüger (DHDN), SWEREF99 18 00 and WGS84, in the browser, from one HTML file, and export them as TXT or KML.

**Non-goals:** survey-grade datum transformation (no NTv2 grids), other projections (UTM, other SWEREF99 zones), height transformation, editing points.

## 2. Architecture

```
textarea / .txt ─▶ normalizeImport() ─▶ text ─▶ convertText(mode, target) ─▶ rows[], errors[], warnings[]
                                                       │  parseLine() per line
                                                       ▼
            gkToWgs84 · wgs84ToGk · sweref99ToWgs84 · wgs84ToSweref99
rows ─▶ formatTxt() · formatKml() · preview table · map (project, fitView, visibleTiles)
```

- `src/core.js`: formulas, parsing, export formats, Web Mercator tile maths. No DOM; unit-tested in Node.
- `src/app.js`: direction tabs, live conversion (200 ms debounce), import, export, the map widget.
- Build, CSP and layout: root `scripts/build.mjs` and [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §10.

## 3. Transformations

| ID | Requirement |
|---|---|
| T1 | **GK → WGS84:** inverse Gauss-Krüger on Bessel 1841 (a = 6377397.15508 m, f = 3.34277321e-3), zone = `trunc(easting / 1e6)`, central meridian `3 × zone`; then Bessel geodetic → cartesian → 7-parameter Helmert (position vector: dx 598.1, dy 73.7, dz 418.2 m; rx 0.202, ry 0.045, rz −2.455″; +6.7 ppm) → WGS84 geodetic (iterative, 1e-11 rad). Identical to 1.x. |
| T2 | **WGS84 → GK:** the exact inverse of the same Helmert matrix (3×3 solve), then forward Gauss-Krüger in the zone `trunc((lng + 1.5) / 3)`. Allowed only for lat 46–56°, lng 5–16° (Potsdam). Round trip with T1 ≤ 2 mm. |
| T3 | **SWEREF99 18 00 ⇄ WGS84:** transverse Mercator on GRS80, central meridian 18°, k0 = 1, false easting 150 000 m. Formulas unchanged from 1.x. GRS80 and WGS84 are treated as identical. |
| T4 | Ellipsoidal heights are not carried; the input height is passed through unchanged. |

## 4. Input

| ID | Requirement |
|---|---|
| F1 | One point per line: `PointID Easting Northing [Height]` (GK, SWEREF99) or `PointID Latitude Longitude` (WGS84). |
| F2 | Separators: whitespace, `;`, `\|`. Lines starting with `#` or `//`, trailing ` # …` / ` // …` comments, blank lines, control characters and a BOM are ignored. |
| F3 | Coordinates: `^\d+(\.\d+)?$`; heights `^-?\d+(\.\d+)?$`. No decimal comma, no exponent. |
| F4 | The Point ID may contain spaces: the first token pair after the ID that is plausible for the mode is used (GK: E 2–6 Mm, N 4.5–6.5 Mm; SWEREF99: E 0–1.5 Mm, N 5–8 Mm; WGS84: lat 45–72, lng 4–32). Without a plausible pair, columns 2 and 3 are used. |
| F5 | Missing height → 0.000 with a note. Extra fields are ignored with a note. |
| F6 | Each unreadable line gives an error with its line number and reason; valid lines are still converted. |
| F7 | Import: `.txt` or `text/plain`, ≤ 5 MB. The file is normalised to tab-separated rows in the input box with a summary (imported, comments, unreadable, extra fields, default heights). |

## 5. Output

| ID | Requirement |
|---|---|
| O1 | Preview: up to 200 rows (line, ID, input, result, Google Maps link); more rows are in the download. |
| O2 | TXT: tab-separated, LF, header row naming the system (`Easting_GK`, `Latitude_WGS84`, …). Metres with 3 decimals, degrees with 8. |
| O3 | KML 2.2: one placemark per point (`lng,lat,0`), names XML-escaped. |
| O4 | File names: `<safe import base>_<target>.<ext>` after an import, else `<from>_to_<target>_YYYYMMDD.<ext>`. |
| O5 | Notes (not errors): GK result outside lat 46–56 / lng 5–16, SWEREF99 point outside lat 54.5–70 / lng 16.5–19.5. Errors: WGS84 → GK outside the GK area, latitude > 90 or longitude > 180. |

## 6. Map (the one online part)

| ID | Requirement |
|---|---|
| M1 | Nothing is requested until the user presses **Load map**. The intro text says which servers are contacted and what they learn. |
| M2 | 256 px Web Mercator tiles as `<img>` from Esri World Street Map; after 4 failed tiles the source switches to OpenStreetMap once. If that fails too, the status line says so; conversion and export are not affected. |
| M3 | Tiles use `referrerPolicy = no-referrer`. Markers with the point ID; pan by pointer drag, zoom with buttons or the wheel (around the cursor), **Fit points** (zoom ≤ 17). |
| M4 | CSP: `img-src 'self' data: blob: https://server.arcgisonline.com https://tile.openstreetmap.org`, declared in `tool.json` → `csp.img-src`. `connect-src` stays `'none'`. This is the only documented deviation from the offline rule ([`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) R2). |

## 7. Security and quality

| ID | Requirement |
|---|---|
| S1 | CSP from the build: `default-src 'none'`, `connect-src 'none'`, `form-action 'none'`, `object-src 'none'`, `worker-src 'none'`, `base-uri 'none'`, M4 for images; script and style only by SHA-256 hash. |
| S2 | Point IDs are inserted with `textContent`; links are built with DOM properties and `rel="noopener noreferrer"`. No `innerHTML`, inline handlers or `eval` (build test). |
| S3 | `localStorage` key `surveyTools.coordinate-converter.settings`: direction and target only. |
| S4 | UI per [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md); tabs with arrow-key navigation; no horizontal page scroll at 375 px. |

## 8. Tests

```bash
node scripts/test.mjs unit coordinate-converter   # 1.x baselines, round trips, parsing, export, map maths
node scripts/test.mjs e2e coordinate-converter    # Chromium + Firefox: import, download = expected sample, directions, map with data: tiles, 375 px
```

The E2E test replaces the tile URLs with `data:` images, so tests never contact a tile server.
