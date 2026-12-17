## ADDED Requirements

### Requirement: Swarm expand assigns worker verifier assembler

After each worker, verifier, and assembler `createCard` in the swarm chain, expand MUST issue `setCardAssignee` with that role’s non-blank `assigneeProjectId`. Blank assignee ids MUST be rejected before the chain runs.

#### Scenario: Verifier receives assignee

- **WHEN** a valid swarm apply includes verifier `assigneeProjectId: "proj-v"`
- **THEN** the verifier card’s `assigneeProjectId` is `proj-v`

#### Scenario: Worker and assembler receive assignees

- **WHEN** a valid swarm apply includes worker `assigneeProjectId: "proj-w"` and assembler `assigneeProjectId: "proj-a"`
- **THEN** that worker’s `assigneeProjectId` is `proj-w` and the assembler’s is `proj-a`

#### Scenario: Blank worker assignee rejects before chain

- **WHEN** `applySwarmTemplate` is posted with a blank worker `assigneeProjectId`
- **THEN** the response is HTTP 400 with `Project id is required` and no write occurs
