# Technical Specification

> IPKT → MQ (IPKT renamer) · v2.0.1 · Code, comments, UI text and documents are in English.

## 1. Goal

**One function:** rename the field Point IDs of one IPKT file to structured track names (`<prefix>.MQ08.3`, `<prefix>.MQ12-2`) and report duplicate coordinates. Everything runs offline in the browser from one HTML file.

**Non-goals:** editing coordinates (heights change only for the quadro correction), formats other than IPKT `|YXZ|` lines, guessing when evidence is missing (the tool refuses instead), replacing a review of real output.

## 2. Glossary

| Term | Meaning |
|---|---|
| Point ID | The fixed-width field directly before `\|YXZ\|`. |
| Source group / index | Everything before the last `.` / the last segment, a number 1–998. `2505.1.EX.14` → group `2505.1.EX`, index 14. |
| MQ | Measurement cross-section, a numbered position along the track. |
| Section | The records of one MQ: 2 for G/P, 4 for Q/QL. `section = floor((index − 1) / size)`. |
| EX | A group whose name ends in `.EX`; placed by coordinates. |
| Normalized name | Prefix-free intermediate: `G01.001`, `P02.017`, `Q03.004`, `QL04.001`. |

## 3. Architecture

```
.ipkt ─▶ parseIpkt(bytes) ─▶ groups[] ─▶ defaultConfigs() ─▶ configs (Map, edited in the group cards)
                         └▶ points[] ─▶ findDuplicateGroups(tolerance)
configs ─▶ planAll() ─▶ plans (sections, MQ per section, gaps, bridges, EX plan) + errors
plans ─▶ buildOutputs(bytes) ─▶ renamed / normalized bytes, replacements, corrected heights
       ─▶ schematic() · formatRenameReport() · formatDuplicateReport()
```

- `src/core.js`: all rules, pure functions on `Uint8Array` and plain objects, no DOM; unit-tested in Node.
- `src/app.js`: file input, group cards (event delegation, `data-field` inputs), live recompute (200 ms debounce), MQ line, stats, problems, preview, downloads.
- Build, CSP and layout: root `scripts/build.mjs` and [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §10.

## 4. Input

| ID | Requirement |
|---|---|
| F1 | One file, name ending in `.ipkt` (any case), 1 byte to 10 MB. LF or CRLF. |
| F2 | Only lines containing `\|YXZ\|` are read; other lines pass through unchanged. A file without such a line is rejected. |
| F3 | Per line: LfNr, Point ID (field start, end and width in bytes), Y, X, height (field start and end). Bytes are never decoded and re-encoded. |
| F4 | Point IDs without a valid `.<index>` (1–998) are not renamed and are counted; with valid Y/X they still take part in the duplicate check. |
| F5 | The same Point ID twice in one group gets the same new name; this is shown as a note. |

## 5. Configuration (per group)

| ID | Field | Rule |
|---|---|---|
| C1 | Enabled | Disabled groups are not renamed. At least one group must be enabled. |
| C2 | Type | G, P, Q or QL (not for EX). Default: G when the name starts with `G`, else P. |
| C3 | Path no. | 1–10. Two enabled groups cannot share type + path (`P01`). Defaults are unique per type. |
| C4 | Prefix | Required; letters, digits, `.`, `_`, `-`. The project prefix (step 02) fills every group. EX groups fall back to their base group name. |
| C5 | Start MQ | Whole number ≥ 1; the MQ of the group's first measured section (start index = first index of the group). |
| C6 | Gap check, MQ step | Step > 0 m (default 3). |
| C7 | Bridges, Bridge min, Approach max | Both > 0 m, approach max < bridge min (defaults 9 m and 2.5 m). |

Numbers accept a decimal comma. Invalid values mark the field and stop the export with a message in the status line and the problem list.

## 6. MQ planning

| ID | Rule |
|---|---|
| P1 | `mq = startMq + section − startSection`. Index 016 of a G path with start MQ 1 → MQ08; Q/QL 037…040 → MQ10. |
| P2 | Section centre = mean Y/X of its records with valid coordinates. |
| P3 | Between consecutive measured sections: `sourceAdvance = Δsection`, `coordinateAdvance = max(1, round(distance / step))`, `advance = max(both)`. Coordinates can add MQs but never remove an index gap. Example: 9.1 m at a 3 m step on consecutive indexes → advance 3, 2 MQs reserved. |
| P4 | The plan runs in both directions from the start section. Any MQ below 1 is an error. |
| P5 | Bridge: a run of transitions each ≥ bridge min, with a measured approach ≤ approach max directly before and after the whole run. Inside a bridge the coordinate advance is ignored (source advance only). Several bridges per group are allowed. Example: spans 2.4 / 14 / 2.3 m → bridge; without detection the 14 m would reserve `round(14/3) − 1 = 4` MQs. |

## 7. EX groups

| ID | Rule |
|---|---|
| X1 | The first EX record with coordinates is compared with every planned section centre of the enabled, valid P and G groups; the nearest becomes the anchor MQ (ties: same base group first). No anchor → error. |
| X2 | Records are taken in index order; a missing index inside a segment keeps its position. |
| X3 | Chunks of 4 positions per MQ. A transition ≥ bridge min (EX setting) is a bridge: the chunk before it ends early (up to 2 positions), the one after starts a new MQ (up to 2), and one MQ between them is reserved. |
| X4 | Final name `<prefix>.MQ<n>-<position>`, the MQ number not zero-padded. |

## 8. Output

| ID | Requirement |
|---|---|
| O1 | Renamed and normalized IPKT start as byte copies of the input. Per record the Point ID field is filled with spaces and the new ASCII name is right-aligned in it. A name longer than the field stops the export. |
| O2 | Final names: `<prefix>.MQ<nn>.<suffix>` (MQ at least two digits) and the EX form of X4. Normalized names: `<type><path 2 digits>.<index 3 digits>`; EX groups use their final names. |
| O3 | Quadro correction −0.04 m on Q positions 3, 4 and QL positions 1, 4 (by source position, not by suffix), right-aligned in the original height field with at least the original decimals. A value that does not fit stops the export. |
| O4 | Two groups that would produce the same final name stop the export with both group names. |
| O5 | Rename report: file, date, count, every configuration, gaps with distance and reserved MQs, bridges with spans and approaches, EX anchors, and every line `source -> normalized -> final`. CRLF. |
| O6 | Duplicate report: tolerance, valid and skipped YXZ lines, groups with ID, LfNr, line, Y, X, H, Y/X range, and every direct pair with ΔY/ΔX. CRLF. |
| O7 | Downloads are enabled only for a valid, current result; file names `<safe input base>_renamed.ipkt`, `_normalized.ipkt`, `_rename_report.txt`, `_duplicate_coordinates.txt`. |

## 9. Duplicate coordinates

| ID | Requirement |
|---|---|
| D1 | `|ΔY| ≤ tol` and `|ΔX| ≤ tol`; tolerance 0–1 m, default 0.1 m, decimal comma accepted. |
| D2 | Exact keys at 0; spatial buckets with neighbour cells otherwise; union-find merges transitive matches. Groups are ordered by their first line. |
| D3 | Never changes the output. |

## 10. Security and quality

| ID | Requirement |
|---|---|
| S1 | CSP: `default-src 'none'; base-uri 'none'; connect-src 'none'; form-action 'none'; img-src 'self' data: blob:; object-src 'none'; worker-src 'none'`; script and style only by SHA-256 hash. |
| S2 | File content is inserted with `textContent` only; no `innerHTML`, inline handlers or `eval` (build test). |
| S3 | `localStorage` key `surveyTools.ipkt-renamer.settings`: prefix and tolerance only. |
| S4 | UI per [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md); no horizontal page scroll at 375 px. |

## 11. Tests

```bash
node scripts/test.mjs unit ipkt-renamer   # core rules, worked examples, byte-exact golden files
node scripts/test.mjs e2e ipkt-renamer    # Chromium + Firefox: load, configure, download = golden file, live errors, 375 px
```

The golden files `samples/TRACK_A_renamed.ipkt` and `TRACK_A_normalized.ipkt` were produced by the 1.x implementation (Punkt-Name-Changer) with the configuration in `tests/core.test.mjs`. 2.0 reproduces them byte for byte.

## 12. Limitations

- The tool cannot know which MQ a crew intended; it infers from indexes and coordinates and shows the result for review.
- Section centres use Y/X only. EX groups anchor only to enabled P and G groups.
- Names never widen a column; use a shorter prefix if a name does not fit.
