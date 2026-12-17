# goal-loop Specification

## Purpose

A person marks a card as a goal with an optional move-limit budget; an open board judges each worker turn via guest `host.generate`, unlocks done/review on match, continues the same session on non-match under budget, and blocks with `needs_input` when unreachable or the budget is exhausted; generate failure leaves pending for retry on the next open.

## Requirements

### Requirement: Goal fields on card

A `TaskCard` MUST support optional omit-when-unset fields after runtime pin: `goal?: true`, `goalMoveLimit?: number` (integer ≥ 1), `goalMoveCount?: number`, `goalJudgeStatus?: 'match' | 'pending'`, `goalLastJudgedReplyHash?: string` (lowercase hex SHA-256 of a worker reply), `goalContinueFailedReplyHash?: string` (lowercase hex). Canonical key order MUST place these after `modelProvider`. Human `updateCard` MUST accept only `goal?: boolean | null` and `goalMoveLimit?: number | null` among goal keys (absent preserves; null/false/empty clears). Clearing `goal` MUST omit every goal_* field including limit/count/status/hashes and MUST NOT wipe `tenant` or pin fields. Runtime count/status/hashes MUST NOT be set by human `updateCard`. Setting `goalMoveLimit` while `goal` is absent MUST fail with exact message `Goal move limit requires goal`. Setting `goalMoveLimit` to `0` or a non-integer MUST fail with exact message `Goal move limit must be an integer >= 1`.

Enabling `goal: true` on an already-`running` card that has `assigneeSessionId` MUST, as a service side-effect of that `updateCard`, call `sessions.lastReply`: non-empty reply → stamp `goalLastJudgedReplyHash` without generate; empty reply or lastReply failure → keep `goal: true` and omit hash.

`CardUpdatedField` MUST include `'goal' | 'goalMoveLimit'` after pin fields for human-editable goal keys.

#### Scenario: Enable and clear goal

- **WHEN** `updateCard` sets `goal: true` and later `goal: null`
- **THEN** the card first stores `goal: true` and later omits all goal fields without removing `tenant` or pin keys

#### Scenario: Limit without goal rejected

- **WHEN** `updateCard` sets `goalMoveLimit: 2` on a card without `goal`
- **THEN** it fails with `Goal move limit requires goal` and the board is unchanged

#### Scenario: Enable goal on running stamps current reply

- **WHEN** a `running` card with a session receives `updateCard` `{ goal: true }` and lastReply is `hello`
- **THEN** the card has `goal: true` and `goalLastJudgedReplyHash` equal to the lowercase SHA-256 of `hello` and `generateText` was not called

### Requirement: Domain match gate

When `goal === true` and `goalJudgeStatus` is not `'match'`, `completeCard`, `requestReview`, and moves into `done` or `review` MUST fail with exact message `Goal judge match required` and MUST leave the board unchanged. When `goal` is absent or status is `'match'`, those commands MUST follow living non-goal rules.

#### Scenario: Complete without match refused

- **WHEN** a `running` card has `goal: true` and no `goalJudgeStatus: 'match'` and `completeCard` runs
- **THEN** it throws `Goal judge match required` and the card stays `running`

#### Scenario: Request review without match refused

- **WHEN** a `running` goal card without match requests review
- **THEN** it fails with `Goal judge match required`

#### Scenario: Move to done without match refused

- **WHEN** a goal card without match is moved to `done`
- **THEN** it fails with `Goal judge match required` and the card is unchanged

#### Scenario: Complete after match allowed

- **WHEN** the same card has `goalJudgeStatus: 'match'` and `completeCard` runs with a valid summary
- **THEN** the card moves to `done` per living complete rules

### Requirement: Guest judge turn detection

On a mounted panel or page for the selected `boardSlug`, for each `running` card with `goal: true` and `assigneeSessionId`, when the linked session becomes idle (including mount catch-up) the guest MUST call `POST /v1/session/last-reply`. When that route returns a non-empty `reply` whose lowercase SHA-256 differs from `goalLastJudgedReplyHash`, the guest MUST run the goal judge path. Empty or null reply MUST skip generate and MUST NOT set pending. While `goalJudgeStatus === 'match'`, the guest MUST NOT start judge or catch-up for that card. Heartbeat MUST NOT count as a turn. Session `outcome` alone MUST NOT change columns. Without `assigneeSessionId`, judge/catch-up MUST NOT start.

#### Scenario: Idle with new reply judges

- **WHEN** a goal `running` card’s session becomes idle and last-reply returns non-empty unread text
- **THEN** the open surface applies `recordGoalJudgePending` then invokes `generateText` with the locked judge system and prompt templates from design

#### Scenario: Match suppresses further judge

- **WHEN** `goalJudgeStatus` is `match` and another idle event arrives
- **THEN** no `generateText` call is made for that card until runtime goal status is cleared

### Requirement: Judge generate contract

The guest MUST call only `generateText` / `host.generate` (no service LLM). Goal-judge generate prompts MUST distinguish outcomes `unreachable` and `needs_input` in the instructions, MUST NOT include goal move limit/count lines in the user prompt, and MUST NOT send a duplicate continue-prompt body when a continue is issued (one continue message path only). Successful parse MUST yield `verdict` in `match|continue|unreachable` and non-blank `reason`. On turn detection the guest MUST apply `recordGoalJudgePending` before awaiting generate; parse/`HostRequestError` MUST leave that pending (no complete, block, or send). Product `generateText` calls MUST omit `maxOutputTokens`.

#### Scenario: Generate failure leaves pre-recorded pending

- **WHEN** turn detection recorded pending and then `generateText` throws `HostRequestError`
- **THEN** the card stays `running` with `goalJudgeStatus: 'pending'` and no `sessions.send` occurs

#### Scenario: Judge prompt omits move limit lines

- **WHEN** a goal judge generate request is built
- **THEN** the user prompt does not contain goal move limit or move count lines

#### Scenario: Judge prompt names unreachable and needs_input

- **WHEN** a goal judge generate request is built
- **THEN** the instructions distinguish `unreachable` from `needs_input`

### Requirement: Apply goal judge outcomes

`APPLY_TYPES` MUST add `applyGoalJudge`, `recordGoalJudgePending`, `retryGoalContinue`, and `clearGoalJudgePending` (length 30 → 34). Service-internal continue-failure writes MUST NOT appear in `APPLY_TYPES`.

`applyGoalJudge` MUST require `goal === true`, `column === 'running'`, `assigneeSessionId`, non-empty `replyText`, valid `verdict`, and non-blank `reason`. It MUST compute `h = lowercaseSha256(replyText)`. If `goalLastJudgedReplyHash === h`, it MUST no-op successfully. If `goalContinueFailedReplyHash === h`, it MUST fail with exact message `Use retryGoalContinue`. Otherwise it MUST set `goalMoveCount = (goalMoveCount ?? 0) + 1` and clear pending status, then:

- `match` → set `goalJudgeStatus: 'match'`, set `goalLastJudgedReplyHash = h`, append `card.goal_judged` with verdict/reason/hash payload fields, no send, wake none
- `unreachable` → append `card.goal_judged`, then `blockCard` with type `needs_input` and the judge reason (wake `claim+stale`)
- `continue` with `goalMoveLimit` set and `goalMoveCount >= goalMoveLimit` → same block path as unreachable (wake `claim+stale`)
- `continue` under budget → under mutex set `goalLastJudgedReplyHash = h` (optimistic reserve), then after releasing mutex call `sessions.send` with the locked continue prompt; on send success clear `goalContinueFailedReplyHash` if present; on send failure clear `goalLastJudgedReplyHash`, set `goalContinueFailedReplyHash = h`, append `card.goal_continue_failed`; wake none

Absent `goalMoveLimit` MUST allow unlimited under-budget continues. Service and plugin MUST NEVER call a model for these outcomes.

#### Scenario: Limit one blocks first continue

- **WHEN** `goalMoveLimit` is `1`, `goalMoveCount` is `0`, and `applyGoalJudge` runs with `verdict: 'continue'`
- **THEN** after increment the card is blocked with `needs_input` and no `sessions.send` occurs

#### Scenario: Match sets status and hash

- **WHEN** `applyGoalJudge` runs with `verdict: 'match'` and reply `done work`
- **THEN** `goalJudgeStatus` is `match`, hash is set, `card.goal_judged` is appended, and `sessions.send` is not called

#### Scenario: Unreachable blocks as needs_input

- **WHEN** `applyGoalJudge` runs with `verdict: 'unreachable'` and reason `cannot meet`
- **THEN** the card is `blocked` with type `needs_input` and that reason

#### Scenario: Unlimited continue sends with optimistic hash

- **WHEN** `goalMoveLimit` is absent and `applyGoalJudge` runs with `verdict: 'continue'` and send succeeds
- **THEN** `sessions.send` is called once, `goalLastJudgedReplyHash` remains set, and the card stays `running`

#### Scenario: Send failure records continue-failed

- **WHEN** under-budget continue `sessions.send` fails after optimistic hash stamp
- **THEN** `goalLastJudgedReplyHash` is omitted, `goalContinueFailedReplyHash` equals the reply hash, and `card.goal_continue_failed` is appended

#### Scenario: Duplicate reply hash is no-op

- **WHEN** `applyGoalJudge` runs with `replyText` whose hash already equals `goalLastJudgedReplyHash`
- **THEN** count is unchanged and no send occurs

### Requirement: Continue-failed send-only retry

`retryGoalContinue` MUST require `goalContinueFailedReplyHash` equals the hash of `replyText`, card still `running` with session, and MUST NOT increment `goalMoveCount`. Successful send MUST set `goalLastJudgedReplyHash` and clear `goalContinueFailedReplyHash`. Failed send MUST keep/refresh continue-failed. Open catch-up MUST prefer `retryGoalContinue` over generate when the failed hash matches current last-reply text.

#### Scenario: Open retries send without re-judge

- **WHEN** the card has `goalContinueFailedReplyHash` matching current last-reply and the surface opens
- **THEN** `retryGoalContinue` runs and `generateText` is not called for that reply

### Requirement: Pending retry rules

`recordGoalJudgePending` MUST set `goalJudgeStatus: 'pending'` and append `card.goal_judge_pending` with `cardId`. `clearGoalJudgePending` MUST omit `goalJudgeStatus` when it was pending. On open, pending MUST retry generate only if the card is still `running` with `assigneeSessionId` and last-reply returns a non-empty reply that is still unread relative to `goalLastJudgedReplyHash`; otherwise if pending but not `running`+session the guest MUST apply `clearGoalJudgePending` without generate. Empty last-reply while still running MUST skip generate and leave pending. Closed-board unread replies MUST NOT be written as pending by the service. Selection switch MUST discard in-flight generate when settle boardSlug ≠ selected slug (no late apply) while keeping persisted pending.

#### Scenario: Pending cleared when no longer running

- **WHEN** a card has `goalJudgeStatus: 'pending'` but column is not `running` and a surface opens
- **THEN** `clearGoalJudgePending` runs and `generateText` is not called

### Requirement: Runtime reset on leave running and new attempt

Starting a new open run attempt and any leave of `running` (including goal-gated complete/review, judge/limit block, stale release, manual move) MUST omit `goalMoveCount`, `goalJudgeStatus`, `goalLastJudgedReplyHash`, and `goalContinueFailedReplyHash` while preserving `goal` and `goalMoveLimit` unless goal was cleared. `startCardSession` MUST preserve `goal` / `goalMoveLimit`.

#### Scenario: New start clears judge runtime

- **WHEN** a goal card left `running` and later starts again
- **THEN** count, status, and hashes are omitted at the new attempt while `goal: true` remains

### Requirement: Last-reply route and manifest

The service MUST expose authenticated `POST /v1/session/last-reply` with body `{ boardSlug, cardId }` returning `{ reply: string | null }`, requiring the card to be `running` with `assigneeSessionId`. Manifest MUST set `sessionControl: { content: true, answers: true }`. `sessions.lastReply` and `sessions.send` MUST exist only under `src/service/**`.

#### Scenario: Last reply for running goal card

- **WHEN** `POST /v1/session/last-reply` is called for a `running` card with a session
- **THEN** the response body includes `reply` from service `sessions.lastReply`

### Requirement: UI and multi-board scope

Both panel and page detail MUST expose a goal checkbox and optional move-limit field for every card status. Create form MUST stay title-only. Judge/catch-up MUST run only for the selected `boardSlug`.

#### Scenario: Detail goal controls on both surfaces

- **WHEN** the user enables goal and sets move limit `3` on panel and on page
- **THEN** each surface applies `updateCard` with those values

### Requirement: Swarm create omits goal fields

Cards created by `applySwarmTemplate` MUST omit `goal`, `goalMoveLimit`, `goalMoveCount`, `goalJudgeStatus`, and goal reply-hash fields. Swarm MUST NOT enable the goal loop on any created card.

#### Scenario: Swarm root has no goal flag

- **WHEN** a successful swarm apply finishes
- **THEN** none of the created cards has `goal: true` or a `goalMoveLimit` key

### Requirement: Goal domain gate before PR port

When `goal === true` and `goalJudgeStatus` is not `match`, `completeCard` and moves into `done` MUST continue to fail with `Goal judge match required` and MUST NOT call the PR checks port and MUST NOT write `card.pr_completion_rejected`. When goal match allows done, the PR gate MUST still run if contract or bind is present.

#### Scenario: Goal mismatch skips PR port

- **WHEN** a goal card without match is completed and also has a PR contract
- **THEN** the error is `Goal judge match required`, the checks port is not called, and no PR rejection event is written

#### Scenario: Goal match still requires green checks

- **WHEN** a matched goal card has a PR contract and the port returns inaccessible
- **THEN** the card is not in `done` and a PR rejection event is written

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
