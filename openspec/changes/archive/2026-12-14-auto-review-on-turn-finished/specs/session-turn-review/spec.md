## ADDED Requirements

### Requirement: Manifest subscribes the service to terminal turn events

The manifest contract (`sessionEvents: { events: ['turn-finished', 'turn-failed'], content: true }`, `sessionControl: { content: true }`, unchanged `capabilities`) is stated in `board-service`. For this capability `openchamber.engines.openchamber` MUST equal `>=2.8.0`.

#### Scenario: Manifest parses with sessionEvents under the SDK parser

- **WHEN** `package.json` is parsed by the SDK manifest parser
- **THEN** parsing succeeds, `toPublicSessionEvents` returns `{ events: ['turn-finished','turn-failed'], content: true }`, and `requestedGuestCapabilities(contributes)` includes `transcript` and `sessionControl`

#### Scenario: Engines floor is asserted

- **WHEN** `package.json` `openchamber.engines.openchamber` is read
- **THEN** it equals `>=2.8.0`

### Requirement: Session events route receives host turn events

The service MUST handle `POST` at the SDK constant `SESSION_EVENTS_PATH` (`/session-events`, no `/v1` prefix because the host contract fixes it) behind the same Bearer check as every other route (401 first). A body for which `parseSessionEvent` returns `undefined` (absent body, `null`, non-object, or `readSessionEventRequest` returning `null`, including a `content.type` that differs from `event.type`) MUST answer HTTP 400. Every HTTP 200 answer body MUST be exactly `{ ok: true }` or `{ ok: false, error }` with no other keys, where `error` is cut with `.slice(0, SESSION_EVENT_ERROR_MAX)` (a host-contract limit, not configured here). `{ ok: false, error }` MUST be used only when `openCatalog()` rejects for any reason or `writeDocument` rejects. All other outcomes, including every ignore, a missing board document, an unexpected domain throw (logged, nothing written), and a failed `emit` after a committed write (logged), MUST answer 200 `{ ok: true }`. Logs from this route MUST NEVER contain `content.reply` or `content.error.message`; they MAY contain `event.id`, `session.id`, and the `Error.message` of a failed domain call, catalog read, write, or emit. `APPLY_TYPES` MUST NOT change (37 entries in code) and the route MUST NOT use `apply()`.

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

- **WHEN** `openCatalog()` rejects with a 5000-character message while handling a valid event
- **THEN** the answer is 200 `{ ok: false, error }` with `error.length === SESSION_EVENT_ERROR_MAX` and nothing is written

#### Scenario: Write failure answers ok false

- **WHEN** `writeDocument` rejects after a planned command succeeded
- **THEN** the answer is 200 `{ ok: false, error }`, no `board-changed` is emitted, and no dispatcher pass starts a waiting ready card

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

For a valid event the route MUST check, in this order: event type, `session.parentId`, then card lookup. An event type other than `turn-finished` / `turn-failed` MUST be ignored without a log. An event with `session.parentId !== null` MUST be ignored without a log. Then, inside one `enqueue` step, the service MUST scan every non-archived board for cards with `columnId === 'running'` and `assigneeSessionId === event.session.id`. The session id MUST be the only key: `assigneeProjectId` and `event.project.directory` MUST NOT be compared. Zero matches MUST be ignored without a log. More than one match, on one board or across boards, MUST be ignored with `console.error` and nothing MUST be moved. A single match with `goal === true` MUST be ignored for both event types.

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

#### Scenario: Goal card is untouched for both events

- **WHEN** a `running` card with `goal === true` receives `turn-finished` or `turn-failed` for its session
- **THEN** the card stays in `running` unchanged and the answer is 200 `{ ok: true }`

#### Scenario: Card not in running is ignored

- **WHEN** `turn-finished` arrives for a session whose card is already in `review`, `done`, `blocked`, or `ready`
- **THEN** nothing is written and no `board-changed` is emitted

#### Scenario: Ambiguous session id on one board moves nothing

- **WHEN** two `running` cards on one board share `assigneeSessionId: 'ses-1'` and an event arrives for `ses-1`
- **THEN** neither card moves, `console.error` is called, and the answer is 200 `{ ok: true }`

#### Scenario: Ambiguous session id across boards moves nothing

- **WHEN** one `running` card on board `a` and one on board `b` share `assigneeSessionId: 'ses-1'` and an event arrives for `ses-1`
- **THEN** neither card moves, `console.error` is called, and the answer is 200 `{ ok: true }`

### Requirement: turn-finished moves the card to Review or Blocked

For a matched card, `turn-finished` with `content.reply` a string and `content.reply.trim() !== ''` MUST apply `requestReview` with `summary` equal to `content.reply` verbatim, unless `openParentsOf(board, card.id).length > 0`. In that case, with no catch-and-retry, it MUST apply `blockCard` with `blockType: 'needs_input'` and `reason` equal to `Cannot move card to Review while direct parents are open: ` followed by each open parent as `"<title>" (<id>)` joined with `, `. `turn-finished` with a string reply where `reply.trim() === ''` MUST apply `blockCard` with `blockType: 'needs_input'` and `reason` equal to the exported constant `EMPTY_REPLY_REASON`, whose text is `Agent finished its turn with an empty reply`. `turn-finished` without `content`, or with a non-string `reply`, MUST be ignored with `console.error`: absent content means no transcript grant and MUST NOT be treated as an empty reply. No truncation is applied to `reply`; when `replyTruncated` is true the stored text is the delivered text with no added marker.

#### Scenario: Non-blank reply moves to Review with the reply as summary

- **WHEN** a `running` card with session `ses-1` and no open parents receives `turn-finished` with `reply: 'Done. All tests pass.'`
- **THEN** the card is in `review`, `reviewSummary` equals `Done. All tests pass.`, its open run attempt is closed as `abandoned` with that summary, and one `board-changed` is emitted

#### Scenario: Blank reply moves to Blocked with the empty-reply text

- **WHEN** a `running` card receives `turn-finished` with `reply: '   '`
- **THEN** the card is in `blocked` with `blockType: 'needs_input'` and `blockReason: 'Agent finished its turn with an empty reply'`, and its open run attempt is closed as `blocked`

#### Scenario: Open direct parent blocks instead of reviewing

- **WHEN** a `running` card has a direct parent `p` titled `Parent` in `todo` and receives `turn-finished` with a non-blank reply
- **THEN** `requestReview` is not applied, the card is in `blocked` with `blockReason: 'Cannot move card to Review while direct parents are open: "Parent" (p)'`, and exactly one write and one `board-changed` occur

#### Scenario: Missing content is ignored, not blocked

- **WHEN** `turn-finished` arrives for a matching `running` card with no `content`, or with a non-string `reply`
- **THEN** the card stays in `running`, `console.error` is called, and the answer is 200 `{ ok: true }`

#### Scenario: Truncated reply round-trips unchanged

- **WHEN** `turn-finished` carries `reply` of 64000 characters with `replyTruncated: true`
- **THEN** after the write and a reload of the catalog `reviewSummary.length === 64000`, equals the delivered text, and has no added marker

### Requirement: turn-failed moves the card to Blocked

For a matched card, `turn-failed` MUST apply `blockCard` with `blockType: 'needs_input'`. When `content.error` is an object with string `type` and `message`, `reason` MUST be `Agent turn failed: ` followed by the non-blank trimmed values of `type` and `message` joined with `: `; when both are blank, or when `content` or `content.error` is absent or malformed, `reason` MUST equal the exported constant `TURN_FAILED_REASON`, whose text is `Agent turn failed`. `turn-failed` MUST NOT branch on open parents. A plan MUST NEVER produce a blank `reason` or `summary`. No truncation is applied to `error.message`.

#### Scenario: Failed turn blocks with type and message

- **WHEN** a `running` card receives `turn-failed` with `error: { type: 'ProviderError', message: 'rate limited' }`
- **THEN** the card is in `blocked` with `blockType: 'needs_input'` and `blockReason: 'Agent turn failed: ProviderError: rate limited'`

#### Scenario: Blank message keeps only the type

- **WHEN** `turn-failed` carries `error: { type: 'Abort', message: '  ' }`
- **THEN** `blockReason` equals `Agent turn failed: Abort`

#### Scenario: Blank type keeps only the message

- **WHEN** `turn-failed` carries `error: { type: ' ', message: 'x' }`
- **THEN** `blockReason` equals `Agent turn failed: x`

#### Scenario: Missing or malformed error uses the constant text

- **WHEN** `turn-failed` arrives with no `content`, or with `content.error` not an object with string fields, or with both fields blank
- **THEN** `blockReason` equals `Agent turn failed`

#### Scenario: Failed turn with open parents still blocks with the failure text

- **WHEN** a `running` card with an open direct parent receives `turn-failed` with `error: { type: 'E', message: 'm' }`
- **THEN** the card is in `blocked` with `blockReason: 'Agent turn failed: E: m'`

### Requirement: Same-reason repeat lands in Triage

The service MUST NOT add special handling for repeated block reasons: `blockCard` rules in `block-unblock` apply unchanged, so a block whose `reason` equals the card's stored `blockReason` while `blockRetryCount >= 1` lands the card in `triage`.

#### Scenario: Second empty-reply block routes to Triage

- **WHEN** a `running` card already has `blockRetryCount: 1` and `blockReason: 'Agent finished its turn with an empty reply'` and receives `turn-finished` with a blank reply
- **THEN** the card is in `triage`, the `card.blocked` event has `destination: 'triage'`, and the `card.moved` event has `toColumnId: 'triage'`

### Requirement: One write, one emit, session pin kept

A successful move MUST write the board document once and emit exactly one `kanban-flow.board-changed` (the one-emit scenarios use an already migrated catalog). The wake after the write is specified in `board-dispatcher`. The route MUST NOT await the dispatcher pass: it answers as soon as the write and emit finished. The moved card MUST keep `assigneeSessionId`.

#### Scenario: One write and one emit

- **WHEN** a `running` card moves to `review` through this route
- **THEN** `writeFile` for the board document is called once and `emit` is called once with topic `kanban-flow.board-changed`

#### Scenario: Dispatcher work does not delay the answer

- **WHEN** the dispatcher pass started by the wake blocks on a pending host session start
- **THEN** the route has already answered 200 `{ ok: true }` (the test races the answer against the pending start, then releases the start and calls `flushDispatcherPasses`)

#### Scenario: Pin survives and a later event is ignored

- **WHEN** a card moved to `review` by this route still has `assigneeSessionId: 'ses-1'` and another `turn-finished` arrives for `ses-1`
- **THEN** the second event is ignored because the card is not `running`

### Requirement: Handler is timer-free and delivery limits are host contract

`src/service/app.ts` and `src/service/sessionEvents.ts` MUST contain no `setTimeout`, `setInterval`, or retry loop for this route. `src/service/sessionEvents.ts` MUST NOT import `node:fs`, MUST NOT contain `writeFile` or `writeDocument`, and MUST contain none of `startSession`, `openSession`, `listSessions`, `onSessions`, `listProjects`, `listWorktrees`, `host.generate` (including comments and constant names). The following delivery facts come from the host contract, are not configured here, and are accepted: delivery is at-most-once with no persistence; a user-stopped turn emits nothing; a very fast first turn can end before `startCardSession` commits the session id and is then ignored; sessions in isolated spaces are not delivered; the host allows 10 s per delivery and mutes all service events for 30 s after any non-200 or `ok: false` answer, and the first event after a service start also runs the catalog orphan-GC pass inside that budget; every finished turn of a multi-turn session moves a `running` card; the first committed command wins against the agent's own in-flight `kanban_*` call; Review does not raise the unread badge and a badge is recomputed only while a panel is mounted (auto moves made with no panel mounted are cleared by the next mount's clear protocol and raise no badge). This capability MUST NOT introduce a timer, retry, catch-up sweep, or unmatched-event registry.

#### Scenario: Source scan finds no timers

- **WHEN** `src/service/app.ts` and `src/service/sessionEvents.ts` are scanned
- **THEN** neither contains `setTimeout` or `setInterval`

#### Scenario: Source scan keeps sessionEvents.ts pure

- **WHEN** `src/service/sessionEvents.ts` is scanned including comments
- **THEN** it has no `node:fs` import, no `writeFile` or `writeDocument` identifier, and none of the banned session-API identifiers
