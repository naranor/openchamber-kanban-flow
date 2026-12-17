## ADDED Requirements

### Requirement: Agent ask policy setting

`BoardState` MAY carry `agentAskPolicy?: 'stop' | 'auto-answer'`, `agentPermissionDecision?: 'allow' | 'deny'`, and `agentQuestionMessage?: string`. Omitted `agentAskPolicy` MUST mean today's ask behavior. Any other stored value MUST fail deserialization. Settings save MUST accept those keys and MUST treat `null` as omit. Saving `auto-answer` without `agentPermissionDecision` set to `allow` or `deny` and without a non-blank `agentQuestionMessage` MUST throw `Auto-answer requires a permission decision and a question message`. Saving `stop` or clearing the policy MUST omit the decision and the message. The dispatcher settings dialog MUST expose the three fields. A blank policy draft MUST clear the key.

#### Scenario: Omitted policy stays omitted

- **WHEN** settings are saved without `agentAskPolicy`
- **THEN** the board omits `agentAskPolicy`, `agentPermissionDecision`, and `agentQuestionMessage`

#### Scenario: Auto-answer without a message is rejected

- **WHEN** settings save `agentAskPolicy` `auto-answer` and `agentPermissionDecision` `allow` and omit `agentQuestionMessage`
- **THEN** the save throws `Auto-answer requires a permission decision and a question message` and the board is unchanged

#### Scenario: Stop clears the answer fields

- **WHEN** settings save `agentAskPolicy` `stop`
- **THEN** the board has `agentAskPolicy` `stop` and omits the decision and the message

## MODIFIED Requirements

### Requirement: Service blocks a running card on question and permission events

The service MUST handle `question-asked` and `permission-asked` events. For a single matched running card with `goal !== true` and an event with `session.parentId === null`, the board `agentAskPolicy` decides the plan. When the key is omitted or `stop`, the service MUST apply `blockAwaitingInput` with kind `question` or `permission`. When the key is `auto-answer`, a `permission-asked` event whose `event.permission.requestId` is a non-blank string MUST call `sessions.answerPermission` with the stored `agentPermissionDecision` and MUST NOT write the board. A `question-asked` event whose `event.question.kind` is `form` and whose `event.question.id` is a non-blank string MUST call `sessions.answerForm` with that id, `values` `null`, and `agentQuestionMessage`, and MUST NOT write the board. A page question, a missing id, or a rejected host answer MUST apply `blockAwaitingInput` and append an agent comment: `Auto-answer has no permission request id`, `Auto-answer cannot answer this question`, or `Auto-answer failed: ` plus the error message. The write MUST be one write and one `kanban-flow.board-changed` emit. The dispatcher wake after a write MUST run as for other leaves of `running`. Unmatched sessions, goal cards, ambiguous matches, and subagent sessions MUST follow the lookup rules of `session-turn-review`. These commands MUST NOT be reachable through `POST /v1/apply`. The service MUST NOT invent a permission decision or a form field value.

#### Scenario: Question event blocks the running card

- **WHEN** a running card with session `ses-1` receives `question-asked` for `ses-1`
- **THEN** the card is in `blocked` with `awaitingInput: 'question'` and the answer is 200 `{ ok: true }`

#### Scenario: Omitted policy still blocks on a question

- **WHEN** a running card with session `ses-1` on a board with no `agentAskPolicy` receives `question-asked` for `ses-1`
- **THEN** the card is in `blocked` with `awaitingInput: 'question'` and the answer is 200 `{ ok: true }`

#### Scenario: Permission event blocks the running card

- **WHEN** a running card with session `ses-1` and no `agentAskPolicy` receives `permission-asked` for `ses-1`
- **THEN** the card is in `blocked` with `awaitingInput: 'permission'`

#### Scenario: Auto-answer allows the permission and stays running

- **WHEN** the board has `agentAskPolicy` `auto-answer`, `agentPermissionDecision` `allow`, and a question message, and `permission-asked` carries `permission.requestId` `req-1`
- **THEN** `answerPermission` is called with `allow` for `req-1` and the card stays `running`

#### Scenario: Page question stops blocked with a comment

- **WHEN** `auto-answer` is set and `question-asked` has `question.kind` `page`
- **THEN** the card is `blocked` with `awaitingInput` `question` and an agent comment `Auto-answer cannot answer this question`

#### Scenario: Ask event for a goal card changes nothing

- **WHEN** a running card with `goal === true` receives `question-asked`
- **THEN** the card stays in `running`

#### Scenario: Freed slot wakes the dispatcher

- **WHEN** a running card is blocked by an ask event while a ready card waits and a slot becomes free
- **THEN** the dispatcher pass starts the ready card

### Requirement: Status poller resumes cards whose session runs again

`src/service/waitingInputPoller.ts` MUST be the only module of this capability that owns a timer. For each non-archived board whose `waitingInputPollSeconds` is set, it MUST on every tick read the host session status (`sessions.status(assigneeSessionId)`) through an injected status port for each card in `blocked` with `awaitingInput` and `assigneeSessionId`, and for each card in `running` with `assigneeSessionId`, including cards with `goal === true`. For a `blocked` card, `busy` MUST apply `resumeBlockedSession` only when `agentAskPolicy` is omitted; when `agentAskPolicy` is `stop` or `auto-answer`, `busy` MUST change nothing. `waiting` and `idle` MUST change nothing for a blocked card. For a `running` card: `waiting` MUST apply `blockAwaitingInput` with kind `unknown`; `busy` MUST reset that card’s consecutive idle tick count to zero and change nothing else; `idle` MUST increment a per-card consecutive idle counter maintained by the poller (not necessarily persisted). When `idleTicksBeforeReview` is set and the consecutive idle count reaches that value, the service MUST apply `requestReview` with a fixed summary naming that the session was idle (exact string locked in implementation tasks) and clear the session id per leave-running rules. When `idleTicksBeforeReview` is unset, idle MUST NOT force review or block; the UI MUST show an idle badge on the running tile while the latest polled status is `idle`. A rejected status call whose error is not `ServiceHostError` with `status === 404` MUST be logged without session content and MUST NOT stop the poller and MUST NOT reclaim. A 404 MUST reclaim that running card per `board-dispatcher` and MUST NOT be treated as an idle tick. After the status loop the tick MUST enqueue one dispatcher claim pass for that slug. A board with `waitingInputPollSeconds` unset MUST have no timer and MUST cause no periodic status call (liveness tick off). The timer set MUST be reconciled after every catalog write and on service start. Applying a resume, block, idle-forced review, or 404 reclaim MUST re-check column, marker, and session inside `enqueue`.

#### Scenario: Busy session resumes the card

- **WHEN** `waitingInputPollSeconds` is set, `agentAskPolicy` is omitted, a card is blocked with `awaitingInput: 'question'`, and `sessions.status` returns `busy`
- **THEN** after the tick the card is in `running` with an open attempt on the same session and one `board-changed` is emitted

#### Scenario: Stop policy does not resume a busy session

- **WHEN** `agentAskPolicy` is `stop`, the card is blocked with `awaitingInput`, and status returns `busy`
- **THEN** the card stays `blocked` with `awaitingInput`

#### Scenario: Waiting session stays blocked

- **WHEN** `sessions.status` returns `waiting` or `idle` for a blocked waiting-input card
- **THEN** the card stays blocked and nothing is written

#### Scenario: Unset setting means no polling

- **WHEN** a board has a waiting-input card and `waitingInputPollSeconds` is unset
- **THEN** no timer is armed and `sessions.status` is never called

#### Scenario: Status failure does not stop the poller

- **WHEN** `sessions.status` rejects for one card with an error that is not HTTP 404
- **THEN** the error is logged without session content, other cards in the tick are still checked, and the next tick runs

#### Scenario: Unblocked card is not resumed

- **WHEN** the user unblocks the card between the status read and the apply
- **THEN** the apply is a no-op and the card keeps its unblock destination

#### Scenario: Waiting status blocks a running card

- **WHEN** `waitingInputPollSeconds` is set, a card is `running` with session `ses-1`, and `sessions.status` returns `waiting`
- **THEN** after the tick the card is in `blocked` with `awaitingInput: 'unknown'`, `assigneeSessionId` is still `ses-1`, and one `board-changed` is emitted

#### Scenario: Busy or idle status leaves a running card alone

- **WHEN** `sessions.status` returns `busy` for a running card, or returns `idle` while `idleTicksBeforeReview` is unset
- **THEN** the card stays in `running` and nothing is written (idle may show a badge only)

#### Scenario: Goal card is never blocked by the poller

- **WHEN** `waitingInputPollSeconds` is set, a `running` card with `goal === true` and session `ses-1` has `sessions.status` `waiting`
- **THEN** the poller reads that status and the card is `blocked` with `awaitingInput: 'unknown'`

#### Scenario: Goal card is polled like any running card

- **WHEN** `waitingInputPollSeconds` is set, a `running` card with `goal === true` and session `ses-1` has `sessions.status` `waiting`
- **THEN** the poller reads that status and the card is `blocked` with `awaitingInput: 'unknown'`

#### Scenario: Moved running card is not blocked

- **WHEN** a running card is moved out of `running` between the status read and the apply
- **THEN** the apply is a no-op and nothing is written

#### Scenario: Idle without idleTicksBeforeReview only badges

- **WHEN** `waitingInputPollSeconds` is set, `idleTicksBeforeReview` is unset, and status returns `idle` for a running card
- **THEN** the card stays `running` and the tile shows an idle badge

#### Scenario: Idle reaches idleTicksBeforeReview forces review

- **WHEN** `idleTicksBeforeReview` is `2`, and two consecutive ticks return `idle` for the same running card
- **THEN** after the second tick the card is in `review` without `assigneeSessionId`

#### Scenario: Busy resets idle streak

- **WHEN** one idle tick has counted and a later tick returns `busy`
- **THEN** the consecutive idle count returns to zero and the card stays `running`

#### Scenario: Unset waitingInputPollSeconds means no polling

- **WHEN** a board has a running card and `waitingInputPollSeconds` is unset
- **THEN** no timer is armed and `sessions.status` is never called

#### Scenario: Tick 404 reclaims a running card

- **WHEN** `waitingInputPollSeconds` is set and `sessions.status` rejects with `ServiceHostError.status === 404` for a `running` card
- **THEN** the card is reclaimed per `board-dispatcher` and one claim pass is enqueued

#### Scenario: Tick enqueues a claim pass even when no card is waiting

- **WHEN** `waitingInputPollSeconds` is set and the tick's status loop changes nothing
- **THEN** one claim pass is still enqueued for that board
