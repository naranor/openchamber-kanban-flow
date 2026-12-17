## Context

Bulk multi-select already mounts per-card checkboxes and a bulk bar (`bulk-card-actions`). Users in select mode must click each card. Request: select all cards in one column while select mode is active.

## Goals / Non-Goals

**Goals**

- Column-level select/deselect of all **visible** cards in that column while bulk checkboxes are shown.
- Same behavior on panel and page.
- Accessible name; indeterminate when partially selected.

**Non-Goals**

- Selecting hidden (filtered-out) cards.
- Persisting selection.
- Domain/service/apply changes.
- Select-all across the whole board.
- Changing bulk action semantics (status/archive/project/delete).

## Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Control | Header checkbox with indeterminate | Compact, standard, next to the cards |
| Visibility gate | Same as card checkboxes | Consistent chrome |
| Card set | `visibleCardsInColumn` | Matches bulk freeze visibility |
| Cross-column | Additive | User may multi-column select |
| Empty column | Disabled or omit checkbox | Nothing to select |

## Architecture / UI flow

1. `paintColumn`: when `showBulkCheckbox`, mount `input.board-column-select-all` in `.board-column-header`.
2. Derive state from visible ids vs `BulkSelection`.
3. On change: `add` all missing visible ids, or `remove` all visible ids if already fully selected.
4. `paint()` to refresh card checkboxes and bulk bar.

## Risks / Mitigations

- **Header clutter** — use `size`/`sm` spacing consistent with `+`; short `aria-label` only.
- **Indeterminate not submitted as form value** — we only use the property for display; click handler owns toggle logic.

## Migration

None.
