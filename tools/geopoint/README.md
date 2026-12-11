<div align="center">

# ◈ Geopoint

**Total-station protocols offline in the browser: extract, free station, name check**

Drop a SmartWorx quality protocol (`.lqp`) and get File1 (Hz / V / distance) and File2 (east / north / height). Compute a free station from observations and known points, and find points that share coordinates but not names. Single HTML file · zero dependencies · your files never leave the device.

[![check](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml/badge.svg)](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml)
![version](https://img.shields.io/badge/version-2.0.1-22d3ee?style=flat-square)
![runtime](https://img.shields.io/badge/runtime-browser-0d1117?style=flat-square)
![dependencies](https://img.shields.io/badge/dependencies-0-34d399?style=flat-square)
![network](https://img.shields.io/badge/network-none-a78bfa?style=flat-square)
![data](https://img.shields.io/badge/data-stays%20local-fbbf24?style=flat-square)

<img src="docs/screenshot-dark.png" alt="Geopoint, dark theme" width="860">

</div>

---

## Quick start

1. Download **[`apps/geopoint.html`](../../apps/geopoint.html)** and open it in any modern browser, on a laptop or a phone.
2. **01 Extract**: drop a `.lqp` file. Check the counts, then download **File1 TXT** and **File2 TXT**.
3. **02 Triangulate**: press **Triangulate →** (or drop your own File1 and known points). Tick the references; station, RMS and the computed points appear at once. Download `computed_coords.txt`.
4. **03 Name check**: press **Name check →** (or paste both lists), import the reference names (FixPoint), and read the pairs whose names differ.

```
File1        10/1         10.1202     102.8741      46.266       0.000      ID Hz V distance Ref.H (fixed columns, CRLF)
File2        10/1      3500281.416    5500433.901      309.514               ID east north height (fixed columns, CRLF)
computed     10/1	3500281.416	5500433.901	309.514                      tab-separated with header
FixPoint     1001         3500100.000    5500100.000      300.000           name east north [height]
```

## Features

| | |
|---|---|
| **Section-aware extract** | Observations only from *Anschlusspunkte(Messungen)* and *alle TS-Messungen*; residual, station and stake-out blocks never become observations. Output byte-identical to the 1.x extractor. |
| **Points tied to observed IDs** | A coordinate triple counts only next to a measured point ID (same line or up to 6 lines above; `200370055S` maps to `200370055`). The design (Soll) coordinates of the references keep the ID; measured ones that differ get `ID_1`, `ID_2` …; design rows are marked. |
| **Outlier filter** | Points farther than max(median + 10 · MAD, 100 m) from the site are left out of File2 and listed. |
| **Windows text** | `.lqp` files are Windows-1252; umlauts are read correctly (UTF-8 files too). |
| **File2 check** | Compare an exported or edited File2 with the protocol (tolerance, default 5 mm): matching, differing and unknown rows. |
| **Free station** | Exact least-squares station (east, north, instrument-axis height, orientation) for any orientation; gon or degrees, zenith or elevation angles, clockwise / counter-clockwise / auto Hz sense, reflector height (Ref.H). |
| **Reference diagnostics** | Residuals per reference in mm, RMS, and the RMS without each reference — a wrong reference stands out. With a protocol, the difference to the protocol's station. |
| **Known points kept** | Known points keep their coordinates in `computed_coords.txt`; the table shows computed − known for each. |
| **Name check** | Pairs within the tolerance on east, north *and* height (≤ 75 mm, default 20 mm); differing names flagged; points without a partner counted; TXT export and copy. |

## Privacy

- No network at all: the page's Content Security Policy blocks connections, forms and frames, and allows only its own inline code (by SHA-256 hash).
- Files are read in the page only; nothing is stored except the settings (tab, angle options, tolerances).
- The sample protocol (`samples/synthetic.lqp`) has the layout of a real one but invented coordinates; it is written by `scripts/make-synthetic-lqp.mjs`.

## Development

Requires Node.js ≥ 20; there is nothing to install. Run the commands from the repository root. The layout is the same for every tool ([`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §10).

```bash
npm run build -- geopoint               # tools/geopoint/src + shared/ → apps/geopoint.html
npm run verify                          # fail if an apps/*.html does not match its sources
node scripts/test.mjs all geopoint      # unit + E2E tests of this tool only
npm run check                           # build everything, then all tests
node tools/geopoint/scripts/make-synthetic-lqp.mjs   # rewrite samples/synthetic.lqp
```

```
tools/geopoint/
  tool.json        name, title, version, summary
  src/             template.html · styles.css · core.js (protocol parser, station solver, matching; no DOM) · app.js
  tests/           core.test.mjs (1.x golden files, station recovery) · e2e.test.mjs (Chromium and Firefox)
  samples/         synthetic protocol, expected File1 / File2 / computed_coords, known points, FixPoint list
  scripts/         make-synthetic-lqp.mjs
  docs/            screenshots
apps/geopoint.html   built single-file release (committed)
```

See [`TECHNICAL_SPECIFICATION.md`](TECHNICAL_SPECIFICATION.md), [`CHANGELOG.md`](CHANGELOG.md), [`ROADMAP.md`](ROADMAP.md), and in the repository root [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) and [`AGENTS.md`](../../AGENTS.md).

<details>
<summary>Light theme</summary>
<br>
<img src="docs/screenshot-light.png" alt="Geopoint, light theme" width="860">
</details>

<details>
<summary>Phone (390 px)</summary>
<br>
<img src="docs/screenshot-mobile.png" alt="Geopoint on a phone" width="320">
</details>

## License

MIT.
