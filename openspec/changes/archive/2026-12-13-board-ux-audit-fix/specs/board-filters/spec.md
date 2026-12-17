## ADDED Requirements

### Requirement: Non-search filters sit in a disclosure

`div.board-filters-controls` MUST keep Search always visible. Project filter, tenant filter, Show archived, and Select cards MUST mount inside a disclosure labeled Filters (or equivalent) that starts collapsed when no non-search filter is active. When any non-search filter is active, the disclosure MAY start open. Auto-decompose and dispatcher fields MUST remain only in Board settings per living rules.

#### Scenario: Search stays outside the disclosure

- **WHEN** the filter toolbar is painted with no active filters
- **THEN** Search is visible and project, tenant, archived, and select-mode controls are inside a collapsed Filters disclosure

#### Scenario: Active project opens or marks Filters

- **WHEN** a project filter is active
- **THEN** the Filters disclosure is open or otherwise shows that filters are active without hiding Clear filters

---

### Requirement: Clear filters control

When any board filter is active (search, project, tenant, or show archived), the filter chrome MUST offer a Clear filters control that clears all of those filter fields in one activation. Clear filters MUST NOT clear Auto-decompose or dispatcher settings.

#### Scenario: Clear filters resets search and project

- **WHEN** search and project filters are active and the user activates Clear filters
- **THEN** search is empty, project filter is cleared, and dispatcher settings are unchanged
