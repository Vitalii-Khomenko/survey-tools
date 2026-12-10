# Technical Specification

> Points → Groups (Point Grouping and Export) · v4.0.1 · Code, comments, UI text and documents are in English.

## 1. Goal

**One function:** read plain-text survey point files, group the points by name, let the user choose groups, and export the chosen points as one TXT or CSV file. Everything runs offline in the browser, from one HTML file, on a desktop or a phone.

**Non-goals:** coordinate transformation, editing points, plotting, cloud storage, user-defined grouping rules.

## 2. Architecture

```
┌──────────────┐ arrayBuffer  ┌──────────────┐ parsePoints() ┌──────────────┐ groupPoints() ┌─────────────────────┐
│ .txt files   │ ───────────▶ │ UTF-8 decode │ ────────────▶ │ points[],    │ ────────────▶ │ state.files: Map    │
│ (pick / drop)│  SHA-256 dup │ (fatal)      │               │ issues[]     │               │ fileId → groups Map │
└──────────────┘              └──────────────┘               └──────────────┘               └─────────┬───────────┘
                                                                                                       │ state.selected
 download / copy ◀── formatText() / formatCsv() ◀── collectExport(): dedupe + natural sort ◀───────────┘ (Set of keys)
 app.js → status line · file list · group chips · stat tiles · X/Y/Z extent · issues · preview
```

- `src/core.js` holds parsing, grouping, sorting and formatting. It has **no DOM access** and is unit-tested in Node.
- `src/app.js` wires the DOM: import, selection, live output, downloads, theme, saved settings.
- `scripts/build.mjs` inlines everything into `apps/point-grouping.html` and generates the CSP hashes. `--check` compares the committed file with the sources. The repository layout follows [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §10.

## 3. Input

| ID | Requirement |
|---|---|
| F1 | Accept several files per pick or drop. A file is accepted when its name ends in `.txt` (any case) or its type is `text/plain`. |
| F2 | Limits: 10 MB per file, 50 files, 50 MB and 100,000 points per session, 4,096 characters per line. A file that breaks a limit is skipped with the reason; nothing is truncated silently. |
| F3 | Decode as strict UTF-8 (a BOM is dropped). A file that is not valid UTF-8 is skipped with the reason. |
| F4 | A file with the same SHA-256 as a loaded file is skipped (“same content as …”). Without Web Crypto the check is left out. |
| F5 | Line format `NAME X Y [Z]`. The separator after the name is whitespace or `;`; between coordinates whitespace and/or `;`. Names may contain spaces. |
| F6 | Coordinates are strict, finite decimal numbers. The original text is kept for export. A line with more than three trailing numeric fields (unless the name is numeric), a malformed number, or a name ending in a malformed numeric token is skipped and reported with its line number. Valid lines of the same file are still used. |
| F7 | Only one import runs at a time. The drop zone is disabled (`aria-busy`) while it runs. |

## 4. Grouping and selection

| ID | Requirement |
|---|---|
| F8 | Four-digit numeric name → first digit + `xxx` (`1053` → `1xxx`). |
| F9 | `P` followed only by digits → `Pxx`. |
| F10 | `FP.<letter><digits>.…` → `FP.<letter><digits>` (`FP.N12.200.3` → `FP.N12`). |
| F11 | Any other name → the text before the first `.` or `-`, or the whole name if there is none. |
| F12 | Groups are kept per file in `Map`s. Every new group starts selected. Selection is a `Set` of `fileId + U+0000 + groupName` keys, so it survives filtering. |
| F13 | **Find groups** filters by a case-insensitive substring. **Select all / Select none** act on all matching groups. At most 600 group chips are drawn; the rest are counted with a hint to narrow the search. |
| F14 | One file can be removed (✕), or all files cleared (**Clear**). Both release the data from memory. |

## 5. Output

| ID | Requirement |
|---|---|
| F15 | Export = all points of the selected groups, deduplicated by exact name (first selected occurrence wins), sorted naturally and case-insensitively. Dropped duplicate names are counted and listed. |
| F16 | TXT: 13-space indent, columns right-aligned to the widest value, 7 spaces between columns, no Z column for points without Z, LF line endings. |
| F17 | CSV: header `Point Name, X Coordinate, Y Coordinate, Z Coordinate, Group` (optional), delimiter `,` `;` or tab, every cell quoted, `"` doubled, cells starting with `=` `+` `-` `@` (also after spaces or tabs) prefixed with `'`, CRLF, UTF-8 BOM in the download. |
| F18 | Download name: the typed name (sanitised to `[\w.-]`, max 120 characters, correct extension), else `<input>_groups.<ext>` for one file or `points-merged_groups.<ext>`. Enter in the name field downloads. |
| F19 | UI: status line, stat tiles (points loaded, to export, groups selected, skipped lines, duplicates), X/Y/Z extent of the export, skipped and duplicate lists (25 items, then “… and N more”), preview of the first 50 rows with `#`, point, group, X, Y, Z. The output updates on every change. |
| F20 | Export format, CSV delimiter and header row are saved in `localStorage` (`pointGrouping.settings.v1`). The theme follows the system until toggled, then is saved (`pointGroupingTheme`). |

## 6. Security and non-functional requirements

| ID | Requirement |
|---|---|
| S1 | One self-contained HTML file. Offline, no CDN, no fonts, no analytics. Data never leaves the device. |
| S2 | CSP: `default-src 'none'; base-uri 'none'; connect-src 'none'; form-action 'none'; object-src 'none'; worker-src 'none'`. Script and style are allowed **only by SHA-256 hash**; the hashes come from `scripts/build.mjs`. |
| S3 | All imported text goes in through `textContent`. No `innerHTML`, no inline event handlers (checked by the build test). |
| S4 | Imported names are data: `Map` / `Set` storage, no prototype-bearing objects keyed by user text. |
| S5 | CSV formula injection is neutralised (F17). Download names are sanitised (F18). |
| S6 | Works on phones: one column below 860 px, compact layout below 520 px, no horizontal scrolling at 375 px, touch targets ≥ 40 px. |
| S7 | The UI follows [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) (Technical UI). |

## 7. Quality gates

```bash
npm run verify      # apps/point-grouping.html must match src/
npm run test:unit   # core + build tests
npm run test:e2e    # Chromium (CDP) and Firefox (WebDriver BiDi); skipped if not installed
```

All three run in CI on every push. The suites cover:

- every grouping rule, spaced names, special property names (`__proto__`);
- malformed numbers, trailing data, too many fields, line-length limit, `;` after the name;
- deduplication, natural sort, duplicate reporting;
- CSV quoting and formula neutralisation, TXT alignment without an empty Z column;
- file-name sanitising and extensions, `text/plain` files without `.txt`;
- the built artifact: placeholders replaced, valid JavaScript, no `innerHTML`, CSP hashes match;
- in real browsers: CSS and JS run under the CSP, import with skipped lines and duplicates, group toggling, search with select / deselect matching, CSV switch, download content, second file, identical-file skip, file removal, drag and drop, 375 px layout, theme toggle, clear, and no console or CSP errors.

## 8. Known failure mode

If `apps/point-grouping.html` is edited by hand or committed without rebuilding, its CSP hashes no longer match the inline code. The browser then blocks all JS and CSS: the page shows unstyled text and does nothing. This happened in 3.0.0. `npm run verify` in CI and the E2E style check prevent it.

## 9. Open points

Tracked in [`ROADMAP.md`](ROADMAP.md).
