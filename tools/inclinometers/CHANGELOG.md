# Changelog

## 2.0.1 — 2026-12-11

### Added
- **Link back to the start page.** A small `← Tools` button left of the brand mark opens the survey-tools hub (`index.html`, also at <https://vitalii-khomenko.github.io/survey-tools/>). On a phone it shows only `←`. Nothing else in the tool changed.

## 2.0.0 — 2026-12-10

The two 1.x pages of the Inkinometers repository — `Inklinometers.html` (finder, box sorting, manual list, track colours) and the stand-alone sensor inventory page (inventory) — joined as one tool with four tabs, `tools/inclinometers` in the [survey-tools](https://github.com/Vitalii-Khomenko/survey-tools) repository.

### Kept
- Inventory rules and file formats: slots 1–12 / 15–26 + spare, duplicate and format marks, slot removal with shift, undo (15), change log (300), backup reminder, JSON / CSV / TXT exports, TXT import with replace or append, **Save HTML with data**. JSON backups move both ways between 1.x and 2.0.
- Finder lookup (exact, unique suffix, ambiguous), search log format, track colours, box layout and label exports, manual list export: byte-identical to 1.x on the same input (golden tests).

### Changed
- **Technical UI** shared with the other survey tools: tabs, status line, stat tiles, dark and light theme, one column on phones. Outdoor mode and the view switch are replaced by the light theme and the responsive layout.
- `confirm` / `prompt` / `alert` replaced by in-page dialogs and the status line; every destructive action still asks first.
- The inventory page is no longer tied to one gateway: a new page starts empty; the gateway is set in the page.
- The finder keeps its mapping, checked sensors and search log across reloads; **New session** clears them. A mapping without the coloured tracks is loaded with a warning instead of being refused.
- Search fields are text fields (numbers with leading zeros stay intact).
- The built-in example mapping was removed; samples use invented sensor numbers.

### Added
- Import of pages saved by the 1.x inventory, and an offer to load an inventory the 1.x page left in this browser.
- Undo also works for edits that arrive without a focus event (autofill, some phone keyboards).
- Unit tests with 1.x golden files, E2E tests in Chromium and Firefox, including reopening a saved page.
