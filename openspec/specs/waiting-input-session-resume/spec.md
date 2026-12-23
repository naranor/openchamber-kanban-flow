# waiting-input-session-resume Specification

## Purpose

TBD - created by archiving change waiting-input-auto-block-resume. Update Purpose after archive.

## Requirements

### Requirement: Waiting-input marker on TaskCard

`TaskCard` MAY carry `awaitingInput?: 'question' | 'permission' | 'unknown'`. It MUST be present only while `columnId === 'blocked'`; deserialization MUST throw `Invalid task record: malformed fields` for any other column or any other value, and serialization MUST omit it outside `blocked`. A card with the marker MUST also carry `blockType: 'needs_input'`. The marker MUST NOT write or change `blockReason` or `blockRetryCount`. Every exit from `blocked` (typed unblock, raw move to `triage`, `completeCard`, `resumeBlockedSession`) MUST clear the marker. The value `unknown` MUST be used only when the wait was detected from host session status without an ask event.

#### Scenario: Marker outside blocked is rejected

- **WHEN** stored JSON has `columnId: 'running'` and `awaitingInput: 'question'`
- **THEN** deserialization throws `Invalid task record: malformed fields`

#### Scenario: Unblock clears the marker

- **WHEN** `unblockCard` succeeds on a blocked card with `awaitingInput: 'permission'`
- **THEN** the resulting card omits `awaitingInput` and `blockType`

#### Scenario: Marker leaves block memory untouched

- **WHEN** `blockAwaitingInput` succeeds on a running card with `blockReason: 'r'` and `blockRetryCount: 2`
- **THEN** the blocked card still has `blockReason: 'r'` and `blockRetryCount: 2`

#### Scenario: Unknown marker round-trips

- **WHEN** a blocked card with `awaitingInput: 'unknown'` is serialized and parsed
- **THEN** the parsed card has `awaitingInput: 'unknown'`

### Requirement: Question text is stored on the awaiting-input event

`card.awaiting_input` MAY carry `questionText`. The field MUST be a non-blank string and MUST be present only when `awaitingInput` is `question`. Serialization MUST omit the field when it is absent. A stored `card.awaiting_input` whose `questionText` is present and is not a non-blank string, or whose `awaitingInput` is not `question`, MUST be treated as malformed. The field MUST NOT be copied onto `TaskCard` and MUST NOT write `blockReason`, `blockRetryCount`, or comments.

The service MUST build `questionText` only from `question-asked` content whose `type` is `question-asked`. For `ask.kind` `form`, it MUST take `ask.title` when `title.trim()` is not empty, then for each field in `ask.fields` order: `field.title` when its trim is not empty, `field.description` when it is a string and its trim is not empty, then each `options[].label` when that label's trim is not empty. The kept pieces MUST be joined with `\n`, each piece kept as given. For `ask.kind` `page`, `questionText` MUST be `ask.title` when `ask.title.trim()` is not empty, otherwise the field MUST be omitted. Missing content, a different content type, or an empty result MUST omit `questionText`. The service MUST NOT read session messages, `sessions.lastReply`, or any text that is not on that event content. `permission-asked` and poller `blockAwaitingInput` with kind `unknown` MUST omit `questionText`.

#### Scenario: Form text keeps title, field text, and option labels

- **WHEN** `question-asked` content is a form with title `Pick a path`, one field titled `Decision` with description `Choose one` and option labels `A` and `B`
- **THEN** the stored `card.awaiting_input` has `questionText` equal to `Pick a path\nDecision\nChoose one\nA\nB`

#### Scenario: Page text is the host title

- **WHEN** `question-asked` content is a page with title `Page`
- **THEN** the stored `card.awaiting_input` has `questionText` `Page`

#### Scenario: Missing content omits question text

- **WHEN** `question-asked` arrives without content and the running card is blocked for input
- **THEN** the stored `card.awaiting_input` omits `questionText` and the card still has no `blockReason`

#### Scenario: Permission event stores no question text

- **WHEN** `permission-asked` blocks a running card
- **THEN** the stored `card.awaiting_input` omits `questionText`

### Requirement: Domain function blockAwaitingInput

The domain MUST export `blockAwaitingInput(board, { id, kind, nowIso, questionText? })` with `kind` one of `'question' | 'permission' | 'unknown'`. It MUST validate in order: missing card → `Card not found: <id>`; blank `nowIso` → `Timestamp is required`; column not `running` → `Card must be in Running to await input`; blank or absent `assigneeSessionId` → `Card has no session to await input`; `questionText` present while `kind` is not `question` → `Question text is only allowed for question`; `questionText` present and not a non-blank string → `Question text is required`. On success it MUST close the open run attempt (when present) with `outcome: 'blocked'`, `endedAtIso: nowIso`, and `summary` equal to `Waiting for user input: <kind>`; move the card to `blocked` with `blockType: 'needs_input'` and `awaitingInput: kind`; and preserve `assigneeProjectId`, `assigneeSessionId`, and prior `runAttempts`. It MUST NOT apply the same-reason Triage rule and MUST NOT touch `blockReason`, `blockRetryCount`, or `blockedFromReview`. It MUST NOT store `questionText` on the card. Events MUST be `card.run_ended` (when an attempt closed), `card.awaiting_input` `{ kind, cardId, awaitingInput, timestamp }` plus `questionText` only when the input carried a non-blank `questionText`, then `card.moved`.

#### Scenario: Question block closes the attempt and keeps the session

- **WHEN** a running card with session `ses-1` and an open attempt receives `blockAwaitingInput` with kind `question`
- **THEN** the card is in `blocked` with `awaitingInput: 'question'`, `assigneeSessionId: 'ses-1'`, and its attempt is closed as `blocked` with summary `Waiting for user input: question`

#### Scenario: Repeated waits never route to Triage

- **WHEN** a card is blocked by `blockAwaitingInput`, resumed, and blocked by `blockAwaitingInput` again
- **THEN** the second landing column is `blocked`

#### Scenario: Card outside running is refused

- **WHEN** `blockAwaitingInput` runs on a card in `ready`
- **THEN** it throws `Card must be in Running to await input` with no board mutation

#### Scenario: Card without session is refused

- **WHEN** `blockAwaitingInput` runs on a running card without `assigneeSessionId`
- **THEN** it throws `Card has no session to await input` with no board mutation

#### Scenario: Unknown kind block

- **WHEN** a running card with session `ses-1` and an open attempt receives `blockAwaitingInput` with kind `unknown`
- **THEN** the card is in `blocked` with `awaitingInput: 'unknown'` and its attempt summary is `Waiting for user input: unknown`

#### Scenario: Question text stays off the card

- **WHEN** a running card with session `ses-1` receives `blockAwaitingInput` with kind `question` and `questionText` `Need a port map`
- **THEN** the card is `blocked` with `awaitingInput: 'question'`, the card has no `blockReason`, and the `card.awaiting_input` event carries `questionText` `Need a port map`

#### Scenario: Question text on permission is refused

- **WHEN** `blockAwaitingInput` runs with kind `permission` and `questionText` `Need a port map`
- **THEN** it throws `Question text is only allowed for question` with no board mutation

### Requirement: Domain function resumeBlockedSession

The domain MUST export `resumeBlockedSession(board, { id, nowIso })`. It MUST validate in order: missing card → `Card not found: <id>`; blank `nowIso` → `Timestamp is required`; column not `blocked` or `awaitingInput` absent → `Card is not awaiting input`; blank or absent `assigneeSessionId` → `Card has no session to resume`. On success it MUST move the card to `running` at the same position rules as `startCardSession` (no cascade), remove `blockType` and `awaitingInput`, append an open run attempt `{ startedAtIso: nowIso, sessionId: <existing assigneeSessionId> }`, keep `assigneeProjectId`, `assigneeSessionId`, and block memory, and set `updatedAtIso = nowIso`. It MUST NOT check `maxConcurrentRunning`, MUST NOT start a session, and MUST NOT use the dispatcher. Events MUST be `card.session_resumed` `{ cardId, sessionId, timestamp }` then `card.moved`.

#### Scenario: Resume reopens an attempt on the same session

- **WHEN** a blocked card with `awaitingInput: 'question'` and `assigneeSessionId: 'ses-1'` receives `resumeBlockedSession`
- **THEN** the card is in `running` without `blockType` and `awaitingInput`, `assigneeSessionId` is still `ses-1`, and `runAttempts` ends with an open attempt whose `sessionId` is `ses-1`

#### Scenario: Plain blocked card is refused

- **WHEN** `resumeBlockedSession` runs on a blocked card without `awaitingInput`
- **THEN** it throws `Card is not awaiting input` with no board mutation

#### Scenario: Resume exceeds the running limit

- **WHEN** the board has `maxConcurrentRunning: 1`, another card is running, and a waiting-input card is resumed
- **THEN** the resume succeeds and two cards are running

### Requirement: Service blocks a running card on question and permission events

The service MUST handle `question-asked` and `permission-asked` events. For a single matched running card with `goal !== true` and an event with `session.parentId === null`, the board `agentAskPolicy` decides the plan. When the key is omitted or `stop`, the service MUST apply `blockAwaitingInput` with kind `question` or `permission`. When the key is `auto-answer`, a `permission-asked` event whose `event.permission.requestId` is a non-blank string MUST call `sessions.answerPermission` with the stored `agentPermissionDecision` and MUST NOT write the board. A `question-asked` event whose `event.question.kind` is `form` and whose `event.question.id` is a non-blank string MUST call `sessions.answerForm` with that id, `values` `null`, and `agentQuestionMessage`, and MUST NOT write the board. A page question, a missing id, or a rejected host answer MUST apply `blockAwaitingInput` and append an agent comment: `Auto-answer has no permission request id`, `Auto-answer cannot answer this question`, or `Auto-answer failed: ` plus the error message. When that `blockAwaitingInput` is for `question-asked` and the question-text rule yields a non-blank string, the command MUST carry that string as `questionText`. The write MUST be one write and one `kanban-flow.board-changed` emit. The dispatcher wake after a write MUST run as for other leaves of `running`. Unmatched sessions, goal cards, ambiguous matches, and subagent sessions MUST follow the lookup rules of `session-turn-review`. These commands MUST NOT be reachable through `POST /v1/apply`. The service MUST NOT invent a permission decision or a form field value.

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

#### Scenario: Failed auto-answer still stores the page title

- **WHEN** `auto-answer` is set, `question-asked` has `question.kind` `page`, and content ask title is `Page`
- **THEN** the card is `blocked` with `awaitingInput` `question`, the agent comment is `Auto-answer cannot answer this question`, and the `card.awaiting_input` event has `questionText` `Page`

### Requirement: Terminal turn event resumes a waiting-input card first

For `turn-finished` and `turn-failed`, a single matched card in `blocked` with `awaitingInput` MUST be planned as `resumeBlockedSession` followed by the existing review or block plan for that event, applied in one write with one emit. If the second step cannot be planned (for example a thrown domain error), nothing MUST be written.

#### Scenario: Finished turn after an answer lands in Review

- **WHEN** a blocked card with `awaitingInput: 'question'` and session `ses-1` receives `turn-finished` with a non-blank reply
- **THEN** the card is in `review`, its attempts end with a run opened by the resume and closed by the review, and one write and one emit occur

#### Scenario: Failed turn after an answer blocks with the failure text

- **WHEN** such a card receives `turn-failed` with `error: { type: 'E', message: 'm' }`
- **THEN** the card is in `blocked` without `awaitingInput`, with `blockReason: 'Agent turn failed: E: m'`

### Requirement: Status poller resumes cards whose session runs again

`src/service/waitingInputPoller.ts` MUST be the only module of this capability that owns a timer. For each non-archived board whose `waitingInputPollSeconds` is set, it MUST on every tick read the host session status (`sessions.status(assigneeSessionId)`) through an injected status port for each card in `blocked` with `awaitingInput` and `assigneeSessionId`, for each card in `running` with `assigneeSessionId` (including cards with `goal === true`), and for each card in `review` with `assigneeSessionId`. For a `blocked` card, `busy` MUST apply `resumeBlockedSession` only when `agentAskPolicy` is omitted; when `agentAskPolicy` is `stop` or `auto-answer`, `busy` MUST change nothing. `waiting` and `idle` MUST change nothing for a blocked card. For a `running` card: `waiting` MUST apply `blockAwaitingInput` with kind `unknown`; `busy` MUST reset that card’s consecutive idle tick count to zero and change nothing else; `idle` MUST increment a per-card consecutive idle counter maintained by the poller (not necessarily persisted). When `idleTicksBeforeReview` is set and the consecutive idle count reaches that value, the service MUST apply `requestReview` with a fixed summary naming that the session was idle (exact string locked in implementation tasks) and clear the session id per leave-running rules. When `idleTicksBeforeReview` is unset, idle MUST NOT force review or block; the UI MUST show an idle badge on the running tile while the latest polled status is `idle`. For a `review` card: `busy` and `waiting` MUST change nothing; `idle` MUST call `finishReviewAgentTurn` and best-effort stop the session only when the card already has `lastTurnFinishedAtIso` (from a prior `turn-finished`); otherwise idle MUST change nothing. A rejected status call whose error is not `ServiceHostError` with `status === 404` MUST be logged without session content and MUST NOT stop the poller and MUST NOT reclaim. A 404 MUST reclaim that running card per `board-dispatcher` and MUST NOT be treated as an idle tick. After the status loop the tick MUST enqueue one dispatcher claim pass for that slug. A board with `waitingInputPollSeconds` unset MUST have no timer and MUST cause no periodic status call (liveness tick off). The timer set MUST be reconciled after every catalog write and on service start. Applying a resume, block, idle-forced review, review-idle finish, or 404 reclaim MUST re-check column, marker, and session inside `enqueue`.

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

#### Scenario: Review idle after turn-finished clears the claim

- **WHEN** `waitingInputPollSeconds` is set, a `review` card has `assigneeSessionId` and `lastTurnFinishedAtIso`, and `sessions.status` returns `idle`
- **THEN** after the tick `assigneeSessionId` and `lastTurnFinishedAtIso` are omitted and the session is stopped

#### Scenario: Review idle before turn-finished leaves the claim

- **WHEN** a `review` card has `assigneeSessionId` without `lastTurnFinishedAtIso` and status returns `idle`
- **THEN** the card keeps `assigneeSessionId` and nothing is written for that claim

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

### Requirement: Board setting waitingInputPollSeconds

`BoardState` MAY carry `waitingInputPollSeconds?: number`, a positive integer, omitted when unset, with no default. The board settings patch MUST accept a positive integer or `null` (clear) for it, using the same validation style as `dispatchFailureLimit`. The board settings UI MUST let the user set and clear it. Serialization MUST round-trip it and older documents without it MUST parse unchanged.

#### Scenario: Setting round-trips

- **WHEN** settings are patched with `waitingInputPollSeconds: 20` and the board is serialized and parsed
- **THEN** the parsed board has `waitingInputPollSeconds: 20`

#### Scenario: Null clears the setting

- **WHEN** settings are patched with `waitingInputPollSeconds: null`
- **THEN** the board omits the key

#### Scenario: Non-positive value is rejected

- **WHEN** settings are patched with `waitingInputPollSeconds: 0`
- **THEN** the patch throws and the board is unchanged

### Requirement: Blocked waiting-input cards show live session activity

The guest UI MUST include blocked cards with `awaitingInput` in the set of cards whose project sessions are subscribed and whose live activity is projected, so the card shows the same `Activity:` fact as a running card. The timeline MUST label `card.awaiting_input` as `Waiting for user input (question)` or `Waiting for user input (permission)` and `card.session_resumed` as `Session resumed`.

#### Scenario: Blocked card shows activity

- **WHEN** a blocked card with `awaitingInput: 'question'` and a session is painted and the session activity is `waiting-question`
- **THEN** the card shows `Activity: waiting-question`

#### Scenario: Timeline labels

- **WHEN** the card history contains `card.awaiting_input` with kind `permission` followed by `card.session_resumed`
- **THEN** the labels are `Waiting for user input (permission)` and `Session resumed`

### Requirement: Board setting idleTicksBeforeReview

`BoardState` MAY carry `idleTicksBeforeReview?: number`, a positive integer, omitted when unset, with no default. Empty means do not force review on idle. The board settings patch MUST accept a positive integer or `null` (clear). Serialization MUST round-trip it; older documents without it MUST parse unchanged.

#### Scenario: Setting round-trips

- **WHEN** settings are patched with `idleTicksBeforeReview: 3` and the board is serialized and parsed
- **THEN** the parsed board has `idleTicksBeforeReview: 3`

#### Scenario: Null clears the setting

- **WHEN** settings are patched with `idleTicksBeforeReview: null`
- **THEN** the board omits the key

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
