## MODIFIED Requirements

### Requirement: turn-finished moves the card to Review or Blocked

For a matched running card, before applying review or block, the service MUST run a stop-nudge loop when the turn did not already end via a terminal kanban tool on this attempt: send a stop-nudge message to the session (content naming `kanban_complete`, `kanban_request_review`, `kanban_block`) and await a further terminal turn or tool-driven column leave, up to `board.nudgeMaxAttempts` (default `5`). Only after the nudge budget is exhausted MUST the living review/block rules apply:

For a matched card after nudges are exhausted (or when a terminal tool already moved the card), `turn-finished` with `content.reply` a string and `content.reply.trim() !== ''` MUST apply `requestReview` with `summary` equal to `content.reply` verbatim, unless `openParentsOf(board, card.id).length > 0`; the reply is the worker's report and therefore lands in the card's `workReport`, never in `reviewSummary`. In that case, with no catch-and-retry, it MUST apply `blockCard` with `blockType: 'needs_input'` and `reason` equal to `Cannot move card to Review while direct parents are open: ` followed by each open parent as `"<title>" (<id>)` joined with `, `. `turn-finished` with a string reply where `reply.trim() === ''` MUST apply `blockCard` with `blockType: 'needs_input'` and `reason` equal to the exported constant `EMPTY_REPLY_REASON`, whose text is `Agent finished its turn with an empty reply`. `turn-finished` without `content`, or with a non-string `reply`, MUST be ignored with `console.error`: absent content means no transcript grant and MUST NOT be treated as an empty reply. No truncation is applied to `reply`; when `replyTruncated` is true the stored text is the delivered text with no added marker. Successful leave-running via this path MUST omit `assigneeSessionId` per `board-dispatcher`.

#### Scenario: Non-blank reply moves to Review with the reply as summary

- **WHEN** a `running` card with session `ses-1` and no open parents receives `turn-finished` with `reply: 'Done. All tests pass.'` after the stop-nudge budget is exhausted without a terminal tool
- **THEN** the card is in `review`, `workReport` equals `Done. All tests pass.`, `reviewSummary` is absent, its open run attempt is closed as `abandoned` with that summary, `assigneeSessionId` is omitted, and one `board-changed` is emitted

#### Scenario: Blank reply moves to Blocked with the empty-reply text

- **WHEN** a `running` card receives `turn-finished` with `reply: '   '` after the stop-nudge budget is exhausted
- **THEN** the card is in `blocked` with `blockType: 'needs_input'` and `blockReason: 'Agent finished its turn with an empty reply'`, and its open run attempt is closed as `blocked`

#### Scenario: Open direct parent blocks instead of reviewing

- **WHEN** a `running` card has a direct parent `p` titled `Parent` in `todo` and receives `turn-finished` with a non-blank reply after the stop-nudge budget is exhausted
- **THEN** `requestReview` is not applied, the card is in `blocked` with `blockReason: 'Cannot move card to Review while direct parents are open: "Parent" (p)'`, and exactly one write and one `board-changed` occur

#### Scenario: Missing content is ignored, not blocked

- **WHEN** `turn-finished` arrives for a matching `running` card with no `content`, or with a non-string `reply`
- **THEN** the card stays in `running`, `console.error` is called, and the answer is 200 `{ ok: true }`

#### Scenario: Truncated reply round-trips unchanged

- **WHEN** `turn-finished` carries `reply` of 64000 characters with `replyTruncated: true` after the stop-nudge budget is exhausted
- **THEN** after the write and a reload of the catalog `workReport.length === 64000`, equals the delivered text, and has no added marker

#### Scenario: Non-blank reply after nudge budget moves to Review

- **WHEN** a `running` card with session `ses-1`, no open parents, and `nudgeMaxAttempts: 1` already consumed its stop nudge without a terminal tool, then receives `turn-finished` with `reply: 'Done. All tests pass.'`
- **THEN** the card is in `review`, `workReport` equals `Done. All tests pass.`, `assigneeSessionId` is omitted, and one `board-changed` is emitted

#### Scenario: Stop nudge is sent before first forced review

- **WHEN** a `running` card with `nudgeMaxAttempts: 5` receives `turn-finished` with a non-blank reply and no prior stop nudge on this attempt
- **THEN** the service sends one stop-nudge to the session, the card stays `running`, and review is not applied yet

#### Scenario: Blank reply after nudge budget blocks

- **WHEN** nudge budget is exhausted and `turn-finished` arrives with `reply: '   '`
- **THEN** the card is in `blocked` with `blockType: 'needs_input'` and `blockReason: 'Agent finished its turn with an empty reply'`

### Requirement: turn-failed moves the card to Blocked

For a matched running card, the service MUST first send a recovery nudge to the session up to `board.nudgeMaxAttempts` (default `5`) across failures on the open attempt. Only after the nudge budget is exhausted MUST it apply `blockCard` with `blockType: 'needs_input'`. When applying the block, when `content.error` is an object with string `type` and `message`, `reason` MUST be `Agent turn failed: ` followed by the non-blank trimmed values of `type` and `message` joined with `: `; when both are blank, or when `content` or `content.error` is absent or malformed, `reason` MUST equal the exported constant `TURN_FAILED_REASON`, whose text is `Agent turn failed`. `turn-failed` MUST NOT branch on open parents. A plan MUST NEVER produce a blank `reason` or `summary`. No truncation is applied to `error.message`. Leave-running MUST omit `assigneeSessionId`. There is no retryable-error classification: every failure consumes the same nudge budget.

#### Scenario: Failed turn blocks with type and message

- **WHEN** a `running` card receives `turn-failed` with `error: { type: 'ProviderError', message: 'rate limited' }` after the recovery nudge budget is exhausted
- **THEN** the card is in `blocked` with `blockType: 'needs_input'` and `blockReason: 'Agent turn failed: ProviderError: rate limited'`

#### Scenario: Blank message keeps only the type

- **WHEN** `turn-failed` carries `error: { type: 'Abort', message: '  ' }` after the recovery nudge budget is exhausted
- **THEN** `blockReason` equals `Agent turn failed: Abort`

#### Scenario: Blank type keeps only the message

- **WHEN** `turn-failed` carries `error: { type: ' ', message: 'x' }` after the recovery nudge budget is exhausted
- **THEN** `blockReason` equals `Agent turn failed: x`

#### Scenario: Missing or malformed error uses the constant text

- **WHEN** `turn-finished` arrives with no `content`, or with `content.error` not an object with string fields, or with both fields blank, after the recovery nudge budget is exhausted on a `turn-failed` event
- **THEN** `blockReason` equals `Agent turn failed`

#### Scenario: Failed turn with open parents still blocks with the failure text

- **WHEN** a `running` card with an open direct parent receives `turn-failed` with `error: { type: 'E', message: 'm' }` after the recovery nudge budget is exhausted
- **THEN** the card is in `blocked` with `blockReason: 'Agent turn failed: E: m'`

#### Scenario: Recovery nudge before first block

- **WHEN** a `running` card with `nudgeMaxAttempts: 5` and zero prior recovery nudges on the attempt receives `turn-failed`
- **THEN** the service sends one recovery nudge, the card stays `running`, and `blockCard` is not applied yet

#### Scenario: Failed turn after nudge budget blocks with type and message

- **WHEN** nudge budget is exhausted and a `running` card receives `turn-failed` with `error: { type: 'ProviderError', message: 'rate limited' }`
- **THEN** the card is in `blocked` with `blockType: 'needs_input'`, `blockReason: 'Agent turn failed: ProviderError: rate limited'`, and `assigneeSessionId` omitted

#### Scenario: Missing or malformed error uses the constant text after budget

- **WHEN** nudge budget is exhausted and `turn-failed` arrives with no usable error fields
- **THEN** `blockReason` equals `Agent turn failed`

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

## REMOVED Requirements

### Requirement: Same-reason repeat lands in Triage

**Reason:** Owner decision 10; `block-unblock` no longer routes same-reason blocks to triage.

**Migration:** Delete this requirement and its scenario; repeated empty-reply blocks stay in `blocked` and increment `blockRetryCount`.