## MODIFIED Requirements

### Requirement: Composite specify and decompose apply chain

The domain MUST export `applyBoardCommandChain(board, commands, priorEventCount)` that applies each `BoardCommand` in order, concatenates events with contiguous `seq`, and rejects an empty command list with a named error. Wire types `specifyTriageCard` and `decomposeTriageCard` MUST be expanded in the service to primitive commands then chained with one `writeDocument` and one `kanban-flow.board-changed` emit on mutating success. Guest MUST use one `applyAndSave` per composite with required `boardSlug`.

`specifyTriageCard` and decompose `kind: 'specify'` MUST expand to `updateCard` (full current `priorityText` encoding) → `recordTriageSpecified`, only when the card is in `triage`. They MUST NOT move the card out of `triage` (the agent turn still needs `kanban_decompose`). Blank trimmed title MUST reject with `Card title is required` and no write. `recordTriageSpecified` MUST set `triageSpecified: true`. Created children MUST NOT get `triageSpecified`. Decompose `kind: 'decompose'` still leaves triage via `leaveTriageToTodo` after children are created.

`decomposeTriageCard` `kind: 'decompose'` MUST validate children non-empty, every child linked to `parentCardId === cardId`, indexes in range, and reject foreign `parentCardId`. Expanding MUST: optional parent `updateCard`; for each child `createCard` in `todo`, then `updateCard` when description non-empty, then `setCardAssignee` when the child wire has a non-blank `assigneeProjectId` or when that is absent/blank and the triage parent has a non-blank `assigneeProjectId` (using the child’s id when present, otherwise the parent’s); then all `linkCardParent`; then `setTriageDecomposedMarker` on the triage parent with every created child id; then `setTriageDecomposedMarker` on each created child that has at least one direct child among the created children, with those direct child ids only; then `moveCard` to `ready` for each created child that has no direct child among the created children; then `recordTriageSpecified` on the triage parent; then parent `leaveTriageToTodo`; then `recordTriageDecomposed`. A created child that parents another created child MUST remain in `todo`. A created child with no direct child in the graph MUST be in `ready` after the chain, including when another created child is its parent.

#### Scenario: Specify stamps triageSpecified and stays in triage

- **WHEN** `specifyTriageCard` applies for a triage card with non-blank title and description
- **THEN** the card title/description update, `columnId` stays `triage`, `triageSpecified` is `true`, events include `card.triage_specified` with contiguous `seq`, and exactly one document write occurs

#### Scenario: Decompose creates children and marker atomically

- **WHEN** `decomposeTriageCard` with two children and links only to the parent cardId applies on a triage card without a marker
- **THEN** both children exist in `ready` with parent links and without `triageSpecified`, the parent is in `todo` with `triageDecomposedChildIds` and `triageSpecified: true`, events include creates/links/marker/`card.moved` to `ready`/`card.triage_specified`/`card.triage_decomposed`, and a mid-chain failure leaves the prior document unchanged

#### Scenario: Decompose puts a nested leaf in ready

- **WHEN** `decomposeTriageCard` creates child `a` linked to the triage card and child `b` linked to the triage card and to `a`
- **THEN** `b` is in `ready`, `a` is in `todo` with `triageDecomposedChildIds` listing `b`, and the triage card is in `todo`

#### Scenario: Decompose inherits parent assignee when child omits it

- **WHEN** a triage parent with `assigneeProjectId: 'p1'` is decomposed into a child without `assigneeProjectId`
- **THEN** the new child has `assigneeProjectId: 'p1'` after the composite succeeds

#### Scenario: Empty chain rejected

- **WHEN** `applyBoardCommandChain` is called with an empty commands array
- **THEN** it throws a named error and returns no board mutation
