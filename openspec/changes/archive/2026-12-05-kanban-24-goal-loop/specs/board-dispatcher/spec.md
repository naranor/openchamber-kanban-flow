## ADDED Requirements

### Requirement: Goal continue is not a dispatcher claim

Under-budget goal continue MUST use `sessions.send` on the existing session and MUST NOT call `startCardSession`, open a new run attempt, or take a new claim. Judge/limit `blockCard` from `applyGoalJudge` MUST wake `claim+stale`. `recordGoalJudgePending`, `clearGoalJudgePending`, `retryGoalContinue`, match, and under-budget continue MUST NOT wake claim. Goal cards MUST NOT be exempt from stale claim TTL. Lowering `maxConcurrentRunning` MUST NOT stop already-running goal sessions. Goal mutations MUST preserve pin fields on the card.

#### Scenario: Continue does not start a new session

- **WHEN** `applyGoalJudge` continues under budget
- **THEN** `sessions.send` is used and `sessions.start` / `startCardSession` are not called for that continue
