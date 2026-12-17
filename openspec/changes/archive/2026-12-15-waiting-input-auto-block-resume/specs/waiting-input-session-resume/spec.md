## ADDED Requirements

### Requirement: Waiting-input marker on TaskCard

`TaskCard` MAY carry `awaitingInput?: 'question' | 'permission'`. It MUST be present only while `columnId === 'blocked'`; deserialization MUST throw `Invalid task record: malformed fields` for any other column or any other value, and serialization MUST omit it outside `blocked`. A card with the marker MUST also carry `blockType: 'needs_input'`. The marker MUST NOT write or change `blockReason` or `blockRetryCount`. Every exit from `blocked` (typed unblock, raw move to `triage`, `completeCard`, `resumeBlockedSession`) MUST clear the marker.

#### Scenario: Marker outside blocked is rejected

- **WHEN** stored JSON has `columnId: 'running'` and `awaitingInput: 'question'`
- **THEN** deserialization throws `Invalid task record: malformed fields`

#### Scenario: Unblock clears the marker

- **WHEN** `unblockCard` succeeds on a blocked card with `awaitingInput: 'permission'`
- **THEN** the resulting card omits `awaitingInput` and `blockType`

#### Scenario: Marker leaves block memory untouched

- **WHEN** `blockAwaitingInput` succeeds on a running card with `blockReason: 'r'` and `blockRetryCount: 2`
- **THEN** the blocked card still has `blockReason: 'r'` and `blockRetryCount: 2`

### Requirement: Domain function blockAwaitingInput

The domain MUST export `blockAwaitingInput(board, { id, kind, nowIso })` with `kind` one of `'question' | 'permission'`. It MUST validate in order: missing card → `Card not found: <id>`; blank `nowIso` → `Timestamp is required`; column not `running` → `Card must be in Running to await input`; blank or absent `assigneeSessionId` → `Card has no session to await input`. On success it MUST close the open run attempt (when present) with `outcome: 'blocked'`, `endedAtIso: nowIso`, and `summary` equal to `Waiting for user input: question` or `Waiting for user input: permission`; move the card to `blocked` with `blockType: 'needs_input'` and `awaitingInput: kind`; and preserve `assigneeProjectId`, `assigneeSessionId`, and prior `runAttempts`. It MUST NOT apply the same-reason Triage rule and MUST NOT touch `blockReason`, `blockRetryCount`, or `blockedFromReview`. Events MUST be `card.run_ended` (when an attempt closed), `card.awaiting_input` `{ kind, cardId, awaitingInput, timestamp }`, then `card.moved`.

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

The service MUST handle `question-asked` and `permission-asked` events. For a single matched running card with `goal !== true` and an event with `session.parentId === null`, it MUST apply `blockAwaitingInput` with kind `question` or `permission` respectively, using one write and one `kanban-flow.board-changed` emit. The dispatcher wake after the write MUST run as for other leaves of `running`. Unmatched sessions, goal cards, ambiguous matches, and subagent sessions MUST follow the lookup rules of `session-turn-review`. These commands MUST NOT be reachable through `POST /v1/apply`.

#### Scenario: Question event blocks the running card

- **WHEN** a running card with session `ses-1` receives `question-asked` for `ses-1`
- **THEN** the card is in `blocked` with `awaitingInput: 'question'` and the answer is 200 `{ ok: true }`

#### Scenario: Permission event blocks the running card

- **WHEN** a running card with session `ses-1` receives `permission-asked` for `ses-1`
- **THEN** the card is in `blocked` with `awaitingInput: 'permission'`

#### Scenario: Ask event for a goal card changes nothing

- **WHEN** a running card with `goal === true` receives `question-asked`
- **THEN** the card stays in `running`

#### Scenario: Freed slot wakes the dispatcher

- **WHEN** a running card is blocked by an ask event while a ready card waits and a slot becomes free
- **THEN** the dispatcher pass starts the ready card

### Requirement: Terminal turn event resumes a waiting-input card first

For `turn-finished` and `turn-failed`, a single matched card in `blocked` with `awaitingInput` MUST be planned as `resumeBlockedSession` followed by the existing review or block plan for that event, applied in one write with one emit. If the second step cannot be planned (for example a thrown domain error), nothing MUST be written.

#### Scenario: Finished turn after an answer lands in Review

- **WHEN** a blocked card with `awaitingInput: 'question'` and session `ses-1` receives `turn-finished` with a non-blank reply
- **THEN** the card is in `review`, its attempts end with a run opened by the resume and closed by the review, and one write and one emit occur

#### Scenario: Failed turn after an answer blocks with the failure text

- **WHEN** such a card receives `turn-failed` with `error: { type: 'E', message: 'm' }`
- **THEN** the card is in `blocked` without `awaitingInput`, with `blockReason: 'Agent turn failed: E: m'`

### Requirement: Status poller resumes cards whose session runs again

`src/service/waitingInputPoller.ts` MUST be the only module of this capability that owns a timer. For each non-archived board whose `waitingInputPollSeconds` is set, it MUST on every tick, inside the service `enqueue`, re-read the board and for each card in `blocked` with `awaitingInput` and `assigneeSessionId` read the host session status (`sessions.status(assigneeSessionId)`) through an injected status port; `busy` MUST apply `resumeBlockedSession`; `waiting` and `idle` MUST change nothing. A rejected status call MUST be logged without session content and MUST NOT stop the poller. A board with `waitingInputPollSeconds` unset MUST have no timer and MUST cause no status call. The timer set MUST be reconciled after every catalog write and on service start, so a changed or cleared setting takes effect. Applying a resume MUST re-check the card's column and marker inside the same `enqueue` step, so a concurrent unblock or terminal event wins.

#### Scenario: Busy session resumes the card

- **WHEN** `waitingInputPollSeconds` is set, a card is blocked with `awaitingInput: 'question'`, and `sessions.status` returns `busy`
- **THEN** after the tick the card is in `running` with an open attempt on the same session and one `board-changed` is emitted

#### Scenario: Waiting session stays blocked

- **WHEN** `sessions.status` returns `waiting` or `idle`
- **THEN** the card stays blocked and nothing is written

#### Scenario: Unset setting means no polling

- **WHEN** a board has a waiting-input card and `waitingInputPollSeconds` is unset
- **THEN** no timer is armed and `sessions.status` is never called

#### Scenario: Status failure does not stop the poller

- **WHEN** `sessions.status` rejects for one card
- **THEN** the error is logged without session content, other cards in the tick are still checked, and the next tick runs

#### Scenario: Unblocked card is not resumed

- **WHEN** the user unblocks the card between the status read and the apply
- **THEN** the apply is a no-op and the card keeps its unblock destination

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
