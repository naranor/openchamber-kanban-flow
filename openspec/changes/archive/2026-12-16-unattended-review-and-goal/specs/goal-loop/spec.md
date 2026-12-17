## ADDED Requirements

### Requirement: Unattended goal judge session

A running goal card MAY carry `goalAwaitingJudge?: true`, `goalPendingReply?: string`, `goalJudgePending?: true`, and `goalJudgeSessionId?: string`. Each MUST be omitted when unset. Load MUST reject a blank `goalPendingReply` or a blank `goalJudgeSessionId`. Leaving `running` MUST omit all four. The service MUST NOT call `host.generate` or `generateText` for this path.

When a claim pass selects the card, phase 1 MUST set `goalJudgePending: true` and MUST leave `columnId` and `assigneeSessionId` unchanged. `sessions.start` MUST use `buildGoalJudgeSystemPrompt`, then `buildGoalJudgePrompt` for `goalPendingReply`, then a line that names `kanban_goal_verdict`. Attach MUST set `goalJudgeSessionId` to the new session id and MUST omit `goalJudgePending`. Start failure MUST omit `goalJudgePending` and MUST use the shared failure counter. The service MUST NOT replace the worker session with the judge session.

`kanban_goal_verdict` MUST require `verdict` of `match`, `continue`, or `unreachable` and a non-blank `reason`. It MUST call `applyGoalJudge` with `replyText` equal to `goalPendingReply` and `replyHash` the lowercase SHA-256 of that reply. On a judged `match`, the same apply MUST `completeCard` with `summary` equal to `reason` when resolved policy is `auto-approve` and both PR fields are omitted; otherwise it MUST `requestReview` with `summary` equal to `reason`. That `requestReview` MUST then run the review-policy helper. The service MUST best-effort stop `goalJudgeSessionId` after a judged verdict and MUST best-effort stop the worker session when the card leaves `running`. `continue` and `unreachable` MUST keep the living `applyGoalJudge` outcomes. The panel `generateText` path MUST remain.

#### Scenario: Match under auto-approve completes with the UI closed

- **WHEN** policy is `auto-approve`, the card has no PR field, `goalPendingReply` is `shipped`, and `kanban_goal_verdict` is `match` with reason `met`
- **THEN** the card is in `done` with `completionSummary` `met` and no panel `generateText` call ran

#### Scenario: Match under human requests review

- **WHEN** policy is omitted and `kanban_goal_verdict` is `match` with reason `met`
- **THEN** the card is in `review` with `workReport` `met`

#### Scenario: Match with a PR field does not complete

- **WHEN** policy is `auto-approve`, the card has `prCompletionContract`, and the verdict is `match`
- **THEN** the card is in `review` and is not in `done`

#### Scenario: Duplicate reply hash does not move the column

- **WHEN** `kanban_goal_verdict` runs for a reply whose hash equals `goalLastJudgedReplyHash`
- **THEN** the column is unchanged
