## ADDED Requirements

### Requirement: Complete and run-history paths use boardSlug

`completeCard` and other run-history writers on the guest path MUST `POST /v1/apply` with required top-level `boardSlug` for the selected board. Parent last-completed-run context MUST be computed from parents on that same board only.

#### Scenario: Complete sends boardSlug

- **WHEN** the user completes a card on selected board `ops`
- **THEN** apply includes `boardSlug: "ops"` and run attempts update only on that board’s card
