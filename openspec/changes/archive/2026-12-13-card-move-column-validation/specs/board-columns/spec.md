## ADDED Requirements

### Requirement: Column inventory unchanged by placement gate

Placement MUST NOT add, remove, rename, or reorder the eight columns. Empty headings stay the living set. Only the card Move control's options change, and they MUST follow `column-placement`.

#### Scenario: Empty board columns stay

- **WHEN** an empty board is painted after this change
- **THEN** the visible columns are still Triage through Done, plus Archived when that filter is on

#### Scenario: Move options are not a new column

- **WHEN** a card's Move list contains only Triage
- **THEN** the board still paints the other columns
