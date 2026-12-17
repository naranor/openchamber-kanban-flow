## ADDED Requirements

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

The guest MUST call only `generateText` / `host.generate` (no service LLM). System and prompt MUST match the locked design templates. Successful parse MUST yield `verdict` in `match|continue|unreachable` and non-blank `reason`. On turn detection the guest MUST apply `recordGoalJudgePending` before awaiting generate; parse/`HostRequestError` MUST leave that pending (no complete, block, or send). Product `generateText` calls MUST omit `maxOutputTokens`.

#### Scenario: Generate failure leaves pre-recorded pending

- **WHEN** turn detection recorded pending and then `generateText` throws `HostRequestError`
- **THEN** the card stays `running` with `goalJudgeStatus: 'pending'` and no `sessions.send` occurs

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

The service MUST expose authenticated `POST /v1/session/last-reply` with body `{ boardSlug, cardId }` returning `{ reply: string | null }`, requiring the card to be `running` with `assigneeSessionId`. Manifest MUST set `sessionControl: { content: true }`. `sessions.lastReply` and `sessions.send` MUST exist only under `src/service/**`.

#### Scenario: Last reply for running goal card

- **WHEN** `POST /v1/session/last-reply` is called for a `running` card with a session
- **THEN** the response body includes `reply` from service `sessions.lastReply`

### Requirement: UI and multi-board scope

Both panel and page detail MUST expose a goal checkbox and optional move-limit field for every card status. Create form MUST stay title-only. Judge/catch-up MUST run only for the selected `boardSlug`.

#### Scenario: Detail goal controls on both surfaces

- **WHEN** the user enables goal and sets move limit `3` on panel and on page
- **THEN** each surface applies `updateCard` with those values
