## ADDED Requirements

### Requirement: Triage specify and decompose move parent to todo inside composite chain

Mutating `specifyTriageCard` and mutating `decomposeTriageCard` (non-idempotent paths) MUST include primitive `moveCard` moving the target parent from `triage` to `todo` as part of the same `applyBoardCommandChain` expansion before `recordTriageSpecified` or `recordTriageDecomposed`. The standalone guest MUST NOT issue a separate `moveCard` apply for that transition. Idempotent re-decompose when `triageDecomposedChildIds` is already set MUST NOT move the parent and MUST NOT append move/triage events. After mutating success the parent card `columnId` MUST be `todo`.

#### Scenario: Specify chain ends in todo column

- **WHEN** `specifyTriageCard` succeeds on card `p` in `triage`
- **THEN** the persisted card `p` has `columnId: 'todo'` and events include primary `card.moved` for `p` before `card.triage_specified`

#### Scenario: Idempotent decompose leaves column unchanged

- **WHEN** `decomposeTriageCard` kind decompose hits the marker no-op path
- **THEN** parent `columnId` is unchanged and no `card.moved` for the parent is appended