## ADDED Requirements

### Requirement: Assignee commands preserve runtime pin

`setCardAssignee` and `clearCardAssignee` MUST preserve `skills`, `model`, and `modelProvider` when present.

#### Scenario: Clear assignee keeps pin

- **WHEN** a card with `skills: ['a']` and an assignee is cleared
- **THEN** the card still has `skills: ['a']` and omits assignee fields per living clear rules
