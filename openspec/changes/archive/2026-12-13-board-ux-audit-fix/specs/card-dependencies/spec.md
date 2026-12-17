## ADDED Requirements

### Requirement: Dependency remove is quiet

Remove on a parent/child dependency row MUST use ghost or destructive-quiet treatment, not primary weight equal to Edit. Dependency errors MUST use `role="alert"` and `--oc-error-text`.

#### Scenario: Remove dependency is not primary

- **WHEN** a linked parent row shows Remove
- **THEN** Remove does not use the primary default solid treatment
