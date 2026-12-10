# Technical Specification

> IPKT → TXT Converter · v3.1.2

## 1. Goal

Convert local IPKT survey-point files into plain `POINT X Y [Z]` text. All data stays on the device, and the browser app is protected against malformed or hostile input.

## 2. Architecture

```
┌──────────────┐   File API    ┌───────────────┐  decodeIpkt()   ┌──────────────┐
│ drop / pick  │ ────────────▶ │  Uint8Array   │ ──────────────▶ │  text (JS)   │
└──────────────┘  ≤ 10 MB      └───────────────┘  utf-8 / 1252   └──────┬───────┘
                                                   / 1251               │
                    autoDetectMapping() ◀───────────────────────────────┤
                                                                        ▼
┌──────────────┐  formatTxt()  ┌───────────────┐   parseIpkt()   ┌──────────────┐
│ .txt / clip  │ ◀──────────── │   records[]   │ ◀────────────── │   mapping    │
└──────────────┘               └───────────────┘   + issues[]    └──────────────┘
```

- `src/core.js` holds pure, DOM-free logic and is unit-tested in Node.
- `src/app.js` holds the UI state machine. It reads the file once, then keeps the bytes in memory so it can re-decode and re-convert instantly.
- `scripts/build.mjs` inlines everything into one HTML file and generates the CSP hashes.

## 3. Functional requirements

| ID | Requirement |
|---|---|
| F1 | Accept 1–20 files with an `.ipkt` extension, from 1 byte to 10 MB each and 50 MB in total. Invalid files are ignored with a note. |
| F2 | Encoding `auto`: strict UTF-8 first. Otherwise choose Windows-1251 if bytes `0xC0–0xFF` are at least 50 % of ASCII letters, else Windows-1252. Strip the BOM. |
| F3 | Manual override with `utf-8` (strict), `windows-1252` or `windows-1251`. |
| F4 | A data row is a non-empty line that does not start with `#` and contains `\|`. |
| F5 | Mapping is four unique, non-negative integer column numbers: point, X, Y, Z. |
| F6 | Auto-detect: a `YXZ\|XYZ\|YX\|XY` marker at column *i* maps to point = *i−1* and X, Y, Z = *i+1..i+3*. Otherwise use a statistical fallback. |
| F7 | X and Y must match `^[+-]?(\d+([.,]\d*)?\|[.,]\d+)$`. Z may be empty. Exponent notation is rejected. |
| F8 | Point names are trimmed, internal whitespace becomes `-`, and control characters are removed. |
| F9 | Output is `POINT X Y [Z]`, joined with LF, with a trailing newline, in UTF-8. Numeric text is kept exactly as written (only `,` becomes `.`). |
| F10 | Skipped rows are reported with a line number and reason (first 25 shown). |
| F11 | Loading a file triggers auto-detect and conversion. Editing the mapping or encoding re-converts it. |
| F12 | Point selection (`parseSelection`): comma, semicolon or space separated items. Each item is `n`, `a-b`, `a-` (to the end) or `-b` (from 1); `–`, `—` and `..` are accepted as dashes. Positions are 1-based in the converted list (across all files), de-duplicated, and kept in file order. Backwards ranges, `0` and other text are rejected with a message. |
| F13 | Output options (`formatOutput`): separator `space\|tab\|comma\|semicolon`, order `pxyz\|pyxz`, line ending `lf\|crlf`. Every line ends with the line ending. A separator inside a point name becomes `_`. |
| F14 | Batch: one mapping for all files (auto-detected from the first file). Records are numbered across files. Output is either merged, or a stored ZIP (CRC-32, UTF-8 names, unique names) with one TXT per file that has selected points. |
| F15 | Checks (`checkRecords`): duplicate names (always on), plus bounds `gk` X 1,000,000–5,999,999.999 / Y 5,200,000–6,200,000, `utm` X 100,000–900,000 / Y 0–10,000,000, `utmzone` X 31,000,000–33,999,999.999 / Y 5,200,000–6,200,000, or custom (an empty limit means open). Warnings never remove points. |

## 4. Security requirements

| ID | Requirement |
|---|---|
| S1 | No network: CSP `default-src 'none'; connect-src 'none'; form-action 'none'; worker-src 'none'`. |
| S2 | Inline script and style are allowed only through SHA-256 hashes generated at build time. |
| S3 | File-derived content is inserted with `textContent` only. No `innerHTML` and no inline handlers (enforced by tests). |
| S4 | Limits: file 10 MB, sample 512 KB / 400 rows, line 8192 chars, preview 50 rows, output 100,000 rows. |
| S5 | Download names are sanitized (`\ / : * ? " < > \|` and control characters are replaced, max 120 chars, forced `.txt`). |
| S6 | `localStorage` holds only the mapping, encoding and theme. Values are validated on load. |

## 5. Quality gates

Before every commit:

```bash
npm run check    # build + all tests
npm run verify   # committed artifact matches sources
```

**E2E** (`tests/e2e.test.mjs`, Chromium via CDP and Firefox via WebDriver BiDi, no dependencies): the app starts under CSP, file picker, drag and drop (Chromium), auto-detect, range selection, output options, coordinate checks, sample-cell assignment, batch merge, ZIP download with integrity check (Chromium), and no console errors.

The unit test suite covers: point selection parsing, output formatting options, duplicate and zone checks, ZIP structure and CRC-32, valid conversion, comment skipping, empty Z, invalid mappings, malformed coordinates, marker detection, a real-format fixture (padded columns, CRLF, Latin-1 header), encoding detection (UTF-8, cut multibyte, 1252, 1251, BOM), filename sanitizing, JS syntax of the bundle, absence of `innerHTML`, and CSP hash integrity.

## 6. Known failure mode (fixed in v3.0.0)

If `apps/ipkt-converter.html` is committed without rebuilding, its CSP hashes no longer match the inline code. The browser then blocks **all** JavaScript and CSS without any visible error. The page renders, but nothing responds. `npm run verify` now catches this.
