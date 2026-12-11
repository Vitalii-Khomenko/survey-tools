# AGENTS.md

Instructions for coding agents working in this repository.

## What this is

`survey-tools` is a set of offline, single-file browser tools for survey data. Each tool lives in `tools/<name>/` and is built into `apps/<name>.html`. The start page `index.html` (built from `hub/`) links every tool and is served by GitHub Pages at <https://vitalii-khomenko.github.io/survey-tools/>; pushing to `main` publishes. Read the root `README.md` for the catalogue, the tool's `README.md` and `TECHNICAL_SPECIFICATION.md` for its behaviour, and `DESIGN_SYSTEM.md` for the UI standard and the repository layout (§10).

## Rules

- UI follows `DESIGN_SYSTEM.md` (Technical UI). Layout, names, commands and CI follow its §10. Change the standard there first, then every tool in the same commit.
- One tool = one function. Do not merge tools or add features beyond the tool's specification without the owner's approval. A tool may show the steps of one workflow as tabs (`geopoint`, `inclinometers`, merged at the owner's request); each tab still follows the tool's specification.
- `tools/<name>/src/core.js` has no DOM access; all rules live there and are unit-tested in Node. `app.js` only wires the DOM.
- A new tool also needs a card in `hub/hub.json` (the build fails otherwise).
- Shared code goes to `shared/` (`ui.css`, `ui.js`, `test-kit.mjs`). Top-level names of `shared/ui.js`, `core.js` and `app.js` share one script scope and must not collide (the build fails).
- Never edit `apps/*.html` or `index.html` by hand. The CSP pins the inline code by SHA-256 hash, so a stale or edited file blocks the whole app. Run `npm run check` (build + all tests) before committing; CI runs `npm run verify`.
- No network: no CDN, fonts, analytics or `fetch`. The only exceptions are the map tiles of `coordinate-converter` (`tool.json` → `csp.img-src`), loaded only on request, and the hub's Download buttons, which fetch `apps/<name>.html` from the hub's own site (`connect-src 'self'`, hub only). Adding another needs the owner's approval and a note in the tool's specification.
- Insert file-derived content only with `textContent` / `createNode()`. No `innerHTML`, inline handlers or `eval` (the build test enforces this).
- Every behaviour change needs a unit test in `tests/core.test.mjs`, and an E2E step in `tests/e2e.test.mjs` if it is visible in the UI. Bump the version in `tool.json` and add a `CHANGELOG.md` entry.
- **Survey data is private and the repository is public.** Use synthetic coordinates (or well-known public places) in tests, samples, examples and screenshots. Real data stays in `private/` (git-ignored). Never commit `*.ipkt`, `*.txt`, `*.csv` outside `tools/*/samples/`.

## Commands (repository root)

```
npm run build [-- <name>]              # tools/<name>/src + shared/ -> apps/<name>.html, hub/ -> index.html
npm run verify                         # every apps/*.html matches its sources
npm test                               # unit + build + E2E (Chromium / Firefox, skipped if missing)
node scripts/test.mjs <unit|e2e|all> <name>   # tests of some tools only
npm run check                          # build, then all tests
node scripts/screenshots.mjs [<name>]  # tools/<name>/docs/*.png from the samples (Chromium)
```

## Style

- Code, comments, UI text, documents and commit messages in English. Short sentences.
- Plain modern JavaScript (ES modules), no frameworks, no dependencies, Node.js ≥ 20 only.
