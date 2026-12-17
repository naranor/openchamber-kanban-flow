## ADDED Requirements

### Requirement: Move confirmation actions follow token rules

Inline move confirmation Move/Cancel buttons MUST remain readable under surface-form-chrome token pairing (no solid primary with `--oc-primary-text`). Move MUST be primary; Cancel MUST be ghost/secondary with a resting affordance.

#### Scenario: Move confirm Cancel is ghost

- **WHEN** a move confirmation strip is shown
- **THEN** Cancel uses a ghost or secondary variant and Move uses default/primary
