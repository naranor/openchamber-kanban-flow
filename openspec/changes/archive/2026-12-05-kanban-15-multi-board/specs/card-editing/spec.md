## ADDED Requirements

### Requirement: Edit and detail commands use boardSlug

`updateCard` and related detail-panel applies MUST `POST /v1/apply` with required top-level `boardSlug` for the selected board per `board-service`. Detail panel state MUST bind to the selected board’s card only.

#### Scenario: Update sends boardSlug

- **WHEN** the user saves a title edit on selected board `ops`
- **THEN** apply includes `boardSlug: "ops"` and only that board’s card changes
