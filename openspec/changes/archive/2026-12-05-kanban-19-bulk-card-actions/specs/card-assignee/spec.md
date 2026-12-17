## ADDED Requirements

### Requirement: Bulk set assignee via setCardAssignee

Bulk change project MUST collect one project from `ProjectsState` options and apply sequential `setCardAssignee` with that project id among frozen visible targets in `board.tasks` order. Each step MUST use the living assignee command path and partial-success rules (one failure does not roll back prior successes in the batch).

#### Scenario: Sequential assignee in tasks order

- **WHEN** frozen targets appear as `a` then `b` in `tasks` and the user picks project `P`
- **THEN** `setCardAssignee` runs for `a` then `b` with project `P`

---

### Requirement: Bulk clear assignee skip and continue

Bulk clear assignee MUST walk frozen targets in `tasks` order. For a card with no assignee it MUST append a failure with exact message `Already unassigned` without apply. For assigned cards it MUST apply `clearCardAssignee`. Open-attempt clear rejections MUST use the living domain message and continue remaining targets.

#### Scenario: Already unassigned skipped

- **WHEN** bulk clear runs on a card with no `assigneeProjectId`
- **THEN** the failure list includes that card id with `Already unassigned` and no command apply runs for it