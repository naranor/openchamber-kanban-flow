## ADDED Requirements

### Requirement: APPLY_TYPES includes applyAutonomyProfile

`APPLY_TYPES` MUST include `applyAutonomyProfile`. Authorized `POST /v1/apply` with `command.type === 'applyAutonomyProfile'` and input `{ nowIso: string }` MUST persist the autonomy profile fields on the target board and MUST NOT require or accept `defaultProjectId` on that command. Invalid or missing `nowIso` MUST reject with the living apply wire error.

#### Scenario: Apply autonomy profile through the service

- **WHEN** apply sends `applyAutonomyProfile` with a valid `nowIso` on a board that omits the profile fields and omits `defaultProjectId`
- **THEN** the board stores the four `AUTONOMY_MODE_PROFILE` values, still omits `defaultProjectId`, and the apply succeeds once
