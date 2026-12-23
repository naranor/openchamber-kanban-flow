## ADDED Requirements

### Requirement: Manual Specify and Decompose start a service triage session

Guest «Specify» and «Decompose» on panel and page MUST NOT call `host.generate`, MUST NOT parse model JSON, and MUST NOT apply `specifyTriageCard` or `decomposeTriageCard` from the button handler. Each click MUST `POST /v1/triage/run` with `{ boardSlug, cardId, mode }` where `mode` is `specify` for «Specify» and `decompose` for «Decompose». The guest MUST return after that HTTP response and MUST NOT await the agent turn. Closing detail, closing the surface, switching cards, or switching boards MUST NOT stop the started session and MUST NOT discard a later agent apply. Goal-loop MAY still call `generateText`. The service and plugin MUST NEVER call a model.

#### Scenario: Specify click posts triage run and does not generate

- **WHEN** the user activates «Specify» on triage card `t`
- **THEN** the guest sends `POST /v1/triage/run` with `mode` `specify` and does not call `host.generate`

#### Scenario: Decompose click posts triage run and does not generate

- **WHEN** the user activates «Decompose» on triage card `t`
- **THEN** the guest sends `POST /v1/triage/run` with `mode` `decompose` and does not call `host.generate`

#### Scenario: Closed surface does not stop a started run

- **WHEN** «Decompose» has been accepted for card `t` and the surface then closes
- **THEN** the service session for `t` keeps running and a later successful `kanban_decompose` still writes the board

---

## MODIFIED Requirements

### Requirement: Guest host.generate specify and decompose contracts

The guest MUST call `host.generate` only through `src/host/generate.ts` (`generateText`). The service and plugin MUST NEVER call a model. Manual «Specify» and «Decompose» MUST NOT use `host.generate`. Remaining guest generate callers, including goal-loop, MUST omit `maxOutputTokens`. Product search of `src/**/*.ts` for `host.generate` / `.generate(` MUST still find the only product call site inside `src/host/generate.ts`.

#### Scenario: Specify generate parse failure leaves triage

- **WHEN** a remaining non-button generate caller receives model text that is not valid JSON
- **THEN** that caller does not apply triage composites, and manual «Specify» still does not call `host.generate`

#### Scenario: Model host error leaves triage

- **WHEN** `host.generate` rejects with `NO_MODEL` or `MODEL_FAILED` in a remaining guest generate caller
- **THEN** that caller shows the error, and manual «Specify» or «Decompose» still does not call `host.generate`

#### Scenario: Generate only via host adapter

- **WHEN** `src/**/*.ts` is searched for `host.generate` / `.generate(`
- **THEN** the only product call site is inside `src/host/generate.ts`

### Requirement: Projects gate and exact name resolution

Manual «Specify» and «Decompose» MUST NOT wait for guest `ProjectsState` and MUST NOT resolve `projectName` in the guest. The service MUST resolve the card project or the explicitly configured board `defaultProjectId` before starting the session. If neither exists, the start MUST fail with `Project is required to start` and MUST leave the card in `triage`. Agent decompose child project assignment MUST keep the living composite inherit rules.

#### Scenario: Projects not ready blocks decompose generate

- **WHEN** the user activates «Decompose» while guest projects status is `loading` or `error`
- **THEN** no `host.generate` call occurs, the guest posts `/v1/triage/run`, and a missing card/default project rejects with `Project is required to start`

#### Scenario: Ambiguous project name rejects apply

- **WHEN** `decomposeTriageCard` includes a child project that does not resolve to exactly one board project
- **THEN** no successful decompose write occurs and the card stays in `triage`

### Requirement: Auto-decompose board setting and create-only trigger

`BoardState.autoDecompose` MUST be stored only as `true` when the key is set and MUST be omitted when unset (never `false`). Wire `setBoardAutoDecompose` with `{ enabled: boolean }` MUST set or omit the key and append `board.auto_decompose_set`. The dispatcher, claim selection, and service triage start MUST NOT read `autoDecompose`. Guest code MUST NOT call `host.generate` because a card was created in `triage` or because the surface loaded triage cards. Moving a card into `triage` MUST NOT call `host.generate` for auto-decompose. Manual «Specify» and «Decompose» MUST start a service triage session through `POST /v1/triage/run` and MUST NOT use guest `host.generate`.

#### Scenario: Omitted flag does not block service triage

- **WHEN** a board omits `autoDecompose`, `maxConcurrentRunning` is set, and a card is in `triage` without `triageDecomposedChildIds`
- **THEN** a claim pass may start a triage agent session for that card

#### Scenario: Stored true does not change claim

- **WHEN** a board has `autoDecompose: true` and the same triage card and cap as the omitted case
- **THEN** claim selection treats that card the same as when the key is omitted

#### Scenario: Create while the surface is closed does not call host.generate

- **WHEN** a card is created in `triage` and no surface is open
- **THEN** guest code does not call `host.generate` for that card

#### Scenario: Move into triage does not call host.generate

- **WHEN** an existing card is moved into `triage`
- **THEN** no `host.generate` for auto-decompose runs for that card

#### Scenario: Enabling switch does not retroactively decompose

- **WHEN** triage cards already exist and `setBoardAutoDecompose` sets `autoDecompose` true
- **THEN** those existing cards are not decomposed by that command

#### Scenario: Create into triage with auto on runs decompose

- **WHEN** `autoDecompose` is true and a new card is created in `triage`
- **THEN** the guest does not enqueue `host.generate` for that card; a service claim pass may start it when `maxConcurrentRunning` is set

#### Scenario: Move into triage does not auto-decompose

- **WHEN** an existing non-triage card is moved into `triage` while `autoDecompose` is true
- **THEN** no `host.generate` for auto-decompose runs for that card

#### Scenario: Manual button does not generate

- **WHEN** the user activates «Specify» on a triage card
- **THEN** the guest does not call `host.generate` and the service start path runs instead

### Requirement: Triage UI on both surfaces

When detail shows a card with `columnId === 'triage'`, both panel and page MUST render `section.card-triage` with buttons «Specify» and «Decompose» after `div.card-detail-description`. Activating either button MUST NOT set a triage busy flag, MUST NOT disable the rest of the surface, and MUST NOT hold detail against Escape, Close, or card press. While `triageAgentPending` is true or the triage card has `assigneeSessionId`, the section MUST keep both buttons disabled for that card only. Closing detail or switching cards MUST leave the service session running. Start errors and `triageAgentError` MUST render in the section.

#### Scenario: Triage buttons only on triage cards

- **WHEN** detail opens a `todo` card
- **THEN** `section.card-triage` is not mounted

#### Scenario: Busy holds detail across live reload

- **WHEN** «Specify» was accepted and a foreign `board-changed` reloads the document while the card remains in `triage`
- **THEN** the detail panel for that card stays open, the rest of the surface stays interactive, and no guest generate busy lock is restored

### Requirement: Guest tempId to childIndex map and decompose link validation

Service-side validation of decompose children and links MUST keep the living named error messages for tool parity. Guest «Decompose» MUST NOT parse model JSON and MUST NOT map `tempId` values.

#### Scenario: Duplicate tempId rejects before apply

- **WHEN** a decompose apply carries two children that collide on the same child identity
- **THEN** the service shows a named link/child validation error and no write runs

#### Scenario: Link childIndex out of range rejects

- **WHEN** decompose apply has one child and a link with `childIndex: 1`
- **THEN** validation fails with a named error and no apply write runs

### Requirement: Guest surfaces triage_children_already_created notice

When a later document reload shows that a triage card already has `triageDecomposedChildIds`, the guest MUST NOT treat that as a generate/apply error. If `POST /v1/apply` is used by a non-button caller and returns HTTP 200 with top-level `notice: 'triage_children_already_created'`, that caller MUST keep the living no-write behavior. Manual «Decompose» MUST NOT wait on that apply.

#### Scenario: Manual decompose no-op shows notice

- **WHEN** a later `decomposeTriageCard` apply completes with service `notice: 'triage_children_already_created'`
- **THEN** the living no-write notice behavior holds, and manual «Decompose» itself does not wait on that guest apply

### Requirement: Closed surface and slug change reset known triage seed

The guest MUST NOT keep a per-slug seed of triage ids for the purpose of starting decompose. Closing the surface, opening it again, or changing `kanban-flow.selected-board-slug` MUST NOT start `host.generate` and MUST NOT by itself call `POST /v1/triage/run`. A session already started by a previous button click or by dispatcher claim MUST keep running. Service claim catch-up on process start is specified by `board-dispatcher` and MUST NOT depend on a surface being open.

#### Scenario: Re-open does not generate for existing triage

- **WHEN** triage card `t` exists, the surface closes, and the same board is opened again
- **THEN** no auto «Decompose» `host.generate` runs for `t`

#### Scenario: Board switch does not generate from the seed

- **WHEN** the user switches selected board from `default` to `ops` and `ops` already has a triage card
- **THEN** opening `ops` does not call `host.generate` for that card

#### Scenario: Re-open ready re-seeds without auto on existing triage

- **WHEN** triage card `t` exists, the surface closes, and the same board is opened again with `autoDecompose` true
- **THEN** no auto «Decompose» `host.generate` runs for `t`

#### Scenario: Board switch seeds per slug

- **WHEN** the user switches selected board from `default` to `ops`
- **THEN** the guest does not start `host.generate` from triage ids of either board

#### Scenario: Re-open does not cancel a started manual run

- **WHEN** «Specify» was accepted for `t`, the surface closes, and the board is opened again
- **THEN** the existing triage session for `t` is still attached or pending

### Requirement: Empty description allowed for specify

`specifyTriageCard`, decompose `kind: 'specify'`, and `kanban_clarify` MUST accept blank or whitespace-only `description` on the wire when `title` is non-blank after trim; domain `updateCard` inside the chain MUST persist `description` as given (including `""`). Only blank `title` MUST reject with `Card title is required`. Manual «Specify» MUST NOT parse guest model JSON.

#### Scenario: Specify with empty description applies

- **WHEN** `specifyTriageCard` applies with title `Only title` and `description: ""` on a triage card
- **THEN** one write persists title and empty description, moves to `todo`, and appends `card.triage_specified`

#### Scenario: Clarify tool allows empty description

- **WHEN** `kanban_clarify` runs with non-blank `title` and `description: ""`
- **THEN** apply succeeds and tool content reports success

### Requirement: Triage preserves goal fields and stays guest-LLM

Specify/decompose and related triage expands MUST preserve `goal`, `goalMoveLimit`, and goal runtime fields on surviving cards via spread. Triage button clicks MUST NOT add a service LLM. Goal-loop MUST reuse `generateText` and MUST NOT add a service LLM.

#### Scenario: Specify preserves goal flag

- **WHEN** a `triage` card with `goal: true` is specified to `todo`
- **THEN** the card still has `goal: true`

#### Scenario: Manual triage does not add a service model call

- **WHEN** «Decompose» starts through `/v1/triage/run`
- **THEN** the service starts a session and does not call `host.generate`

### Requirement: Swarm reuses triage project resolution helpers

Swarm guest project gating MUST reuse `resolveProjectName` and the same ProjectsState not-ready Error strings. Manual triage specify/decompose MUST NOT use that guest generate gate.

#### Scenario: Shared ambiguous project error text

- **WHEN** swarm resolve hits zero or multiple name matches for `"Alpha"`
- **THEN** the error text is `Ambiguous project name: Alpha`

---

## REMOVED Requirements

### Requirement: Generate prompts include card identity and body

**Reason**: Manual Specify and Decompose no longer build guest `host.generate` system prompts.
**Migration**: Service `buildTriageAgentPrompt` carries card identity. Goal-loop prompts stay under `goal-loop`.

### Requirement: Specify prompt teaches idea to task transformation

**Reason**: The guest Specify JSON prompt is no longer used by the buttons.
**Migration**: Specify mode uses the service triage session prompt with a no-children instruction.

### Requirement: Decompose prompt teaches splitting and links

**Reason**: The guest Decompose JSON prompt is no longer used by the buttons.
**Migration**: Decompose mode uses living `buildTriageAgentPrompt`.

### Requirement: Decompose prompt lists ready project names

**Reason**: Guest decompose generate no longer runs, so it no longer lists projects.
**Migration**: The agent reads projects through `kanban_projects`. Swarm keeps `resolveProjectName`.

### Requirement: Triage user prompt is never empty

**Reason**: Buttons no longer send a guest generate user prompt.
**Migration**: Session start prompt is built by the service from the card.
