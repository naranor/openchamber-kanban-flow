## ADDED Requirements

### Requirement: Plugin surfaces goal fields and domain gates

`kanban_show` MUST include goal lines when fields are present (`Goal: true`, move limit, status when set). `kanban_create` MUST accept optional `goal` / `goalMoveLimit`. There is no `kanban_update` tool; agents set goal fields via create wire or human/guest `updateCard`. `kanban_complete`, `kanban_request_review`, and moves into done/review MUST fail with `Goal judge match required` when the domain gate refuses. Plugin MUST NEVER call a model for judging.

#### Scenario: Show includes goal flag

- **WHEN** `kanban_show` runs on a card with `goal: true` and `goalMoveLimit: 2`
- **THEN** the text includes those goal facts
