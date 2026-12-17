# session-turn-review Specification

## Purpose

Let the board service react to OpenChamber `sessionEvents` (`turn-finished`, `turn-failed`) so a running card whose agent finished its turn leaves `running` without any UI open: to Review with the agent's last reply as summary, or to Blocked with an error message when the reply is empty or the turn failed. Goal cards and ambiguous matches are skipped.

## Requirements

### Requirement: Manifest subscribes the service to terminal turn events

The manifest contract (`sessionEvents: { events: ['turn-finished', 'turn-failed', 'permission-asked', 'question-asked'], content: true }`, `sessionControl: { content: true, answers: true }`, unchanged `capabilities`) is stated in `board-service`. For this capability `openchamber.engines.openchamber` MUST equal `>=2.8.0`.

#### Scenario: Manifest parses with sessionEvents under the SDK parser

- **WHEN** `package.json` is parsed by the SDK manifest parser
- **THEN** parsing succeeds, `toPublicSessionEvents` returns `{ events: ['turn-finished','turn-failed','permission-asked','question-asked'], content: true }`, and `requestedGuestCapabilities(contributes)` includes `transcript`, `sessionControl`, and `sessionAnswers`

#### Scenario: Engines floor is asserted

- **WHEN** `package.json` `openchamber.engines.openchamber` is read
- **THEN** it equals `>=2.8.0`

### Requirement: Session events route receives host turn events

The service MUST handle `POST` at the SDK constant `SESSION_EVENTS_PATH` (`/session-events`, no `/v1` prefix because the host contract fixes it) behind the same Bearer check as every other route (401 first). A body for which `parseSessionEvent` returns `undefined` (absent body, `null`, non-object, or `readSessionEventRequest` returning `null`, including a `content.type` that differs from `event.type`) MUST answer HTTP 400. Every HTTP 200 answer body MUST be exactly `{ ok: true }`. The route MUST NOT answer `{ ok: false }` for `openCatalog()` rejecting or `writeDocument` rejecting. Those failures MUST be logged without `content.reply` or `content.error.message` and MUST leave the board unchanged when the write did not commit. All other outcomes, including every ignore, a missing board document, an unexpected domain throw (logged, nothing written), and a failed `emit` after a committed write (logged), MUST answer 200 `{ ok: true }`. Logs from this route MUST NEVER contain `content.reply` or `content.error.message`; they MAY contain `event.id`, `session.id`, and the `Error.message` of a failed domain call, catalog read, write, or emit. `APPLY_TYPES` MUST NOT change and the route MUST NOT use `apply()`.

#### Scenario: Missing Bearer is 401

- **WHEN** `POST /session-events` arrives without a valid Bearer
- **THEN** the answer is 401 and no board changes

#### Scenario: Unparsable event is 400

- **WHEN** the route receives an absent body, JSON `null`, a non-event object, or a body whose `content.type` differs from `event.type`
- **THEN** the answer is 400 and no board changes

#### Scenario: Unmatched event answers ok true silently

- **WHEN** the route receives a valid `turn-finished` event whose session id matches no card
- **THEN** the answer is 200 `{ ok: true }` with no other keys, nothing is written, no `board-changed` is emitted, and no log line is written

#### Scenario: Catalog read failure answers ok false with a cut error

- **WHEN** `openCatalog()` rejects while handling a valid event
- **THEN** the answer is 200 `{ ok: true }`, the error is logged without event content, and nothing is written

#### Scenario: Write failure answers ok false

- **WHEN** `writeDocument` rejects after a planned command succeeded
- **THEN** the answer is 200 `{ ok: true }`, the error is logged, no `board-changed` is emitted, and no dispatcher pass starts a waiting ready card

#### Scenario: Emit failure after write answers ok true

- **WHEN** `options.emit` rejects after a successful write
- **THEN** the board change stays persisted, the failure is logged without event content, the answer is 200 `{ ok: true }`, and a waiting ready card still starts after the dispatcher pass

#### Scenario: Unexpected domain throw answers ok true and writes nothing

- **WHEN** planning or the planned command throws an unexpected error (for example a blank timestamp)
- **THEN** nothing is written, `console.error` is called, and the answer is 200 `{ ok: true }`

#### Scenario: Missing board document is ok true

- **WHEN** a valid event arrives and the board document file does not exist
- **THEN** the answer is 200 `{ ok: true }` and nothing is created

### Requirement: Card lookup by session id

For a valid event the route MUST check, in this order: event type, `session.parentId`, then card lookup. An event type other than `turn-finished`, `turn-failed`, `question-asked`, or `permission-asked` MUST be ignored without a log. An event with `session.parentId !== null` MUST be ignored without a log. Then, inside one `enqueue` step, the service MUST scan every non-archived board for cards with `assigneeSessionId === event.session.id` and `columnId === 'running'`; for `turn-finished` and `turn-failed` the scan MUST also accept cards with `columnId === 'blocked'` and `awaitingInput` set, cards with `columnId === 'review'` and `assigneeSessionId === event.session.id`, and cards with `goalJudgeSessionId === event.session.id`. The session id MUST be the only key: `assigneeProjectId` and `event.project.directory` MUST NOT be compared. Zero matches MUST be ignored without a log. More than one match, on one board or across boards, MUST be ignored with `console.error` and nothing MUST be moved. A single running match with `goal === true` whose `assigneeSessionId` is the event session MUST NOT request review, MUST NOT block, and MUST NOT nudge. For `turn-finished` on that worker with `content.reply` a string and `reply.trim() !== ''`, the service MUST set `goalAwaitingJudge: true` and `goalPendingReply` to that reply verbatim, MUST leave `columnId` and `assigneeSessionId` unchanged, and MUST wake a claim pass. A reply that is missing, not a string, or blank MUST leave that goal card unchanged. `turn-failed`, `question-asked`, and `permission-asked` on that goal worker MUST leave the card unchanged. A `goalJudgeSessionId` match MUST NOT use the worker review plan.

#### Scenario: Card on a non-default board is found

- **WHEN** card `c1` is `running` with `assigneeSessionId: 'ses-1'` on board `ops` and `turn-finished` arrives for `ses-1` with a non-blank reply
- **THEN** `c1` moves to `review` on board `ops`

#### Scenario: Project fields are not compared

- **WHEN** card `c1` is `running` with `assigneeSessionId: 'ses-1'` and `assigneeProjectId: 'p1'` and the event carries `project.directory: '/other'`
- **THEN** `c1` still moves

#### Scenario: Archived board is not scanned

- **WHEN** the only card with `assigneeSessionId: 'ses-1'` is `running` on an archived board
- **THEN** the event is ignored and the board is unchanged

#### Scenario: Subagent session is ignored silently

- **WHEN** a `turn-finished` event has `session.parentId: 'ses-0'`
- **THEN** no card moves, no log line is written, and the answer is 200 `{ ok: true }`

#### Scenario: Other event types are ignored silently

- **WHEN** a `turn-started` event arrives for a matching `running` card
- **THEN** nothing is written, no log line is written, and the answer is 200 `{ ok: true }`

#### Scenario: Goal worker turn-finished marks a judge

- **WHEN** a `running` card with `goal === true` and `assigneeSessionId: 'ses-1'` receives `turn-finished` with `reply: 'shipped'`
- **THEN** the card stays `running` with `assigneeSessionId: 'ses-1'`, `goalAwaitingJudge` is true, `goalPendingReply` is `shipped`, and the answer is 200 `{ ok: true }`

#### Scenario: Goal worker failure and ask events stay ignored

- **WHEN** a `running` goal card receives `turn-failed`, `question-asked`, or `permission-asked` for its worker session
- **THEN** the card stays `running` unchanged and the answer is 200 `{ ok: true }`

#### Scenario: Blank goal reply does not mark a judge

- **WHEN** a `running` goal card receives `turn-finished` with `reply: '   '`
- **THEN** the card omits `goalAwaitingJudge` and `goalPendingReply`

#### Scenario: Goal card is untouched for both events

- **WHEN** a `running` card with `goal === true` receives `turn-finished` or `turn-failed` for its session
- **THEN** `turn-failed` leaves the card in `running` unchanged. A non-blank `turn-finished` sets `goalAwaitingJudge` and `goalPendingReply`, keeps the column and `assigneeSessionId`, and the answer is 200 `{ ok: true }`

#### Scenario: Goal card is untouched for ask events

- **WHEN** a `running` card with `goal === true` receives `question-asked` or `permission-asked` for its session
- **THEN** the card stays in `running` unchanged and the answer is 200 `{ ok: true }`

#### Scenario: Card not in running is ignored

- **WHEN** `turn-finished` arrives for a session whose card is already in `review`, `done`, `ready`, or in `blocked` without `awaitingInput`, and that session id is not `assigneeSessionId` on a `review` card and is not `goalJudgeSessionId`
- **THEN** nothing is written and no `board-changed` is emitted

#### Scenario: Ask event ignores a card that is not running

- **WHEN** `question-asked` or `permission-asked` arrives for a session whose card is in `blocked`, `review`, `done`, or `ready`
- **THEN** nothing is written and no `board-changed` is emitted

#### Scenario: Waiting-input blocked card is found by a terminal event

- **WHEN** card `c1` is `blocked` with `awaitingInput: 'question'` and `assigneeSessionId: 'ses-1'` and `turn-finished` arrives for `ses-1`
- **THEN** `c1` is matched

#### Scenario: Ambiguous session id on one board moves nothing

- **WHEN** two matching cards on one board share `assigneeSessionId: 'ses-1'` and an event arrives for `ses-1`
- **THEN** neither card moves, `console.error` is called, and the answer is 200 `{ ok: true }`

#### Scenario: Ambiguous session id across boards moves nothing

- **WHEN** one matching card on board `a` and one on board `b` share `assigneeSessionId: 'ses-1'` and an event arrives for `ses-1`
- **THEN** neither card moves, `console.error` is called, and the answer is 200 `{ ok: true }`

### Requirement: turn-finished moves the card to Review or Blocked

For a matched running card, before applying review or block, the service MUST run a stop-nudge loop when the turn did not already end via a terminal kanban tool on this attempt: send a stop-nudge message to the session (content naming `kanban_complete`, `kanban_request_review`, `kanban_block`) and await a further terminal turn or tool-driven column leave, up to `board.nudgeMaxAttempts` (default `5`). Only after the nudge budget is exhausted MUST the living review/block rules apply:

For a matched card after nudges are exhausted (or when a terminal tool already moved the card), `turn-finished` with `content.reply` a string and `content.reply.trim() !== ''` MUST apply `requestReview` with `summary` equal to `content.reply` verbatim; the reply is the worker's report and therefore lands in the card's `workReport`, never in `reviewSummary`. Parent openness MUST NOT block this path. `turn-finished` with a string reply where `reply.trim() === ''` MUST apply `blockCard` with `blockType: 'needs_input'` and `reason` equal to the exported constant `EMPTY_REPLY_REASON`, whose text is `Agent finished its turn with an empty reply`. `turn-finished` without `content`, or with a non-string `reply`, MUST be ignored with `console.error`: absent content means no transcript grant and MUST NOT be treated as an empty reply. No truncation is applied to `reply`; when `replyTruncated` is true the stored text is the delivered text with no added marker. Successful leave-running via this path MUST omit `assigneeSessionId` per `board-dispatcher`.

#### Scenario: Non-blank reply moves to Review with the reply as summary

- **WHEN** a `running` card with session `ses-1` receives `turn-finished` with `reply: 'Done. All tests pass.'` after the stop-nudge budget is exhausted without a terminal tool
- **THEN** the card is in `review`, `workReport` equals `Done. All tests pass.`, `reviewSummary` is absent, its open run attempt is closed as `abandoned` with that summary, `assigneeSessionId` is omitted, and one `board-changed` is emitted

#### Scenario: Blank reply moves to Blocked with the empty-reply text

- **WHEN** a `running` card receives `turn-finished` with `reply: '   '` after the stop-nudge budget is exhausted
- **THEN** the card is in `blocked` with `blockType: 'needs_input'` and `blockReason: 'Agent finished its turn with an empty reply'`, and its open run attempt is closed as `blocked`

#### Scenario: Missing content is ignored, not blocked

- **WHEN** `turn-finished` arrives for a matching `running` card with no `content`, or with a non-string `reply`
- **THEN** the card stays in `running`, `console.error` is called, and the answer is 200 `{ ok: true }`

#### Scenario: Truncated reply round-trips unchanged

- **WHEN** `turn-finished` carries `reply` of 64000 characters with `replyTruncated: true` after the stop-nudge budget is exhausted
- **THEN** after the write and a reload of the catalog `workReport.length === 64000`, equals the delivered text, and has no added marker

#### Scenario: Non-blank reply after nudge budget moves to Review

- **WHEN** a `running` card with session `ses-1` and `nudgeMaxAttempts: 1` already consumed its stop nudge without a terminal tool, then receives `turn-finished` with `reply: 'Done. All tests pass.'`
- **THEN** the card is in `review`, `workReport` equals `Done. All tests pass.`, `assigneeSessionId` is omitted, and one `board-changed` is emitted

#### Scenario: Stop nudge is sent before first forced review

- **WHEN** a `running` card with `nudgeMaxAttempts: 5` receives `turn-finished` with a non-blank reply and no prior stop nudge on this attempt
- **THEN** the service sends one stop-nudge to the session, the card stays `running`, and review is not applied yet

#### Scenario: Blank reply after nudge budget blocks

- **WHEN** nudge budget is exhausted and `turn-finished` arrives with `reply: '   '`
- **THEN** the card is in `blocked` with `blockType: 'needs_input'` and `blockReason: 'Agent finished its turn with an empty reply'`

### Requirement: turn-failed moves the card to Blocked

For a matched running card, when session control is present the service MUST first send a recovery nudge up to `board.nudgeMaxAttempts` (default `5`) across failures on the open attempt. When session control is absent, no nudge is sent. Only after the nudge budget is exhausted, or when no nudge is sent, MUST the failure count as one unified dispatch failure per `board-dispatcher`. When `dispatchFailureLimit` is unset, the service MUST then apply `blockCard` with `blockType: 'needs_input'` and MUST leave `dispatchFailureCount` omitted. When the limit is set and the incremented count is still below the limit, the service MUST return the card to `ready`, close the open attempt as `abandoned` without a summary, omit `assigneeSessionId`, store the count, best-effort stop the session, and enqueue a claim pass, and MUST NOT `blockCard`. When the incremented count is greater than or equal to the limit, the service MUST `blockCard` with `blockType: 'needs_input'` and the reason below, and MUST omit `assigneeSessionId`.

When applying the block, when `content.error` is an object with string `type` and `message`, `reason` MUST be `Agent turn failed: ` followed by the non-blank trimmed values of `type` and `message` joined with `: `; when both are blank, or when `content` or `content.error` is absent or malformed, `reason` MUST equal the exported constant `TURN_FAILED_REASON`, whose text is `Agent turn failed`. `turn-failed` MUST NOT branch on open parents. A plan MUST NEVER produce a blank `reason` or `summary`. No truncation is applied to `error.message`. Leave-running MUST omit `assigneeSessionId`. There is no retryable-error classification: every failure consumes the same nudge budget. A `turn-failed` that is still inside the nudge budget MUST NOT increment `dispatchFailureCount`.

A `running` card whose session never delivers this event because the host reports the session gone is reclaimed by the poller and service start per `board-dispatcher`, not by this route.

#### Scenario: Failed turn blocks with type and message

- **WHEN** `dispatchFailureLimit` is unset and a `running` card receives `turn-failed` with `error: { type: 'ProviderError', message: 'rate limited' }` after the recovery nudge budget is exhausted
- **THEN** the card is in `blocked` with `blockType: 'needs_input'` and `blockReason: 'Agent turn failed: ProviderError: rate limited'` and `dispatchFailureCount` is omitted

#### Scenario: Blank message keeps only the type

- **WHEN** `dispatchFailureLimit` is unset and `turn-failed` carries `error: { type: 'Abort', message: '  ' }` after the recovery nudge budget is exhausted
- **THEN** `blockReason` equals `Agent turn failed: Abort`

#### Scenario: Blank type keeps only the message

- **WHEN** `dispatchFailureLimit` is unset and `turn-failed` carries `error: { type: ' ', message: 'x' }` after the recovery nudge budget is exhausted
- **THEN** `blockReason` equals `Agent turn failed: x`

#### Scenario: Missing or malformed error uses the constant text

- **WHEN** `dispatchFailureLimit` is unset and `turn-failed` arrives with no usable error fields after the recovery nudge budget is exhausted
- **THEN** `blockReason` equals `Agent turn failed`

#### Scenario: Failed turn with open parents still blocks with the failure text

- **WHEN** `dispatchFailureLimit` is unset and a `running` card with an open direct parent receives `turn-failed` with `error: { type: 'E', message: 'm' }` after the recovery nudge budget is exhausted
- **THEN** the card is in `blocked` with `blockReason: 'Agent turn failed: E: m'`

#### Scenario: Recovery nudge before first block

- **WHEN** a `running` card with `nudgeMaxAttempts: 5` and zero prior recovery nudges on the attempt receives `turn-failed`
- **THEN** the service sends one recovery nudge, the card stays `running`, and `blockCard` is not applied yet and `dispatchFailureCount` stays omitted

#### Scenario: Failed turn after nudge budget blocks with type and message

- **WHEN** `dispatchFailureLimit` is unset, nudge budget is exhausted, and a `running` card receives `turn-failed` with `error: { type: 'ProviderError', message: 'rate limited' }`
- **THEN** the card is in `blocked` with `blockType: 'needs_input'`, `blockReason: 'Agent turn failed: ProviderError: rate limited'`, and `assigneeSessionId` omitted

#### Scenario: Missing or malformed error uses the constant text after budget

- **WHEN** `dispatchFailureLimit` is unset, nudge budget is exhausted, and `turn-failed` arrives with no usable error fields
- **THEN** `blockReason` equals `Agent turn failed`

#### Scenario: Under the limit the card returns to ready

- **WHEN** `dispatchFailureLimit` is 2, session control is absent, and the first `turn-failed` arrives with `error: { type: 'ProviderError', message: 'rate limited' }`
- **THEN** the card is `ready` with `dispatchFailureCount` 1, `assigneeSessionId` omitted, and `blockReason` absent

#### Scenario: The next failure reaches blocked without an unblock

- **WHEN** the card from the previous scenario is claimed again and a second `turn-failed` arrives with the same error and no unblock call
- **THEN** the card is `blocked` with `blockReason: 'Agent turn failed: ProviderError: rate limited'`

### Requirement: One write, one emit, session pin kept

A successful forced review/block after nudge exhaustion MUST write the board document once and emit exactly one `kanban-flow.board-changed`. The wake after the write is specified in `board-dispatcher`. The route MUST NOT await the dispatcher pass: it answers as soon as the write and emit finished. The moved card MUST omit `assigneeSessionId`. While a stop/recovery nudge is in flight and the card remains `running`, the session id MUST remain so further turn events match.

#### Scenario: One write and one emit

- **WHEN** a `running` card moves to `review` through this route after nudge exhaustion
- **THEN** `writeFile` for the board document is called once (via the atomic writer) and `emit` is called once with topic `kanban-flow.board-changed`

#### Scenario: Dispatcher work does not delay the answer

- **WHEN** the dispatcher pass started by the wake blocks on a pending host session start
- **THEN** the route has already answered 200 `{ ok: true }` (the test races the answer against the pending start, then releases the start and calls `flushDispatcherPasses`)

#### Scenario: Pin survives and a later event is ignored

- **WHEN** a card moved to `review` by this route omits `assigneeSessionId` and another `turn-finished` arrives for the old session id
- **THEN** the second event is ignored because no running card matches that session

### Requirement: Handler is timer-free and delivery limits are host contract

`src/service/app.ts` and `src/service/sessionEvents.ts` MUST contain no `setTimeout`, `setInterval`, or retry loop for this route. `src/service/sessionEvents.ts` MUST NOT import `node:fs`, MUST NOT contain `writeFile` or `writeDocument`, and MUST contain none of `startSession`, `openSession`, `listSessions`, `onSessions`, `listProjects`, `listWorktrees`, `host.generate` (including comments and constant names). The following delivery facts come from the host contract, are not configured here, and are accepted: delivery is at-most-once with no persistence; a user-stopped turn emits nothing; a very fast first turn can end before `startCardSession` commits the session id and is then ignored; sessions in isolated spaces are not delivered; the host allows 10 s per delivery and mutes all service events for 30 s after any non-200 or `ok: false` answer, and the first event after a service start also runs the catalog orphan-GC pass inside that budget; every finished turn of a multi-turn session moves a `running` card; the first committed command wins against the agent's own in-flight `kanban_*` call; Review does not raise the unread badge and a badge is recomputed only while a panel is mounted (auto moves made with no panel mounted are cleared by the next mount's clear protocol and raise no badge). The session events route MUST NOT introduce a timer, retry, catch-up sweep, or unmatched-event registry. The only timer of waiting-input resume lives in `src/service/waitingInputPoller.ts` per `waiting-input-session-resume`.

#### Scenario: Source scan finds no timers

- **WHEN** `src/service/app.ts` and `src/service/sessionEvents.ts` are scanned
- **THEN** neither contains `setTimeout` or `setInterval`

#### Scenario: Source scan keeps sessionEvents.ts pure

- **WHEN** `src/service/sessionEvents.ts` is scanned including comments
- **THEN** it has no `node:fs` import, no `writeFile` or `writeDocument` identifier, and none of the banned session-API identifiers

### Requirement: Review agent turn does not request review

When the only match is a `review` card whose `assigneeSessionId` is the event session, `turn-finished` MUST set `lastTurnFinishedAtIso` to the event timestamp and MUST NOT clear `assigneeSessionId`, MUST NOT omit an open claim by finishing the turn, and MUST NOT stop the session. It MUST NOT move the card to `done` and MUST NOT increment `dispatchFailureCount`. When the waiting-input poller later observes that same review session as `idle` and the card already has `lastTurnFinishedAtIso`, the service MUST call `finishReviewAgentTurn` (clear `assigneeSessionId` and omit `reviewAgentPending` / `lastTurnFinishedAtIso`) and best-effort stop the session. `turn-failed` MUST use the shared `dispatchFailureLimit` path used for triage `turn-failed`. The answer MUST be 200 `{ ok: true }`.

#### Scenario: Review turn-finished only stamps the card

- **WHEN** a `review` card has `assigneeSessionId: 'rev-1'` and `turn-finished` arrives for `rev-1` with a non-blank reply
- **THEN** the card stays in `review`, `assigneeSessionId` remains `rev-1`, `lastTurnFinishedAtIso` is set, and `dispatchFailureCount` is unchanged

#### Scenario: Review idle after turn-finished clears the claim

- **WHEN** that card has `lastTurnFinishedAtIso` set, `waitingInputPollSeconds` is set, and the poller reads `sessions.status` as `idle` for `rev-1`
- **THEN** `assigneeSessionId` is omitted, `lastTurnFinishedAtIso` is omitted, and the session is stopped
