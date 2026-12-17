## ADDED Requirements

### Requirement: Preserve goal fields and gate done review moves

`moveCard` MUST preserve goal, tenant, and pin fields via spread. Moves into `done` or `review` when `goal === true` and status is not `match` MUST fail with `Goal judge match required`.

#### Scenario: Move to done without match refused

- **WHEN** a goal card without match is moved to `done`
- **THEN** the command fails with `Goal judge match required` and the card is unchanged
