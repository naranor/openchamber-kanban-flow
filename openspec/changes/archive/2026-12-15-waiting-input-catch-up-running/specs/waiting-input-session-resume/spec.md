## MODIFIED Requirements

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

### Requirement: Domain function blockAwaitingInput

The domain MUST export `blockAwaitingInput(board, { id, kind, nowIso })` with `kind` one of `'question' | 'permission' | 'unknown'`. It MUST validate in order: missing card → `Card not found: <id>`; blank `nowIso` → `Timestamp is required`; column not `running` → `Card must be in Running to await input`; blank or absent `assigneeSessionId` → `Card has no session to await input`. On success it MUST close the open run attempt (when present) with `outcome: 'blocked'`, `endedAtIso: nowIso`, and `summary` equal to `Waiting for user input: <kind>`; move the card to `blocked` with `blockType: 'needs_input'` and `awaitingInput: kind`; and preserve `assigneeProjectId`, `assigneeSessionId`, and prior `runAttempts`. It MUST NOT apply the same-reason Triage rule and MUST NOT touch `blockReason`, `blockRetryCount`, or `blockedFromReview`. Events MUST be `card.run_ended` (when an attempt closed), `card.awaiting_input` `{ kind, cardId, awaitingInput, timestamp }`, then `card.moved`.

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

### Requirement: Status poller resumes cards whose session runs again

`src/service/waitingInputPoller.ts` MUST be the only module of this capability that owns a timer. For each non-archived board whose `waitingInputPollSeconds` is set, it MUST on every tick read the host session status (`sessions.status(assigneeSessionId)`) through an injected status port for each card in `blocked` with `awaitingInput` and `assigneeSessionId`, and for each card in `running` with `goal !== true` and `assigneeSessionId` (goal cards are ignored, as for session events). For a `blocked` card, `busy` MUST apply `resumeBlockedSession`; `waiting` and `idle` MUST change nothing. For a `running` card, `waiting` MUST apply `blockAwaitingInput` with kind `unknown`; `busy` and `idle` MUST change nothing. A rejected status call MUST be logged without session content and MUST NOT stop the poller. A board with `waitingInputPollSeconds` unset MUST have no timer and MUST cause no status call. The timer set MUST be reconciled after every catalog write and on service start, so a changed or cleared setting takes effect. Applying a resume or a block MUST re-check the card's column, marker or goal flag, and session id inside the service `enqueue` step, so a concurrent unblock, terminal event or ask event wins.

#### Scenario: Busy session resumes the card

- **WHEN** `waitingInputPollSeconds` is set, a card is blocked with `awaitingInput: 'question'`, and `sessions.status` returns `busy`
- **THEN** after the tick the card is in `running` with an open attempt on the same session and one `board-changed` is emitted

#### Scenario: Waiting session stays blocked

- **WHEN** `sessions.status` returns `waiting` or `idle` for a blocked waiting-input card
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

#### Scenario: Waiting status blocks a running card

- **WHEN** `waitingInputPollSeconds` is set, a card is `running` with session `ses-1`, and `sessions.status` returns `waiting`
- **THEN** after the tick the card is in `blocked` with `awaitingInput: 'unknown'`, `assigneeSessionId` is still `ses-1`, and one `board-changed` is emitted

#### Scenario: Busy or idle status leaves a running card alone

- **WHEN** `sessions.status` returns `busy` or `idle` for a running card
- **THEN** the card stays in `running` and nothing is written

#### Scenario: Goal card is never blocked by the poller

- **WHEN** a running card with `goal === true` has status `waiting`
- **THEN** the poller does not read its status and the card stays in `running`

#### Scenario: Moved running card is not blocked

- **WHEN** a running card is moved out of `running` between the status read and the apply
- **THEN** the apply is a no-op and nothing is written
