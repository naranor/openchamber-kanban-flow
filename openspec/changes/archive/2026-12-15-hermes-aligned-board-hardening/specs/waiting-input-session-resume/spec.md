## MODIFIED Requirements

### Requirement: Status poller resumes cards whose session runs again

`src/service/waitingInputPoller.ts` MUST be the only module of this capability that owns a timer. For each non-archived board whose `waitingInputPollSeconds` is set, it MUST on every tick read the host session status (`sessions.status(assigneeSessionId)`) through an injected status port for each card in `blocked` with `awaitingInput` and `assigneeSessionId`, and for each card in `running` with `goal !== true` and `assigneeSessionId` (goal cards are ignored, as for session events). For a `blocked` card, `busy` MUST apply `resumeBlockedSession`; `waiting` and `idle` MUST change nothing. For a `running` card: `waiting` MUST apply `blockAwaitingInput` with kind `unknown`; `busy` MUST reset that card’s consecutive idle tick count to zero and change nothing else; `idle` MUST increment a per-card consecutive idle counter maintained by the poller (not necessarily persisted). When `idleTicksBeforeReview` is set and the consecutive idle count reaches that value, the service MUST apply `requestReview` with a fixed summary naming that the session was idle (exact string locked in implementation tasks) and clear the session id per leave-running rules. When `idleTicksBeforeReview` is unset, idle MUST NOT force review or block; the UI MUST show an idle badge on the running tile while the latest polled status is `idle`. A rejected status call MUST be logged without session content and MUST NOT stop the poller. A board with `waitingInputPollSeconds` unset MUST have no timer and MUST cause no status call (liveness off). The timer set MUST be reconciled after every catalog write and on service start. Applying a resume, block, or idle-forced review MUST re-check column/marker/goal/session inside `enqueue`.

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

- **WHEN** `sessions.status` returns `busy` for a running card, or returns `idle` while `idleTicksBeforeReview` is unset
- **THEN** the card stays in `running` and nothing is written (idle may show a badge only)

#### Scenario: Goal card is never blocked by the poller

- **WHEN** a running card with `goal === true` has status `waiting`
- **THEN** the poller does not read its status and the card stays in `running`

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

## ADDED Requirements

### Requirement: Board setting idleTicksBeforeReview

`BoardState` MAY carry `idleTicksBeforeReview?: number`, a positive integer, omitted when unset, with no default. Empty means do not force review on idle. The board settings patch MUST accept a positive integer or `null` (clear). Serialization MUST round-trip it; older documents without it MUST parse unchanged.

#### Scenario: Setting round-trips

- **WHEN** settings are patched with `idleTicksBeforeReview: 3` and the board is serialized and parsed
- **THEN** the parsed board has `idleTicksBeforeReview: 3`

#### Scenario: Null clears the setting

- **WHEN** settings are patched with `idleTicksBeforeReview: null`
- **THEN** the board omits the key