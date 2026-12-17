## ADDED Requirements

### Requirement: Triage composite applies are boardSlug-scoped

Guest `onSpecifyTriageCard`, `onDecomposeTriageCard`, and `onSetBoardAutoDecompose` handlers MUST `POST /v1/apply` with top-level `boardSlug` equal to the selected slug per living multi-board preference rules. Plugin `kanban_clarify` and `kanban_decompose` MUST include the same non-blank `boardSlug`. Composite expansion, chained primitives, marker checks, and idempotent no-ops MUST run only against the catalog entry for that slug; unknown or archived slug MUST surface `Board not found: <slug>` with no cross-board mutation.

#### Scenario: Specify on ops slug mutates only ops board

- **WHEN** selected slug is `ops` and `specifyTriageCard` applies for a triage card on `ops`
- **THEN** `default` board tasks and events remain byte-identical and only `ops` document events gain the triage chain

#### Scenario: Clarify tool rejects missing boardSlug before HTTP

- **WHEN** `kanban_clarify` runs without `boardSlug`
- **THEN** tool content names `boardSlug` and no service request is sent