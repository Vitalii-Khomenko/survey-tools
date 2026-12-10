# Technical Specification

> Axis Staking · v0.4.0 · Code, comments, UI text and documents are in English.

## 1. Goal

**One function only:** calculate the positions (E, N, H) of monitoring points on a grid of axes across one carriageway half of a motorway. Heights follow a plane fitted through measured road-edge points. The output TXT goes to the office, which loads it into the monitoring instruments.

The pipe under the road is only a reference axis: no depth, no offsets from it.

**Non-goals:** comparing epochs, settlement analysis, stakeout checks, processing later monitoring data, settlement reports. The one allowed report is the road-surface information (§6).

## 2. Terms

| Term | Meaning |
|---|---|
| Main axis | Reference axis (the pipe axis), defined by points A and B. Used only to place the other axes. |
| Side axes | 3 left and 3 right, parallel to the main axis at configurable offsets (default 5, 10, 20 m). Left/right as seen from A towards B. |
| Half | One carriageway (2 lanes). The tool handles one half per run. |
| Edges | Two lines along the road that bound the half, measured as points about every 3–4 m over about 50 m. |
| Corner points | The 4 extreme measured points (start and end of each edge). They bound the valid plane area. |

## 3. Architecture

```
┌────────────┐  parsePoints()  ┌──────────────┐  compute()                     ┌─────────────┐
│ TXT / paste│ ──────────────▶ │ points[] A,B │ ─────────────────────────────▶ │ res: rows,  │
└────────────┘  separators,    │ + edge pts   │  plane LSQ → outliers → PCA   │ axes, plane,│
                decimal comma  └──────────────┘  → edges → axes ∩ edges → H   │ warnings    │
                                                                               └──────┬──────┘
             formatOutput() → <input>_out.txt    formatReport() → <input>_report.txt ◀┘
             app.js → status line · stat tiles · SVG plan · table
```

- `src/core.js` holds all the math. It has **no DOM access** and is an ES module (`export const Geo`), bundled for the browser and imported by the Node tests.
- `src/app.js` wires the form to `Geo`: live recompute (200 ms debounce), status line, plan view, table, downloads, theme.
- `scripts/build.mjs` inlines everything into `apps/axis-staking.html` and generates the CSP hashes. The repository layout follows [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §10.

## 4. Input

| ID | Requirement |
|---|---|
| F1 | One TXT file or pasted text, max 5 MB, one record per line: `PointNr Easting Northing Height`. |
| F2 | Record 1 = A, record 2 = B, then the measured points. |
| F3 | Separators: whitespace, tab, `;`, `\|`, `,`. Comments: `#`, `//`. Blank lines are ignored. Unreadable lines become warnings. Decimal comma is allowed unless comma is the separator. |
| F4 | Column order E/N selectable (`ENH` / `NEH`). |
| F5 | Parameters: left offsets, right offsets, points per axis (default 5), width override (empty = from edges), inset for the first / last point per side (A / B, default 0 m), first output number (default 1001), output separator, CRLF. Remembered in `localStorage`. |

## 5. Calculation

| ID | Requirement |
|---|---|
| F6 | Local coordinates relative to the centroid of the measured points, which avoids precision loss with large UTM values. |
| F7 | Plane `z = a·x + b·y` by least squares. Report σ, the maximum residual and its point, and the slopes along and across the road. Warn when a residual is above 20 mm. |
| F8 | **Plan check first:** every edge point is tested against its straight edge line fitted without it. The limit is max(0.5 m, 3.5 σ). A lone point on one side is dropped directly. |
| F9 | **Height check:** the point with the largest residual is tested against the plane fitted without it. It is excluded when its deviation exceeds max(20 mm, 3.5 σ of that clean fit). This repeats one point at a time and never goes below 4 edge points. |
| F10 | Exclusions in total are capped at **20 %** of the points; beyond that there is only a warning. Excluded points are listed in the warnings, the plan (✕) and the report. |
| F11 | Road direction = principal axis of the measured points in plan (PCA). Points are split into two edges by the cross-road coordinate, and each edge is a least-squares line. |
| F12 | Axis direction `u = (B − A)/\|B − A\|`, left normal `n = (−u_y, u_x)`. Axis *k* passes through `A + n·d_k`. |
| F13 | Intersect every axis with both edges. Place N points evenly between the intersections, shortened by the insets (first point insetA inside the A-side edge, last point insetB inside the B-side edge). It is an error if the insets do not fit into the width. With a fixed width, measure from the first intersection. Heights come from the plane. |
| F14 | Warn when an axis intersection lies outside the measured stretch (± 0.5 m), because the plane is then extrapolated. Warn when a fixed width differs from the measured width by more than 0.3 m. |

## 6. Output

The office loads the file into instruments, so **format compatibility is the key requirement**.

| ID | Requirement |
|---|---|
| F15 | TXT `Nr E N H` with 3 decimals. Axis order L20, L10, L5, 0, R5, R10, R20; points from the A side to the B side; sequential numbers from the start number. |
| F16 | A separate report `<input>_report.txt` with the road-surface information (azimuth, length, width, edge quality, plane, slopes in % / ° / ‰ with rise direction, steepest gradient, axis table, boundary points, residuals, warnings). |
| F17 | UI: status line, stat tiles, plan view (SVG, north up, axes colour-coded by side), table, copy to clipboard, download as `<input>_out.txt`. |

## 7. Security and non-functional requirements

| ID | Requirement |
|---|---|
| S1 | One self-contained HTML file. Offline, no CDN, no tracking. Data never leaves the device. |
| S2 | CSP: `default-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'`. Script and style are allowed **only by SHA-256 hash** (no `'unsafe-inline'`); the hashes come from `scripts/build.mjs`. |
| S3 | All dynamic text goes in through `textContent` or SVG text nodes. Nothing is inserted as HTML. |
| S4 | Limits: input 5 MB, max 1000 points per axis, 100 axes. Download names are sanitised (`[^\w.-]` → `_`, max 60 characters). |
| S5 | Works on a phone in the field (single column below 980 px, compact layout below 520 px). |
| S6 | The UI follows [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) (Technical UI). |

## 8. Quality gates

```bash
npm run verify      # apps/axis-staking.html must match src/
npm run test:unit   # core + build tests
npm run test:e2e    # Chromium and Firefox: CSS + JS run, 35 rows, download = samples/output_example.txt,
                    # recompute, error status, drag and drop, 375 px layout, theme, clear
```

All three run in CI on every push. Acceptance checks in `tests/core.test.mjs`:

- A synthetic plane is recovered exactly (σ ≈ 0).
- 7 axes × 5 points = 35 rows, 8.00 m width, 2.00 m step.
- Axis offsets from the main axis are exact, and left/right sides are correct.
- 2 mm noise gives a height error below 5 mm.
- The parser handles all separators, decimal commas and junk lines.
- Gross height and E/N errors are excluded, with the 20 % cap.
- `samples/input.txt` with the default parameters gives exactly `samples/output_example.txt`.

## 9. Known failure mode

If `apps/axis-staking.html` is committed without rebuilding, its CSP hashes no longer match the inline code. The browser then blocks all JS and CSS: the page renders but does nothing. `npm run verify` in CI prevents this.

## 10. Open points

Tracked in [`ROADMAP.md`](ROADMAP.md).
