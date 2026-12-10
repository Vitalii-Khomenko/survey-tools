<div align="center">

# ◈ POINTS → GROUPS

**Survey point grouping and export, offline in the browser**

Drop plain-text point files, get the points grouped by name, untick what you do not need, and download a clean TXT or CSV. Single HTML file · zero dependencies · nothing leaves your device.

[![check](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml/badge.svg)](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml)
![version](https://img.shields.io/badge/version-4.1.0-22d3ee?style=flat-square)
![runtime](https://img.shields.io/badge/runtime-browser-0d1117?style=flat-square)
![dependencies](https://img.shields.io/badge/dependencies-0-34d399?style=flat-square)
![network](https://img.shields.io/badge/network-none-a78bfa?style=flat-square)
![data](https://img.shields.io/badge/data-stays%20local-fbbf24?style=flat-square)

<img src="docs/screenshot-dark.png" alt="Points to Groups, dark theme" width="860">

</div>

---

## Quick start

1. Download **[`apps/point-grouping.html`](../../apps/point-grouping.html)**.
2. Open it in any modern browser, on a laptop or a phone. No install, no server.
3. Drop one or more `.txt` point files onto the page. Every group starts selected.
4. Untick the groups you do not need, or filter them with **Find groups**.
5. Check the preview, then click **Download TXT** (or switch to CSV in step 03).

```
input   FP.N12.200.3 500158.9269; 5400144.2902; 100.5284
group   FP.N12
output               FP.N12.200.3       500158.9269       5400144.2902       100.5284
```

## Features

| | |
|---|---|
| **Grouping by name** | `1053` → `1xxx`, `P9123` → `Pxx`, `FP.N12.200.3` → `FP.N12`, anything else by the text before the first `.` or `-` (`MP-4` → `MP`, `Station A.2` → `Station A`). |
| **Many files** | Up to 50 files, 10 MB each, 50 MB and 100,000 points in total. Groups are listed per file. Remove one file with ✕ or everything with **Clear**. |
| **Selection** | Tick groups one by one, or filter them and use **Select all / Select none** on the matching groups. The output updates at once. |
| **Show, don't hide** | Stat tiles (loaded, to export, groups, skipped, duplicates), the X/Y/Z extent of the export, a 50-row preview, and the reason for every skipped line or file. |
| **Clean export** | Natural sort (`P2` before `P10`), deduplicated by name (the first selected occurrence wins, the rest are listed). Original coordinate text is kept, so no precision is lost. |
| **TXT or CSV** | Aligned text, or CSV with comma, semicolon or tab, an optional header row, and a group column. CSV cells are quoted and formula-safe. |
| **Duplicate files** | A file with exactly the same content as one already loaded is skipped (SHA-256). |
| **Themes and mobile** | Dark and light, following the system until you choose. One-column layout on phones, touch targets of 40 px. |

Project data role (see [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §2): `--c-g` (pink) marks group names.

## Input

```
1001 500012.098 5400007.668 100.041
2001;500049.231;5399981.083;101.054
FP.N12.200.1 500152.8374; 5400147.7977; 100.5277
MP-1 500224.946 5400043.694
Station A.1 500404.062 5399991.811 103.089
```

- One point per line: `NAME X Y [Z]`. Z is optional.
- Separators: spaces, or `;` with or without spaces. The name may contain spaces.
- Coordinates must be plain decimal numbers (`500012.098`, `-12.5`). Lines such as `Broken 1.2.3 4 5` or `A 1 2 3 4` are skipped and listed with their line number; the rest of the file is still used.
- Files must be UTF-8 text with a `.txt` name (or the `text/plain` type, which some phone file pickers send instead).

Two synthetic example files are in [`samples/`](samples/).

## Output

**TXT** (default name `<input>_groups.txt`, or `points-merged_groups.txt` for several files):

```
             1001       500012.098       5400007.668       100.041
             1002       500023.806       5400016.166       100.107
```

**CSV** (`<input>_groups.csv`, UTF-8 with BOM for Excel, CRLF):

```
"Point Name";"X Coordinate";"Y Coordinate";"Z Coordinate";"Group"
"1001";"500012.098";"5400007.668";"100.041";"1xxx"
```

Type your own name in **Download file name** if you need one. Press Enter there to download.

## Security & privacy

- **No network at all.** The page has a strict CSP (`default-src 'none'`, `connect-src 'none'`, `form-action 'none'`).
- The inline script and style are pinned by **SHA-256 hashes** that `scripts/build.mjs` generates (no `'unsafe-inline'`).
- File names, point names and group names go into the page only as text (`textContent`). There is no `innerHTML`; the build test enforces this.
- Groups are kept in `Map`s, so names such as `__proto__` are plain data.
- CSV values that start with `=`, `+`, `-` or `@` get a leading `'`, so spreadsheets do not run them as formulas.
- Samples, tests and screenshots use **synthetic coordinates only**. Real survey files (`*.txt`, `*.csv`, `private/`) are git-ignored.

> **Note for developers:** never edit `apps/point-grouping.html` by hand. A stale file has wrong CSP hashes, and the browser then blocks the whole app (this is exactly what broke version 3.0.0). CI runs `npm run verify`.

## Development

Requires Node.js ≥ 20; there is nothing to install. Run the commands from the repository root. The layout is the same for every tool ([`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §10).

```bash
npm run build -- point-grouping        # tools/point-grouping/src + shared/ → apps/point-grouping.html
npm run verify                         # fail if an apps/*.html does not match its sources
node scripts/test.mjs all point-grouping # unit + E2E tests of this tool only
npm run check                          # build everything, then all tests
```

```
tools/point-grouping/
  tool.json        name, title, version, summary
  src/             template.html · styles.css · core.js (no DOM, tested in Node) · app.js (DOM wiring)
  tests/           core.test.mjs · e2e.test.mjs (Chromium and Firefox)
  samples/         synthetic sample files
  docs/            screenshots
apps/point-grouping.html   built single-file release (committed)
```

See [`TECHNICAL_SPECIFICATION.md`](TECHNICAL_SPECIFICATION.md) for the requirements, [`CHANGELOG.md`](CHANGELOG.md), [`ROADMAP.md`](ROADMAP.md), and in the repository root [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) for the UI standard and [`AGENTS.md`](../../AGENTS.md) for the rules for coding agents.

<details>
<summary>Light theme</summary>
<br>
<img src="docs/screenshot-light.png" alt="Points to Groups, light theme" width="860">
</details>

<details>
<summary>Phone (390 px)</summary>
<br>
<img src="docs/screenshot-mobile.png" alt="Points to Groups on a phone" width="320">
</details>

## License

MIT.
