## ADDED Requirements

### Requirement: APPLY_TYPES includes applySwarmTemplate

`APPLY_TYPES` MUST grow from 34 to 35 by adding exactly `applySwarmTemplate`. The service MUST accept authorized `POST /v1/apply` with `command.type === 'applySwarmTemplate'`. Structural invalid input MUST return HTTP 400 with `Invalid apply wire` and MUST NOT write. Semantic expand failures MUST return HTTP 400 with the expand error message and MUST NOT write. On mutating success the service MUST expand via `expandApplySwarmTemplate` (or the locked swarm expand helper), inject `nowIso`/`newId` for every created id and timestamp, run `applyBoardCommandChain`, perform one document write, and emit `kanban-flow.board-changed` once. `applySwarmTemplate` MUST be handled in the same composite expand branch as triage composites and MUST NOT be wired through `wireCommand`.

#### Scenario: Apply types length is thirty-five

- **WHEN** `APPLY_TYPES` is inspected
- **THEN** it contains exactly thirty-five values including `applySwarmTemplate`

#### Scenario: Structural invalid wire rejected

- **WHEN** `applySwarmTemplate` is posted with `workers` as a non-array
- **THEN** the response is HTTP 400 with `Invalid apply wire` and board bytes are unchanged

#### Scenario: Blank assignee rejects without write

- **WHEN** `applySwarmTemplate` is posted with a blank verifier `assigneeProjectId`
- **THEN** the response is HTTP 400 with `Project id is required`, board and events bytes match the pre-request snapshot, and no emit occurs

#### Scenario: Blank root title rejects without write

- **WHEN** `applySwarmTemplate` is posted with blank trimmed `rootTitle`
- **THEN** the response is HTTP 400 with `Card title is required` and no write occurs

#### Scenario: Empty workers rejects without write

- **WHEN** `applySwarmTemplate` is posted with `workers: []`
- **THEN** the response is HTTP 400 with `Swarm workers are required` and no write occurs

#### Scenario: Successful swarm one write one emit

- **WHEN** a valid `applySwarmTemplate` apply succeeds
- **THEN** exactly one document write and one `kanban-flow.board-changed` emit occur for that apply

---

### Requirement: Swarm expand command order

`expandApplySwarmTemplate` MUST produce primitives strictly in this order: (1) root `createCard` in `done` with trimmed title and no `parentIds`; (2) root `updateCard` with trimmed title, `description` = `rootDescription`, `priorityText: ''`; (3) for each worker in wire order: `createCard` in `ready` with `parentIds: [rootId]` then `setCardAssignee`; (4) verifier `createCard` in `todo` with `parentIds` = worker ids then `setCardAssignee`; (5) assembler `createCard` in `todo` with `parentIds: [verifierId]` then `setCardAssignee`; (6) `recordSwarmTemplateApplied` with those ids. Root `updateCard` MUST precede every worker `createCard`. The chain MUST NOT include `linkCardParent`.

#### Scenario: Expand ends with swarm journal command

- **WHEN** a valid swarm wire is expanded
- **THEN** the last command is `recordSwarmTemplateApplied` and earlier commands follow the locked order above

#### Scenario: Successful apply records swarm event on root

- **WHEN** a valid `applySwarmTemplate` apply succeeds
- **THEN** events include exactly one `card.swarm_template_applied` whose `cardId` is the created root id and whose `workerIds` match create order
