## ADDED Requirements

### Requirement: Move commands use boardSlug

Drag/drop and move-button applies MUST `POST /v1/apply` with required top-level `boardSlug` for the selected board. Moves MUST affect only that board’s tasks.

#### Scenario: Move sends boardSlug

- **WHEN** the user moves a card on selected board `ops`
- **THEN** apply includes `boardSlug: "ops"` and the card’s column changes only on `ops`
