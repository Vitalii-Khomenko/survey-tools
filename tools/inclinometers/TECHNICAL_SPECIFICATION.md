# Technical Specification

> Inclinometers · v2.0.0 · Code, comments, UI text and documents are in English.

## 1. Goal

**One function:** manage inclinometer sensors by number — where each sensor is stored (inventory of a gateway, by box and slot), where it is installed (mapping lookup), and how a loose set of sensors is packed (box sorting, manual lists). One HTML file, offline, on a laptop or a phone.

The tool joins the two 1.x pages *Inklinometers.html* (finder, box sorting, manual list, track colours) and the stand-alone *sensor inventory* page (inventory) as four tabs, at the owner's request.

**Non-goals:** sensor readings or measurement data, network sync, several users editing one inventory at the same time.

## 2. Architecture

```
01 Inventory   state { gateway, boxes[{ name, numbers[24], reserve }], note, log[] }
               edit ─▶ commit(label, mutate) ─▶ undo stack · change log · localStorage ─▶ render
               import: JSON │ TXT ─▶ planTxtImport() │ saved HTML ─▶ extractEmbeddedInventory()
               export: JSON · CSV · TXT · "Save HTML with data" (pristine page + embedded JSON)
02 Find        mapping TXT ─▶ parseSensorMapping() ─▶ findSensor() ─▶ result, checked list, search log
03 Box sorting list TXT ─▶ parseBoxNumbers() ─▶ formatBoxLayout() / formatBoxLabels(), findBoxPlacement()
04 Manual      typed IDs ─▶ parseManualList() ─▶ formatManualList()
```

- `src/core.js`: every rule and file format. No DOM; unit-tested in Node against golden files produced by the 1.x code.
- `src/app.js`: tabs, rendering, dialogs (`<dialog>`), undo toast, storage, downloads.
- Build, CSP and layout: root `scripts/build.mjs` and [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §10.

## 3. Inventory (01)

| ID | Requirement |
|---|---|
| I1 | A box has 24 working slots numbered 1–12 and 15–26, and one spare (R). New boxes are named `Box n`. |
| I2 | Values are free text. Red: a value that occurs more than once (slots and spares of all boxes). Amber: a value that is not 5–6 digits. Nothing is blocked. |
| I3 | A typed edit becomes one undo step and one log entry when the field is left (`change`); the state before the edit is taken on focus, or on the first input when no focus event came. |
| I4 | Removing a slot: confirmation, then the following slots move up by one, slot 26 empties, the spare stays. |
| I5 | Undo keeps 15 steps; the change log keeps 300 entries (time ISO, message). Clearing the log asks first and cannot be undone. |
| I6 | Storage key `surveyTools.inclinometers.inventory:<embedded gateway or ->`, with `:undo` and `:meta` (last backup, changed since). A page is loaded from its stored state, else from its embedded data, else empty. |
| I7 | **Save HTML with data:** a clone of the page taken before the first render (`PRISTINE_PAGE`), with only `<script id="embedded-data" type="application/json">` replaced by the inventory (`<` written as `<`). Script and style text are unchanged, so their CSP hashes stay valid; a JSON data block is not executed, so the CSP does not apply to it. |
| I8 | Backup state: "not backed up yet" after a change; a warning with **Backup JSON** / **Save HTML** after 2 hours; "all backed up" after a JSON or HTML save. |
| I9 | Exports, unchanged from 1.x: JSON (`{ gateway, boxes, note, log }`, pretty-printed), CSV (BOM, `;`, CRLF, quoted: Gateway, Box, Slot, Sensor ID, Type), TXT (BOM, CRLF, `01. id` … `R.  id (Spare)`, `[EMPTY]`, notes). File names `sensor-inventory-<gateway>.<ext>`. |
| I10 | TXT import: tokens split at whitespace `, ; |`, trimmed of punctuation; 5–6 digit tokens kept, de-duplicated, sorted numerically; other tokens with 3+ digits reported as ignored. A line containing "gateway" sets the gateway and is not read for sensors; the gateway number is never a sensor. Boxes of 24 + 1 spare. |
| I11 | With data present a TXT import offers **Replace all boxes** or **Add new boxes** (only IDs not in the inventory, numbered after the existing boxes). |
| I12 | JSON and saved-HTML imports replace the inventory after confirmation; change logs are merged by time without duplicates. |
| I13 | Migration: when the inventory is empty, inventories stored by the 1.x page (`sensor-inventory:<gateway>`, `sensoren-<gateway>-v2`) with data are offered for import. |
| I14 | Search: substring of any slot or spare; exact matches first; 30 results listed; selecting one scrolls to and flashes the field. Enter takes the first, Escape clears. |
| I15 | New project: gateway prompt, confirmation, JSON backup download, then one empty box and an empty log. Restore: returns to the embedded data (undoable); disabled when the page has none. |
| I16 | Print: only the boxes, two per row. |

## 4. Find sensor (02)

| ID | Requirement |
|---|---|
| L1 | Mapping lines: `sensor location…`, tab-separated or whitespace-separated; `#` lines and lines without a location are skipped; a repeated sensor keeps its first location and is reported. |
| L2 | Track names = first location token (upper case). Tracks with a configured colour that are missing from the file produce a warning (1.x refused the file). |
| L3 | Input must be 5–6 digits. Exact match first; otherwise the keys ending with the input: one → found, several → ambiguous (listed), none → not found. |
| L4 | Log line per search: `ISO time \t sensor \t location`, `\t AMBIGUOUS (a, b)` or `\t NOT FOUND`. The session (mapping, checked sensors, log) is stored under `surveyTools.inclinometers.finder`. **New session** clears checked sensors and log. |
| L5 | Download: `sensor_log.txt` = `Sensor Search Log`, export time, operator notes, blank line, log lines. Optional append of every line to a user-chosen file (File System Access API; not offered where missing or in Brave). |
| L6 | Track colours: name (upper case, unique) + `#rrggbb`; defaults U1 blue, U2 green, N1 purple, N2 yellow; import of an array or `{ trackColors: [...] }`, export `track_colors.json`. Badge text colour by YIQ brightness (≥ 180 → dark). |

## 5. Box sorting (03) and manual list (04)

| ID | Requirement |
|---|---|
| B1 | Layout: rows 1–6, sensors per row 1–12, last-row adjustment (integer ≥ −row size, ≥ 1 − row size for one row). Capacity = (rows − 1) × size + last row. |
| B2 | Sorted mode: whitespace tokens, 5–6 digits, de-duplicated, numeric order. Numbered mode (default on): lines `n. id` place the sensor in absolute slot n; repeated positions and sensors are ignored and reported; gaps stay empty. Without numbered lines the sorted mode applies. |
| B3 | Position search: box, row, position of a sensor; the number is highlighted in the preview (whole numbers only). |
| B4 | Exports `<source>_box_layout.txt` and `<source>_box_labels.txt`, text identical to 1.x (vertical boxes, rows as columns, two boxes per print line). |
| M1 | Manual list: typed order, 5–6 digits, duplicates refused; the text area can be edited directly. Export `manual_sensors_YYYYMMDD_HHMMSS.txt` with header (created ISO, local time, count, duplicates). The list is kept in storage. |

## 6. Security and quality

| ID | Requirement |
|---|---|
| S1 | CSP from the build: no network, forms, frames, objects or workers; script and style only by SHA-256 hash. The saved copy keeps the same policy. |
| S2 | File-derived text is inserted with `textContent` only; no `innerHTML`, inline handlers or `eval` (build test). Dialogs use `<dialog>` with buttons, not forms. |
| S3 | Files up to 5 MB; UTF-8, else Windows-1252. |
| S4 | Storage keys `surveyTools.inclinometers.{settings, inventory:…, finder, tracks, boxes, manual}`. A failed write is reported once. |
| S5 | UI per [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md); tabs with arrow-key navigation; no horizontal page scroll at 375 px. |

## 7. Tests

```bash
node scripts/test.mjs unit inclinometers   # rules, 1.x golden exports, saved-page parsing, migration
node scripts/test.mjs e2e inclinometers    # Chromium + Firefox: import, edit + undo, remove, search, saved page reopened, finder, box sorting, manual list, 375 px
```

The golden files in `samples/` were produced by the 1.x code (`js/app.js` and the inventory page) on the synthetic inputs.
