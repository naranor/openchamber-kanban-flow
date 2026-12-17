## ADDED Requirements

### Requirement: Optional goal keys on create wire

Create-wire and `kanban_create` MUST accept optional `goal` / `goalMoveLimit` with the same omit/validate rules as update. Absent keys MUST omit goal fields (no parent inherit). Keyed idempotent replay MUST ignore goal keys like tenant/pin. Human create form MUST stay title-only.

#### Scenario: Create without goal omits fields

- **WHEN** a card is created without goal keys
- **THEN** the card omits `goal` and `goalMoveLimit`
