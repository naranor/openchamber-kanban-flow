## ADDED Requirements

### Requirement: Assignee changes preserve goal fields

Set/clear assignee MUST preserve goal, tenant, and pin fields (clearing assignee still clears session id per living rules and does not clear `goal`).

#### Scenario: Clear assignee keeps goal flag

- **WHEN** assignee is cleared on a card with `goal: true`
- **THEN** `goal: true` remains and assignee fields are cleared per living rules
