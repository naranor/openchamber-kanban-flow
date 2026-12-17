# swarm-template Specification

## Purpose

Slice 25 adds an atomic swarm template: one guest form and one `applySwarmTemplate` composite apply create a done root (shared note), ready workers under the root, a todo verifier gated on workers, and a todo assembler gated on the verifier. Project names resolve on the guest; missing projects create zero cards. Journal event `card.swarm_template_applied` records the fan-out; afterward ordinary dependency and dispatcher rules apply with no swarm mode.

## Requirements

### Requirement: Swarm template form on both surfaces

Both panel and page MUST expose a board-chrome control with `data-testid="swarm-template"` and visible label «Swarm template». Activating the control MUST open a modal `dialog.board-chrome-dialog.swarm-template-dialog` hosting `form.swarm-template-form`. The form MUST include root title, root description (shared note), worker rows (default N=1, add/remove with floor 1), verifier title and project name, and assembler title and project name. Each worker row MUST include title and project name. The dialog MUST present those fields in three client-only steps without changing the apply payload: (1) Root title and shared note, (2) Workers, (3) Verifier and Assembler. Step navigation MUST keep draft values; only the final step’s submit «Apply swarm template» performs apply. Cancel MUST close the dialog without apply from any step. Actions MUST use primary Apply and secondary Cancel per `surface-form-chrome`. The guest form MUST NOT send `tenant`, skills, model, or goal fields. Submit MUST stay disabled while that board’s swarm apply is in flight. On project-gate or apply failure, field values MUST remain filled, the dialog MUST stay open on the step where submit occurred, the error MUST render in `div.swarm-template-error` with the message verbatim, and the guest MUST NOT clear the board renderer.

#### Scenario: Both surfaces expose swarm control

- **WHEN** the board document is loaded on the panel and on the page
- **THEN** each surface shows `data-testid="swarm-template"` labeled «Swarm template»

#### Scenario: Default one worker row

- **WHEN** the user opens the swarm form and reaches the Workers step
- **THEN** exactly one worker row is present and remove MUST NOT reduce workers below one

#### Scenario: Apply error keeps form values

- **WHEN** swarm apply fails after the user filled the form
- **THEN** the form fields stay filled and `div.swarm-template-error` shows the error text

#### Scenario: Three steps before apply

- **WHEN** the user opens Swarm template
- **THEN** Root fields show first, Workers second, Verifier/Assembler third, and Apply swarm template is available on the final step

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

### Requirement: Swarm create-as-done remains ungated by PR contract

`applySwarmTemplate` MUST continue to create the root in `done` through `createCard` without invoking `PrCompletionChecksPort`. Swarm expand MUST NOT set `prCompletionContract` or `prBoundUrl` on created cards. Existing swarm topology and wake rules MUST remain unchanged.

#### Scenario: Swarm root done without port

- **WHEN** a valid `applySwarmTemplate` succeeds
- **THEN** the root is in `done`, created cards omit PR fields, and the checks port was not called

### Requirement: Swarm drafts survive unrelated paint

Swarm step index and field drafts MUST live in renderer state. An unrelated paint while the swarm dialog is open on the same board MUST keep the visible step and the entered values. `removeBoardBody` MUST NOT blank those drafts. Apply payload, project gate, and step count MUST stay as in the living swarm form requirement. Switching boards MUST still abandon the form without a write.

#### Scenario: Worker title survives paint

- **WHEN** the user has typed a worker title and an unrelated paint runs on the same board
- **THEN** the swarm dialog stays on the workers step and the worker title is unchanged

---

### Requirement: Step change focuses the first control

After Next or Back shows a step, focus MUST move to the first focusable control in that visible step. The move MUST NOT use `scrollIntoView`. Cancel MUST still close without apply from any step.

#### Scenario: Next focuses the workers step

- **WHEN** the user activates Next on the root step
- **THEN** the workers step is visible and focus is on its first focusable control

#### Scenario: Back focuses the previous step

- **WHEN** the user activates Back on the verifier step
- **THEN** the workers step is visible and focus is on its first focusable control

### Requirement: Swarm wizard shows step progress

While the swarm template dialog is open, the UI MUST show which step is active as step N of 3 (Root, Workers, Verify). The indicator MUST update on Next and Back.

#### Scenario: Step indicator on root

- **WHEN** the swarm dialog opens on the root step
- **THEN** the UI indicates step 1 of 3

---

### Requirement: Swarm validates before Next

Next MUST NOT advance from a step while that step’s required fields are empty. Required fields are: root title on the root step; each worker title and project on the workers step; verifier title, verifier project, assembler title, and assembler project on the verify step. Apply MUST still validate the full draft. A short visible note MUST explain that verifier checks worker output and assembler merges results (one sentence, no new domain behavior).

#### Scenario: Empty root blocks Next

- **WHEN** root title is empty and the user activates Next
- **THEN** the dialog stays on the root step and shows a validation error

#### Scenario: Role note visible

- **WHEN** the verify step is shown
- **THEN** a short note describes verifier and assembler roles

---

### Requirement: Swarm toggle uses SDK button language

The control that opens the swarm template dialog MUST use `oc-sdk oc-sdk-btn` (or `mountButton`) per surface-form-chrome.

#### Scenario: Swarm toggle is an SDK button

- **WHEN** the swarm template toggle is painted
- **THEN** it carries `oc-sdk-btn` or was created via `mountButton`

### Requirement: Swarm uses uniform parent-child gates

Swarm root, workers, verifier, and assembler cards created by `applySwarmTemplate` MUST omit `triageDecomposedChildIds`. Uniform gates apply: open worker parents MUST NOT block the verifier from `ready`, start, review, or `done`, and open verifier parents MUST NOT block the assembler. The Assembler section of `buildSessionStartPrompt` MUST be added only for a card that has `triageDecomposedChildIds`. A swarm assembler card MUST keep the ordinary session prompt and MUST NOT receive that section solely because its title or role is assembler.

#### Scenario: Verifier in ready is claimable while a worker is open

- **WHEN** a swarm verifier is in `ready` with `parentIds` pointing at workers that remain in `running` or `todo`
- **THEN** it is a claim candidate when schedule and project gates pass

#### Scenario: Swarm assembler prompt has no decompose assembler section

- **WHEN** `buildSessionStartPrompt` runs for a swarm assembler card that omits `triageDecomposedChildIds`
- **THEN** the prompt does not contain a line `Assembler:`
