## MODIFIED Requirements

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
