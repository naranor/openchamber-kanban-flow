## ADDED Requirements

### Requirement: Swarm create omits goal fields

Cards created by `applySwarmTemplate` MUST omit `goal`, `goalMoveLimit`, `goalMoveCount`, `goalJudgeStatus`, and goal reply-hash fields. Swarm MUST NOT enable the goal loop on any created card.

#### Scenario: Swarm root has no goal flag

- **WHEN** a successful swarm apply finishes
- **THEN** none of the created cards has `goal: true` or a `goalMoveLimit` key
