## ADDED Requirements

### Requirement: Unassign is a quieter action

Unassign MUST use a ghost or secondary variant, not the same primary weight as Start session or Edit. It MUST remain readable under surface-form-chrome token rules.

#### Scenario: Unassign is not primary

- **WHEN** an assigned card detail shows Unassign
- **THEN** Unassign does not use the primary/default solid treatment reserved for the main action
