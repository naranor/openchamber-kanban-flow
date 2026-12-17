## MODIFIED Requirements

### Requirement: Triage decompose may set child assignee inside composite chain

When `decomposeTriageCard` `kind: 'decompose'` expands, for each new child the service MUST append `setCardAssignee` for that child’s new id immediately after that child’s create (and optional description `updateCard`) and before any `linkCardParent` steps when either (1) the child wire includes a non-blank `assigneeProjectId`, or (2) the child wire has no non-blank `assigneeProjectId` and the triage parent card has a non-blank `assigneeProjectId`. In case (1) the project id MUST be the child’s wire value; in case (2) the project id MUST be the parent’s `assigneeProjectId`. When both the child lacks a non-blank assignee and the parent lacks one, the expand MUST NOT emit `setCardAssignee` for that child. `setCardAssignee` MUST copy only the project id and MUST NOT set `assigneeSessionId`. `specifyTriageCard` and decompose `kind: 'specify'` MUST NOT call `setCardAssignee`. Guest decompose after model parse MUST supply `assigneeProjectId` only from exact `project.name` resolution when the model names a project; agent `kanban_decompose` MUST use `assigneeProjectId` on wire children only for explicit overrides. Parent inheritance MUST apply equally to guest and agent expand paths.

#### Scenario: Decompose with assignee emits card.assigned in chain

- **WHEN** decompose creates child `c1` with `assigneeProjectId: 'p1'`
- **THEN** persisted child has `assigneeProjectId: 'p1'` and events include `card.assigned` for `c1` before link events

#### Scenario: Child without assignee inherits parent project

- **WHEN** the triage parent has `assigneeProjectId: 'p-parent'` and decompose creates child `c1` without a non-blank `assigneeProjectId`
- **THEN** persisted `c1` has `assigneeProjectId: 'p-parent'` and events include `card.assigned` for `c1` before link events

#### Scenario: Explicit child assignee overrides parent

- **WHEN** the triage parent has `assigneeProjectId: 'p-parent'` and decompose creates child `c1` with `assigneeProjectId: 'p-child'`
- **THEN** persisted `c1` has `assigneeProjectId: 'p-child'`

#### Scenario: Specify does not assign projects

- **WHEN** `specifyTriageCard` succeeds
- **THEN** no `card.assigned` event is appended for the target card
