## ADDED Requirements

### Requirement: Bulk block one shared prompt then blockCard

When bulk status targets `blocked`, the UI MUST collect one shared `blockType` and `reason` (living block intercept), then apply sequential `blockCard` with that shared payload among frozen visible targets in `board.tasks` order. Each `blockCard` MUST apply living same-reason→triage routing independently for that card.

#### Scenario: Shared block fields applied per card

- **WHEN** the user completes one bulk block prompt with `blockType` `B` and `reason` `R` for targets `a` and `b`
- **THEN** `blockCard` runs for `a` then `b` each with `B` and `R`

---

### Requirement: Bulk status does not unblock

Generic bulk change status MUST NOT move cards out of `blocked`. Cards in `blocked` MUST be unblocked only via card detail (living unblock path). Bulk bar MUST NOT offer bulk unblock. When a frozen target is `blocked` and the bulk status target is not `blocked`, that id MUST be listed on the failure list with message `Unblock from card detail first` and MUST NOT be applied.

#### Scenario: Blocked source not moved by bulk todo target

- **WHEN** a selected card is `blocked` and bulk status targets `todo`
- **THEN** that card is not moved and the failure list includes it with `Unblock from card detail first`