## MODIFIED Requirements

### Requirement: Composite specify and decompose apply chain

`specifyTriageCard` MUST expand to `updateCard`, then `recordTriageSpecified`, then `moveCard` to `todo`, and only from `triage`. `decomposeTriageCard` MUST insert `recordTriageSpecified` on the parent immediately before that parent's `moveCard` to `todo`. Created children MUST NOT get `triageSpecified`. A blank title MUST reject with `Card title is required` and no write. `recordTriageSpecified` MUST set `triageSpecified: true` before the move.

#### Scenario: Specify moves triage card to todo with triage event

- **WHEN** `specifyTriageCard` applies for a triage card with non-blank title and description
- **THEN** the card title/description update, `columnId` becomes `todo`, `triageSpecified` is `true`, events include `card.triage_specified` before the parent `card.moved`, with contiguous `seq`, and exactly one document write occurs

#### Scenario: Decompose creates children and marker atomically

- **WHEN** `decomposeTriageCard` with two children and links to the parent cardId applies on a triage card without a marker
- **THEN** both children exist in `todo` with parent links and without `triageSpecified`, the parent is in `todo` with `triageDecomposedChildIds` and `triageSpecified: true`, events include creates/links/marker/`card.triage_specified`/move/`card.triage_decomposed`, and a mid-chain failure leaves the prior document unchanged

#### Scenario: Empty chain rejected

- **WHEN** `applyBoardCommandChain` is called with an empty commands array
- **THEN** it throws a named error and returns no board mutation
