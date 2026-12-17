## Why

In select mode users can only toggle cards one by one. Selecting a whole column (for bulk move, archive, project, or delete) is slow and error-prone. A column-level select-all, limited to currently visible cards, matches how the board is already filtered and how bulk apply freezes `selection ∩ visible`.

## What Changes

**Column select-all while bulk checkboxes are shown**
- From: Only per-card checkboxes toggle selection; column header has title, count, and `+` only.
- To: Each column header also mounts a select-all checkbox (checked / indeterminate / unchecked) that adds or removes every visible card id in that column; other columns’ selection stays; empty visible columns disable or omit the control.
- Reason: Faster multi-select aligned with column layout and existing visibility rules.
- Impact: Non-breaking UI-only change on panel and page; no wire/domain/service changes.

## Capabilities

### New Capabilities

<!-- none -->

### Modified Capabilities

- `bulk-card-actions`: Require column-header select-all control whenever card bulk checkboxes are shown; visible-only; additive across columns; toggle clear-when-all-selected.
- `board-columns`: Allow the select-all checkbox in `.board-column-header` alongside existing header chrome when bulk selection chrome is active (no change to `+` or column jump nav).

## Impact

- `src/ui/bulkCardActions.ts` — selection helpers (`addAll` / `removeAll` or equivalent).
- `src/ui/surfaceRenderer.ts` — `paintColumn` header control; paint refresh.
- `panel/style.css` — minimal layout for the header checkbox if needed.
- Tests covering selection helpers and/or UI paint contracts under `tests/`.
- Living specs `bulk-card-actions` and `board-columns` after archive sync.
