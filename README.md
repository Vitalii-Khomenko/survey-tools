<div align="center">

# ◈ survey-tools

**Small offline browser tools for survey data**

Each tool is one HTML file. Open it in any modern browser, on a laptop or a phone: no install, no server, no account. Your files never leave the device.

[![check](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml/badge.svg)](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml)
![tools](https://img.shields.io/badge/tools-7-22d3ee?style=flat-square)
![dependencies](https://img.shields.io/badge/dependencies-0-34d399?style=flat-square)
![network](https://img.shields.io/badge/network-none-a78bfa?style=flat-square)
![license](https://img.shields.io/badge/license-MIT-fbbf24?style=flat-square)

</div>

---

## Tools

| Tool | What it does | App | Version |
|---|---|---|---|
| [**IPKT → TXT**](tools/ipkt-converter/) | Converts `.ipkt` point files to clean TXT: auto-detected columns, point ranges, coordinate checks, several files at once. | [`apps/ipkt-converter.html`](apps/ipkt-converter.html) | 3.2.0 |
| [**IPKT → MQ**](tools/ipkt-renamer/) | Renames field Point IDs in an IPKT file to track MQ names (G, P, Q, QL, EX), with gap, bridge and duplicate checks. Only the ID fields change. | [`apps/ipkt-renamer.html`](apps/ipkt-renamer.html) | 2.0.0 |
| [**Points → Groups**](tools/point-grouping/) | Groups survey points by name across several TXT files; choose groups and export TXT or CSV. | [`apps/point-grouping.html`](apps/point-grouping.html) | 4.1.0 |
| [**GK ⇄ WGS84**](tools/coordinate-converter/) | Converts Gauss-Krüger and SWEREF99 18 00 to and from WGS84; TXT and KML export, optional map. | [`apps/coordinate-converter.html`](apps/coordinate-converter.html) | 2.0.0 |
| [**Axis Staking**](tools/axis-staking/) | Fits a road plane to measured edge points and stakes monitoring points on cross axes. | [`apps/axis-staking.html`](apps/axis-staking.html) | 0.5.0 |
| [**Geopoint**](tools/geopoint/) | Total-station protocols (`.lqp`): extracts File1 (Hz/V/distance) and File2 (coordinates), computes a free station, finds points with the same coordinates but other names. | [`apps/geopoint.html`](apps/geopoint.html) | 2.0.0 |
| [**Inclinometers**](tools/inclinometers/) | Sensor inventory by box (undo, change log, self-saving HTML), sensor finder with search log, box sorting and manual lists. | [`apps/inclinometers.html`](apps/inclinometers.html) | 2.0.0 |

**To use a tool:** open the app file above, press *Download raw file*, and open the downloaded `.html` file in your browser. Each tool folder has a README with a quick start, the input and output formats, and screenshots.

<table>
<tr>
<td><a href="tools/ipkt-converter/"><img src="tools/ipkt-converter/docs/screenshot-dark.png" alt="IPKT to TXT" width="400"></a></td>
<td><a href="tools/ipkt-renamer/"><img src="tools/ipkt-renamer/docs/screenshot-dark.png" alt="IPKT to MQ" width="400"></a></td>
</tr>
<tr>
<td><a href="tools/point-grouping/"><img src="tools/point-grouping/docs/screenshot-dark.png" alt="Points to Groups" width="400"></a></td>
<td><a href="tools/coordinate-converter/"><img src="tools/coordinate-converter/docs/screenshot-dark.png" alt="GK to WGS84" width="400"></a></td>
</tr>
<tr>
<td><a href="tools/axis-staking/"><img src="tools/axis-staking/docs/screenshot-dark.png" alt="Axis Staking" width="400"></a></td>
<td><a href="tools/geopoint/"><img src="tools/geopoint/docs/screenshot-dark.png" alt="Geopoint" width="400"></a></td>
</tr>
<tr>
<td><a href="tools/inclinometers/"><img src="tools/inclinometers/docs/screenshot-dark.png" alt="Inclinometers" width="400"></a></td>
<td></td>
</tr>
</table>

## Privacy and security

- **Everything runs in the browser tab.** There is no backend. Every app has a strict Content Security Policy that blocks network connections, forms, frames and workers, and allows its inline script and style only by SHA-256 hash.
- **One exception:** the coordinate converter can show a map. Map images load from Esri (OpenStreetMap as a fallback) **only after you press *Load map***; your point list is never sent.
- File contents are shown as text only, never as HTML. Settings such as the theme are kept in the browser's local storage; file contents and coordinates are not. The one exception is *Inclinometers*, which keeps its sensor inventory and search session there on purpose (and in the files you save), so a reload in the field loses nothing.
- All samples, tests and screenshots use **synthetic coordinates**.

## Repository layout

```
apps/        built single-file apps (what you download)
tools/<name>/  one folder per tool: src/, tests/, samples/, docs/, README, specification, changelog, roadmap
shared/      the shared UI (ui.css, ui.js) and the browser test kit
scripts/     build, test runner, screenshots
tests/       build checks for every app
```

The full standard (UI, behaviour, documents, layout) is in [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md). Rules for coding agents are in [`AGENTS.md`](AGENTS.md).

## Development

Requires Node.js ≥ 20. There are no dependencies to install.

```bash
npm run build                   # build every app (npm run build -- <name> for one)
npm run verify                  # fail if an app does not match its sources
npm test                        # unit + build + E2E (Chromium / Firefox, skipped if not installed)
npm run check                   # build, then all tests
node scripts/screenshots.mjs    # regenerate tools/*/docs screenshots (Chromium)
```

CI runs `verify`, the unit tests and the E2E tests in Chromium and Firefox on every push.

## History

The tools started as separate repositories (IPKT-to-txt, Punkt-Name-Changer, Point-Grouping, Universal-Coordinate-Converter, Autobahn-Axis-Staking, Geopoint-extractor-and-triangulator, Inkinometers). They were brought together here in December 2026, with one design, one build and one test setup. Each tool's `CHANGELOG.md` keeps its own history.

## License

MIT, see [`LICENSE`](LICENSE).
