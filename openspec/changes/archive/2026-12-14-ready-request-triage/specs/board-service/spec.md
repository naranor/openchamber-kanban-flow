## ADDED Requirements

### Requirement: APPLY_TYPES includes requestTriage

`APPLY_TYPES` MUST include `requestTriage` and MUST be exactly one longer than the living allowlist before this change. The service MUST accept authorized `POST /v1/apply` with `command.type === 'requestTriage'` and `input: { id, reason }` (no guest `nowIso`). The service MUST inject `nowIso` before `applyBoardCommand` the same way as living `blockCard`.

#### Scenario: APPLY_TYPES includes requestTriage

- **WHEN** `APPLY_TYPES` is inspected
- **THEN** it contains `requestTriage` and its length is living-count-plus-one

#### Scenario: Apply injects nowIso for requestTriage

- **WHEN** `POST /v1/apply` sends `requestTriage` with `{ id, reason }` and no `nowIso`
- **THEN** the service injects `nowIso`, applies the command, and persists on success
