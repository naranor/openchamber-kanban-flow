## ADDED Requirements

### Requirement: Goal domain gate before PR port

When `goal === true` and `goalJudgeStatus` is not `match`, `completeCard` and moves into `done` MUST continue to fail with `Goal judge match required` and MUST NOT call the PR checks port and MUST NOT write `card.pr_completion_rejected`. When goal match allows done, the PR gate MUST still run if contract or bind is present.

#### Scenario: Goal mismatch skips PR port

- **WHEN** a goal card without match is completed and also has a PR contract
- **THEN** the error is `Goal judge match required`, the checks port is not called, and no PR rejection event is written

#### Scenario: Goal match still requires green checks

- **WHEN** a matched goal card has a PR contract and the port returns inaccessible
- **THEN** the card is not in `done` and a PR rejection event is written
