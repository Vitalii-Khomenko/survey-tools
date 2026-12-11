<div align="center">

# ◈ IPKT → TXT

**Offline survey-point converter for `.ipkt` files**

Drop one or many IPKT exports and get a clean `POINT X Y Z` text file. Single HTML file · zero dependencies · nothing leaves your machine.

[![check](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml/badge.svg)](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml)
![version](https://img.shields.io/badge/version-3.2.1-22d3ee?style=flat-square)
![runtime](https://img.shields.io/badge/runtime-browser-0d1117?style=flat-square)
![dependencies](https://img.shields.io/badge/dependencies-0-34d399?style=flat-square)
![network](https://img.shields.io/badge/network-none-a78bfa?style=flat-square)
![license](https://img.shields.io/badge/data-stays%20local-fbbf24?style=flat-square)

<img src="docs/screenshot-dark.png" alt="IPKT to TXT converter, dark theme" width="860">

</div>

---

## Quick start

1. Download **[`apps/ipkt-converter.html`](../../apps/ipkt-converter.html)**.
2. Open it in any modern browser (Chrome, Firefox, Edge, Safari). No install, no server.
3. Drop one or more `.ipkt` files onto the page.
4. *(Optional)* Type the points you need in **Points to export**, e.g. `1-20`.
5. Check the preview, then click **Download TXT**.

That's it. Encoding and column layout are detected automatically.

```
input   000001|  |      |  |      |      |           FP1.2|YXZ|  500123.45678| 5400456.78901|     101.23456|…
output  FP1.2 500123.45678 5400456.78901 101.23456
```

## Features

| | |
|---|---|
| **One-drop workflow** | Loading a file auto-detects the encoding and columns and converts it right away. |
| **Smart column detection** | Finds the `YXZ` / `XYZ` marker. Without a marker, it falls back to a statistical guess (text column plus the three largest numeric columns). |
| **Encoding auto-detect** | Detects UTF-8, Windows-1252 (Western/German: `ä ö ü ß`) and Windows-1251 (Cyrillic). You can override it by hand. |
| **Visual mapping** | The first data row shows as color-coded cells. Click a cell to assign it to Point / X / Y / Z. |
| **Point range export** | Export only some points: `1-20`, `21-30`, `1, 5, 9`, `30-` (30 to the end) or a mix like `1-10, 15, 40-`. Positions match the `#` column in the preview. |
| **Batch mode** | Drop up to 20 files at once. Merge them into one TXT, or download one TXT per file as a ZIP. |
| **Output options** | Separator (space / tab / comma / semicolon), column order (`P X Y Z` or `P Y X Z`), line endings (LF / CRLF). |
| **Data checks** | Duplicate point names are always flagged. An optional coordinate check covers Gauss–Krüger (DE), UTM, UTM with zone prefix, or custom bounds. |
| **Live re-conversion** | Changing a column number or the encoding updates the preview right away. |
| **Validation report** | Counts points, skipped rows and points without Z, and lists each skipped line with its reason. |
| **Precision-safe** | Keeps coordinates exactly as written (no float rounding). Decimal commas become dots. |
| **Export** | Download as `.txt` (or `.zip` in batch mode) or copy to the clipboard. With a range set, the file name gets a suffix (`site_1-20.txt`), so separate downloads never overwrite each other. |
| **Dark / light theme** | Follows your system theme. The toggle is remembered. |

## Output format

```
POINT_NAME X Y [Z]
```

- By default: space separated, one point per line, LF line endings, UTF-8. All of these can be changed in **03 Format & checks**.
- If a point name contains the chosen separator (e.g. a comma), that character becomes `_` so the columns stay aligned.
- Spaces inside point names become hyphens (`2970CV 2069` → `2970CV-2069`).
- If Z is empty, the line has three fields.

## IPKT input

IPKT rows are `|`-separated, and lines starting with `#` are comments. Column numbers start at **0**:

| Field | Default column | Typical header |
|---|:---:|---|
| Point name | `6` | `<---Punktnummer---->` |
| X (Easting / Rechtswert) | `8` | `<-RechtsWert->` |
| Y (Northing / Hochwert) | `9` | `<--HochWert-->` |
| Z (Height / Höhe) | `10` | `<----Höhe---->` |

The mapping you use last is remembered in the browser.

## Security & privacy

- **No network access at all.** A strict Content Security Policy (`default-src 'none'`, `connect-src 'none'`) is embedded in the page.
- Script and styles are pinned by **SHA-256 hashes** that the build generates.
- File contents are only ever inserted as text nodes, never as HTML.
- Hard limits: 10 MB per file, 8 KB per line, 100,000 output rows.

> **Note for developers:** never edit `apps/ipkt-converter.html` by hand. If its hashes stop matching its content, the browser silently blocks the whole app. Always run `npm run build` (see below).

## Development

Requires Node.js ≥ 20; there is nothing to install. Run the commands from the repository root. The layout is the same for every tool ([`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §10).

```bash
npm run build -- ipkt-converter        # tools/ipkt-converter/src + shared/ → apps/ipkt-converter.html
npm run verify                         # fail if an apps/*.html does not match its sources
node scripts/test.mjs all ipkt-converter # unit + E2E tests of this tool only
npm run check                          # build everything, then all tests
node tools/ipkt-converter/scripts/make_sample.mjs    # regenerate samples/SITE_A.ipkt and SITE_B.ipkt
```

```
tools/ipkt-converter/
  tool.json        name, title, version, summary
  src/             template.html · styles.css · core.js (no DOM, tested in Node) · app.js (DOM wiring)
  tests/           core.test.mjs · e2e.test.mjs (Chromium and Firefox)
  samples/         synthetic sample files
  scripts/         make_sample.mjs (synthetic IPKT files)
  docs/            screenshots
apps/ipkt-converter.html   built single-file release (committed)
```

See [`TECHNICAL_SPECIFICATION.md`](TECHNICAL_SPECIFICATION.md) for the requirements, [`CHANGELOG.md`](CHANGELOG.md), [`ROADMAP.md`](ROADMAP.md), and in the repository root [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) for the UI standard and [`AGENTS.md`](../../AGENTS.md) for the rules for coding agents.

<details>
<summary>Light theme</summary>
<br>
<img src="docs/screenshot-light.png" alt="IPKT to TXT converter, light theme" width="860">
</details>

<details>
<summary>Phone (390 px)</summary>
<br>
<img src="docs/screenshot-mobile.png" alt="IPKT to TXT converter on a phone" width="320">
</details>
