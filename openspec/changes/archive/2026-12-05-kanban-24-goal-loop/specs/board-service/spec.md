## ADDED Requirements

### Requirement: Goal apply types and last-reply route

`APPLY_TYPES` MUST grow from 30 to 34 by adding exactly `applyGoalJudge`, `recordGoalJudgePending`, `retryGoalContinue`, and `clearGoalJudgePending`. Continue-failure persistence MUST be service-internal and MUST NOT be an `APPLY_TYPES` entry. Service MUST implement `POST /v1/session/last-reply` with `{ boardSlug, cardId }` → `{ reply: string | null }` under the same auth as other `/v1/*` routes. `sessions.lastReply` and `sessions.send` MUST be called only from `src/service/**`. Show JSON / card payloads MUST include goal fields only when present. Service MUST NEVER call a model. `wakeModeAfterApply` MUST return `claim+stale` only for `applyGoalJudge` outcomes that block; `recordGoalJudgePending`, `clearGoalJudgePending`, `retryGoalContinue`, match, and under-budget continue MUST return no wake.

#### Scenario: Last-reply requires running session

- **WHEN** `POST /v1/session/last-reply` targets a non-running card
- **THEN** the service returns an error and does not call `sessions.lastReply`
