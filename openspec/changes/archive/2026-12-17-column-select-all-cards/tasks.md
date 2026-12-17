## 1. Selection helpers

- [x] 1.1 Add `BulkSelection` methods to add/remove many ids (e.g. `addAll` / `removeAll`) without clearing unrelated selection
- [x] 1.2 Add a pure helper that, given board + columnId + selected set, returns next selected ids for “toggle column select-all” (all-visible → remove those; else add all visible)
- [x] 1.3 Unit-test the helper: full select, clear column only, hidden cards ignored, empty column no-op

## 2. Column header UI

- [x] 2.1 In `SurfaceRenderer.paintColumn`, when card bulk checkboxes are shown, mount `input.board-column-select-all` with aria-label including column title; set checked / indeterminate from visible ids
- [x] 2.2 Wire change handler: apply toggle helper, then `paint()`; `stopPropagation` on click/keydown
- [x] 2.3 Omit or disable the control when the column has zero visible cards; omit entirely when bulk chrome is off
- [x] 2.4 Minimal CSS for header alignment if needed (no new `px` / `--*` tokens unless living board-columns already allows the pattern used by sibling controls)

## 3. Verification

- [x] 3.1 Cover paint/select-all behavior in existing bulk or surface tests (or a focused new test) for scenarios in the delta specs
- [x] 3.2 Run `bun run check`
