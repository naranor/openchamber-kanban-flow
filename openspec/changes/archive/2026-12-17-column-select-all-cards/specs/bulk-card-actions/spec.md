## ADDED Requirements

### Requirement: Column header select-all for visible cards

Whenever per-card bulk checkboxes are shown (`select` mode on or the in-memory selection set is non-empty), both panel and page MUST mount a select-all control on each visible column header (`.board-column-header`) for that column. The control MUST be an `input[type=checkbox]` with class `board-column-select-all` and an accessible name that includes the column title (for example `Select all cards in Ready`).

The control MUST operate only on ids from `visibleCardsInColumn(board, columnId)` for that column:

- When every visible card in the column is already selected, activating the control MUST remove those visible ids from the selection and MUST NOT clear selected ids that belong to other columns.
- Otherwise activating the control MUST add every visible id in that column to the selection (additive with other columns).
- Cards in the column that are hidden by filters MUST NOT be added or removed by this control.
- When the column has zero visible cards, the control MUST be omitted or disabled so it cannot change selection.

Checked state MUST reflect selection of visible cards in that column: checked when all visible ids are selected; unchecked when none are; indeterminate when some but not all are. Activating the checkbox MUST `stopPropagation` so it does not open create/move UI. After the selection change the surface MUST re-paint so per-card checkboxes and the bulk bar stay consistent.

#### Scenario: Select all visible cards in one column

- **WHEN** select mode is on, Ready has visible cards `a` and `b`, and the user activates the Ready column select-all control while neither id is selected
- **THEN** selection contains `a` and `b`

#### Scenario: Clear only that column’s visible selection

- **WHEN** selection contains Ready cards `a` and `b` and Todo card `c`, all of Ready’s visible cards are selected, and the user activates the Ready select-all control
- **THEN** selection contains `c` and does not contain `a` or `b`

#### Scenario: Hidden cards stay out of select-all

- **WHEN** Ready has visible `a` and filter-hidden `b`, and the user activates Ready select-all
- **THEN** selection contains `a` and does not contain `b`

#### Scenario: Partial column shows indeterminate

- **WHEN** Ready has visible `a` and `b`, only `a` is selected, and bulk checkboxes are shown
- **THEN** the Ready select-all control is indeterminate (not fully checked)

#### Scenario: Empty visible column does not select

- **WHEN** a column has zero visible cards and bulk checkboxes are shown
- **THEN** that column’s select-all control is omitted or disabled and selection is unchanged by it
