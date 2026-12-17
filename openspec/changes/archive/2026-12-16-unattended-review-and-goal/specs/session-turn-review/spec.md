## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Review agent turn does not request review

When the only match is a `review` card whose `assigneeSessionId` is the event session, `turn-finished` MUST clear that session and MUST omit `reviewAgentPending`. It MUST NOT move the card to `done` and MUST NOT increment `dispatchFailureCount`. `turn-failed` MUST use the shared `dispatchFailureLimit` path used for triage `turn-failed`. The answer MUST be 200 `{ ok: true }`.

#### Scenario: Review agent finish leaves the card in review

- **WHEN** a `review` card has `assigneeSessionId: 'rev-1'` and `turn-finished` arrives for `rev-1` with a non-blank reply
- **THEN** the card stays in `review`, `assigneeSessionId` is omitted, and `dispatchFailureCount` is unchanged
