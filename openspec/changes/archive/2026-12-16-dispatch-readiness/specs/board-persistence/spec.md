## ADDED Requirements

### Requirement: Board default project round-trips

Serialize and deserialize MUST support optional top-level `defaultProjectId` as a string whose trim is non-empty, stored verbatim, never inside `BoardFilters`. The key MUST be omitted when unset. A present value that is not a non-blank string MUST throw `Invalid board payload in storage`. Canonical board key order MUST place `defaultProjectId` after `nudgeMaxAttempts` and before `maxAttachmentBytes` when both neighbors are present. `createEmptyBoard` documents MUST omit `defaultProjectId`.

#### Scenario: Default project round-trips

- **WHEN** a board with `defaultProjectId` `p1` is serialized and deserialized
- **THEN** the loaded board has `defaultProjectId` `p1` and the JSON includes that key

#### Scenario: Unset default project is omitted

- **WHEN** a board without `defaultProjectId` is serialized
- **THEN** the JSON omits `defaultProjectId`

#### Scenario: Blank default project is invalid

- **WHEN** deserialize receives `defaultProjectId` `   `
- **THEN** it throws `Invalid board payload in storage`

## MODIFIED Requirements

### Requirement: Dispatcher domain commands and events

`BoardCommand` primitives MUST include `setBoardDispatcherSettings` and `setCardSchedule` and MUST NOT include `releaseStaleDispatchClaim`. `setBoardDispatcherSettings` MUST accept a partial patch of the living optional numbers including `waitingInputPollSeconds`, `idleTicksBeforeReview`, `hostCallTimeoutMs`, and `nudgeMaxAttempts` (null/empty clears or restores defaults per `board-dispatcher`), and MUST accept optional `defaultProjectId` (`string | null`) per `board-dispatcher`. The command MUST append `board.dispatcher_settings_set` and require `nowIso`. `setCardSchedule` MUST accept `{ id, scheduledAtIso: string | null, nowIso }`, set or omit `scheduledAtIso`, and append `card.schedule_set`. `CardEvent` MUST exclude board-only `board.dispatcher_settings_set`. Timeline labels MUST render living kinds. `startCardSession` / session attach MUST omit `dispatchFailureCount` on success. Heartbeat events MUST round-trip optional `note`.

#### Scenario: setCardSchedule clears with null

- **WHEN** `setCardSchedule` runs with `scheduledAtIso: null` on a card that had a schedule
- **THEN** the key is omitted and `card.schedule_set` is appended

#### Scenario: releaseStaleDispatchClaim omits session id

- **WHEN** the `BoardCommand` union is inspected
- **THEN** it does not include `releaseStaleDispatchClaim` and no domain helper reclaims running cards by lease age

#### Scenario: releaseStaleDispatchClaim is not a command

- **WHEN** the `BoardCommand` union is inspected
- **THEN** it does not include `releaseStaleDispatchClaim`

#### Scenario: Settings patch can set the default project

- **WHEN** `setBoardDispatcherSettings` runs with `defaultProjectId` `p1` and `nowIso`
- **THEN** the board stores `defaultProjectId` `p1` and the appended event kind is `board.dispatcher_settings_set`
