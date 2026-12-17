## ADDED Requirements

### Requirement: Triage decompose may set child assignee inside composite chain

When `decomposeTriageCard` `kind: 'decompose'` includes a child with non-blank `assigneeProjectId`, the service expand MUST append `setCardAssignee` for that child’s new id immediately after that child’s create (and optional description `updateCard`) and before any `linkCardParent` steps. `specifyTriageCard` and decompose `kind: 'specify'` MUST NOT call `setCardAssignee`. Guest decompose after model parse MUST supply `assigneeProjectId` only from exact `project.name` resolution; agent `kanban_decompose` MUST use `assigneeProjectId` on wire children only.

#### Scenario: Decompose with assignee emits card.assigned in chain

- **WHEN** decompose creates child `c1` with `assigneeProjectId: 'p1'`
- **THEN** persisted child has `assigneeProjectId: 'p1'` and events include `card.assigned` for `c1` before link events

#### Scenario: Specify does not assign projects

- **WHEN** `specifyTriageCard` succeeds
- **THEN** no `card.assigned` event is appended for the target card