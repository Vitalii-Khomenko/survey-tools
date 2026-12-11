<div align="center">

# ◈ IPKT → MQ

**Field Point IDs to track MQ names, offline in the browser**

Load one IPKT file, set a prefix and a type per group, check the MQ line, and download the renamed file. Only the Point ID fields (and quadro prism heights) change; every other byte stays the same. Single HTML file · zero dependencies · nothing leaves your device.

[![check](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml/badge.svg)](https://github.com/Vitalii-Khomenko/survey-tools/actions/workflows/check.yml)
![version](https://img.shields.io/badge/version-2.0.1-22d3ee?style=flat-square)
![runtime](https://img.shields.io/badge/runtime-browser-0d1117?style=flat-square)
![dependencies](https://img.shields.io/badge/dependencies-0-34d399?style=flat-square)
![network](https://img.shields.io/badge/network-none-a78bfa?style=flat-square)
![data](https://img.shields.io/badge/data-stays%20local-fbbf24?style=flat-square)

<img src="docs/screenshot-dark.png" alt="IPKT to MQ renamer, dark theme" width="860">

</div>

---

## Quick start

1. Download **[`apps/ipkt-renamer.html`](../../apps/ipkt-renamer.html)** and open it in any modern browser, on a laptop or a phone.
2. Drop one `.ipkt` file (up to 10 MB). The tool finds the source groups (`101`, `G101`, `2505.1`, `101.EX`, …) and checks for duplicate coordinates.
3. Type the project prefix (for example `3560`) and press **Apply to all groups**.
4. In each group card set the type (G, P, Q, QL), the path number and, if needed, the start MQ, gap check and bridge settings.
5. Check the MQ line in step 04 and the preview in step 05, then download the renamed IPKT (and the normalized IPKT or the reports).

Everything updates live. A download always matches what is on the screen; while there is a problem, the downloads stay disabled and the status line says why.

```
101.1   →  P01.001  →  3560.MQ01.1        P path 1, prefix 3560, start MQ 1
101.3   →  P01.003  →  3560.MQ02.1
2505.1.03  →  Q01.003  →  3570.MQ01.1     quadro: height −0.04 m on positions 3 and 4
101.EX.04  →  3560.MQ5-4                  EX: placed beside the nearest P/G section
```

## Why it exists

Crews name points in the field by session (`101.7`, `G101.19`, `2505.1.EX.14`). The office needs names that say where on the track a point is (the measurement cross-section, MQ) and which point of that section it is. The right MQ is **not** the row number: sections are skipped, a gap may show only in the coordinates, bridges have no points, EX points have no regular index, quadro prisms need a height correction, and the new name must fit the old fixed-width column. One mistake shifts a whole path and is often found only after the crew has left. This tool does the conversion deterministically and shows its reasoning first.

## Features

| | |
|---|---|
| **Group discovery** | Everything before the last `.<index>` (1–998) is the group: `2505.1.01` → `2505.1`. Groups ending in `.EX` are extra points. |
| **Path types** | `G` rail (2 per MQ, suffix 3, 4) · `P` prism (2, suffix 1, 2) · `Q` quadro (4, suffix 3, 4, 1, 2) · `QL` quadro line (4, suffix 1, 3, 4, 2). Groups starting with `G` default to G, others to P, with unique path numbers. |
| **MQ from the source index** | `index 016` of a G path is MQ08, whatever the row count. Partial and mid-track measurements keep their real numbers. |
| **Coordinate gaps** | When two neighbouring sections are further apart than the MQ step, the missing MQs are reserved. A coordinate gap never compresses an index gap. |
| **Bridges** | Long spans between two short approaches are recognised as a bridge and do not reserve MQs. |
| **EX points** | Anchored by coordinates to the nearest planned P or G section; 4 positions per MQ, 2 beside a bridge, one MQ reserved across it. Without an anchor the export is refused, never silently MQ01. |
| **Quadro heights** | −0.04 m on Q positions 3, 4 and QL positions 1, 4, in the original field width and precision. |
| **Byte-exact output** | The output is a copy of the input; only the Point ID fields (right-aligned in their original width) and the quadro heights change. |
| **Duplicates** | Points within a tolerance (Y and X each, default 0.1 m) are grouped and reported, including IDs without an index. |
| **Show, don't hide** | Group cards with a live name preview, an MQ line per group (measured, missing, bridge), stat tiles, problems and notes with reasons, a 50-row preview. |
| **Reports** | Rename report (every configuration, gap, bridge, EX anchor and line mapping) and duplicate report, as TXT. |

## Output

| Download | Name | Content |
|---|---|---|
| Renamed IPKT | `<input>_renamed.ipkt` | Final names such as `3560.MQ08.3` and `3560.MQ12-2` |
| Normalized IPKT | `<input>_normalized.ipkt` | Prefix-free intermediate names such as `G01.001`, `P02.017` (EX groups get their final names) |
| Rename report | `<input>_rename_report.txt` | Settings, gaps, bridges, EX anchors, `line: source -> normalized -> final` |
| Duplicate report | `<input>_duplicate_coordinates.txt` | Groups, ranges and direct pairs with ΔY and ΔX |

The synthetic [`samples/TRACK_A.ipkt`](samples/TRACK_A.ipkt) and the expected [`TRACK_A_renamed.ipkt`](samples/TRACK_A_renamed.ipkt) / [`TRACK_A_normalized.ipkt`](samples/TRACK_A_normalized.ipkt) show every case: a missing section, a coordinate gap, a bridge, a quadro group, EX points across a bridge, and a duplicate.

## Security & privacy

- **No network at all.** Strict CSP (`default-src 'none'`, `connect-src 'none'`, `form-action 'none'`); the inline script and style are pinned by SHA-256 hashes.
- File content goes into the page as text only (`textContent`); the build test rejects `innerHTML`.
- Only the prefix and the duplicate tolerance are remembered (`localStorage`); file data is never stored.
- Samples, tests and screenshots use **synthetic coordinates only**. Real `.ipkt` files are git-ignored outside `samples/`.

## Development

Requires Node.js ≥ 20; there is nothing to install. Run the commands from the repository root. The layout is the same for every tool ([`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §10).

```bash
npm run build -- ipkt-renamer          # tools/ipkt-renamer/src + shared/ → apps/ipkt-renamer.html
npm run verify                         # fail if an apps/*.html does not match its sources
node scripts/test.mjs all ipkt-renamer # unit + E2E tests of this tool only
npm run check                          # build everything, then all tests
node tools/ipkt-renamer/scripts/make_sample.mjs   # regenerate samples/TRACK_A.ipkt
```

```
tools/ipkt-renamer/
  tool.json        name, title, version, summary
  src/             template.html · styles.css · core.js (no DOM, tested in Node) · app.js (DOM wiring)
  tests/           core.test.mjs (incl. byte-exact golden files) · e2e.test.mjs (Chromium and Firefox)
  samples/         TRACK_A.ipkt and its expected outputs
  scripts/         make_sample.mjs
  docs/            screenshots
apps/ipkt-renamer.html   built single-file release (committed)
```

See [`TECHNICAL_SPECIFICATION.md`](TECHNICAL_SPECIFICATION.md) for the rules in detail, [`CHANGELOG.md`](CHANGELOG.md), [`ROADMAP.md`](ROADMAP.md), and in the repository root [`DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) and [`AGENTS.md`](../../AGENTS.md).

<details>
<summary>Light theme</summary>
<br>
<img src="docs/screenshot-light.png" alt="IPKT to MQ renamer, light theme" width="860">
</details>

<details>
<summary>Phone (390 px)</summary>
<br>
<img src="docs/screenshot-mobile.png" alt="IPKT to MQ renamer on a phone" width="320">
</details>

## License

MIT.
