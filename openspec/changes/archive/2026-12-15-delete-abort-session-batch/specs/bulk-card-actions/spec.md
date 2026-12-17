## MODIFIED Requirements

### Requirement: Bulk reassign and delete confirms

Bulk change project MUST take one project pick and apply sequential `setCardAssignee` in `board.tasks` order among frozen targets. Bulk clear assignee MUST, for each frozen target in `tasks` order: if the card has no assignee, append failure `Already unassigned` without apply; otherwise `clearCardAssignee`. Open-attempt clear failures MUST use the living domain message and continue.

Bulk delete MUST show one confirmation naming the frozen targets, then exactly one `deleteCards` apply whose `ids` are the frozen target ids (not N×`deleteCard`).

#### Scenario: One project applied to all visible targets

- **WHEN** frozen targets `a` then `b` in tasks order and the user picks project `p1`
- **THEN** `setCardAssignee` runs for `a` then `b` with `p1`

#### Scenario: Delete requires one confirm then sequential deleteCard

- **WHEN** the user confirms bulk delete for two frozen targets
- **THEN** exactly one `deleteCards` apply runs with those two ids after one confirm (no sequential per-card `deleteCard`)

#### Scenario: Delete requires one confirm then one deleteCards

- **WHEN** the user confirms bulk delete for two frozen targets
- **THEN** exactly one `deleteCards` apply runs with those two ids after one confirm

### Requirement: Bulk delete uses shared attachment GC

Bulk delete MUST call a single `deleteCards` apply. That apply MUST run the shared service attachment GC from `card-attachments` / `board-service` over the union of removed cards’ attachments. An optional `gcWarning` on success MUST NOT add a bulk failure and MUST NOT roll back the batch. A failed `deleteCards` MUST leave the board unchanged and list a bulk failure (batch-level message).

#### Scenario: Partial bulk delete keeps earlier GC

- **WHEN** bulk delete’s single `deleteCards` apply succeeds and orphans attachment files for the removed cards
- **THEN** those files are gone or warned via `gcWarning`, and there is no half-applied board state from sequential deletes

#### Scenario: Failed batch leaves all cards

- **WHEN** bulk delete’s `deleteCards` apply fails
- **THEN** every frozen target still exists and the failure list is non-empty

#### Scenario: gcWarning is not a bulk failure

- **WHEN** `deleteCards` returns success with `gcWarning`
- **THEN** no id is listed on the failure list
