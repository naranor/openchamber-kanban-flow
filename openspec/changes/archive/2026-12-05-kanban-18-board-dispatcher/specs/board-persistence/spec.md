## ADDED Requirements

### Requirement: Dispatcher board and card fields round-trip

`BoardState` MUST support optional positive-integer fields `maxConcurrentRunning`, `maxConcurrentRunningPerProject`, `dispatchFailureLimit`, and `claimTtlMs` at the top level (never inside `BoardFilters`). `TaskCard` MUST support optional `scheduledAtIso` (ISO-8601 string) and optional `dispatchFailureCount` (positive integer; omit when 0). Serialize/deserialize MUST reject non-positive or non-integer numeric settings, and invalid `scheduledAtIso`, with the living invalid-board error style. Unset keys MUST be omitted. Other commands MUST preserve these fields when present unless they intentionally clear them (`setBoardDispatcherSettings`, `setCardSchedule`, successful start clearing failure count, `releaseStaleDispatchClaim` omitting session id).

#### Scenario: Board settings round-trip

- **WHEN** a board document with all four dispatcher settings set is serialized then deserialized
- **THEN** the four positive integers round-trip and invalid zero/negative values are rejected

#### Scenario: Card schedule and failure count omit when unset

- **WHEN** a card has neither `scheduledAtIso` nor `dispatchFailureCount`
- **THEN** serialized JSON omits both keys

---

### Requirement: Dispatcher domain commands and events

`BoardCommand` primitives MUST include `setBoardDispatcherSettings`, `setCardSchedule`, and `releaseStaleDispatchClaim` (twenty-five primitives total with prior twenty-two). `setBoardDispatcherSettings` MUST accept a partial patch of the four optional numbers (null/empty clears that key), append `board.dispatcher_settings_set`, and require `nowIso`. `setCardSchedule` MUST accept `{ id, scheduledAtIso: string | null, nowIso }`, set or omit `scheduledAtIso`, and append `card.schedule_set`. `releaseStaleDispatchClaim` MUST accept `{ id, nowIso }`, move `running`→`ready`, omit `assigneeSessionId`, preserve `assigneeProjectId`, close an open attempt as `abandoned` without summary when present (no synthetic row when absent), and MUST NOT increment `dispatchFailureCount`. `CardEvent` MUST exclude board-only `board.dispatcher_settings_set`. Timeline labels MUST render the new kinds. `startCardSession` MUST omit `dispatchFailureCount` on success.

#### Scenario: setCardSchedule clears with null

- **WHEN** `setCardSchedule` runs with `scheduledAtIso: null` on a card that had a schedule
- **THEN** the key is omitted and `card.schedule_set` is appended

#### Scenario: releaseStaleDispatchClaim omits session id

- **WHEN** `releaseStaleDispatchClaim` runs on a running card with open attempt and `assigneeSessionId`
- **THEN** the card is ready without `assigneeSessionId`, the attempt is abandoned without summary, and events include `card.run_ended` then `card.moved`
