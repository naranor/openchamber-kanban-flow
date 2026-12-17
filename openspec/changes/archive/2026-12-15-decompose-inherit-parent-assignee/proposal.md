## Why

Decompose creates child cards without copying the parent's project assignee. When the model omits `projectName` (common under auto-decompose), children stay unassigned and cannot be claimed by the dispatcher. Operators expect subtasks of an assigned triage card to land on the same project unless a child names a different one.

## What Changes

**Decompose child assignee**
- From: `setCardAssignee` only when the child wire has a non-blank `assigneeProjectId`
- To: if the child has no non-blank assignee and the triage parent has `assigneeProjectId`, expand also emits `setCardAssignee` with the parent's project id; explicit child assignee still wins
- Reason: children must share the parent's project by default
- Impact: non-breaking; guest and `kanban_decompose` benefit via the same expand path

## Capabilities

### New Capabilities

- (none)

### Modified Capabilities

- `card-assignee`: Triage decompose assignee chain includes parent inheritance when child omits assignee
- `triage-orchestration`: Composite decompose expand documents inherit-or-explicit `setCardAssignee` rule

## Impact

- `src/service/triageWire.ts` — `expandDecomposeTriageCard`
- Tests covering decompose expand / composite assignee events
- No createCard / plugin / guest prompt contract changes required for correctness
