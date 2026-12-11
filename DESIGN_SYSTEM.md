# Technical UI — Design System

> Version 2.1 · Applies to every tool in [`survey-tools`](https://github.com/Vitalii-Khomenko/survey-tools). Shared implementation: `shared/ui.css`, `shared/ui.js`, `shared/test-kit.mjs`.

The house style for small offline web tools: survey converters, calculators, field utilities. Each tool is a single-file HTML app that opens in any browser, works without internet, and never uploads data.

The look is a **technical console**: dark by default, a fine background grid, monospace for every number, one cyan accent, numbered steps, and a status line that always tells the user what happened.

This file exists once, in the repository root. Deviate only with a reason, and write the reason down in the tool's `TECHNICAL_SPECIFICATION.md`.

---

## 1. Principles

| # | Rule | What it means in practice |
|---|---|---|
| P1 | **Offline and private** | One self-contained HTML file. No CDN, fonts, analytics or network. The badge says *Offline · local only*. The only exception is listed in R2. |
| P2 | **One action to a result** | Dropping a file must give a result right away: auto-detect everything and convert immediately. Settings refine the result; they are never required to get one. |
| P3 | **Numbers are data** | Every coordinate, count, index or file name is in the monospace font with tabular figures. Prose is in sans. |
| P4 | **Always explain the state** | The status line shows the result or the problem in one sentence. Never fail silently. |
| P5 | **Numbered flow** | The work is split into panels `01`, `02`, `03` … in the order the user acts. |
| P6 | **Show, don't hide** | Show a preview of the output before download, plus counters (points, skipped, warnings) and the reason for every skipped row. |
| P7 | **English UI** | All UI text, docs and commits are in English. Optional short summaries in other languages go in `README.<lang>.md`. |
| P8 | **Calm colour** | Grey surfaces, one accent (cyan). Colour signals *meaning* (status, data role), never decoration. |

---

## 2. Design tokens

Use these CSS custom properties. Never hard-code a colour in a component.

```css
:root {                                   /* LIGHT */
  --bg: #f4f6f9;          --grid-line: rgb(15 23 42 / 5%);
  --panel: #ffffff;       --panel-2: #f1f4f8;
  --border: #d5dce6;      --border-strong: #b4c0d0;
  --text: #0f172a;        --muted: #5b6b80;
  --accent: #0891b2;      --accent-strong: #0e7490;
  --accent-soft: rgb(8 145 178 / 10%);    --on-accent: #ffffff;
  --ok: #059669;          --warn: #b45309;  --err: #dc2626;
  --c-p: #7c3aed;  --c-x: #0891b2;  --c-y: #059669;  --c-z: #d97706;   /* data roles */
  --shadow: 0 1px 2px rgb(15 23 42 / 6%), 0 8px 24px rgb(15 23 42 / 6%);
  --mono: ui-monospace, "JetBrains Mono", "SF Mono", "Cascadia Code", Menlo, Consolas, monospace;
  --sans: Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --radius: 10px;
  color-scheme: light;
}
:root[data-theme="dark"] {                /* DARK (default) */
  --bg: #07090d;          --grid-line: rgb(148 163 184 / 5%);
  --panel: #0d1117;       --panel-2: #131a23;
  --border: #1f2935;      --border-strong: #2e3b4b;
  --text: #e6edf3;        --muted: #8b98a9;
  --accent: #22d3ee;      --accent-strong: #67e8f9;
  --accent-soft: rgb(34 211 238 / 10%);   --on-accent: #041016;
  --ok: #34d399;          --warn: #fbbf24;  --err: #f87171;
  --c-p: #a78bfa;  --c-x: #22d3ee;  --c-y: #34d399;  --c-z: #fbbf24;
  --shadow: 0 0 0 1px rgb(255 255 255 / 2%), 0 12px 32px rgb(0 0 0 / 40%);
  color-scheme: dark;
}
```

### Colour roles

| Token | Use for | Never use for |
|---|---|---|
| `--accent` | Primary button, step badge, focus ring, key counter, links, status `>` prompt | Large backgrounds |
| `--ok` | Success status, the "online/offline OK" dot | Decoration |
| `--warn` | Warnings, skipped/flagged counters, flagged table rows | Errors |
| `--err` | Errors, invalid inputs (`aria-invalid`), destructive hover | Warnings |
| `--c-p / --c-x / --c-y / --c-z` | **Data roles**: point name, X/Easting, Y/Northing, Z/Height. Use them for tags, mapped cells, table headers and plot marks. | Anything that is not that data role |
| `--muted` | Labels, hints, secondary text, empty states | Values |

Add a tool-specific data role only as `--c-<name>` in the tool's `styles.css`, in both themes, and list it in the tool README.

### Typography

| Style | Font | Size | Weight | Extra |
|---|---|---|---|---|
| Body | `--sans` | 15px / 1.5 | 400 | — |
| App title (`h1`) | `--mono` | 1.25rem | 700 | `letter-spacing: .02em`; arrow/symbol in `--accent` |
| Subtitle / micro-label | `--mono` or sans | 0.7–0.8rem | 500 | `UPPERCASE`, `letter-spacing: .1em`, `--muted` |
| Panel title (`h2`) | `--sans` | 0.95rem | 600 | — |
| Field label | `--sans` | 0.8rem | 500 | `--muted` |
| Input value, table, code | `--mono` | 0.82–0.9rem | 400 | `font-variant-numeric: tabular-nums` |
| Stat value | `--mono` | 1.6rem (1.3rem mobile) | 700 | tabular |

Do not load web fonts. The stacks fall back to system fonts.

### Spacing, radius, motion

- Spacing scale: **4 · 6 · 8 · 10 · 12 · 14 · 16 · 18 · 20 px**. Panel padding is 18px. Gaps are 10px in grids and 16px between panels.
- Radius: panels and drop zone `--radius` (10px); inputs, buttons, tiles and tables 8px; cells and tags 4–6px; badges `999px`.
- Motion: only `0.12–0.2s` transitions on colour, border or shadow, plus `scale(1.01)` on drag-over. Respect `prefers-reduced-motion`.
- Background: `--bg` plus a 32px grid made from two `linear-gradient`s in `--grid-line`.

---

## 3. Layout

```
┌──────────────────────────────────────────────────────────────┐
│ ◈ APP → NAME          [● OFFLINE · LOCAL ONLY] [Light mode]  │  topbar
│   SUBTITLE IN CAPS                                           │
├──────────────────────────────────────────────────────────────┤
│ > Status line: what happened, in one sentence.               │  status (aria-live)
├────────────────────────┬─────────────────────────────────────┤
│ 01 Input               │ 02 Settings / mapping               │  .layout  5fr | 7fr
├────────────────────────┴─────────────────────────────────────┤
│ 03 Options (.panel-wide)                                     │
├──────────────────────────────────────────────────────────────┤
│ 04 Output: stat tiles · controls · actions · preview table   │
└──────────────────────────────────────────────────────────────┘
           Runs fully offline in your browser. …                  footer
```

- `.shell`: `width: min(1120px, 100%)`, centred, padding 20px (12px on mobile), with safe-area insets.
- `.layout`: CSS grid `minmax(0,5fr) minmax(0,7fr)`, gap 16px. It becomes 1 column at **≤ 860px**.
- `.panel-wide` spans both columns. Results always go at the bottom, full width, or in the right column when the tool is a calculator with a sticky result (`position: sticky; top: 12px` above 980px).
- Breakpoints: **860px** (one column), **520px** (compact mobile: 2-column stat grid, full-width buttons, subtitle hidden).

---

## 4. Components

Class names are part of the standard. Use them as written.

### 4.1 Topbar
`header.topbar > .brand (.home-link + .brand-mark ◈ + h1 + .brand-sub) + .topbar-right (.badge + theme button)`

- `.home-link` (`← TOOLS`, only `←` at ≤ 520px) leads to the hub, `../index.html`. **The build writes it** into the template's `.brand`; templates do not contain it.

- `.brand-mark`: 40×40 square, `--accent-soft` fill, 35 % accent border, glyph `◈` in `--accent`.
- Title pattern: `INPUT → OUTPUT` or a short tool name in mono. Subtitle: what the tool is, in caps.
- `.badge` with a `.dot.ok` (glowing green) and the text **Offline · local only**.
- Theme button: `.button.ghost.small`. Its label names the *other* theme ("Light mode" while dark).

### 4.2 Status line
`p#status.status[role=status][aria-live=polite][data-status=info|success|warning|error]`

- Mono 0.85rem, 3px left border, with a prefix glyph from CSS `::before`: `>` info (accent), `✓` success, `!` warning, `✕` error.
- One sentence, ending with a full stop. Pattern: **what happened — numbers — next step**.
  ✓ `Loaded site.ipkt — 57 point(s) converted with auto-detected columns. Check the preview, then download.`
  ✕ `Range "5-2" goes backwards. Write it as 2-5.`
- Error text says how to fix the problem. Never just say "Error".

### 4.3 Panel and step
`section.panel > header.panel-head > span.step "01" + h2 + [.push action]`

- `.step`: mono 0.75rem bold, accent text on `--accent-soft`, radius 6px, always two digits.
- A secondary action for the panel (e.g. *Auto-detect*) goes at the right of the head (`.push`).

### 4.4 Fields
`label.field > text + input|select`

- Inputs: min-height 40px, `--panel-2` fill, `--border-strong`, mono value. Focus: accent border plus a 3px `--accent-soft` ring.
- Invalid: set `aria-invalid="true"` (red border). Never only colour: the status line explains why.
- Field groups: `.options-grid` (`repeat(auto-fit, minmax(170px,1fr))`) or a fixed `.mapping-grid` with 4 columns (2 on mobile).
- A data-role field starts with a `.tag.tag-p|x|y|z` chip (`PT`, `X`, `Y`, `Z`).
- Under a group, a `.helper` (muted 0.85rem) gives one sentence of help with `<code>` examples.

### 4.5 Buttons
| Class | Use |
|---|---|
| `.button` | Neutral action (Convert, Copy). Hover: accent border and text. |
| `.button.primary` | **One per screen**: the main result action (*Download TXT*). Accent fill, glow on hover. |
| `.button.ghost` | Low-emphasis actions (Cancel, quick chips, theme). |
| `.button.danger` | Destructive (Clear). Red only on hover. |
| `.small` | Panel-head actions and chips (32px). |

Disabled: `opacity .4`, `cursor: not-allowed`. Buttons are disabled until they can do something; never hide them. Order: *Process → **Primary** → Copy → Cancel → Clear*.

### 4.6 Drop zone
`button.drop-zone` with ⇪ icon, bold title (*Drop .ext files here*) and a mono hint (*or click to browse · limits*). Dashed border, with a radial accent glow at the top. On drag-over: accent border plus `scale(1.01)`. With a file loaded: `.has-file` (solid border, lower height). Below it goes `dl.file-info` (File / Size / Encoding), as a 1px-gap grid.

### 4.7 Stat tiles
`.stats > .stat > .stat-value + .stat-label`

- 3–5 tiles. The **key** count (what will be exported) is accent-coloured with an accent-tinted border.
- Counters that signal problems (Skipped, Warnings) get `.warn` when they are above 0.
- Labels are mono, uppercase, letter-spaced, 0.7rem.

### 4.8 Lists of problems
`details.issues > summary "N row(s) skipped — show details" + ul`. Warn-tinted background, collapsed by default, max 25 items, then "… and N more". Items read as `Line 12: reason` or `#7 P12: reason`.

### 4.9 Preview table
`.table-scroll > table.preview`: mono, tabular, sticky `thead` on `--panel`, uppercase 0.7rem headers coloured by data role, 5px × 12px cells, row hover `--accent-soft`, max-height 420px.

- The first column is `#` (muted, right-aligned), the position the user can refer to.
- Show at most 50 rows, then a `tr.more` row: "… N more row(s) in the download".
- Empty state: `tr.empty` with centred muted text ("Waiting for input…").
- Flagged rows (`tr.flagged`) use `--warn` text and give the reason in `title`.

### 4.10 Other
- **Sample cells** (`.sample-cell > .idx + .val`): a clickable index/value chip. A mapped cell takes its role colour.
- **Progress**: a 4px bar in `--accent`, shown only while working.
- **Plot / SVG**: `--panel-2` background, `--border`, radius 8px. Mark colours come from the data-role tokens, set through `style` so the theme applies. Add a legend below with the same marks.
- **Footer**: centred mono 0.72rem muted: `survey-tools · <name> v<version> · Runs fully offline in your browser. No uploads, no tracking.`

---

## 5. Behaviour standards

1. **Theme**: follow `prefers-color-scheme` until the user toggles, then keep the choice in `localStorage` under `surveyTools.theme` (shared by all tools; `initTheme()` in `shared/ui.js`). The template sets `<html data-theme="dark">` so there is no flash.
2. **Persistence**: remember settings automatically under `surveyTools.<tool>.settings` (`storageGet` / `storageSet`). No "Save settings" button. Never store file contents or coordinates. Exception: a tool whose purpose is a working document kept between visits (today `inclinometers`: sensor inventory, search session, lists) may store it under `surveyTools.<tool>.*`, must say so in its specification and README, and must offer a backup file; coordinates are never stored.
3. **Live update**: re-compute on `input` with a debounce of 200–300 ms. A download always matches what is on the screen; while the result is invalid, the download buttons are disabled and the status line says why.
4. **Download names**: `<input-base>[_<suffix>].<ext>`, sanitised, max 120 characters. Add a suffix whenever the content is a subset or a different system (e.g. `_1-20`, `_wgs84`).
5. **Keyboard**: everything works with Tab and Enter, `:focus-visible` ring on every control, Enter in a file name or range field downloads. Tabs (`.tabs`) move with the arrow keys.
6. **Limits**: state the limits in the drop hint (size, count). Reject a file with a reason; never truncate silently.

---

## 6. Accessibility checklist

- [ ] Text contrast is at least 4.5:1 in both themes (the tokens above pass, so keep them).
- [ ] The status line is `role=status aria-live=polite`.
- [ ] Every input has a `<label>`. Icon-only things have `aria-label`, and decorative glyphs have `aria-hidden`.
- [ ] Invalid fields use `aria-invalid`, and the message is in the status line.
- [ ] `prefers-reduced-motion` turns off transitions.
- [ ] Touch targets are at least 40 px (32 px only for secondary chips).
- [ ] No horizontal page scroll at 375 px (the E2E test checks it).

---

## 7. Technical rules (security is part of the design)

- **Single file**: `scripts/build.mjs` builds `tools/<name>/src` + `shared/` into `apps/<name>.html` with inline CSS and JS (§10). Never edit a built file by hand.
- **CSP** is written by the build: `default-src 'none'; base-uri 'none'; connect-src 'none'; form-action 'none'; img-src 'self' data: blob:; object-src 'none'; worker-src 'none'`, and `script-src` / `style-src` only by **SHA-256 hash** of the inline code. No `'unsafe-inline'`, no `eval`.
- **Untrusted text** (file contents, names) goes only through `textContent` (`createNode()`). No `innerHTML`, no `insertAdjacentHTML`, no inline handlers. The build test enforces this.
- Logic lives in a DOM-free `core.js` tested in Node. `app.js` only wires up the DOM.
- **CI verifies the build**: every `apps/*.html` must match its sources (`npm run verify`).
- **E2E**: real browsers load synthetic data and assert that there are no console or CSP errors.

---

## 8. Documentation standard

Every tool folder has the same document set, in English:

| File | Content |
|---|---|
| `README.md` | Centred header (`◈ NAME`, one-line pitch, shields: CI, version, runtime, dependencies 0, network, data), dark screenshot, then **Quick start** (numbered, ≤ 5 steps) → **Features** (2-column table, bold feature name) → input/output with code blocks → **Security & privacy** → **Development** (commands from the root, folder tree as in §10) → light and phone screenshots in `<details>` → License. |
| `TECHNICAL_SPECIFICATION.md` | Header `> Name · vX.Y.Z`. Goal → ASCII architecture → requirement tables with IDs (`F1…`, `S1…`, tool-specific letters allowed) → tests (commands) → limitations. |
| `CHANGELOG.md` | `## X.Y.Z — YYYY-MM-DD`, then `### Fixed / Changed / Added`, each bullet starting with a **bold summary** where it helps. |
| `ROADMAP.md` | `✅ Done in X.Y` · `Next` (checkboxes) · `Later` · `Out of scope`. |
| `docs/screenshot-dark.png`, `docs/screenshot-light.png`, `docs/screenshot-mobile.png` | Dark and light 1280 px wide; phone 390 px wide at 2× (top of the page). **Synthetic data only**. Made with `node scripts/screenshots.mjs <name>`. |

`DESIGN_SYSTEM.md` (this file), `AGENTS.md`, `LICENSE` and the catalogue `README.md` exist once, in the root.

Writing style: short sentences, active voice, present tense. Units after numbers (`5 m`, `10 MB`). Code, file names and formats go in backticks. No marketing words.

**Privacy**: screenshots, samples, tests and README examples use invented coordinates (e.g. E `500000`, N `5400000`, or GK `3500000 / 5500000`, ± a few hundred metres) or well-known public places. Real survey data stays in a git-ignored folder (`private/`).

---

## 9. New-tool checklist

- [ ] `tools/<name>/` with `tool.json`, `src/` (template, styles, core, app), `tests/`, `samples/`, `docs/` and the four documents (§8, §10).
- [ ] The template uses the shared topbar, status line, numbered panels and footer (§3, §4) and the `__CSP__`, `__STYLES__`, `__SCRIPT__`, `__VERSION__` placeholders.
- [ ] `app.js` imports the shared helpers from `../../../shared/ui.js`; `styles.css` holds only what the tool adds.
- [ ] The drop zone loads and processes in one step (P2). One `.primary` button; a preview plus counters.
- [ ] Dark and light themes checked, plus mobile at 375 px.
- [ ] A card in `hub/hub.json` (label, glyph, kind, tags).
- [ ] `npm run check` passes; `apps/<name>.html` and `index.html` committed; the root README catalogue lists the tool.

---

## 10. Repository layout

One repository, one folder per tool, one build, one test runner, one CI. Someone who knows one tool finds everything in the others at the same place.

```
survey-tools/
├── .github/workflows/check.yml   CI: verify → unit + build tests → E2E (Chromium + Firefox)
├── index.html                    the hub: start page with a card per tool, built from hub/, committed (GitHub Pages)
├── .nojekyll                     GitHub Pages serves the files as they are
├── apps/
│   └── <name>.html               built single-file releases, committed (the downloads)
├── hub/
│   ├── hub.json                  { title, version, summary, tools: [{ name, label, glyph, kind, tags }] } — card order
│   └── template.html · styles.css · app.js
├── shared/
│   ├── ui.css                    tokens (§2) and components (§4) for every tool
│   ├── ui.js                     theme, status line, storage, downloads, clipboard, drop zone, createNode, debounce
│   └── test-kit.mjs              E2E drivers (Chromium over CDP, Firefox over WebDriver BiDi) and standard checks
├── scripts/
│   ├── build.mjs                 tools/<name>/src + shared/ → apps/<name>.html, hub/ → index.html, CSP hashes, --check
│   ├── test.mjs                  runs unit / e2e / all tests, optionally for some tools only
│   └── screenshots.mjs           docs/ screenshots from the samples (Chromium)
├── tests/
│   ├── build.test.mjs            every page: up to date, hashes, CSP, no innerHTML / eval / inline handlers, hub links
│   └── e2e.test.mjs              the hub in Chromium + Firefox: cards, links both ways, shared theme
├── tools/
│   └── <name>/
│       ├── tool.json             { name, title, version, summary, csp? }
│       ├── src/
│       │   ├── template.html     markup with the __CSP__, __STYLES__, __SCRIPT__, __VERSION__ placeholders
│       │   ├── styles.css        tool-only styles (data roles, tool components)
│       │   ├── core.js           all logic, ES module, no DOM; unit-tested in Node
│       │   └── app.js            DOM wiring; imports ./core.js and ../../../shared/ui.js
│       ├── tests/                core.test.mjs · e2e.test.mjs
│       ├── samples/              synthetic input (and expected output) only
│       ├── scripts/              optional helpers (make_sample.mjs …), Node only
│       ├── docs/                 screenshot-dark.png · screenshot-light.png · screenshot-mobile.png
│       └── README.md · TECHNICAL_SPECIFICATION.md · CHANGELOG.md · ROADMAP.md
├── package.json · .gitignore · LICENSE
└── README.md (catalogue) · DESIGN_SYSTEM.md · AGENTS.md
```

### Rules

| # | Rule |
|---|---|
| R1 | **Names**: the tool folder, `tool.json` `name` and the app file share one kebab-case name: `tools/point-grouping` → `apps/point-grouping.html`. |
| R2 | **Network**: none, except where a tool declares extra image hosts in `tool.json` `csp.img-src` (bare `https://` hosts only; no other directive can be widened) **and** explains why in its specification. Today: `coordinate-converter` (map tiles, loaded only after *Load map*). |
| R3 | **Toolchain**: Node.js ≥ 20 only. No Python, no npm dependencies, no bundler, no `node_modules`. |
| R4 | **Build**: one script for all tools. It joins `shared/ui.js`, `core.js` and `app.js` into one classic `<script>` (removing `import` lines and `export` keywords), so top-level names across the three files must be unique (the build fails otherwise). Line endings are normalised to LF before hashing. |
| R5 | **Commands** (root): `npm run build [-- <name>…]`, `npm run verify`, `npm test`, `npm run test:unit`, `npm run test:e2e`, `npm run check`; `node scripts/test.mjs <unit\|e2e\|all> <name>…` for some tools only. |
| R6 | **Versions**: each tool has its own SemVer in `tool.json` and its own `CHANGELOG.md`. The footer shows it. |
| R7 | **Shared first**: a component used by two tools moves to `shared/`. Tool CSS overrides shared rules, including shared media queries: repeat responsive rules in the tool's own `@media` block when it changes a shared component. |
| R8 | **`.gitignore`** ignores survey formats (`*.txt`, `*.csv`, `*.ipkt` …), `private/`, generated copies, `node_modules/`, and re-includes only `tools/*/samples/`. Real data never enters the repository. |
| R9 | Changing this layout means changing this file first, then every tool in the same commit. |
| R10 | **Hub**: every tool has a card in `hub/hub.json` (the build fails otherwise) and the hub is rebuilt with every build. Its **Download** buttons read `apps/<name>.html` from the hub's own site and save it as a Blob (a bare `<a download>` opens the tool on `file://` pages and in some mobile browsers), so the hub alone has `connect-src 'self'`; every tool keeps `'none'`. Opened from disk, Download explains that the file is already in `apps/`. Links may point only to `data:`, `#…`, `../index.html` (tools → hub) and `apps/<name>.html` (hub → tools). GitHub Pages serves `main` `/`: <https://vitalii-khomenko.github.io/survey-tools/>. |

---

## 11. Shared code (`shared/ui.js`)

| Export | Purpose |
|---|---|
| `setStatus(message, type)` | Status line text and `data-status` (`info`, `success`, `warning`, `error`). |
| `initTheme()`, `applyTheme()`, `THEME_KEY` | Theme from the system or `surveyTools.theme`; wires `#themeToggle`. |
| `storageGet(key, fallback)`, `storageSet(key, value)` | JSON in `localStorage`, never throws. |
| `downloadBlob(blob, name)`, `downloadText(text, name, type)` | Local downloads; object URLs are revoked after 30 s. |
| `copyText(text)` | Clipboard with a fallback; resolves to `true` / `false`. |
| `bindDropZone(zone, input, onFiles)` | Click, change and drag and drop for a `.drop-zone`; the page ignores stray drops. |
| `createNode(tag, className, text)` | Elements with text content only. |
| `debounce(fn, ms)`, `formatBytes(bytes)` | Helpers. |

E2E tests use `shared/test-kit.mjs`: `runE2e(label, scenario)` runs the scenario in every installed browser and adds the standard *no script errors or CSP violations* check; `assertStylesApplied`, `assertNoHorizontalScroll`, `assertThemeToggles` are the standard checks every tool runs.
