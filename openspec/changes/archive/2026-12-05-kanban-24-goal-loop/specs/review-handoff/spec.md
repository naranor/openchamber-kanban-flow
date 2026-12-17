## ADDED Requirements

### Requirement: Request review respects goal match gate

`requestReview` MUST fail with `Goal judge match required` when `goal === true` and `goalJudgeStatus` is not `match`. A successful goal-gated `requestReview` MUST move the card out of `running` into `review` and MUST omit goal runtime count/status/hashes while preserving `goal` and `goalMoveLimit`.

#### Scenario: Request review without match refused

- **WHEN** a `running` goal card without match requests review
- **THEN** it fails with `Goal judge match required`

#### Scenario: Matched request review clears runtime

- **WHEN** a `running` goal card with `goalJudgeStatus: 'match'` successfully requests review
- **THEN** the card is in `review` and goal runtime count/status/hashes are omitted while `goal` remains true
