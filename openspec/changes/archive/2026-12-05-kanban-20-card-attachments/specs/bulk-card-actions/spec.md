## ADDED Requirements

### Requirement: Bulk delete uses shared attachment GC

Bulk delete MUST continue to call sequential `deleteCard` applies only. Each successful `deleteCard` MUST run the shared service attachment GC from `card-attachments` / `board-service`. An optional `gcWarning` on a successful delete MUST NOT add that card to the bulk failure list and MUST NOT roll back earlier deletes or stop the batch. Later card failures MUST NOT restore files already GC’d for earlier successes.

#### Scenario: Partial bulk delete keeps earlier GC

- **WHEN** bulk delete succeeds for card `a` (orphaning its files) then fails for card `b`
- **THEN** `a` stays deleted, its orphaned files are gone or warned via `gcWarning`, `b` remains, and the failure list includes `b` only

#### Scenario: gcWarning is not a bulk failure

- **WHEN** `deleteCard` for a frozen target returns success with `gcWarning`
- **THEN** that id is not listed on the failure list and the batch continues
