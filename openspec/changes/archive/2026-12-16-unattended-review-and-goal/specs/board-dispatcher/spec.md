## ADDED Requirements

### Requirement: Review and judge claims follow triage

A claim pass MUST consider candidates in order: ready, then triage, then review, then goal judge. Review candidates MUST be selected only when resolved `reviewPolicy` is `agent-review`. A review candidate MUST have `columnId === 'review'`, omitted `prCompletionContract`, omitted `prBoundUrl`, omitted `assigneeSessionId`, and omitted `reviewAgentPending`. A goal-judge candidate MUST have `goal === true`, `columnId === 'running'`, `goalAwaitingJudge === true`, `assigneeSessionId` set, `goalJudgeSessionId` omitted, and `goalJudgeStatus` not `match`. `maxConcurrentRunning` unset MUST start zero review sessions and zero judge sessions. Slot count MUST include `running` cards, triage cards with `triageAgentPending` or `assigneeSessionId`, review cards with `reviewAgentPending` or `assigneeSessionId`, and cards with `goalJudgePending` or `goalJudgeSessionId`.

Review phase 1 MUST set `reviewAgentPending: true`, MUST leave `columnId` as `review`, and MUST NOT call `claimCardRunning`. Attach MUST set `assigneeSessionId` and MUST omit `reviewAgentPending`. Start failure MUST omit `reviewAgentPending`, MUST set `reviewAgentError` to the error text, and MUST use `dispatchFailureLimit` the same way triage start failure does. `buildReviewAgentPrompt` MUST be the start prompt.

`requestReview`, `rejectReview` to `ready`, and a goal `turn-finished` that sets `goalAwaitingJudge` MUST wake `claim`. `human` and omitted policy MUST NOT select review candidates.

#### Scenario: Unset cap does not start a review card

- **WHEN** policy is `agent-review`, `maxConcurrentRunning` is unset, and a review card has a project and no PR field
- **THEN** the pass starts zero sessions

#### Scenario: Review card is claimed after ready cards

- **WHEN** policy is `agent-review`, `maxConcurrentRunning` is 1, and both one eligible ready card and one eligible review card exist
- **THEN** the ready card is claimed and the review card is not claimed on that pass

#### Scenario: Agent review starts on the review column

- **WHEN** policy is `agent-review`, the cap allows a slot, and a review card has no PR field and no session
- **THEN** the card stays in `review` with the new `assigneeSessionId` and the start prompt contains `kanban_approve_review` and `kanban_reject_review`

#### Scenario: PR review card is not claimed

- **WHEN** policy is `agent-review` and the only review card has `prCompletionContract`
- **THEN** the pass does not start a session for that card

#### Scenario: Human policy does not claim review

- **WHEN** `reviewPolicy` is omitted and a review card has no session
- **THEN** the pass does not start a session for that card

### Requirement: Review policy setting is a dispatcher setting

`setBoardDispatcherSettings` MUST persist `reviewPolicy` with the other dispatcher settings. The settings dialog MUST include it. Empty input MUST omit the key. The service MUST NOT add a timer or a numeric limit for review or for the judge.

#### Scenario: Settings round-trip agent-review

- **WHEN** the settings command saves `reviewPolicy: 'agent-review'`
- **THEN** the stored board has `reviewPolicy` `agent-review` and a following load returns that value
