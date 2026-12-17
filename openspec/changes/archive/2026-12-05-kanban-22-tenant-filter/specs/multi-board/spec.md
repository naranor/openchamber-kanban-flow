## ADDED Requirements

### Requirement: Tenant filter and labels stay board-scoped

Tenant labels and `filters.tenant` MUST live on each board’s document. Switching boards MUST load that board’s tenant filter and MUST NOT copy another board’s filter. Cards from another board MUST remain invisible. The same tenant string on two slugs MUST be independent label spaces.

#### Scenario: Tenant filter does not cross boards

- **WHEN** board `ops` has `filters.tenant: 'acme'` and the user switches to `default` with no filters
- **THEN** `default` shows the tenant select with placeholder `All tenants` and no selected value, and `ops` still stores `filters.tenant: 'acme'`
