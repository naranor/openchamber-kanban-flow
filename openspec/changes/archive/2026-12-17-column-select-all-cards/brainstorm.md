## Design Summary

When **Select cards** mode is on (or any bulk selection is already non-empty — same window as per-card checkboxes), each column header gains a control to select **all currently visible cards in that column**. Selection stays in-memory `BulkSelection`; filters still define visibility (`visibleCardsInColumn`). No persistence, no service/domain changes.

## Alternatives Considered

### Alternative A: Column-header «Select all» text button
- **Approach**: While checkboxes are shown, mount a small ghost button in `.board-column-header` labeled `Select all` / `Clear column` that adds or removes every visible id in that column.
- **Pros**: Explicit copy; easy to discover; no new checkbox semantics.
- **Cons**: Two labels to keep honest; takes header width next to `+`.
- **Why not chosen**: Works, but a header checkbox matches common multi-select UX with less chrome.

### Alternative B: Column-header checkbox (checked / indeterminate / unchecked)
- **Approach**: One `input[type=checkbox]` in `.board-column-header` with `aria-label` like `Select all cards in {column title}`. Checked = every visible card in the column is selected; indeterminate = some; unchecked = none. Click selects all visible when not all selected, otherwise clears that column’s visible ids from selection (other columns untouched).
- **Pros**: Compact; standard pattern; mirrors card checkboxes; works with assistive tech via `aria-checked` / indeterminate.
- **Cons**: Slightly more paint logic for indeterminate state.
- **Why not chosen**: N/A — this is the agreed approach.

### Alternative C: Bulk-bar «Select column…» picker
- **Approach**: Add a control on the bulk bar to pick a column and select its visible cards.
- **Pros**: One place for bulk tools.
- **Cons**: Bar only appears after selection is non-empty — chicken-and-egg for empty selection; farther from the column the user is looking at.
- **Why not chosen**: Fails the empty-selection entry path and is worse spatially than an in-column control.

## Agreed Approach

**Alternative B.** Show the column select-all checkbox whenever card bulk checkboxes are shown (`bulkSelectMode || selection.size() > 0`). Operate only on `visibleCardsInColumn(state, columnId)`. Toggle: if every visible id in the column is already selected → remove those ids; else → add all visible ids. Empty visible column → control disabled (or omitted). Do not select filtered-hidden cards. Clear selection / board switch behavior unchanged.

## Key Decisions

1. Scope = **visible** cards in that column only (aligned with bulk freeze ∩ visible).
2. Control lives in **column header**, not the filters toolbar.
3. **Additive across columns**: selecting all in Ready does not clear selection in Todo.
4. UI-only: extend `BulkSelection` with `addAll` / `removeAll` (or equivalent); paint in `SurfaceRenderer.paintColumn`; CSS minimal, existing tokens only.
5. Panel and page share the same renderer path.

## Open Questions

None blocking. (If product later wants “select all on board”, that is out of scope.)
