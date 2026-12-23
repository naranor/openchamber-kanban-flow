## ADDED Requirements

### Requirement: Triage restores executable work on the original card

Triage MUST inspect the goal, block reason, outcomes, comments, decisions and graph. Search the board for producers including ancestors, siblings and unlinked cards. Preserve verified work, language, scope and acceptance criteria. Closure satisfies the structural gate but does not prove an artifact exists. Triage MUST NOT invent requirements, serialize independent work or split external failures into tasks.

#### Scenario: Missing inputs with existing producers

- **WHEN** a report lacks five inputs and existing producers are incorrectly waiting for that report
- **THEN** Triage repairs the links on the original cards, creates no children, and leaves the report in To Do until its producers close

#### Scenario: Atomic task

- **WHEN** one worker can deliver the requested result and the brief is sufficient
- **THEN** Triage can finish on that card without creating another copy or declaring the work complete

#### Scenario: No actionable change

- **WHEN** the next worker would encounter the same missing inputs and no corrective work or usable result is known
- **THEN** Triage returns the card to Blocked, records what is missing and what would allow progress, and neither creates a polling child nor requests another pass

### Requirement: Final repair without mandatory decomposition

Terminal `decomposeTriageCard` with `kind: 'repair'` MUST identify the claim, observed card and links, evidence, and proposed edits. It MUST accept zero new children. New children MUST specify distinct missing results, inputs, consumer and verification. The service MUST prevent structurally identical assignments and replayed creations. The agent MUST reject semantic copies, including paraphrases and checks of unchanged missing inputs.

#### Scenario: Previously decomposed card needs another producer

- **WHEN** the agent finds a distinct missing deliverable not supplied by any existing card
- **THEN** only that producer is added, old child results and unrelated links survive, and the original consumer waits for the producer

#### Scenario: A correction removes the obstacle

- **WHEN** a verified correction enables the next step and there are no open children or resource waits
- **THEN** the original card leaves Triage as specified and ready for the normal dispatch checks, without a fabricated decomposition event

#### Scenario: An unresolved task is copied

- **WHEN** a proposed child repeats the failed work with the same inputs and output under another title
- **THEN** the unchanged assignment is rejected before creation and the agent can report the unresolved obstacle

## MODIFIED Requirements

### Requirement: Composite specify and decompose apply chain

`applyBoardCommandChain(board, commands, priorEventCount)` MUST reject an empty chain and apply commands in order with contiguous event sequences. The service MUST persist a successful mutating composite once and emit `kanban-flow.board-changed` once. The guest MUST use one `applyAndSave` per composite with `boardSlug`. Failures MUST NOT persist partial changes.

`specifyTriageCard` and `decomposeTriageCard` with `kind: 'specify'` MUST require Triage, reject blank titles with `Card title is required`, preserve priority, apply `updateCard` and `recordTriageSpecified`, and stay in Triage. Only explicit finalization ends a clarification-only turn.

Ordinary `kind: 'decompose'` MUST require non-empty children, valid indexes and a direct link to the target for each new child. Foreign parent IDs MUST be refused. Apply the optional parent update, create each child in To Do without `triageSpecified`, update non-empty descriptions, and assign the explicit non-blank child project or the parent's non-blank project when provided. Then apply all links, record decomposition markers for the target and intermediate consumers, promote eligible leaves, record the parent's specification, leave Triage to To Do and record the decomposition. `kind: 'repair'` MUST validate existing links by ID and compute placement from the final graph instead of requiring a new tree.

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

### Requirement: Idempotent re-decompose marker

`triageDecomposedChildIds` MUST be omitted or a non-empty validated string ID array, set by `setTriageDecomposedMarker`, preserved by unrelated commands and round-tripped by storage. Ordinary `kind: 'decompose'` on a marked card in any column MUST still return HTTP 200 with `notice: 'triage_children_already_created'` and no write or emit. The marker records provenance; it MUST NOT reject a distinct authorized `kind: 'repair'` or replace the current graph. Repair replay MUST use the committed operation identity.

#### Scenario: Second decompose with marker is no-op

- **WHEN** a persisted marked card receives the original split again and later receives a new valid link repair in Triage
- **THEN** the split is a byte-preserving no-op and the repair changes only the requested relationships and resulting state

#### Scenario: Marker round-trips in board document

- **WHEN** a board with a non-empty decomposition marker is saved and reopened
- **THEN** the original IDs survive while readiness still follows current links
