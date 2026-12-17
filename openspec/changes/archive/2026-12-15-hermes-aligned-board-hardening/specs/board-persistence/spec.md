## MODIFIED Requirements

### Requirement: Domain function heartbeatCard

The domain MUST export `HeartbeatCardInput` and `heartbeatCard` from `src/domain/index.ts`. `HeartbeatCardInput` MUST be `{ readonly id: string; readonly nowIso: string; readonly note?: string }`. `heartbeatCard(board, input)` MUST check, in this order:
1. no task has `input.id` → throw `Card not found: <id>`;
2. `input.nowIso.trim()` is empty → throw `Timestamp is required`.

A present `note` that trims to empty MUST be treated as omitted (MUST NOT throw). Otherwise it MUST return a `BoardState` deep-equal to the input board in every field, MUST NOT mutate the input board or input argument, and MUST NOT write events (callers use `applyBoardCommand`). `applyBoardCommand` for `heartbeatCard` MUST append `card.heartbeat` with optional `note` when a non-blank trimmed note was supplied.

#### Scenario: Heartbeat leaves board unchanged

- **WHEN** `heartbeatCard` runs on a board with card `a` in `running`
- **THEN** the returned board is deep-equal to the input and every task is unchanged

#### Scenario: Heartbeat rejects missing card and blank timestamp

- **WHEN** `heartbeatCard` runs with unknown `id`, or with valid `id` and blank `nowIso`
- **THEN** it throws `Card not found: <id>` or `Timestamp is required` respectively without mutating the input board

#### Scenario: Whitespace note does not error

- **WHEN** `heartbeatCard` runs with `note: '  '`
- **THEN** it succeeds and the apply path omits `note` on the event

### Requirement: Dispatcher board and card fields round-trip

`BoardState` MUST support optional positive-integer fields `maxConcurrentRunning`, `maxConcurrentRunningPerProject`, `dispatchFailureLimit`, `waitingInputPollSeconds`, `idleTicksBeforeReview`, `hostCallTimeoutMs`, and `nudgeMaxAttempts` at the top level (never inside `BoardFilters`). `nudgeMaxAttempts` MUST default to `5` for newly created boards. `claimTtlMs` MUST NOT be written. On deserialize, a legacy `claimTtlMs` key MUST be accepted and dropped (omit on serialize) without failing the document. `TaskCard` MUST support optional `scheduledAtIso` and optional `dispatchFailureCount` (positive integer; omit when 0). Serialize/deserialize MUST reject non-positive or non-integer numeric settings, and invalid `scheduledAtIso`, with the living invalid-board error style. Unset optional keys (except the nudge default on create) MUST be omitted.

#### Scenario: Board settings round-trip

- **WHEN** a board document with concurrency limits, `waitingInputPollSeconds`, `idleTicksBeforeReview`, `hostCallTimeoutMs`, and `nudgeMaxAttempts` is serialized then deserialized
- **THEN** those positive integers round-trip, invalid zero/negative values are rejected, and `claimTtlMs` is absent

#### Scenario: Board settings round-trip without claim TTL

- **WHEN** a board document with concurrency limits, `waitingInputPollSeconds`, `idleTicksBeforeReview`, `hostCallTimeoutMs`, and `nudgeMaxAttempts` is serialized then deserialized
- **THEN** those positive integers round-trip and `claimTtlMs` is absent

#### Scenario: Legacy claimTtlMs dropped on load

- **WHEN** deserialize receives a board JSON that includes `claimTtlMs: 60000`
- **THEN** parsing succeeds and the in-memory board omits `claimTtlMs`

#### Scenario: Card schedule and failure count omit when unset

- **WHEN** a card has neither `scheduledAtIso` nor `dispatchFailureCount`
- **THEN** serialized JSON omits both keys

### Requirement: Dispatcher domain commands and events

`BoardCommand` primitives MUST include `setBoardDispatcherSettings` and `setCardSchedule` and MUST NOT include `releaseStaleDispatchClaim`. `setBoardDispatcherSettings` MUST accept a partial patch of the living optional numbers including `waitingInputPollSeconds`, `idleTicksBeforeReview`, `hostCallTimeoutMs`, and `nudgeMaxAttempts` (null/empty clears or restores defaults per `board-dispatcher`), append `board.dispatcher_settings_set`, and require `nowIso`. `setCardSchedule` MUST accept `{ id, scheduledAtIso: string | null, nowIso }`, set or omit `scheduledAtIso`, and append `card.schedule_set`. `CardEvent` MUST exclude board-only `board.dispatcher_settings_set`. Timeline labels MUST render living kinds. `startCardSession` / session attach MUST omit `dispatchFailureCount` on success. Heartbeat events MUST round-trip optional `note`.

#### Scenario: setCardSchedule clears with null

- **WHEN** `setCardSchedule` runs with `scheduledAtIso: null` on a card that had a schedule
- **THEN** the key is omitted and `card.schedule_set` is appended

#### Scenario: releaseStaleDispatchClaim omits session id

- **WHEN** the `BoardCommand` union is inspected
- **THEN** it does not include `releaseStaleDispatchClaim` and no domain helper reclaims running cards by lease age

#### Scenario: releaseStaleDispatchClaim is not a command

- **WHEN** the `BoardCommand` union is inspected
- **THEN** it does not include `releaseStaleDispatchClaim`

## ADDED Requirements

### Requirement: Atomic catalog document write

The service catalog writer MUST write the full catalog JSON to a temporary file in the same directory as the destination, then replace the destination via atomic rename (same-volume). It MUST NOT truncate the live file in place before the new bytes are durable. Partial failure before rename MUST leave the previous catalog readable.

#### Scenario: Successful save replaces via rename

- **WHEN** an apply persists a catalog change
- **THEN** the writer creates a temp file and renames it onto the catalog path

#### Scenario: Failed write before rename keeps prior catalog

- **WHEN** writing the temp file fails mid-way
- **THEN** a subsequent open still parses the previous catalog document