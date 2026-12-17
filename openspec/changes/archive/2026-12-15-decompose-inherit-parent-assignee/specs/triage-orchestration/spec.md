## MODIFIED Requirements

### Requirement: Composite specify and decompose apply chain

The domain MUST export `applyBoardCommandChain(board, commands, priorEventCount)` that applies each `BoardCommand` in order, concatenates events with contiguous `seq`, and rejects an empty command list with a named error. Wire types `specifyTriageCard` and `decomposeTriageCard` MUST be expanded in the service to primitive commands then chained with one `writeDocument` and one `kanban-flow.board-changed` emit on mutating success. Guest MUST use one `applyAndSave` per composite with required `boardSlug`.

`specifyTriageCard` and decompose `kind: 'specify'` MUST expand to `updateCard` (full current `priorityText` encoding) → `recordTriageSpecified` → `moveCard` to `todo`, only when the card is in `triage`. Blank trimmed title MUST reject with `Card title is required` and no write. `recordTriageSpecified` MUST set `triageSpecified: true` before the move. Created children MUST NOT get `triageSpecified`.

`decomposeTriageCard` `kind: 'decompose'` MUST validate children non-empty, every child linked to `parentCardId === cardId`, indexes in range, and reject foreign `parentCardId`. Expanding MUST: optional parent `updateCard`; for each child `createCard` in `todo`, then `updateCard` when description non-empty, then `setCardAssignee` when the child wire has a non-blank `assigneeProjectId` or when that is absent/blank and the triage parent has a non-blank `assigneeProjectId` (using the child’s id when present, otherwise the parent’s); then all `linkCardParent`; then `setTriageDecomposedMarker`; then `recordTriageSpecified` on the parent; then parent `moveCard` to `todo`; then `recordTriageDecomposed`.

#### Scenario: Specify moves triage card to todo with triage event

- **WHEN** `specifyTriageCard` applies for a triage card with non-blank title and description
- **THEN** the card title/description update, `columnId` becomes `todo`, `triageSpecified` is `true`, events include `card.triage_specified` before the parent `card.moved`, with contiguous `seq`, and exactly one document write occurs

#### Scenario: Decompose creates children and marker atomically

- **WHEN** `decomposeTriageCard` with two children and links to the parent cardId applies on a triage card without a marker
- **THEN** both children exist in `todo` with parent links and without `triageSpecified`, the parent is in `todo` with `triageDecomposedChildIds` and `triageSpecified: true`, events include creates/links/marker/`card.triage_specified`/move/`card.triage_decomposed`, and a mid-chain failure leaves the prior document unchanged

#### Scenario: Decompose inherits parent assignee when child omits it

- **WHEN** a triage parent with `assigneeProjectId: 'p1'` is decomposed into a child without `assigneeProjectId`
- **THEN** the new child has `assigneeProjectId: 'p1'` after the composite succeeds

#### Scenario: Empty chain rejected

- **WHEN** `applyBoardCommandChain` is called with an empty commands array
- **THEN** it throws a named error and returns no board mutation
