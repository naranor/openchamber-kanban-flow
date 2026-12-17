## ADDED Requirements

### Requirement: Swarm template form on both surfaces

Both panel and page MUST expose a board-chrome control with `data-testid="swarm-template"` and visible label «Шаблон swarm». The form MUST include root title, root description (shared note), worker rows (default N=1, add/remove with floor 1), verifier title and project name, and assembler title and project name. Each worker row MUST include title and project name. The guest form MUST NOT send `tenant`, skills, model, or goal fields. Submit MUST stay disabled while that board’s swarm apply is in flight. On project-gate or apply failure, field values MUST remain filled, the error MUST render in `div.swarm-template-error` with the message verbatim, and the guest MUST NOT clear the board renderer.

#### Scenario: Both surfaces expose swarm control

- **WHEN** the board document is loaded on the panel and on the page
- **THEN** each surface shows `data-testid="swarm-template"` labeled «Шаблон swarm»

#### Scenario: Default one worker row

- **WHEN** the user opens the swarm form
- **THEN** exactly one worker row is present and remove MUST NOT reduce workers below one

#### Scenario: Apply error keeps form values

- **WHEN** swarm apply fails after the user filled the form
- **THEN** the form fields stay filled and `div.swarm-template-error` shows the error text

---

### Requirement: Guest projects gate before swarm apply

Before calling `applyAndSave` for `applySwarmTemplate`, the guest MUST require `ProjectsState.status === 'ready'`. When status is `loading` or `error`, the guest MUST use the same Error strings as triage decompose (`Projects are still loading` / projects error message), MUST NOT apply, and MUST show the error on the form. Every worker, verifier, and assembler `projectName` MUST resolve through `resolveProjectName` (exact `project.name` match). Zero or more than one match MUST surface `Ambiguous project name: …` with no apply. After successful resolve, the guest MUST send wire fields `workers[].assigneeProjectId`, `verifier.assigneeProjectId`, and `assembler.assigneeProjectId` set to the matched project ids (not names).

#### Scenario: Projects loading blocks swarm

- **WHEN** the user submits the swarm form while projects status is `loading`
- **THEN** no `POST /v1/apply` runs and the form shows the projects-loading error

#### Scenario: Projects error blocks swarm

- **WHEN** the user submits the swarm form while projects status is `error`
- **THEN** no apply runs and the form shows the projects error message

#### Scenario: Ambiguous verifier project name blocks swarm

- **WHEN** the verifier project name matches zero or two ready projects
- **THEN** no apply runs and the form shows `Ambiguous project name: <name>`

#### Scenario: Resolved ids land on wire

- **WHEN** worker project names resolve to distinct project ids `p1` and `p2` and apply succeeds
- **THEN** the created workers’ `assigneeProjectId` values are `p1` and `p2` respectively

---

### Requirement: Atomic four-level swarm DAG

A successful `applySwarmTemplate` MUST create exactly: one root in `done` whose description equals the submitted shared note; N≥1 workers in `ready` each with `parentIds: [rootId]` only and no worker→worker edges; one verifier in `todo` whose `parentIds` equal the worker ids in wire order; one assembler in `todo` with `parentIds: [verifierId]`. Workers, verifier, and assembler MUST receive `setCardAssignee` for their wire `assigneeProjectId`. Created cards MUST omit `goal`, `goalMoveLimit`, `goalMoveCount`, `goalJudgeStatus`, goal reply-hash fields, and runtime-pin keys (`skills`, `model`, `modelProvider`). Events MUST include `card.swarm_template_applied` on the root. After apply, ordinary dependency and dispatcher rules MUST apply; there MUST be no persistent swarm mode flag.

#### Scenario: Successful swarm topology

- **WHEN** `applySwarmTemplate` succeeds with two workers
- **THEN** root is `done` with the shared note description, both workers are `ready` with sole parent root, verifier is `todo` with both workers as parents, assembler is `todo` with verifier as parent, assignees match the wire ids, created cards omit goal and pin keys, and root events include `card.swarm_template_applied` with those worker ids

#### Scenario: Missing project creates zero cards

- **WHEN** the guest projects gate fails before apply
- **THEN** the board document gains no new swarm cards

---

### Requirement: Swarm timeline event label

When `eventsForCard(rootId)` includes `card.swarm_template_applied`, the card events UI MUST show label `Swarm template: <n> workers` where `<n>` is `workerIds.length`.

#### Scenario: Timeline shows worker count

- **WHEN** a swarm with three workers was applied and the root card events section is open
- **THEN** the timeline includes `Swarm template: 3 workers`
