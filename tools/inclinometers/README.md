<div align="center">

# ◈ Inclinometers

**Inclinometer sensors: inventory by box, sensor finder, box sorting and manual lists — offline in the browser**

One page for the office and the field: keep the sensor inventory of a gateway (boxes with slots 1–12, 15–26 and a spare), find where a sensor is installed, sort a loose list into boxes, and type quick lists. Single HTML file · zero dependencies · your data never leaves the device.

[![check](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml/badge.svg)](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml)
![version](https://img.shields.io/badge/version-2.0.1-22d3ee?style=flat-square)
![runtime](https://img.shields.io/badge/runtime-browser-0d1117?style=flat-square)
![dependencies](https://img.shields.io/badge/dependencies-0-34d399?style=flat-square)
![network](https://img.shields.io/badge/network-none-a78bfa?style=flat-square)
![data](https://img.shields.io/badge/data-stays%20local-fbbf24?style=flat-square)

<img src="docs/screenshot-dark.png" alt="Inclinometers, dark theme" width="860">

</div>

---

## Quick start

1. Download **[`apps/inclinometers.html`](../../apps/inclinometers.html)** and open it in any modern browser, on a laptop or a phone.
2. **01 Inventory**: set the gateway, press **+ Add box** and type the sensor IDs (Enter moves to the next slot) — or import a TXT list, a JSON backup or a saved page.
3. Press **Save HTML with data** now and then: it writes this page *with the inventory inside*. Open that file on any device; it shows the inventory at once.
4. **02 Find sensor**: load the mapping file (`181336 U2 1 MQ101` per line) and type a sensor number to see its location.
5. **03 Box sorting** and **04 Manual list** turn loose numbers into printable box plans and dated lists.

```
mapping      181336	U2	1	MQ101          sensor, then the location (tab or spaces)
list         344567 181336 97720 …          any order, any separators (box sorting, inventory import)
numbered     1. 344567                      absolute box slots (box sorting)
inventory    Gateway 90001                  a line with "gateway" sets the gateway (inventory TXT import)
```

## Features

| | |
|---|---|
| **Inventory by box** | 24 working slots per box (1–12, 15–26, as on the device) plus one spare. Rename, delete and add boxes. Tap a slot number to remove a sensor: the following sensors move up and slot 26 empties; the spare stays. |
| **Checks while typing** | Red = the ID occurs more than once in the inventory, amber = not 5–6 digits. The tile *To check* counts both. |
| **Undo and change log** | Every change is one undo step (15 kept) and one log entry (300 kept) with time. Import, delete and remove show an **Undo** button for a few seconds. |
| **Save HTML with data** | Downloads this page with the inventory embedded. The copy keeps its own browser storage (by gateway), so two saved inventories never overwrite each other. **Restore data saved in this file** returns to the embedded state. |
| **Backups and reminders** | **Backup JSON**, **CSV** (Excel, `;`), **TXT** (printable list) and **Print** (two boxes per row). After two hours of un-backed-up changes a warning offers a backup. |
| **TXT import** | A plain list of IDs is sorted and filled into boxes of 24 + 1 spare. With an inventory present, choose **Replace all boxes** or **Add new boxes** with only the IDs that are not in it yet. |
| **From the old page** | Imports pages saved by the 1.x *Sensor Inventory* and its JSON backups, and offers an inventory the old page left in this browser. |
| **Find sensor** | Exact number first; a 5-digit number also finds the one 6-digit sensor that ends in it, and says when several do. Locations are coloured by track (U1, U2, N1, N2 … editable, import/export JSON). |
| **Search log** | Every search is logged (`time · sensor · location / AMBIGUOUS / NOT FOUND`) and kept across reloads; download it with operator notes, or let Chromium append each line to a file of your choice. |
| **Box sorting** | Rows per box × sensors per row (default 3 × 8), last-row adjustment, numbered positions, position search with highlight, layout and label exports for printing. |
| **Manual list** | Type sensors in the field, duplicates refused, export `manual_sensors_YYYYMMDD_HHMMSS.txt`. |

## Moving from the old pages

| You have | Do this |
|---|---|
| `sensor-inventory-…html` (1.x, with data) | **01 Inventory** → drop the file on *Import* → **Replace**. |
| A JSON backup of the 1.x page | The same: drop the `.json` file. The format is unchanged both ways. |
| The 1.x page in the same browser | Open the new page there: an empty inventory offers **Load gateway …** for every inventory the old page stored. |
| `Inklinometers.html` mapping, track colours | Load the mapping file in **02**; import `track_colors.json` under *Track colours*. |

Afterwards press **Save HTML with data** and use the new file from then on.

## Privacy

- No network at all: the page's Content Security Policy blocks connections, forms and frames, and allows only its own inline code (by SHA-256 hash). The saved copy keeps that code byte for byte, so the same policy holds.
- The inventory, the mapping, the search session, the box list and the manual list are kept in this browser's local storage so a reload or a dead battery loses nothing. **Phone browsers can clear that storage** — keep a backup file.
- Samples, tests and screenshots use invented sensor numbers.

## Development

Requires Node.js ≥ 20; there is nothing to install. Run the commands from the repository root. The layout is the same for every tool ([`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §10).

```bash
npm run build -- inclinometers          # tools/inclinometers/src + shared/ → apps/inclinometers.html
npm run verify                          # fail if an apps/*.html does not match its sources
node scripts/test.mjs all inclinometers # unit + E2E tests of this tool only
npm run check                           # build everything, then all tests
```

```
tools/inclinometers/
  tool.json        name, title, version, summary
  src/             template.html · styles.css · core.js (inventory, lookup, box and list rules; no DOM) · app.js
  tests/           core.test.mjs (golden files from the 1.x code) · e2e.test.mjs (four tabs, saved page round trip)
  samples/         synthetic mapping, lists, inventory, a page as saved by the 1.x tool, expected exports
  docs/            screenshots
apps/inclinometers.html   built single-file release (committed)
```

See [`TECHNICAL_SPECIFICATION.md`](TECHNICAL_SPECIFICATION.md), [`CHANGELOG.md`](CHANGELOG.md), [`ROADMAP.md`](ROADMAP.md), and in the repository root [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) and [`AGENTS.md`](../../AGENTS.md).

<details>
<summary>Light theme</summary>
<br>
<img src="docs/screenshot-light.png" alt="Inclinometers, light theme" width="860">
</details>

<details>
<summary>Phone (390 px)</summary>
<br>
<img src="docs/screenshot-mobile.png" alt="Inclinometers on a phone" width="320">
</details>

## License

MIT.
