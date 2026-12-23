# triage-orchestration Specification

## Purpose

Guest triage specify («Specify») and decompose («Decompose») via `host.generate` (capability `model`), atomic composite service apply with contiguous `seq`, off-by-default auto-decompose for newly created triage cards, idempotent re-decompose marker, and structured agent clarify/decompose tools without a service-side LLM.

## Requirements

### Requirement: Guest host.generate specify and decompose contracts

The guest MUST call `host.generate` only through `src/host/generate.ts` (`generateText`). The service and plugin MUST NEVER call a model. «Specify» MUST use a system prompt that requires raw JSON `{"title":"...","description":"..."}` only (`description` MAY be empty string). «Decompose» MUST use a system prompt that requires raw JSON either `{"kind":"specify","title":"...","description":"..."}` or `{"kind":"decompose","parent":{...},"children":[{"tempId":"...","title":"...","description?":"...","projectName?":"..."}],"links":[...]}`. The guest MUST `JSON.parse` trimmed model text; parse/shape failures MUST leave the card in `triage`, show a named error, and MUST NOT apply. `HostRequestError` including `NO_MODEL` and `MODEL_FAILED` MUST leave the card in `triage`, show the error, and MUST NOT apply. Product code MUST omit `maxOutputTokens` (no invented cap).

#### Scenario: Specify generate parse failure leaves triage

- **WHEN** «Specify» receives model text that is not valid specify JSON
- **THEN** the card stays in `triage`, an error is shown in `section.card-triage`, and no service apply runs

#### Scenario: Model host error leaves triage

- **WHEN** `host.generate` rejects with `NO_MODEL` or `MODEL_FAILED` during «Specify» or «Decompose»
- **THEN** the card stays in `triage`, the error is shown, and no service apply runs

#### Scenario: Generate only via host adapter

- **WHEN** `src/**/*.ts` is searched for `host.generate` / `.generate(`
- **THEN** the only product call site is inside `src/host/generate.ts`

---

### Requirement: Triage prompts preserve deliverable type

Guest specify and decompose system prompts (`buildSpecifySystemPrompt`, `buildDecomposeSystemPrompt`) and the service triage agent prompt (`buildTriageAgentPrompt`) MUST instruct the model to preserve the deliverable type requested by the card. A report, research, text, or facts-from-sources outcome MUST stay that outcome in the clarified parent and in child cards. Those prompts MUST NOT rewrite such a card into building software, scrapers, CLIs, APIs, or a codebase unless the card explicitly asks for code, an app, a service, tests, or a PR. They MUST forbid inventing a stack, files, or repository when the idea does not ask for them. `buildTriageAgentPrompt` MUST include a weather-report-versus-collector example of that rule.

#### Scenario: Agent triage prompt names preserve-deliverable rule

- **WHEN** `buildTriageAgentPrompt` is built for a triage card
- **THEN** the prompt contains `Preserve the deliverable type` and the weather report example, and does not tell the model to treat implement/fix/patch/optimize/ship as the default child-card framing

#### Scenario: Guest specify and decompose prompts name preserve-deliverable rule

- **WHEN** `buildSpecifySystemPrompt` and `buildDecomposeSystemPrompt` are built
- **THEN** each prompt contains wording that requires preserving the deliverable type

---

### Requirement: Triage decompose prompts build a child hierarchy

Guest `buildDecomposeSystemPrompt` and service `buildTriageAgentPrompt` MUST instruct the model to build a child hierarchy rather than only a flat list. They MUST state that siblings under the same parent are one level and may run in parallel, that nested children are sub-work of that parent, that the parent becomes Ready only when those children are Done or Archived, and that child cards do not wait for their parent to be Ready. They MUST teach the existing link shapes: every child links to the triage card, and nesting adds a link from the child to a mid-level child (`parentTempId` in guest JSON / `parentChildIndex` in the agent tool). They MUST forbid linking independent parallel siblings to each other.

#### Scenario: Agent triage prompt names hierarchy rule

- **WHEN** `buildTriageAgentPrompt` is built for a triage card
- **THEN** the prompt contains `Build a child hierarchy`, parallel-siblings wording, and `parentChildIndex`

#### Scenario: Guest decompose prompt names hierarchy rule

- **WHEN** `buildDecomposeSystemPrompt` is built
- **THEN** the prompt contains `Build a child hierarchy` and Ready-only-when-children-Done wording

---

### Requirement: Projects gate and exact name resolution

For guest «Decompose» (manual and auto), when `ProjectsState.status !== 'ready'`, the guest MUST NOT call `host.generate`, MUST show a projects-not-ready error, and MUST leave the card in `triage`. After a successful `kind: 'decompose'` parse, each non-blank `projectName` MUST resolve by exact equality to exactly one `project.name` in the ready projects list; zero or more than one match MUST error with no apply. Blank/absent `projectName` MUST create the child without assignee. «Specify» MUST NOT assign projects.

#### Scenario: Projects not ready blocks decompose generate

- **WHEN** the user activates «Decompose» while projects status is `loading` or `error`
- **THEN** no `host.generate` call occurs, an error is shown, and the card stays in `triage`

#### Scenario: Ambiguous project name rejects apply

- **WHEN** decompose JSON includes `projectName: "Alpha"` and ready projects contain zero or two entries named `Alpha`
- **THEN** no apply runs, an explicit error is shown, and the card stays in `triage`

---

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

---

### Requirement: Idempotent re-decompose marker

`triageDecomposedChildIds` MUST be omitted or a non-empty validated string ID array, set by `setTriageDecomposedMarker`, preserved by unrelated commands and round-tripped by storage. Ordinary `kind: 'decompose'` on a marked card in any column MUST still return HTTP 200 with `notice: 'triage_children_already_created'` and no write or emit. The marker records provenance; it MUST NOT reject a distinct authorized `kind: 'repair'` or replace the current graph. Repair replay MUST use the committed operation identity.

#### Scenario: Second decompose with marker is no-op

- **WHEN** a persisted marked card receives the original split again and later receives a new valid link repair in Triage
- **THEN** the split is a byte-preserving no-op and the repair changes only the requested relationships and resulting state

#### Scenario: Marker round-trips in board document

- **WHEN** a board with a non-empty decomposition marker is saved and reopened
- **THEN** the original IDs survive while readiness still follows current links

---

### Requirement: Auto-decompose board setting and create-only trigger

`BoardState.autoDecompose` MUST be stored only as `true` when the key is set and MUST be omitted when unset (never `false`). Wire `setBoardAutoDecompose` with `{ enabled: boolean }` MUST set or omit the key and append `board.auto_decompose_set`. The dispatcher, claim selection, and service triage start MUST NOT read `autoDecompose`. Guest code MUST NOT call `host.generate` because a card was created in `triage` or because the surface loaded triage cards. Moving a card into `triage` MUST NOT call `host.generate` for auto-decompose. Manual «Specify» and «Decompose» MUST still use guest `host.generate` and the composite apply path.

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

---

### Requirement: Triage UI on both surfaces

When detail shows a card with `columnId === 'triage'`, both panel and page MUST render `section.card-triage` with buttons «Specify» and «Decompose» after `div.card-detail-description` (description comes early in detail). While generate+apply is in flight for that card, both buttons MUST be disabled and `holdsDrafts` MUST treat triage busy as holding the detail. Closing detail or switching cards MUST clear triage busy and abandon the in-flight result (await-only; no late-generate apply). Errors and no-op notices MUST render in the section.

#### Scenario: Triage buttons only on triage cards

- **WHEN** detail opens a `todo` card
- **THEN** `section.card-triage` is not mounted

#### Scenario: Busy holds detail across live reload

- **WHEN** «Specify» is in flight and a foreign `board-changed` reloads the document while the card remains in `triage`
- **THEN** the detail panel for that card stays open with busy state preserved

---

### Requirement: Guest tempId to childIndex map and decompose link validation

For `kind: 'decompose'` model JSON, each child entry MUST include a non-blank `tempId` string unique within the `children` array. The guest MUST map each distinct `tempId` to the zero-based index of that child in array order before building service wire `links`. Each link entry MUST use either `parentCardId` equal to the triage parent card id and/or `parentChildIndex` / `childIndex` indices validated against `children.length`. Out-of-range indexes, duplicate `tempId` values, links referencing unknown `tempId`, or links with no resolvable parent endpoint MUST surface a named validation error with no `host.generate` retry and no apply. Service-side validation of the same rules MUST use the same named error messages for tool and guest parity.

#### Scenario: Duplicate tempId rejects before apply

- **WHEN** decompose JSON has two children sharing `tempId: "a"`
- **THEN** the guest shows a named link/child validation error and no service apply runs

#### Scenario: Link childIndex out of range rejects

- **WHEN** decompose JSON has one child and a link with `childIndex: 1`
- **THEN** validation fails with a named error and no apply runs

---

### Requirement: Card is not in triage eligibility error

Composite expansion for `specifyTriageCard` and `decomposeTriageCard` MUST run only when the target card exists and `columnId === 'triage'` at chain start. When the card is missing or not in `triage` (including after a concurrent move), the service MUST reject before write with error message exactly `Card is not in triage: <id>` (or the living equivalent locked name used in domain validation), MUST NOT call the write helper, and MUST NOT emit `kanban-flow.board-changed`. Guest and plugin surfaces MUST show that message verbatim.

#### Scenario: Specify on todo card rejects without write

- **WHEN** `POST /v1/apply` sends `specifyTriageCard` for a card currently in `todo`
- **THEN** response is 400 with `Card is not in triage: <id>`, no write occurs, and no emit occurs

---

### Requirement: Timeline labels for triage events

`section.card-events` MUST render read-only labels for triage card events when `eventsForCard` includes them: `card.triage_specified` as `Triage specified`, `card.triage_decomposed` as `Triage decomposed: <n> children` where `<n>` is `childIds.length`, and `card.triage_requested` as `Triage requested: <reason>` where `<reason>` is the event reason. `board.auto_decompose_set` MUST NOT appear in per-card timelines. Labels MUST follow the same reverse append-order display as other card events and MUST ignore `seq` in visible text.

#### Scenario: Timeline shows triage specified label

- **WHEN** a card detail timeline includes `card.triage_specified` for that card
- **THEN** one row reads `Triage specified` with no interactive controls

#### Scenario: Timeline shows decomposed child count

- **WHEN** a card has `card.triage_decomposed` with `childIds: ['c1','c2']`
- **THEN** the timeline row reads `Triage decomposed: 2 children`

#### Scenario: Timeline shows triage requested reason

- **WHEN** a card detail timeline includes `card.triage_requested` with reason `Ambiguous scope`
- **THEN** one row reads `Triage requested: Ambiguous scope`

---

### Requirement: Guest surfaces triage_children_already_created notice

When `POST /v1/apply` returns HTTP 200 with top-level `notice: 'triage_children_already_created'` and unchanged board/events bytes, guest «Decompose» (manual) MUST render that notice verbatim in `section.card-triage` without treating it as an error, MUST NOT repaint away busy until the flow settles, and MUST NOT call `renderer.setEvents` when the response events equal the prior document events. Auto-decompose idempotent no-op MUST surface the same notice when the user later opens detail for that card only if the orchestration retained the notice; otherwise the no-op MUST still avoid a false error state.

#### Scenario: Manual decompose no-op shows notice

- **WHEN** «Decompose» completes with service `notice: 'triage_children_already_created'`
- **THEN** `section.card-triage` shows that notice text and no error styling

---

### Requirement: Closed surface and slug change reset known triage seed

The guest MUST NOT keep a per-slug seed of triage ids for the purpose of starting decompose. Closing the surface, opening it again, or changing `kanban-flow.selected-board-slug` MUST NOT start `host.generate` for cards already in `triage`. Service claim catch-up on process start is specified by `board-dispatcher` and MUST NOT depend on a surface being open.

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

---

### Requirement: Generate prompts include card identity and body

Guest system prompts for «Specify» and «Decompose» MUST include the target card’s `id`, `title`, and `description` fields verbatim from the painted board state (after any in-flight edit drafts are ignored). Prompts MUST NOT omit `id`. Empty or whitespace-only `description` MUST still be sent as an empty string in the prompt body for specify flows.

#### Scenario: Specify prompt carries id title description

- **WHEN** «Specify» runs for card `c1` with title `T` and description `""`
- **THEN** the `host.generate` request system prompt includes `c1`, `T`, and an empty description section

---

### Requirement: Empty description allowed for specify

`specifyTriageCard`, decompose `kind: 'specify'`, and `kanban_clarify` MUST accept blank or whitespace-only `description` on the wire when `title` is non-blank after trim; domain `updateCard` inside the chain MUST persist `description` as given (including `""`). Only blank `title` MUST reject with `Card title is required`. Guest «Specify» parse success with empty description MUST still apply the composite chain.

#### Scenario: Specify with empty description applies

- **WHEN** `specifyTriageCard` applies with title `Only title` and `description: ""` on a triage card
- **THEN** one write persists title and empty description, moves to `todo`, and appends `card.triage_specified`

#### Scenario: Clarify tool allows empty description

- **WHEN** `kanban_clarify` runs with non-blank `title` and `description: ""`
- **THEN** apply succeeds and tool content reports success

### Requirement: deleteCard cleans triageDecomposedChildIds on survivors

When `deleteCard` removes id `x`, every surviving task MUST drop `x` from `triageDecomposedChildIds` and omit the key when empty.

#### Scenario: Survivor triage marker stripped

- **WHEN** survivor task listed `x` in `triageDecomposedChildIds` and `deleteCard` removes `x`
- **THEN** the survivor no longer references `x` in `triageDecomposedChildIds`

---

### Requirement: deleteCard prunes card.triage_decomposed childIds events

During event prune for `deleteCard`, every `card.triage_decomposed` event MUST remove the deleted id from `childIds` and MUST drop the entire event when `childIds` becomes empty.

#### Scenario: Triage decomposed event patched or dropped

- **WHEN** a `card.triage_decomposed` event includes deleted id `x` in `childIds` alongside other ids
- **THEN** the surviving event omits `x` from `childIds`

#### Scenario: Empty childIds drops event

- **WHEN** `childIds` would be empty after removing deleted id `x`
- **THEN** that `card.triage_decomposed` event is not in the pruned journal

### Requirement: Decompose children omit tenant inheritance

Triage decompose child creates MUST continue to omit `tenant` and `parentIds` on `createCard`. Later `linkCardParent` MUST NOT inherit or copy the parent's tenant onto children. Children remain without a tenant unless a later edit or a future slice passes `tenant`/`parentIds` on create.

#### Scenario: Decompose child has no tenant from parent

- **WHEN** a triage parent has `tenant: 'acme'` and decompose creates children then links them
- **THEN** each new child omits `tenant` after create and after link

### Requirement: Triage preserves pin on survivors and omits on new children

Specify/decompose commands that rewrite an existing triage card MUST preserve that card’s `skills`, `model`, and `modelProvider` when present. Child cards created by decompose MUST omit pin fields unless create-wire explicitly sets them (no inherit).

#### Scenario: Decompose children omit pin

- **WHEN** a triage parent with `model: 'm1'` is decomposed into children
- **THEN** each new child omits `skills`, `model`, and `modelProvider` and the parent still has `model: 'm1'` if it remains

#### Scenario: Specify preserves pin on survivor

- **WHEN** a triage card with `skills: ['s1']` and `model: 'm1'` is specified into `todo`
- **THEN** the survivor still has the same `skills` and `model`

### Requirement: Triage preserves goal fields and stays guest-LLM

Specify/decompose and related triage expands MUST preserve `goal`, `goalMoveLimit`, and goal runtime fields on surviving cards via spread. Triage MUST continue to use guest `generateText` only; goal-loop MUST reuse that adapter and MUST NOT add a service LLM.

#### Scenario: Specify preserves goal flag

- **WHEN** a `triage` card with `goal: true` is specified to `todo`
- **THEN** the card still has `goal: true`

### Requirement: Swarm reuses triage project resolution helpers

Swarm guest project gating MUST reuse `resolveProjectName` and the same ProjectsState not-ready Error strings as triage decompose. Triage specify/decompose behavior MUST NOT change in this slice beyond sharing those helpers.

#### Scenario: Shared ambiguous project error text

- **WHEN** swarm resolve hits zero or multiple name matches for `"Alpha"`
- **THEN** the error text is `Ambiguous project name: Alpha`

### Requirement: Auto-decompose control in board-settings dialog

The «Auto-decompose» switch MUST NOT be mounted on either surface, including `dialog.board-settings-dialog` and `section.board-filters`. Domain storage of `autoDecompose`, wire `setBoardAutoDecompose`, and event `board.auto_decompose_set` MUST remain so existing documents still load and apply.

#### Scenario: Settings dialog has no Auto-decompose switch

- **WHEN** the user opens Board settings on the panel or the page
- **THEN** no control labeled Auto-decompose is in the dialog

#### Scenario: Closed settings do not show the switch

- **WHEN** the settings dialog is closed
- **THEN** the filter toolbar does not show Auto-decompose

#### Scenario: Auto-decompose visible only in settings dialog

- **WHEN** the settings dialog is closed or open
- **THEN** no control labeled Auto-decompose is mounted on the panel or the page

### Requirement: Triage actions are readable secondary defaults

Specify and Decompose MUST remain activatable and MUST use variants that stay readable under surface-form-chrome (SDK tint default or outline/secondary). They MUST NOT rely on an unreadable solid primary+`primary-text` pairing. Triage errors MUST use `role="alert"` and `--oc-error-text`.

#### Scenario: Triage error is an alert

- **WHEN** a triage action fails with a message
- **THEN** the error node has `role="alert"` and uses error-text styling

### Requirement: Specify prompt teaches idea to task transformation

The guest «Specify» system prompt MUST instruct the model to turn the card's idea into a ready-to-work task. It MUST require a short specific `title` and a markdown `description` containing exactly the sections `## Goal`, `## Scope`, `## Out of scope`, `## Acceptance criteria` in that order. It MUST forbid inventing requirements, technologies, files, deadlines or numbers that the idea does not imply, MUST require stating assumptions explicitly when the idea is thin, MUST require preserving details already present in the card description, and MUST require writing `title` and `description` in the language of the idea. It MUST still require raw JSON `{"title":"...","description":"..."}` only, and MUST still include the card `id`, `title` and `description` verbatim in a single identity/body block without duplicating the full card body elsewhere.

#### Scenario: Specify system prompt carries instructions and card

- **WHEN** the Specify system prompt is built for card `c1` titled `Add export` with description `""`
- **THEN** it contains the four section headings in order, the no-invention rule, the language rule, the raw JSON shape, `c1`, `Add export`, and an empty description line without a second full paste of the card body

#### Scenario: Specify prompt names four sections without card duplicate

- **WHEN** specify generate prompts are built for a triage card
- **THEN** the prompt requires the four sections and does not paste a second full copy of the card description beyond the single identity/body block

---

### Requirement: Decompose prompt teaches splitting and links

The guest «Decompose» system prompt MUST instruct the model to either answer `kind: "specify"` when the task is a single piece of work, or `kind: "decompose"` with the fewest children that cover the whole task, each small and verifiable on its own. It MUST define that a parent cannot be finished before its children and that the target card is the parent. It MUST require every child to have a unique `tempId`, an imperative `title`, a `description` stating what to do and how completion is verified, and a link `{childTempId, parentCardId}` to the target card. It MUST explain that when child B needs child A finished first, the model emits `{childTempId: A, parentTempId: B}`, that only real dependencies are linked and cycles are forbidden. It MUST state that each child worker will not see the parent’s session context and MUST give one explicit example of dependency direction between children. It MUST require `parent` to be `{}`, MUST require raw JSON only in the two accepted shapes, and MUST require writing titles and descriptions in the language of the idea. It MUST include the card `id`, `title` and `description` verbatim and MUST list ready project names per the living requirement.

#### Scenario: Decompose system prompt carries instructions and card

- **WHEN** the Decompose system prompt is built for card `c1`
- **THEN** it contains the parent/child definition, the atomic `kind: "specify"` fallback, the `parentCardId` link rule, the sibling `parentTempId` rule, the two JSON shapes, child isolation from parent session context, one dependency-direction example, and `c1`

#### Scenario: Decompose prompt mentions child isolation and dependency direction

- **WHEN** decompose generate prompts are built
- **THEN** the text states that child workers lack parent context and includes one dependency-direction example
---

### Requirement: Decompose prompt lists ready project names

The guest «Decompose» system prompt MUST list the `name` of every project in the ready projects list passed to the builder and MUST state that `projectName` must be exactly one of those names or omitted. When the list is empty the prompt MUST state that no projects are available and `projectName` must be omitted. The existing projects gate and exact-name resolution MUST remain the enforcement.

#### Scenario: Project names appear in the prompt

- **WHEN** the Decompose system prompt is built with projects named `Alpha` and `Beta`
- **THEN** it lists `Alpha` and `Beta` and requires `projectName` to be one of them or omitted

#### Scenario: Empty project list forbids projectName

- **WHEN** the Decompose system prompt is built with no projects
- **THEN** it states no projects are available and `projectName` must be omitted

---

### Requirement: Triage user prompt is never empty

The `prompt` passed to `host.generate` for «Specify», «Decompose» and auto-decompose MUST be built from the card `title` and `description`, MUST contain a `Title:` line and a `Description:` line (the description line is present even when the description is empty), and MUST therefore be a non-empty string for every card. Product code MUST NOT pass `card.description` alone as the prompt.

#### Scenario: Fresh card with empty description sends a non-empty prompt

- **WHEN** «Specify» runs for a card with title `Add export` and description `""`
- **THEN** the `host.generate` request `prompt` contains `Title: Add export` and a `Description:` line and is not empty

#### Scenario: Decompose sends the same user prompt shape

- **WHEN** «Decompose» runs for a card with title `Add export` and description `""` and projects are ready
- **THEN** the `host.generate` request `prompt` equals the Specify user prompt for the same card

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
