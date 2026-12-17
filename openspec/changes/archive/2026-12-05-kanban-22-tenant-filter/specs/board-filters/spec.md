## ADDED Requirements

### Requirement: Tenant filter on BoardFilters

The domain MUST export `NO_TENANT_FILTER_OPTION_ID` equal to the string `__no_tenant__`. `BoardFilters` MUST gain optional `readonly tenant?: string`. `SetBoardFiltersInput` MUST gain optional `readonly tenant?: string | null`. Canonical filter key order MUST be `search`, `assigneeProjectId`, `showArchived`, `tenant`.

`setBoardFilters` MUST treat `tenant` as a partial patch key: omitted leaves the prior filter; `null` clears `tenant`; `''` stores active Без тенанта (`tenant: ''`); a string equal to `NO_TENANT_FILTER_OPTION_ID` MUST throw `Tenant label is reserved` without mutating the board; any other string MUST be stored verbatim (no trim). Unlike `search`, `tenant: ''` MUST remain active and alone MUST keep the `filters` object present. Whitespace-only tenant filter strings MUST be stored verbatim.

`matchesBoardFilters` MUST AND-compose a `matchesTenantFilter` predicate: when `filters?.tenant === undefined`, pass; when `filters.tenant === ''`, pass iff `card.tenant` is absent; otherwise pass iff `card.tenant === filters.tenant` (exact equality, no case fold). Board text search MUST still match title and description only and MUST NOT match `tenant`.

Store `parseBoardFilters` / `serializeBoardFilters` MUST allow key `tenant` as `''` or any string; non-string MUST throw `Invalid board payload in storage`. Unknown filter keys MUST still throw.

#### Scenario: Empty tenant filter stays active alone

- **WHEN** `setBoardFilters` runs with `{ tenant: '' }` on a board with no other filters
- **THEN** the returned board has `filters: { tenant: '' }` and `'filters' in next` is true

#### Scenario: Null clears tenant filter

- **WHEN** a board has `filters: { tenant: '', search: 'x' }` and `setBoardFilters` runs with `{ tenant: null }`
- **THEN** the returned filters are `{ search: 'x' }` with no `tenant` key

#### Scenario: Без тенанта matches cards without tenant

- **WHEN** cards `a` (no tenant) and `b` (`tenant: 'acme'`) exist and filters are `{ tenant: '' }`
- **THEN** `matchesBoardFilters(a, filters)` is true and `matchesBoardFilters(b, filters)` is false

#### Scenario: Exact tenant match is case-sensitive

- **WHEN** a card has `tenant: 'Acme'` and filters are `{ tenant: 'acme' }`
- **THEN** `matchesBoardFilters` returns false

#### Scenario: Tenant combines with search assignee and archive

- **WHEN** filters are `{ search: 'x', assigneeProjectId: 'p1', showArchived: true, tenant: 'acme' }`
- **THEN** a card must pass all four predicates to appear in `visibleCardsInColumn`

### Requirement: Tenant filter bar control

Both surfaces MUST mount `div.board-filters-tenant` inside `div.board-filters-controls` after the assignee group and before the archived switch. It MUST use `mountSelect` with label `Filter by tenant`, placeholder `All tenants` when unset, and clear button `Clear tenant` when a tenant filter is set (calling `onSetBoardFilters({ tenant: null })`). Busy/error owner key MUST be `tenant`, included in living filter error join / `filterGeneration` reset / dispose alongside search, assignee, toggle, and autoDecompose. Living empty-board “three filter controls” count is superseded: the empty board MUST show the tenant select as a fourth filter control.

The select MUST always include option `{ id: NO_TENANT_FILTER_OPTION_ID, label: 'Без тенанта' }`. Selecting it MUST call `onSetBoardFilters({ tenant: '' })`. When `state.filters?.tenant === ''`, select `value` MUST be `NO_TENANT_FILTER_OPTION_ID`. Additional options MUST be distinct non-empty `tenant` values from all `board.tasks` (including archived and cards hidden by other filters), in `board.tasks` array order, first-seen. When `filters.tenant` is a non-empty string absent from current cards, that value MUST remain as a selected option. Mapping between `NO_TENANT_FILTER_OPTION_ID` and domain `''` MUST live only in the filter UI layer.

#### Scenario: Без тенанта option maps to empty filter

- **WHEN** the user selects `Без тенанта` on panel and on page
- **THEN** each surface applies `setBoardFilters` with `{ tenant: '' }` and columns hide cards that have a non-empty tenant

#### Scenario: Options include archived and hidden card tenants

- **WHEN** an archived card has `tenant: 'ops'` and search hides another card with `tenant: 'dev'`, and no tenant filter is set
- **THEN** the tenant select options include both `ops` and `dev` plus `Без тенанта`

#### Scenario: Orphan tenant filter value stays selected

- **WHEN** `filters.tenant` is `'gone'` and no card still has that tenant
- **THEN** the select keeps `'gone'` selected and the filter is not auto-cleared

#### Scenario: Whitespace-only tenant filter matches nothing

- **WHEN** `filters.tenant` is `'   '` and cards have no tenant or non-whitespace tenants
- **THEN** every `visibleCardsInColumn` result is empty until the filter is cleared

#### Scenario: Reserved sentinel rejected as filter value

- **WHEN** `setBoardFilters` runs with `{ tenant: NO_TENANT_FILTER_OPTION_ID }`
- **THEN** it throws `Tenant label is reserved` and the board is unchanged

#### Scenario: Empty board mounts tenant control

- **WHEN** an empty unfiltered board is painted on panel and on page
- **THEN** `div.board-filters-tenant` exists inside `div.board-filters-controls` with placeholder `All tenants`
