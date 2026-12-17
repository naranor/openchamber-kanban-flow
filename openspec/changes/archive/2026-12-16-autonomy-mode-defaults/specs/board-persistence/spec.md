## ADDED Requirements

### Requirement: applyAutonomyProfile board command

`BoardCommand` primitives MUST include `applyAutonomyProfile` with input `{ nowIso: string }`. Applying that command MUST call the domain `applyAutonomyProfile` helper, append `board.dispatcher_settings_set`, and MUST NOT include `releaseStaleDispatchClaim`. `CardEvent` MUST continue to exclude board-only `board.dispatcher_settings_set`.

#### Scenario: applyAutonomyProfile is a board command

- **WHEN** the `BoardCommand` union is inspected and `applyAutonomyProfile` runs with `nowIso`
- **THEN** the union includes `applyAutonomyProfile`, the board receives the autonomy profile fields, and the appended event kind is `board.dispatcher_settings_set`
