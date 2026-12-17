## ADDED Requirements

### Requirement: Bulk done uses gated completeCard

Bulk status change to `done` MUST continue to apply per-card `completeCard` (not `moveCard`). Each card with a PR contract or bind MUST be gated individually. Failure on one contracted card MUST NOT roll back earlier successful completes in the batch, matching existing bulk error isolation.

#### Scenario: One contracted failure does not undo prior completes

- **WHEN** bulk done includes an ungated local card that succeeds and a contracted card that the port rejects
- **THEN** the local card is in `done` and the contracted card remains out of `done` with a rejection event
