## ADDED Requirements

### Requirement: Filters are scoped per board

`BoardFilters` MUST continue to live on each board’s `BoardState`. `setBoardFilters` MUST `POST /v1/apply` with required top-level `boardSlug` for the selected board. Switching from board A to board B MUST load B’s stored filters and MUST NOT copy A’s filters onto B. Filter UI MUST bind only to the selected board’s document.

#### Scenario: Filters stay on their board

- **WHEN** board `ops` has search `foo` and the user switches to `default` which has no filters
- **THEN** the filter bar shows `default`’s filters (none) and `ops` still stores search `foo`

#### Scenario: setBoardFilters sends boardSlug

- **WHEN** the user changes the archive filter on selected board `ops`
- **THEN** apply includes `boardSlug: "ops"` and only that board’s `filters` change
