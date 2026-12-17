## ADDED Requirements

### Requirement: Bulk bar and panels use shared action language

Bulk bar action buttons and `div.board-bulk-panel` Confirm/apply vs Cancel controls MUST use the shared primary/secondary language from `surface-form-chrome`. `@media (pointer: coarse)` MUST give bulk primary actions at least `min-height: 2.75rem` consistent with other board controls. Action set, refuse strings, and panel titles MUST remain unchanged.

#### Scenario: Bulk cancel is secondary

- **WHEN** Change status opens the bulk panel
- **THEN** Cancel is secondary and choosing a column still applies as today
