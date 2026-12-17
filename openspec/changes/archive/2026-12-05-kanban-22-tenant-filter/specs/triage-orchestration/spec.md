## ADDED Requirements

### Requirement: Decompose children omit tenant inheritance

Triage decompose child creates MUST continue to omit `tenant` and `parentIds` on `createCard`. Later `linkCardParent` MUST NOT inherit or copy the parent's tenant onto children. Children remain without a tenant unless a later edit or a future slice passes `tenant`/`parentIds` on create.

#### Scenario: Decompose child has no tenant from parent

- **WHEN** a triage parent has `tenant: 'acme'` and decompose creates children then links them
- **THEN** each new child omits `tenant` after create and after link
