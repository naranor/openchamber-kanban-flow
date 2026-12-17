## MODIFIED Requirements

### Requirement: deleteCard abandons open run attempt

When `deleteCard` (or batch `deleteCards` for that card) runs on a card with an open run attempt, the domain MUST close that attempt as `abandoned` without `summary` before removing the task. Removal of the task MUST remove embedded `runAttempts` from persisted board state. Domain delete helpers MUST NOT call `sessions.stop` or any host session API. Host session stop after delete is a service responsibility defined in `board-service` / `board-dispatcher`.

#### Scenario: Open attempt abandoned without summary on delete

- **WHEN** `deleteCard` runs on a card with an open attempt
- **THEN** the closed attempt has status `abandoned`, omits `summary`, and the task row is absent afterward

#### Scenario: Domain delete does not touch the host

- **WHEN** domain `deleteCard` or `deleteCards` runs
- **THEN** no `sessions.stop` (or other host session) call is made from domain code
