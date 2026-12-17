## ADDED Requirements

### Requirement: Idempotency keys are boardSlug scoped

Create idempotency keys MUST be unique only within the board document addressed by `boardSlug`. The same trimmed key string on another non-archived board MUST create a separate card and a separate map entry. A create on board A MUST NEVER read or write board B’s `idempotencyKeys`. Cross-board living 404 rules for unknown/archived slugs remain unchanged.

#### Scenario: Same key on two boards creates two cards

- **WHEN** create with key `shared` succeeds on board `alpha`, then create with key `shared` succeeds on board `beta`
- **THEN** each board has its own card id and its own `idempotencyKeys` own entry `shared`, and neither board’s task list contains the other’s card

#### Scenario: Replay stays on one board

- **WHEN** boards `alpha` and `beta` both exist, key `shared` exists only on `alpha`, and create with `shared` runs again with `boardSlug: "alpha"`
- **THEN** the response returns `alpha`’s existing `cardId` and `beta`’s tasks and `idempotencyKeys` are byte-identical to before that replay
