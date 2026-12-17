## ADDED Requirements

### Requirement: Column inventory unchanged by tenant filter

The eight living columns and their titles MUST remain unchanged. The filter bar MUST gain the tenant select without adding or removing columns. Empty-board create `+` buttons MUST still follow `visibleColumns` (7 default, 8 with show archived).

#### Scenario: Columns unchanged when tenant filter set

- **WHEN** `filters.tenant` is `''` on an empty board
- **THEN** `visibleColumns` still returns the living seven columns `triage`..`done`
