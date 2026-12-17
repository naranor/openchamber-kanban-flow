## ADDED Requirements

### Requirement: Columns unchanged by runtime pin

Runtime pin MUST NOT add, remove, or rename board columns. Column inventory and empty-board column headers remain the living eight statuses.

#### Scenario: Empty board still eight columns

- **WHEN** an empty board renders after this slice
- **THEN** the eight living columns are present and no new column appears for skills or model
