## ADDED Requirements

### Requirement: Session start and open use boardSlug

Session Phase 1 document load and Phase 3 `startCardSession` apply MUST use required `boardSlug` for the selected board (`GET /v1/document?boardSlug=` and apply top-level `boardSlug`). Opening a session MUST read the selected board’s card only.

#### Scenario: Start session scoped to selected board

- **WHEN** the user starts a ready card on selected board `ops`
- **THEN** Phase 1 loads `ops` and Phase 3 apply includes `boardSlug: "ops"`
