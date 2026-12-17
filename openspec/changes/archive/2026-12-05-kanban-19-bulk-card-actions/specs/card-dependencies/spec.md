## ADDED Requirements

### Requirement: deleteCard promote differs from D4 unlinkCardParent

`deleteCard` MUST perform a full promote-only recount: every remaining `todo` whose remaining parents are all closed MUST become `ready`, even when the removed parent was already closed before deletion. `unlinkCardParent` (D4) MUST continue its existing rule: promote `todo→ready` only when the removed parent was open at unlink time. Bulk move ordering MUST remain parent-first among selected targets; `deleteCard` MUST NOT invoke `unlinkCardParent`.

#### Scenario: Delete closed parent still promotes orphan todo

- **WHEN** `deleteCard` removes a closed parent and a `todo` child has no other open parents
- **THEN** the child is `ready` after delete

#### Scenario: D4 unlink with closed parent does not promote

- **WHEN** `unlinkCardParent` removes a link whose parent was already closed
- **THEN** a `todo` child is not promoted solely by that unlink (living D4 behavior)

---

### Requirement: Bulk move cycle detection among selected targets

When bulk status applies `moveCard` among frozen visible targets, the surface MUST detect a dependency cycle in the selected `parentIds` subgraph before any apply. On cycle it MUST perform zero applies and MUST add one failure row per frozen target id with exact message `Cannot bulk-move cards that form a dependency cycle`. Open-parent gate failures on non-cycle batches MUST use living messages per card and continue remaining targets.

#### Scenario: Cycle preflight blocks all moves

- **WHEN** frozen targets `a` and `b` parent each other and bulk move targets `todo`
- **THEN** neither card is moved and both appear in the failure list with `Cannot bulk-move cards that form a dependency cycle`