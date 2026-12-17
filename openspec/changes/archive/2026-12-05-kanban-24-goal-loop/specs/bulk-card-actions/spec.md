## ADDED Requirements

### Requirement: Bulk survivors keep goal fields

Bulk status/archive/reassign survivors MUST preserve goal fields. Delete MUST remove the card including goal fields. Bulk moves into `done`/`review` MUST honor the goal match gate per card.

#### Scenario: Bulk reassign preserves goal

- **WHEN** bulk reassign runs on a selected goal card
- **THEN** the survivor still has its goal fields
