## ADDED Requirements

### Requirement: Guest host.generate specify and decompose contracts

The guest MUST call `host.generate` only through `src/host/generate.ts` (`generateText`). The service and plugin MUST NEVER call a model. «Уточнить» MUST use a system prompt that requires raw JSON `{"title":"...","description":"..."}` only (`description` MAY be empty string). «Разложить» MUST use a system prompt that requires raw JSON either `{"kind":"specify","title":"...","description":"..."}` or `{"kind":"decompose","parent":{...},"children":[{"tempId":"...","title":"...","description?":"...","projectName?":"..."}],"links":[...]}`. The guest MUST `JSON.parse` trimmed model text; parse/shape failures MUST leave the card in `triage`, show a named error, and MUST NOT apply. `HostRequestError` including `NO_MODEL` and `MODEL_FAILED` MUST leave the card in `triage`, show the error, and MUST NOT apply. Product code MUST omit `maxOutputTokens` (no invented cap).

#### Scenario: Specify generate parse failure leaves triage

- **WHEN** «Уточнить» receives model text that is not valid specify JSON
- **THEN** the card stays in `triage`, an error is shown in `section.card-triage`, and no service apply runs

#### Scenario: Model host error leaves triage

- **WHEN** `host.generate` rejects with `NO_MODEL` or `MODEL_FAILED` during «Уточнить» or «Разложить»
- **THEN** the card stays in `triage`, the error is shown, and no service apply runs

#### Scenario: Generate only via host adapter

- **WHEN** `src/**/*.ts` is searched for `host.generate` / `.generate(`
- **THEN** the only product call site is inside `src/host/generate.ts`

---

### Requirement: Projects gate and exact name resolution

For guest «Разложить» (manual and auto), when `ProjectsState.status !== 'ready'`, the guest MUST NOT call `host.generate`, MUST show a projects-not-ready error, and MUST leave the card in `triage`. After a successful `kind: 'decompose'` parse, each non-blank `projectName` MUST resolve by exact equality to exactly one `project.name` in the ready projects list; zero or more than one match MUST error with no apply. Blank/absent `projectName` MUST create the child without assignee. «Уточнить» MUST NOT assign projects.

#### Scenario: Projects not ready blocks decompose generate

- **WHEN** the user activates «Разложить» while projects status is `loading` or `error`
- **THEN** no `host.generate` call occurs, an error is shown, and the card stays in `triage`

#### Scenario: Ambiguous project name rejects apply

- **WHEN** decompose JSON includes `projectName: "Alpha"` and ready projects contain zero or two entries named `Alpha`
- **THEN** no apply runs, an explicit error is shown, and the card stays in `triage`

---

### Requirement: Composite specify and decompose apply chain

The domain MUST export `applyBoardCommandChain(board, commands, priorEventCount)` that applies each `BoardCommand` in order, concatenates events with contiguous `seq`, and rejects an empty command list with a named error. Wire types `specifyTriageCard` and `decomposeTriageCard` MUST be expanded in the service to primitive commands then chained with one `writeDocument` and one `kanban-flow.board-changed` emit on mutating success. Guest MUST use one `applyAndSave` per composite with required `boardSlug`.

`specifyTriageCard` and decompose `kind: 'specify'` MUST expand to `updateCard` (full current `priorityText` encoding) → `moveCard` to `todo` → `recordTriageSpecified`, only when the card is in `triage`. Blank trimmed title MUST reject with `Card title is required` and no write.

`decomposeTriageCard` `kind: 'decompose'` MUST validate children non-empty, every child linked to `parentCardId === cardId`, indexes in range, and reject foreign `parentCardId`. Expanding MUST: optional parent `updateCard`; for each child `createCard` in `todo`, then `updateCard` when description non-empty, then optional `setCardAssignee`; then all `linkCardParent`; then `setTriageDecomposedMarker`; then parent `moveCard` to `todo`; then `recordTriageDecomposed`.

#### Scenario: Specify moves triage card to todo with triage event

- **WHEN** `specifyTriageCard` applies for a triage card with non-blank title and description
- **THEN** the card title/description update, `columnId` becomes `todo`, events include underlying update/move plus `card.triage_specified` with contiguous `seq`, and exactly one document write occurs

#### Scenario: Decompose creates children and marker atomically

- **WHEN** `decomposeTriageCard` with two children and links to the parent cardId applies on a triage card without a marker
- **THEN** both children exist in `todo` with parent links, the parent is in `todo` with `triageDecomposedChildIds`, events include creates/links/marker/move/`card.triage_decomposed`, and a mid-chain failure leaves the prior document unchanged

#### Scenario: Empty chain rejected

- **WHEN** `applyBoardCommandChain` is called with an empty commands array
- **THEN** it throws a named error and returns no board mutation

---

### Requirement: Idempotent re-decompose marker

`TaskCard.triageDecomposedChildIds` MUST be a non-empty readonly string array when set and MUST be omitted when unset. `setTriageDecomposedMarker` MUST set it. Other commands MUST preserve it when present. Store serialize/deserialize MUST round-trip it and reject malformed values. When `decomposeTriageCard` `kind: 'decompose'` runs and the marker is already set (any column), the service MUST return HTTP 200 with unchanged document bytes, MUST NOT call the write helper, MUST NOT emit `kanban-flow.board-changed`, and MUST include response field `notice` equal to `triage_children_already_created`.

#### Scenario: Second decompose with marker is no-op

- **WHEN** a card already has `triageDecomposedChildIds` and `decomposeTriageCard` kind decompose is applied
- **THEN** no new children are created, board/events bytes are unchanged, no emit occurs, and `notice` is `triage_children_already_created`

#### Scenario: Marker round-trips in board document

- **WHEN** a board with a marked card is serialized then deserialized
- **THEN** `triageDecomposedChildIds` equals the original non-empty id list

---

### Requirement: Auto-decompose board setting and create-only trigger

`BoardState.autoDecompose` MUST be stored only as `true` when enabled and MUST be omitted when off (never `false`). Wire `setBoardAutoDecompose` with `{ enabled: boolean }` MUST set or omit the key and append `board.auto_decompose_set`. The UI MUST show «Авторазложение» inside `section.board-filters` after the archived control on both surfaces.

Per selected `boardSlug`, the first settled document load after `ready(host)` MUST seed known triage ids with no orchestration. Auto-decompose MUST run only for a newly created task id that appears in `triage` after that seed when `autoDecompose === true` (create-only). Moving an existing card into `triage` MUST NOT auto-decompose. Cards present at seed (including created while the surface was closed) MUST NOT auto-decompose on that mount. Auto MUST use the same projects gate, generate, parse, and composite apply path as manual «Разложить», serialized on the existing `tail` queue. Failed auto MUST leave the card in `triage` and MUST NOT automatically retry.

#### Scenario: Enabling switch does not retroactively decompose

- **WHEN** triage cards already exist and the user turns «Авторазложение» on
- **THEN** those existing cards are not decomposed until a later create-only trigger

#### Scenario: Create into triage with auto on runs decompose

- **WHEN** `autoDecompose` is true, the surface is open and seeded, and a new card is created in `triage`
- **THEN** the guest enqueues one «Разложить» orchestration for that card id

#### Scenario: Move into triage does not auto-decompose

- **WHEN** an existing non-triage card is moved into `triage` while auto-decompose is on
- **THEN** no `host.generate` for auto-decompose runs for that card

---

### Requirement: Triage UI on both surfaces

When detail shows a card with `columnId === 'triage'`, both panel and page MUST render `section.card-triage` with buttons «Уточнить» and «Разложить». While generate+apply is in flight for that card, both buttons MUST be disabled and `holdsDrafts` MUST treat triage busy as holding the detail. Closing detail or switching cards MUST clear triage busy and abandon the in-flight result (await-only; no late-generate apply). Errors and no-op notices MUST render in the section.

#### Scenario: Triage buttons only on triage cards

- **WHEN** detail opens a `todo` card
- **THEN** `section.card-triage` is not mounted

#### Scenario: Busy holds detail across live reload

- **WHEN** «Уточнить» is in flight and a foreign `board-changed` reloads the document while the card remains in `triage`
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

`section.card-events` MUST render read-only labels for triage card events when `eventsForCard` includes them: `card.triage_specified` as `Triage specified`, and `card.triage_decomposed` as `Triage decomposed: <n> children` where `<n>` is `childIds.length`. `board.auto_decompose_set` MUST NOT appear in per-card timelines. Labels MUST follow the same reverse append-order display as other card events and MUST ignore `seq` in visible text.

#### Scenario: Timeline shows triage specified label

- **WHEN** a card detail timeline includes `card.triage_specified` for that card
- **THEN** one row reads `Triage specified` with no interactive controls

#### Scenario: Timeline shows decomposed child count

- **WHEN** a card has `card.triage_decomposed` with `childIds: ['c1','c2']`
- **THEN** the timeline row reads `Triage decomposed: 2 children`

---

### Requirement: Guest surfaces triage_children_already_created notice

When `POST /v1/apply` returns HTTP 200 with top-level `notice: 'triage_children_already_created'` and unchanged board/events bytes, guest «Разложить» (manual) MUST render that notice verbatim in `section.card-triage` without treating it as an error, MUST NOT repaint away busy until the flow settles, and MUST NOT call `renderer.setEvents` when the response events equal the prior document events. Auto-decompose idempotent no-op MUST surface the same notice when the user later opens detail for that card only if the orchestration retained the notice; otherwise the no-op MUST still avoid a false error state.

#### Scenario: Manual decompose no-op shows notice

- **WHEN** «Разложить» completes with service `notice: 'triage_children_already_created'`
- **THEN** `section.card-triage` shows that notice text and no error styling

---

### Requirement: Closed surface and slug change reset known triage seed

Per selected `boardSlug`, `knownTriageCardIds` (or equivalent seed set) MUST be established only on the first successful settled document load after each `ready(host)` cycle for that slug. Navigating away (surface closed / host teardown) and opening again MUST re-seed from the loaded document with no retroactive auto-decompose. Changing `kanban-flow.selected-board-slug` to another slug MUST seed a fresh set for the new slug without inheriting ids from the prior board. Cards present in the seed set MUST NOT trigger auto-decompose until a subsequent create-only event adds a new triage id after seeding.

#### Scenario: Re-open ready re-seeds without auto on existing triage

- **WHEN** triage card `t` exists at first load, the surface closes, and the same board is opened again with `autoDecompose` true
- **THEN** `t` is in the seed set and no auto «Разложить» runs for `t`

#### Scenario: Board switch seeds per slug

- **WHEN** the user switches selected board from `default` to `ops`
- **THEN** auto-decompose seeding uses only `ops` triage ids from that board’s first settled load

---

### Requirement: Generate prompts include card identity and body

Guest system prompts for «Уточнить» and «Разложить» MUST include the target card’s `id`, `title`, and `description` fields verbatim from the painted board state (after any in-flight edit drafts are ignored). Prompts MUST NOT omit `id`. Empty or whitespace-only `description` MUST still be sent as an empty string in the prompt body for specify flows.

#### Scenario: Specify prompt carries id title description

- **WHEN** «Уточнить» runs for card `c1` with title `T` and description `""`
- **THEN** the `host.generate` request system prompt includes `c1`, `T`, and an empty description section

---

### Requirement: Empty description allowed for specify

`specifyTriageCard`, decompose `kind: 'specify'`, and `kanban_clarify` MUST accept blank or whitespace-only `description` on the wire when `title` is non-blank after trim; domain `updateCard` inside the chain MUST persist `description` as given (including `""`). Only blank `title` MUST reject with `Card title is required`. Guest «Уточнить» parse success with empty description MUST still apply the composite chain.

#### Scenario: Specify with empty description applies

- **WHEN** `specifyTriageCard` applies with title `Only title` and `description: ""` on a triage card
- **THEN** one write persists title and empty description, moves to `todo`, and appends `card.triage_specified`

#### Scenario: Clarify tool allows empty description

- **WHEN** `kanban_clarify` runs with non-blank `title` and `description: ""`
- **THEN** apply succeeds and tool content reports success
