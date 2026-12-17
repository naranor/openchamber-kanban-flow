## ADDED Requirements

### Requirement: Block and unblock commands use boardSlug

`blockCard` and `unblockCard` MUST `POST /v1/apply` with required top-level `boardSlug` for the selected board. Block/unblock UI MUST operate on that board’s card only.

#### Scenario: Block sends boardSlug

- **WHEN** the user blocks a card on selected board `ops`
- **THEN** apply includes `boardSlug: "ops"` and only that board’s card receives block fields
