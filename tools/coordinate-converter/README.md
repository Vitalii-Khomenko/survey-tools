<div align="center">

# ◈ GK ⇄ WGS84

**Gauss-Krüger and SWEREF99 18 00 to and from WGS84, offline in the browser**

Paste or import points, get WGS84 (or GK / SWEREF99) at once, and download TXT or KML. A map is available on request. Single HTML file · zero dependencies · your points never leave the device.

[![check](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml/badge.svg)](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml)
![version](https://img.shields.io/badge/version-2.0.1-22d3ee?style=flat-square)
![runtime](https://img.shields.io/badge/runtime-browser-0d1117?style=flat-square)
![dependencies](https://img.shields.io/badge/dependencies-0-34d399?style=flat-square)
![network](https://img.shields.io/badge/network-map%20tiles%20on%20request-a78bfa?style=flat-square)
![data](https://img.shields.io/badge/data-stays%20local-fbbf24?style=flat-square)

<img src="docs/screenshot-dark.png" alt="Coordinate converter, dark theme" width="860">

</div>

---

## Quick start

1. Download **[`apps/coordinate-converter.html`](../../apps/coordinate-converter.html)** and open it in any modern browser, on a laptop or a phone.
2. Choose the direction: **GK → WGS84**, **SWEREF99 18 00 → WGS84** or **WGS84 → GK / SWEREF99**.
3. Paste points, drop a `.txt` file, or press **Sample**. The result appears as you type.
4. **Download TXT**, **Copy** or **Export KML**. Press **Load map** only if you want to see the points on a map.

```
input    A1 3500000.000 5500000.000 100.000
output   A1	3500000.000	5500000.000	100.000	49.63671064	8.99896357
```

## Features

| | |
|---|---|
| **Three directions** | GK (Bessel, DHDN/Potsdam datum, 3° zones, zone from the first digit of the easting) → WGS84 · SWEREF99 18 00 (EPSG:3011) → WGS84 · WGS84 → GK or SWEREF99 18 00. Each direction keeps its own input while you switch. |
| **Forgiving input** | `PointID Easting Northing [Height]` or `PointID Latitude Longitude`. Separators: spaces, tabs, `;`, `\|`. Point IDs may contain spaces (`Station 7`). Comments (`#`, `//`), blank lines and a BOM are ignored. |
| **Strict numbers** | Digits and one decimal point; no decimal comma, no sign (heights may be negative). Each bad line is listed with its number and the reason; the other lines are still converted. |
| **Area checks** | A note when a result lies outside the GK area (lat 46–56°, lng 5–16°) or the SWEREF99 18 00 strip; WGS84 → GK outside the GK area is refused. |
| **Import TXT** | Cleans the file into tab-separated rows and says what it removed (comments, unreadable lines, extra fields) and which heights were set to 0.000. |
| **Export** | Tab-separated TXT with a header row, KML placemarks, copy to clipboard. Names `<import>_wgs84.txt` or `gk_to_wgs84_YYYYMMDD.txt`. |
| **Map (online, optional)** | Pan, zoom and fit; markers with point IDs. Tiles from Esri, OpenStreetMap as a fallback. |
| **Google Maps links** | One per row; it opens only when you click it. |

## Accuracy

- GK → WGS84 and SWEREF99 formulas are unchanged from 1.x (results identical to 1e-14°).
- DHDN ⇄ WGS84 uses one 7-parameter Helmert set (598.1, 73.7, 418.2 m; 0.202, 0.045, −2.455″; 6.7 ppm). Across Germany this is good to about **1–3 m**, which is fine for maps, navigation and finding points, **not for staking out or cadastral work**. Use the official BeTA2007/NTv2 grids for that.
- **WGS84 → GK is now the exact inverse** of GK → WGS84 (round trip within 1 mm). 1.x used a separate, simpler shift for this direction, so the round trip missed by up to about 7 m.
- SWEREF99 18 00 round trips are within 1 mm in the strip.

## Privacy: the map is the one exception

The page itself makes **no network requests**: the CSP blocks `connect-src`, forms, frames and workers. The only allowed outside source is **map images** from `https://server.arcgisonline.com` and `https://tile.openstreetmap.org` (`img-src`), and they load **only after you press Load map**. The tile server then sees which area you are looking at (not your point list). Conversion, TXT, KML and copy work without it. Google Maps links open only on click, in a new tab, without a referrer.

- The inline script and style are pinned by SHA-256 hashes; point IDs are inserted with `textContent` only.
- Only the direction and the target system are remembered; coordinates are never stored.
- Samples, tests and screenshots use **synthetic points**. The SWEREF99 sample `S1` is the public centre of Stockholm.

## Development

Requires Node.js ≥ 20; there is nothing to install. Run the commands from the repository root. The layout is the same for every tool ([`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §10).

```bash
npm run build -- coordinate-converter          # tools/coordinate-converter/src + shared/ → apps/coordinate-converter.html
npm run verify                                 # fail if an apps/*.html does not match its sources
node scripts/test.mjs all coordinate-converter # unit + E2E tests of this tool only
npm run check                                  # build everything, then all tests
```

```
tools/coordinate-converter/
  tool.json        name, title, version, summary, csp.img-src (map tile hosts)
  src/             template.html · styles.css · core.js (formulas, parsing, export, map maths; no DOM) · app.js
  tests/           core.test.mjs (1.x baselines, round trips) · e2e.test.mjs (Chromium and Firefox, no tile requests)
  samples/         synthetic input and expected output
  docs/            screenshots
apps/coordinate-converter.html   built single-file release (committed)
```

See [`TECHNICAL_SPECIFICATION.md`](TECHNICAL_SPECIFICATION.md), [`CHANGELOG.md`](CHANGELOG.md), [`ROADMAP.md`](ROADMAP.md), and in the repository root [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) and [`AGENTS.md`](../../AGENTS.md).

<details>
<summary>Light theme</summary>
<br>
<img src="docs/screenshot-light.png" alt="Coordinate converter, light theme" width="860">
</details>

<details>
<summary>Phone (390 px)</summary>
<br>
<img src="docs/screenshot-mobile.png" alt="Coordinate converter on a phone" width="320">
</details>

## License

MIT.
