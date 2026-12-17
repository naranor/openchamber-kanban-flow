## ADDED Requirements

### Requirement: Tenant filter and update emit rules unchanged

`setBoardFilters` that only patches `tenant` MUST still append no journal events and MUST still persist through the service document. `createCard` and `updateCard` that change tenant MUST emit living `card.created` / `card.updated` (with `tenant` in `changedFields` when it changes). Foreign `board-changed` reload MUST keep in-flight search draft rules and MUST sync the tenant select from the reloaded document without bumping `filterGeneration` solely for that reload.

#### Scenario: Tenant-only filter apply appends no events

- **WHEN** `onSetBoardFilters({ tenant: '' })` succeeds
- **THEN** the service document stores the filter and the event journal length is unchanged

#### Scenario: board-changed reload syncs tenant select without bumping filterGeneration

- **WHEN** Search has an in-flight `searchDraft` and a foreign apply sets `filters.tenant` to `''` then emits `board-changed`
- **THEN** after reload `filterGeneration` is unchanged by the reload alone, the tenant select value is `NO_TENANT_FILTER_OPTION_ID`, and the search draft remains until its request settles
