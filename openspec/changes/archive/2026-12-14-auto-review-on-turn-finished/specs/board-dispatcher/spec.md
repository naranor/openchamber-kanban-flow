## ADDED Requirements

### Requirement: Service session-event moves wake claim and stale

After a successful write of a `requestReview` or `blockCard` applied by the `session-turn-review` route, the service MUST schedule a dispatcher pass for that board slug using `wakeModeAfterApply(type, before, after)` with `type` the command actually applied. For both `requestReview` and `blockCard` `wakeModeAfterApply` MUST return `claim+stale` through the default branch, so the Running slot freed by the move lets the dispatcher claim the next ready card. An ignored event, a failed read, and a failed write MUST schedule no pass.

#### Scenario: Auto review frees a slot and wakes claim

- **WHEN** `maxConcurrentRunning` is `1`, a ready card with an assignee waits, and the single `running` card moves to `review` through the session-events route
- **THEN** `wakeModeAfterApply('requestReview', before, after)` returns `claim+stale` and, after `flushDispatcherPasses`, the waiting ready card has been started

#### Scenario: Auto block wakes claim and stale

- **WHEN** a `running` card moves to `blocked` through the session-events route
- **THEN** `wakeModeAfterApply('blockCard', before, after)` returns `claim+stale`

#### Scenario: Ignored event starts nothing

- **WHEN** the same ready card waits with a free slot and the session-events route ignores an event (no card, goal card, subagent, missing content)
- **THEN** after `flushDispatcherPasses` no start was made by that event
