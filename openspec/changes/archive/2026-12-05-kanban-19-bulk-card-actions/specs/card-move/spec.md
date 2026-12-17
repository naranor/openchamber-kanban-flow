## ADDED Requirements

### Requirement: Bulk move parent-first ordering

Bulk status moves to `triage`, `todo`, or `ready` MUST apply `moveCard` sequentially in parent-first order among frozen visible targets; ties among siblings MUST use `board.tasks` array order.

#### Scenario: Parent applied before child

- **WHEN** selected parent `p` and child `c` are bulk-moved to `todo`
- **THEN** `moveCard` for `p` runs before `moveCard` for `c`

---

### Requirement: Bulk archive uses living move confirm

Bulk target `archived` MUST show one move-confirmation for the batch (living archive intercept), then sequential `moveCard` to `archived` in parent-first order among frozen targets.

#### Scenario: Single archive confirm then sequential moves

- **WHEN** the user confirms bulk archive for two frozen targets
- **THEN** one confirm precedes two `moveCard` applies in parent-first order

---

### Requirement: Bulk done uses completeCard not move

Bulk target `done` MUST NOT use silent `moveCard` into `done`. It MUST use sequential per-card complete prompts and `completeCard` for each frozen target (with bulk shared-summary refuse per run-history delta).

#### Scenario: Done path uses completeCard

- **WHEN** bulk status targets `done` for a visible selected card
- **THEN** the apply is `completeCard` after that card's prompt, not `moveCard` to `done`