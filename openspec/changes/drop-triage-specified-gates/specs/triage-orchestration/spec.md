## MODIFIED Requirements

### Requirement: Composite specify and decompose apply chain

`applyBoardCommandChain(board, commands, priorEventCount)` MUST reject an empty chain and apply commands in order with contiguous event sequences. The service MUST persist a successful mutating composite once and emit `kanban-flow.board-changed` once. The guest MUST use one `applyAndSave` per composite with `boardSlug`. Failures MUST NOT persist partial changes.

`specifyTriageCard` and `decomposeTriageCard` with `kind: 'specify'` MUST require Triage, reject blank titles with `Card title is required`, preserve priority, apply `updateCard` and `recordTriageSpecified`, and stay in Triage. Only explicit finalization ends a clarification-only turn.

Ordinary `kind: 'decompose'` MUST require non-empty children, valid indexes and a direct link to the target for each new child. Foreign parent IDs MUST be refused. Apply the optional parent update, create each child without `triageSpecified`, update non-empty descriptions, and assign the explicit non-blank child project or the parent's non-blank project when provided. Then apply all links, record decomposition markers for the target and intermediate consumers, record the parent's specification, leave Triage, and record the decomposition. After that chain the parent and every new child MUST be in `ready` when that card has no unfinished direct child and no `resourceWait`, and MUST be in `todo` otherwise. Missing project or missing `triageSpecified` MUST NOT by itself place the card in `todo`. `kind: 'repair'` MUST validate existing links by ID and compute placement from the final graph instead of requiring a new tree. Repair MUST leave Triage and MUST NOT require `triageSpecified` or insert `recordTriageSpecified` as a precondition of that leave. After repair the card MUST use the same Ready criteria.

#### Scenario: Specify stamps triageSpecified and stays in triage

- **WHEN** a valid preliminary clarification succeeds
- **THEN** `triageSpecified` is true, the card stays in Triage and the same session can submit its final decision

#### Scenario: Decompose creates children and marker atomically

- **WHEN** one new child supplies another, neither provides a project, and the parent has a project
- **THEN** both inherit the project, the producer is Ready, and the consumer and parent are in To Do with the correct child markers

#### Scenario: Decompose inherits parent assignee when child omits it

- **WHEN** the target has project `p1` and a child omits its project
- **THEN** that child receives `p1`, not the parent's session

#### Scenario: Empty chain rejected

- **WHEN** an empty chain, invalid child reference or invalid final graph is supplied
- **THEN** the operation reports an error without a partial event, write or emit

#### Scenario: Repair leaves Triage without the marker

- **WHEN** `kind: 'repair'` succeeds for a Triage card without `triageSpecified`, and the repaired card has no unfinished direct children and no `resourceWait`
- **THEN** the card `columnId` is `ready` and the leave does not depend on a prior marker stamp
