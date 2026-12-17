## ADDED Requirements

### Requirement: Header hosts board switcher for selected board columns

Both panel and page MUST render the multi-board header controls from `multi-board` above the column row. Column headings and empty-column rules MUST apply to the **selected** board’s `BoardState` only. An empty selected board MUST still show eight columns with zero counts for that board’s tasks.

#### Scenario: Empty selected board shows eight columns

- **WHEN** the selected board has `tasks: []`
- **THEN** both surfaces show eight columns with zero card counts for that board

#### Scenario: Switching boards changes visible cards

- **WHEN** board `ops` has a card in Triage and `default` is empty, and the user switches from `default` to `ops`
- **THEN** the Triage column shows that card and the switcher selection is `ops`
