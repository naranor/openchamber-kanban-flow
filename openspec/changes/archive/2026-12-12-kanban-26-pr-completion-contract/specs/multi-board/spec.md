## ADDED Requirements

### Requirement: PR gate scoped by boardSlug

PR contract updates and done gates MUST apply only to the board named by `boardSlug` on the apply. Cards on another board MUST remain untouched. Cross-board PR fields MUST NOT be linked.

#### Scenario: Complete on board A leaves board B unchanged

- **WHEN** a contracted complete runs for `boardSlug` A
- **THEN** board B document bytes are unchanged
