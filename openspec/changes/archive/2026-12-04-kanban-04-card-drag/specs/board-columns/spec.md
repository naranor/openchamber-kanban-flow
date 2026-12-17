## MODIFIED Requirements

### Requirement: All columns stay on one row

`panel/style.css` MUST set `.board-columns` to `display: flex`, `flex-wrap: nowrap`, and `overflow-x: auto`. `panel/index.html` and `panel/page.html` MUST keep their link to that stylesheet. On the panel and on the page, when `.board-columns` has `clientWidth` smaller than its `scrollWidth`, all eight columns MUST stay in one row and the row MUST scroll on the x-axis. The renderer MUST mount, besides headings, only `div.board-card` nodes (each with `role="button"` and `draggable="true"`), one `+` button per column header, the create form (its field, `Create`, and `Cancel`), the card detail panel (its title, priority, and description views, its three fields, the buttons `Edit`, `Close`, `Save`, and `Cancel`, and in view mode `div.card-detail-move` with one `Move to <Column title>` button for every other column), and the move prompt `section.card-move` (its text, its error, and the buttons `Move` and `Cancel`). It MUST mount no drag handle (a card is draggable as a whole), no status menu (no `[role="menu"]`, no `select`, and no popup list of columns; the `Move to <Column title>` buttons of `div.card-detail-move` are the only status control), no filter control, and no comment control. The `archived` column MUST be included. The manifest MUST gain no capability.

#### Scenario: Narrow width

- **WHEN** `.board-columns` has `clientWidth` smaller than `scrollWidth` on the panel and on the page
- **THEN** all eight columns remain in one row, `flex-wrap` is `nowrap`, and the row scrolls on the x-axis

#### Scenario: No controls

- **WHEN** the empty board is painted
- **THEN** no drag handle, status menu, filter control, or comment control is mounted, and the only buttons are the eight `+` buttons

#### Scenario: Only the allowed controls

- **WHEN** a board with cards, one open create form, one open detail panel in view mode, and one shown move prompt is painted
- **THEN** the buttons are the eight `+` buttons, `Create` and `Cancel` inside `div.board-card-form`, `Edit` and `Close` inside `div.card-detail-actions`, the seven `Move to <Column title>` buttons inside `div.card-detail-move`, and `Move` and `Cancel` inside `section.card-move`, every card node has `role="button"` and `draggable="true"`, and no drag handle, `[role="menu"]`, `select`, filter control, or comment control is mounted
- **WHEN** the panel is in edit mode
- **THEN** the buttons inside `section.card-detail` are `Save` and `Cancel` and there is no `div.card-detail-move`

#### Scenario: Style rules stay

- **WHEN** `panel/style.css` is read
- **THEN** it contains the three `.board-columns` declarations above, defines `--board-column-width` and `--board-gap`, sets `.board-column` to `flex: 0 0 var(--board-column-width)`, and the manifest has no `capabilities`
