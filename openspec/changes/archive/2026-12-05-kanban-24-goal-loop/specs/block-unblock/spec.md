## ADDED Requirements

### Requirement: Judge block uses needs_input and preserves goal flag

Judge unreachable and move-limit exhaustion paths MUST call `blockCard` with type `needs_input` and the judge reason text. Block/unblock commands that are not clearing goal MUST preserve `goal` and `goalMoveLimit`. Leaving `running` via block MUST clear goal runtime count/status/hashes.

#### Scenario: Unreachable blocks as needs_input

- **WHEN** `applyGoalJudge` runs with `verdict: 'unreachable'` and reason `cannot meet`
- **THEN** the card is `blocked` with type `needs_input` and that reason
