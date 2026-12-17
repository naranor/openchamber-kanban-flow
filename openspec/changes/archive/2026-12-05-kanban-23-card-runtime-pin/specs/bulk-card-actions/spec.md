## ADDED Requirements

### Requirement: Bulk survivors keep runtime pin

Bulk status/archive/reassign survivors MUST keep `skills`, `model`, and `modelProvider` when present. `deleteCard` MUST remove the card including its pin fields with the living delete cascade.

#### Scenario: Bulk reassign keeps pin

- **WHEN** a selected card with `skills: ['a']` is bulk-reassigned to another project
- **THEN** the card still has `skills: ['a']`
