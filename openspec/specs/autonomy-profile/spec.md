# autonomy-profile Specification

## Purpose

Owner-approved autonomy profile payload and the explicit apply command that writes those four board fields without setting a default project.

## Requirements

### Requirement: Autonomy mode profile payload

The domain MUST export a single constant `AUTONOMY_MODE_PROFILE` whose values are exactly `maxConcurrentRunning: 5`, `waitingInputPollSeconds: 10`, `dispatchFailureLimit: 3`, and `reviewPolicy: 'agent-review'`. Product code that applies the autonomy profile MUST read those four fields from that constant and MUST NOT duplicate other literals for the same purpose. The constant MUST NOT include `defaultProjectId`.

#### Scenario: Profile constant matches owner lock

- **WHEN** `AUTONOMY_MODE_PROFILE` is inspected
- **THEN** it equals `{ maxConcurrentRunning: 5, waitingInputPollSeconds: 10, dispatchFailureLimit: 3, reviewPolicy: 'agent-review' }` and has no `defaultProjectId` key

### Requirement: applyAutonomyProfile writes four fields only

`applyAutonomyProfile(board, { nowIso })` MUST patch the board with `AUTONOMY_MODE_PROFILE` through the same settings path as `setBoardDispatcherSettings`, append `board.dispatcher_settings_set`, and require `nowIso`. It MUST NOT pass `defaultProjectId` in the patch. An unset `defaultProjectId` MUST stay unset. A set `defaultProjectId` MUST stay unchanged. `createEmptyBoard` MUST still omit the four profile fields until this command (or a manual settings save) writes them.

#### Scenario: Apply sets the four profile fields

- **WHEN** `applyAutonomyProfile` runs on a board that omits the four fields and omits `defaultProjectId`
- **THEN** the board stores `maxConcurrentRunning` `5`, `waitingInputPollSeconds` `10`, `dispatchFailureLimit` `3`, and `reviewPolicy` `agent-review`, still omits `defaultProjectId`, and appends `board.dispatcher_settings_set`

#### Scenario: Existing default project is preserved

- **WHEN** `applyAutonomyProfile` runs on a board whose `defaultProjectId` is `p1`
- **THEN** the board still has `defaultProjectId` `p1` after the apply

#### Scenario: Empty board create stays unset

- **WHEN** `createEmptyBoard` runs
- **THEN** the document omits `maxConcurrentRunning`, `waitingInputPollSeconds`, `dispatchFailureLimit`, `reviewPolicy`, and `defaultProjectId`
