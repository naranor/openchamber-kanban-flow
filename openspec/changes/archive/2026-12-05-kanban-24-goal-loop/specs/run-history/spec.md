## ADDED Requirements

### Requirement: Goal runtime resets with run attempt lifecycle

Opening a new run attempt and any leave of `running` MUST omit `goalMoveCount`, `goalJudgeStatus`, `goalLastJudgedReplyHash`, and `goalContinueFailedReplyHash` while preserving `goal` and `goalMoveLimit`.

#### Scenario: Attempt close clears goal runtime

- **WHEN** a goal card’s open run attempt closes because the card left `running`
- **THEN** goal runtime count/status/hashes are omitted and `goal` remains true when it was set
