## ADDED Requirements

### Requirement: Empty column acknowledges active filters

When a column has no visible cards because board filters hide cards that exist in that column, the empty-column node MUST state that filters hide cards and MUST offer a way to clear filters (or activate Clear filters). It MUST NOT invite creating a card as the only explanation when filters are the reason the column looks empty.

#### Scenario: Filtered empty column copy

- **WHEN** a column has cards that filters hide and the column list is empty
- **THEN** the empty message says filters hide cards and does not only say to drag or press +

#### Scenario: Unfiltered empty still invites create

- **WHEN** a column truly has no cards and no filters are active
- **THEN** the empty message may invite drag or press +
