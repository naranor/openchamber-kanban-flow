## ADDED Requirements

### Requirement: Raw leave-running still preserves session id

Raw `moveCard` leaving `running` MUST continue to preserve `assigneeSessionId` as today. Stale dispatch release is a separate command that omits session id and MUST NOT change raw move semantics. Moves that change readiness or running capacity MUST enqueue claim+stale wakes per `board-dispatcher`.

#### Scenario: Drag running to ready preserves session id

- **WHEN** a human moves a running card with session `s1` to `ready` via `moveCard`
- **THEN** `assigneeSessionId` remains `s1` and differs from `releaseStaleDispatchClaim` omit behavior
