<div align="center">

# ◈ AXIS ⟂ STAKING

**Monitoring points on a fitted road plane, offline in the browser**

Measure a few road-edge points, get the E / N / H of every monitoring point on a grid of axes parallel to a pipe crossing. Single HTML file · zero dependencies · nothing leaves your device.

[![check](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml/badge.svg)](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml)
![version](https://img.shields.io/badge/version-0.5.0-22d3ee?style=flat-square)
![runtime](https://img.shields.io/badge/runtime-browser-0d1117?style=flat-square)
![dependencies](https://img.shields.io/badge/dependencies-0-34d399?style=flat-square)
![network](https://img.shields.io/badge/network-none-a78bfa?style=flat-square)
![data](https://img.shields.io/badge/data-stays%20local-fbbf24?style=flat-square)

<img src="docs/screenshot-dark.png" alt="Axis Staking, dark theme" width="860">

Deutsche Kurzbeschreibung: [README.de.md](README.de.md)

</div>

---

## Quick start

1. Download **[`apps/axis-staking.html`](../../apps/axis-staking.html)**.
2. Open it in any modern browser, on a laptop or a phone in the field. No install, no server.
3. Drop the measured TXT file onto the page, or paste the points.
4. Check the plan view and the stat tiles. Adjust the axes if needed (the result updates live).
5. Click **Download TXT** for the instrument file, and **Download report** for the road-surface report.

## Why it exists

A pipe is laid under a motorway (Autobahn), and the road surface above it is monitored for settlement. The surveyor measures a few points on the road edges next to the pipe axis. This tool does **one thing**: it calculates the positions (E, N, H) of the monitoring points on axes parallel to the pipe axis, lying on the real, non-horizontal road plane.

The office loads the TXT into the instruments, which then measure the points automatically (e.g. every hour). The pipe is only a reference axis; nothing is computed from its depth.

**Out of scope:** comparing epochs, settlement analysis, stakeout checks, processing later monitoring data.

## Features

| | |
|---|---|
| **Plane fit** | A least-squares plane `H = h0 + a·x + b·y` through the measured edge points, with σ, maximum residual, and slopes along and across the road. |
| **Gross-error detection** | Wrong heights (off the plane) and wrong E/N (off the straight edge line, ≥ 0.5 m) are excluded automatically. They are shown as ✕ in the plan, in the warnings and in the report. The cap is 20 % of the points. |
| **Axis grid** | The main axis A–B plus parallel axes left and right (default 5 / 10 / 20 m), with N points per axis spread evenly from edge to edge. |
| **Edge insets** | Separate insets on the A side and the B side keep the first and last point off the asphalt edge. |
| **Live result** | Every change recalculates immediately. The status line states the result in one sentence. |
| **Plan view** | SVG, north up, with axes colour-coded (L violet, R pink, main axis amber) and excluded points marked. |
| **Instrument file** | `Nr E N H`, 3 decimals. Column order, separator, CRLF and start number are configurable. |
| **Road report** | Azimuth, length, asphalt width, edge quality, plane parameters, slopes (%, °, ‰, direction), axis table and residuals. |
| **Themes** | Dark and light. Follows the system setting; the toggle is remembered. |

## How it works

```
 measured edges ──▶ plane fit (LSQ) ──▶ outlier rejection ──▶ road direction (PCA)
                                                                    │
 TXT / report ◀── heights from plane ◀── N points per axis ◀── axes ∥ A–B ∩ edges
```

1. Line 1 and line 2 are points **A** and **B** (main axis = pipe axis). After them come the measured edge points of one carriageway half (about 50 m, one point every 3–4 m).
2. The plane is fitted, then gross errors are tested one at a time and excluded.
3. The road direction and the two edges are found automatically.
4. 7 axes (default) are built parallel to A–B, and N points are placed on each one between the edges.
5. For the second carriageway half, load its file with the same parameters.

*Left* and *right* are seen from A towards B.

## Input

```
A 500009.830 5399993.117 100.270
B 499990.170 5400006.883 99.730
1 499988.937 5399977.227 100.461
2 499982.384 5399981.816 100.277
```

- Columns: `Nr E N H` (or `Nr N E H`, switchable). At least 4 edge points, better 8 or more.
- Separators: space, tab, `;`, `|`, `,`. Lines starting with `#` or `//` are ignored, and unreadable lines are reported.
- Decimal commas (`12,345`) are accepted, unless comma is also the column separator.

## Output

```
1001 499991.805 5399981.323 100.385
1002 499990.167 5399982.470 100.340
```

- Sequential numbers from the start number (default 1001). Axis order: L20, L10, L5, 0, R5, R10, R20. Points run from the A side to the B side.
- `<input>_out.txt` is the instrument file. `<input>_report.txt` is the road-surface report.

## Security & privacy

- **No network at all.** The page has a strict CSP (`default-src 'none'`, `connect-src 'none'`).
- Inline script and styles are pinned by **SHA-256 hashes** that `scripts/build.mjs` generates (no `'unsafe-inline'`).
- File content and point names go into the page only as text (`textContent`).
- Limits: 5 MB of input, sanity limits on parameters, sanitised download names.
- Real survey data belongs in `private/` (git-ignored). Samples, tests and screenshots use **synthetic coordinates only**.

> **Note for developers:** never edit `apps/axis-staking.html` by hand. A stale file has wrong hashes, and the browser then blocks the whole app. CI runs `npm run verify`.

## Development

Requires Node.js ≥ 20; there is nothing to install. Run the commands from the repository root. The layout is the same for every tool ([`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §10).

```bash
npm run build -- axis-staking          # tools/axis-staking/src + shared/ → apps/axis-staking.html
npm run verify                         # fail if an apps/*.html does not match its sources
node scripts/test.mjs all axis-staking # unit + E2E tests of this tool only
npm run check                          # build everything, then all tests
node tools/axis-staking/scripts/make_sample.mjs     # regenerate samples/input.txt
node tools/axis-staking/scripts/make_copy.mjs "Site Nord"   # separate copy → tools/axis-staking/copies/Site Nord.html (--dir, --force)
```

```
tools/axis-staking/
  tool.json        name, title, version, summary
  src/             template.html · styles.css · core.js (no DOM, tested in Node) · app.js (DOM wiring)
  tests/           core.test.mjs · e2e.test.mjs (Chromium and Firefox)
  samples/         synthetic sample files
  scripts/         make_sample.mjs · make_copy.mjs (named copies)
  docs/            screenshots
apps/axis-staking.html   built single-file release (committed)
```

See [`TECHNICAL_SPECIFICATION.md`](TECHNICAL_SPECIFICATION.md) for the requirements, [`CHANGELOG.md`](CHANGELOG.md), [`ROADMAP.md`](ROADMAP.md), and in the repository root [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) for the UI standard and [`AGENTS.md`](../../AGENTS.md) for the rules for coding agents.

<details>
<summary>Light theme</summary>
<br>
<img src="docs/screenshot-light.png" alt="Axis Staking, light theme" width="860">
</details>

<details>
<summary>Phone (390 px)</summary>
<br>
<img src="docs/screenshot-mobile.png" alt="Axis Staking on a phone" width="320">
</details>
