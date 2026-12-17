## MODIFIED Requirements

### Requirement: Manifest subscribes the service to terminal turn events

The manifest contract (`sessionEvents: { events: ['turn-finished', 'turn-failed', 'permission-asked', 'question-asked'], content: true }`, `sessionControl: { content: true }`, unchanged `capabilities`) is stated in `board-service`. For this capability `openchamber.engines.openchamber` MUST equal `>=2.8.0`.

#### Scenario: Manifest parses with sessionEvents under the SDK parser

- **WHEN** `package.json` is parsed by the SDK manifest parser
- **THEN** parsing succeeds, `toPublicSessionEvents` returns `{ events: ['turn-finished','turn-failed','permission-asked','question-asked'], content: true }`, and `requestedGuestCapabilities(contributes)` includes `transcript` and `sessionControl`

#### Scenario: Engines floor is asserted

- **WHEN** `package.json` `openchamber.engines.openchamber` is read
- **THEN** it equals `>=2.8.0`

### Requirement: Card lookup by session id

For a valid event the route MUST check, in this order: event type, `session.parentId`, then card lookup. An event type other than `turn-finished`, `turn-failed`, `question-asked`, or `permission-asked` MUST be ignored without a log. An event with `session.parentId !== null` MUST be ignored without a log. Then, inside one `enqueue` step, the service MUST scan every non-archived board for cards with `assigneeSessionId === event.session.id` and `columnId === 'running'`; for `turn-finished` and `turn-failed` the scan MUST also accept cards with `columnId === 'blocked'` and `awaitingInput` set. The session id MUST be the only key: `assigneeProjectId` and `event.project.directory` MUST NOT be compared. Zero matches MUST be ignored without a log. More than one match, on one board or across boards, MUST be ignored with `console.error` and nothing MUST be moved. A single match with `goal === true` MUST be ignored for every handled event type.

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

#### Scenario: Goal card is untouched for ask events

- **WHEN** a `running` card with `goal === true` receives `question-asked` or `permission-asked` for its session
- **THEN** the card stays in `running` unchanged and the answer is 200 `{ ok: true }`

#### Scenario: Card not in running is ignored

- **WHEN** `turn-finished` arrives for a session whose card is already in `review`, `done`, `ready`, or in `blocked` without `awaitingInput`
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

### Requirement: Handler is timer-free and delivery limits are host contract

`src/service/app.ts` and `src/service/sessionEvents.ts` MUST contain no `setTimeout`, `setInterval`, or retry loop for this route. `src/service/sessionEvents.ts` MUST NOT import `node:fs`, MUST NOT contain `writeFile` or `writeDocument`, and MUST contain none of `startSession`, `openSession`, `listSessions`, `onSessions`, `listProjects`, `listWorktrees`, `host.generate` (including comments and constant names). The following delivery facts come from the host contract, are not configured here, and are accepted: delivery is at-most-once with no persistence; a user-stopped turn emits nothing; a very fast first turn can end before `startCardSession` commits the session id and is then ignored; sessions in isolated spaces are not delivered; the host allows 10 s per delivery and mutes all service events for 30 s after any non-200 or `ok: false` answer, and the first event after a service start also runs the catalog orphan-GC pass inside that budget; every finished turn of a multi-turn session moves a `running` card; the first committed command wins against the agent's own in-flight `kanban_*` call; Review does not raise the unread badge and a badge is recomputed only while a panel is mounted (auto moves made with no panel mounted are cleared by the next mount's clear protocol and raise no badge). The session events route MUST NOT introduce a timer, retry, catch-up sweep, or unmatched-event registry. The only timer of waiting-input resume lives in `src/service/waitingInputPoller.ts` per `waiting-input-session-resume`.

#### Scenario: Source scan finds no timers

- **WHEN** `src/service/app.ts` and `src/service/sessionEvents.ts` are scanned
- **THEN** neither contains `setTimeout` or `setInterval`

#### Scenario: Source scan keeps sessionEvents.ts pure

- **WHEN** `src/service/sessionEvents.ts` is scanned including comments
- **THEN** it has no `node:fs` import, no `writeFile` or `writeDocument` identifier, and none of the banned session-API identifiers
