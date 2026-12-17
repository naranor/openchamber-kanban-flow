## ADDED Requirements

### Requirement: Review prompt primary names the action

The review gate primary control MUST use action-named copy such as `Request review` or `Confirm review`, not bare `Confirm` alone when that would be ambiguous.

#### Scenario: Review primary is specific

- **WHEN** the review prompt dialog is open
- **THEN** the primary control text is not only the exact string `Confirm`
