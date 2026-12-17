## ADDED Requirements

### Requirement: Assignee commands use boardSlug

`setCardAssignee` and `clearCardAssignee` MUST `POST /v1/apply` with required top-level `boardSlug` for the selected board.

#### Scenario: Assign sends boardSlug

- **WHEN** the user assigns a project on selected board `ops`
- **THEN** apply includes `boardSlug: "ops"` and only that board’s card gains the assignee
