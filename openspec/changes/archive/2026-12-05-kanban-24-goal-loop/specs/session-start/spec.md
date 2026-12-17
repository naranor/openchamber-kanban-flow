## ADDED Requirements

### Requirement: New session start resets goal runtime

`startCardSession` MUST preserve `goal` and `goalMoveLimit` and MUST omit leftover `goalMoveCount`, `goalJudgeStatus`, and goal hash fields from a prior attempt when opening the new attempt.

#### Scenario: Start preserves goal flag

- **WHEN** a `ready` card with `goal: true` and `goalMoveLimit: 2` starts successfully
- **THEN** the `running` card still has those two fields and omits prior judge runtime hashes/count/status
