# card-creation Specification

## Purpose

A person or agent creates a card with optional explicit pin; pin does not inherit from parents. Optional tenant and parentIds still support create-time inheritance of the first non-empty parent tenant unless tenant is explicit.

## Requirements

### Requirement: Domain function createCard

The domain module and the domain barrel MUST export `createCard(board, input)` with `input = { id: string, title: string, columnId: ColumnId, nowIso: string, idempotencyKey?: string, description?: string, priority?: number | null, assigneeProjectId?: string | null, agentPlacement?: true }`. It MUST return a new `BoardState` and MUST NOT mutate `board` or any of its tasks. It MUST NOT read the clock and MUST NOT generate an id. The checks MUST run in this order. If `input.title.trim()` is empty it MUST throw `Card title is required`. If `input.columnId` is not one of the eight column ids at run time it MUST throw `Unknown column: <columnId>`. If a task with `input.id` already exists it MUST throw `Card id already exists: <id>`. Parent id checks, when `parentIds` is present, keep their living messages and run before agent column policy. Otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, tasks, idempotencyKeys? }`, preserving `board.userLabel`, `board.filters`, and existing `idempotencyKeys` when defined (and omitting them when absent), where `tasks` is the new card followed by every previous task in the previous order. When `input.idempotencyKey` is present and non-empty after `trim()`, the returned board MUST include a null-prototype own-key map with `trimmedKey → input.id`, preserving other prior entries and replacing a prior entry for that trimmed key. When the key is absent or blank after trim, the returned board MUST leave `idempotencyKeys` exactly as on the input board (including absent). A minimal input that sets only `id`, `title`, `columnId`, and `nowIso` MUST produce a card `{ id, title: input.title.trim(), description: '', columnId, createdAtIso: nowIso, updatedAtIso: nowIso }` and MUST omit `priority` and `assigneeProjectId` (the idempotency key MUST NOT be stored on the card). Other living optional create fields, when present, keep their existing specs. `columns` MUST equal `BOARD_COLUMNS`. Keyed **hits** are handled by `applyBoardCommand` / the service and MUST NOT be implemented by calling this mutating `createCard` on a hit.

When `description` is present it MUST be stored verbatim, including blank. When it is absent the stored description MUST be `''`. When `priority` is absent or `null` the card MUST omit `priority`. When `priority` is an integer number it MUST be stored, with `-0` stored as `0`. When `priority` is any other number it MUST throw `Priority must be an integer`. When `assigneeProjectId` is a string whose trim is empty it MUST throw `Project id is required`, unless an earlier agent-ready check already threw. When it is a non-blank string it MUST be stored as given. When it is absent or `null` the card MUST omit `assigneeProjectId`.

When `agentPlacement` is `true`, after the checks above, `columnId` `running` MUST throw `Cannot create a card in running`, `done` MUST throw `Use kanban_complete to move a card to done`, and `review` MUST throw `Use kanban_request_review to move a card to review`. `ready` MUST throw `Project is required to create a ready card` when `assigneeProjectId` is absent, `null`, or blank after trim. Parent openness MUST NOT demote or reject a requested `ready` column; uniform unfinished-children gates apply only after the card exists.

#### Scenario: Card goes first

- **WHEN** `createCard` runs on a board whose `tasks` are `[a, b]` with `input.id` `c` and `columnId` `todo`
- **THEN** the result `tasks` ids are `c`, `a`, `b`, and the card `c` has exactly the keys `id`, `title`, `description`, `columnId`, `createdAtIso`, and `updatedAtIso`, `description` equal to the empty string, both timestamps equal to `nowIso`, and the result `columns` equals `BOARD_COLUMNS`

#### Scenario: Title is trimmed

- **WHEN** `input.title` is `"  Write spec  "`
- **THEN** the stored title is `Write spec`

#### Scenario: Blank title

- **WHEN** `input.title` is `""`, `"   "`, or a string of tabs and newlines
- **THEN** `createCard` throws `Card title is required`

#### Scenario: Unknown column

- **WHEN** `input.columnId` is `backlog` (passed through a cast)
- **THEN** `createCard` throws `Unknown column: backlog`

#### Scenario: Duplicate id

- **WHEN** a task with the same id exists
- **THEN** `createCard` throws `Card id already exists: <that id>`

#### Scenario: Check order

- **WHEN** the title is blank and the column is unknown
- **THEN** `createCard` throws `Card title is required`
- **WHEN** the title is not blank, the column is unknown, and the id is a duplicate
- **THEN** `createCard` throws `Unknown column: <columnId>`

#### Scenario: Input board is untouched

- **WHEN** `createCard` returns
- **THEN** the input board still has its original `tasks` array contents and length, and each original task is the same object with unchanged fields

#### Scenario: Throwing does not mutate

- **WHEN** `createCard` throws for any of the three reasons
- **THEN** the input board is unchanged

#### Scenario: Board user label is preserved

- **WHEN** `createCard` runs on a board with `userLabel` `'Ann'` and `filters` `{ search: 'x' }`
- **THEN** the returned board has `userLabel` `'Ann'` and `filters` `{ search: 'x' }`
- **WHEN** `createCard` runs on a board without `userLabel` or `filters`
- **THEN** the returned board has neither key

#### Scenario: Keyed miss records map entry

- **WHEN** `createCard` runs with `idempotencyKey: "  k1  "` and `input.id` `c`
- **THEN** the returned board map own entry `k1` equals `c` and the card itself has no idempotency field

#### Scenario: Unkeyed create preserves existing map

- **WHEN** the input board already has `idempotencyKeys` own entry `k0 → old` and `createCard` runs without a key
- **THEN** the returned board still has `k0 → old`

#### Scenario: Description and priority are stored when provided

- **WHEN** `createCard` runs with `description` `  keep  ` and `priority` `2` on column `todo`
- **THEN** the card description is `  keep  ` and `priority` is `2`

#### Scenario: Agent ready without a project is rejected

- **WHEN** `createCard` runs with `agentPlacement: true`, `columnId` `ready`, and no `assigneeProjectId`
- **THEN** it throws `Project is required to create a ready card` and the board is unchanged

#### Scenario: Ready with open parent stores ready

- **WHEN** `createCard` runs with `columnId` `ready`, a valid project when `agentPlacement` is `true`, and `parentIds` naming a parent in `todo`
- **THEN** the new card’s `columnId` is `ready` with those `parentIds`

#### Scenario: Agent cannot create running, done, or review

- **WHEN** `createCard` runs with `agentPlacement: true` and `columnId` `running`, then `done`, then `review`
- **THEN** the errors are `Cannot create a card in running`, `Use kanban_complete to move a card to done`, and `Use kanban_request_review to move a card to review`, and the board is unchanged after each call

### Requirement: Create command

`createBoardReady(renderer, deps)` MUST require `deps: BoardReadyDeps` with `surface: 'panel' | 'page'` per `live-board` (panel and page MUST pass their surface; no phantom clock-deps object is required). `panel.ts` and `page.ts` MUST NOT inject board-mutation `id` or `nowIso` into `POST /v1/apply` create payloads (the service injects create `id` and `nowIso` via deps before `applyBoardCommand`). The function it returns MUST store its `host` argument on each call, MUST load board and events through the service document contract (`GET /v1/document` after migrate per `board-service`), and on success MUST call `renderer.setEvents(events)` and `renderer.renderBoard(state, handlers)` where `handlers.onCreateCard(columnId, title)` returns a promise of `BoardState`. `onCreateCard` MUST use the host stored by the latest call. It MUST run, in order behind the shared `applyAndSave` queue: build wire `{ type: 'createCard', input: { title, columnId } }` (no `id`, no `nowIso`); `POST /v1/apply`; update renderer from the service response. All board commands MUST share one `applyAndSave` function for service apply, bumping the load token, and updating renderer events, and `src/ui/boardReady.ts` MUST contain exactly **zero** `saveBoard(` call sites. A command MUST issue at most one apply per invocation and MUST NOT call apply when an earlier step threw. Every throw MUST reject with that same error and MUST NOT change the load token or update `renderer.setEvents`. After apply succeeds, when `host === latestHost` it MUST increase the load token by one and call `renderer.setEvents` with the returned events when present; in every case it MUST resolve `outcome.board`. A load that started before that increase and settles after it MUST NOT paint. A load that starts after it MUST paint normally. A load that settled before it is not affected.

#### Scenario: Surfaces pass required surface discriminant

- **WHEN** the sources of `src/panel.ts` and `src/page.ts` are read
- **THEN** panel calls `createBoardReady(renderer, { surface: 'panel' })` and page calls `createBoardReady(renderer, { surface: 'page' })`

#### Scenario: Surfaces inject the id and the clock

- **WHEN** the sources of `src/panel.ts`, `src/page.ts`, and `src/ui/boardReady.ts` are read
- **THEN** create apply wire payloads omit `id` and `nowIso`, the service apply path injects them, and `src/ui/boardReady.ts` contains neither guest-side `randomUUID` nor `toISOString` for board mutations

#### Scenario: Save is one write of the stored board plus the card

- **WHEN** the service document holds board `B` and `onCreateCard('todo', 'Write spec')` runs while the service injects `id-1` and `2026-12-04T00:00:00.000Z`
- **THEN** `POST /v1/apply` runs once, the service document gains appended `{ kind: 'card.created', cardId: 'id-1', columnId: 'todo', timestamp: '2026-12-04T00:00:00.000Z', seq: <contiguous> }` and board state with one card `{ id: 'id-1', title: 'Write spec', description: '', columnId: 'todo', createdAtIso: '2026-12-04T00:00:00.000Z', updatedAtIso: '2026-12-04T00:00:00.000Z' }` first in `tasks`, updates `renderer.setEvents`, and resolves that board

#### Scenario: Latest host is used

- **WHEN** the ready function is called with host `h1` and then with host `h2`, and the handlers painted by the first call are invoked
- **THEN** service requests use `h2` as the active guest host

#### Scenario: Read failure

- **WHEN** service document load rejects with an error `e`
- **THEN** `onCreateCard` rejects with `e`, no apply mutation occurs, and the load token is unchanged

#### Scenario: Domain failure

- **WHEN** the title is blank
- **THEN** `onCreateCard` rejects with `Card title is required`, no apply mutation occurs, and the load token is unchanged

#### Scenario: Write failure

- **WHEN** `POST /v1/apply` rejects with an error `e`
- **THEN** `onCreateCard` rejects with `e` and the load token is unchanged

#### Scenario: Oversize failure

- **WHEN** the service rejects apply because the document cannot be written
- **THEN** `onCreateCard` rejects with the service error message and no document mutation occurs

#### Scenario: Event log oversize

- **WHEN** `POST /v1/apply` rejects with a write failure while appending `card.created`
- **THEN** `onCreateCard` rejects with that service error, the document is unchanged, and the load token is unchanged

#### Scenario: Earlier load does not overwrite a created card

- **WHEN** a load starts, then `onCreateCard` succeeds, then the earlier load settles with the board without the card
- **THEN** the painted board still contains the created card

#### Scenario: Later load paints

- **WHEN** `onCreateCard` succeeds and then a new load starts and settles with a board that has another card
- **THEN** that board is painted

#### Scenario: Only the command writes

- **WHEN** the sources of `src/panel.ts`, `src/page.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/cardEvents.ts`, and `src/ui/formatTime.ts` are read
- **THEN** none contains `saveBoard`, `.get(`, `.set(`, or `.delete(`, and `src/ui/boardReady.ts` contains exactly zero `saveBoard(` call sites that all commands reach through service apply

### Requirement: Create form

Each visible column header MUST contain one `+` button after the heading text. The renderer MUST keep at most one form. The form MUST be one `div.board-card-form` placed between the header and the `div.board-cards` of its column, containing one `mountTextField` with label `Title` and the buttons `Create` and `Cancel`. The form state MUST hold a `formId` from a renderer counter, the column id, the draft, an error, and a busy flag. Every newly opened form, including one that replaces another, MUST take a new `formId`. `+` while busy MUST do nothing (including when a busy form's column is hidden by turning `Show archived` off, showing no extra UI note). `+` on the column of the open form MUST do nothing. `+` on any other column, when not busy, MUST replace the form with an empty form on that column. The draft MUST be stored on the field `onChange` and that handler MUST NOT repaint. `Create` while busy MUST do nothing. Otherwise `Create` MUST set busy and clear the error, repaint with the `Create` button `loading` and `Cancel` and the field disabled, and call `handlers.onCreateCard(columnId, draft)`. When it resolves and the open form still has the same `formId`, the renderer MUST set the form state to none and call `renderBoard(next, handlers)`. When it rejects and the open form still has the same `formId`, the renderer MUST clear busy, set the error to `error.message` (`String(reason)` for a non-`Error`), and repaint with the same draft, the form still open on the same column, and the field `error` set to that text. If the rejection arrives while `this.form.columnId` is not in `visibleColumns(state)`, the form MUST be dropped without showing the error (accepted loss when the user hides the form's column before rejection). When the form has no longer the same `formId`, the result MUST be ignored: the renderer MUST NOT paint and MUST NOT delete or rewrite the saved card, and the painted state stays as the other paint left it. `Cancel` MUST close the form, drop the draft, and call no handler and no guest board/events storage method.

Every `renderBoard` call, from a load or from the result of a command, other than the one that the form's own success path makes, MUST keep an open form with its draft, error, and busy flag—EXCEPT that when `!this.form.busy` and `this.form.columnId` is no longer in `visibleColumns(state)` (such as `archived` after turning `Show archived` off), `paint()` MUST cleanly drop `this.form = null`. Creating a card MUST NOT clear active board filters; if the newly created card passes `matchesBoardFilters`, it MUST appear in the column in `visibleCardsInColumn` order (`cardsInColumn` order), so a card without a priority comes after every card with a priority and after older cards without one; if it does not match active filters, it MUST be persisted in the service document via `onCreateCard`, omitted from the visible column cards and counts, and close the create form cleanly.

#### Scenario: Empty board has eight plus buttons

- **WHEN** an empty unfiltered board is painted
- **THEN** exactly seven `+` buttons exist inside `.board-column-header` (one per visible column `triage`..`done`), `nav.board-switcher` holds seven buttons, `section.board-filters` holds the three filter buttons, no form, and no `div.board-card` exists
- **WHEN** `filters: { showArchived: true }` is set on the empty board
- **THEN** eight `+` buttons exist inside `.board-column-header` and eight buttons exist in `nav.board-switcher` (one per column including `archived`)

#### Scenario: Create a card

- **WHEN** the user presses `+` in `todo`, types `Write spec`, and presses `Create`
- **THEN** the form is gone, `To Do 1` is the heading, and the first `div.board-card` in `todo` has the text `Write spec`
- **WHEN** `filters` is `{ assigneeProjectId: 'p1' }` and `Create` succeeds in `todo` with title `'Write spec'`
- **THEN** the form closes, `To Do 0` remains the heading, `POST /v1/apply` persists `'Write spec'` in the service document and preserves `{ assigneeProjectId: 'p1' }` on the board, and the card is omitted from visible columns

#### Scenario: Blank title keeps the form

- **WHEN** the title is `"   "` and `Create` is pressed
- **THEN** the form stays open on the same column, the draft is `   `, the shown error is `Card title is required`, no successful `POST /v1/apply` occurred, and `Create` is not `loading`

#### Scenario: Host error keeps the draft

- **WHEN** `POST /v1/apply` rejects with `Error("quota")`
- **THEN** the form stays open with the draft and the shown error `quota`

#### Scenario: Non-Error rejection text

- **WHEN** `onCreateCard` rejects with the string `boom`
- **THEN** the form stays open and the shown error is `boom`

#### Scenario: Reopened form takes a new id

- **WHEN** a form is open and busy, the user cannot press `+`, a load error clears it, a new load paints, the user opens a form again, and the old `onCreateCard` then rejects
- **THEN** the new form shows no error from the old result

#### Scenario: Form position

- **WHEN** a form is open on `todo` with cards present
- **THEN** in the `todo` section the order of children is `div.board-column-header`, `div.board-card-form`, `div.board-cards`

#### Scenario: Cancel writes nothing

- **WHEN** the user types in the field and presses `Cancel`
- **THEN** the form is gone, the board is unchanged, and guest `storage.get` / `storage.set` are not called for `kanban-flow.board` or `kanban-flow.events` by the press

#### Scenario: One form at a time

- **WHEN** a form is open on `todo` with draft `x` and the user presses `+` on `ready`
- **THEN** only one `div.board-card-form` exists, it is in `ready`, and its draft is empty
- **WHEN** the user then presses `+` on `ready`
- **THEN** the form and its draft are unchanged

#### Scenario: Busy ignores presses

- **WHEN** `Create` was pressed and `onCreateCard` has not settled
- **THEN** `Create` is `loading`, `Cancel` and the field are disabled, a second `Create` press does not call the handler again, and a `+` press changes nothing

#### Scenario: Repaint by a load keeps the form

- **WHEN** a form is open with draft `abc` on a visible column and a load paints the board
- **THEN** the form is still open on the same column with draft `abc`
- **WHEN** a non-busy form is open on `archived` (`showArchived: true`) and a repaint sets `showArchived` off
- **THEN** the form is cleanly dropped without error
- **WHEN** a busy form is open on `archived`, `Show archived` toggles off before `onCreateCard` settles, and `onCreateCard` then rejects with `'boom'`
- **THEN** the busy form stays silent while pending (`+` on other columns stays ignored) and is cleanly dropped on rejection without showing the error

#### Scenario: Repaint keeps error and busy

- **WHEN** a form shows error `Card title is required`, or is busy, and a load paints the board
- **THEN** the form keeps that error, or keeps `Create` `loading` and `Cancel` disabled

#### Scenario: Result after the form is gone

- **WHEN** `Create` was pressed, a load error cleared the form, and `onCreateCard` then resolves
- **THEN** the result is not painted, the screen shows what the load error left, and the card stays in the service document

#### Scenario: New card is first

- **WHEN** a column holds cards `a` and `b` in that order, none has a priority, all three cards have the same `createdAtIso`, and a card `c` is created there
- **THEN** its `div.board-card` nodes are `c`, `a`, `b` in that order and each has `data-card-id` equal to its id

#### Scenario: New card follows the order rule

- **WHEN** a column holds a card `p` with priority `1` and an older card `o` without a priority, and a card `c` is created there with a later `createdAtIso`
- **THEN** its `div.board-card` nodes are `p`, `o`, `c` in that order

### Requirement: Two surfaces may write

After multi-board support, the panel and the page MUST both be able to run the create command and the edit command through the **same keep-running service writer** (`POST /v1/apply` with required top-level `boardSlug` for the selected board, serialized in the service mutex per `board-service`). Each guest command MUST still queue on the per-surface `tail`, but persistence ordering is defined by the service single-writer mutex, not guest `storage.set` last-writer-wins. The slice MUST NOT merge distinct board catalogs in the guest and MUST refresh an open surface when `kanban-flow.board-changed` fires or after its own apply resolves, loading the selected board’s document only.

#### Scenario: Sequential creates on two surfaces

- **WHEN** the panel creates a card on `default` and finishes, and then the page creates a card on `default`
- **THEN** the `default` board document contains both cards

#### Scenario: Other surface is not refreshed

- **WHEN** the panel creates a card while the page has a painted board and the page has not yet received `kanban-flow.board-changed` or its own command result
- **THEN** the page keeps its prior painted board until reload or apply on that surface

#### Scenario: Overlapping creates

- **WHEN** both surfaces issue creates for the same `boardSlug` while the service mutex serializes applies
- **THEN** that board’s document contains both cards in apply order without guest storage writes for board/events SoT

#### Scenario: Edit after a create on the other surface

- **WHEN** the panel creates card `x` on the shared selected board and finishes, and then the page edits card `a` after reload or service event
- **THEN** that board’s document contains both `x` and the edited `a`

---

### Requirement: Create command boardSlug scope

The create command path MUST `POST /v1/apply` with top-level `boardSlug` equal to the surface’s selected board and MUST NOT omit it or invent `default` when another board is selected.

#### Scenario: Create applies to selected board

- **WHEN** the selected board is `ops` and the user creates a card from a column header
- **THEN** apply includes `boardSlug: "ops"` and the new card appears only on the `ops` board

### Requirement: Create into triage may trigger auto-decompose on open surfaces

After the per-`boardSlug` first settled document load seeds known triage ids without orchestration, when `onCreateCard` (or a foreign `board-changed` reload) results in a **new** task id with `columnId === 'triage'` and `board.autoDecompose === true`, the open guest surface MUST enqueue exactly one manual «Decompose» orchestration for that id on the existing `tail` queue (same generate+parse+`decomposeTriageCard` path as `onDecomposeTriageCard`). Moving an existing card into `triage` MUST NOT trigger auto-decompose. Cards already in triage at seed time (including cards created while the surface was closed) MUST NOT auto-decompose on that mount. Flipping «Auto-decompose» on MUST NOT retroactively decompose existing triage cards.

#### Scenario: New triage create with auto on enqueues decompose

- **WHEN** the surface is seeded, `autoDecompose` is true, and `onCreateCard('triage', 'Raw idea')` succeeds
- **THEN** one decompose orchestration is queued for the new card id after `card.created` is visible

#### Scenario: Create while auto off does not enqueue

- **WHEN** `autoDecompose` is absent and a new card is created in `triage`
- **THEN** no `host.generate` runs for auto-decompose

#### Scenario: Move into triage does not enqueue

- **WHEN** auto-decompose is enabled and an existing `todo` card is moved to `triage`
- **THEN** no auto decompose orchestration runs for that id

### Requirement: Create into ready enqueues dispatcher wake

Creating a card directly into `ready` MUST enqueue a claim+stale dispatcher pass for that `boardSlug` after the successful apply write/emit. A keyed **replay** create MUST NOT enqueue any dispatcher pass even when the existing card’s column is `ready` or the request names `ready`.

#### Scenario: Create ready wakes claim pass

- **WHEN** a non-replay `createCard` inserts a new card into `ready` on a board with `maxConcurrentRunning` set and free capacity
- **THEN** a claim+stale pass is enqueued for that board

#### Scenario: Replay create into ready does not wake

- **WHEN** key `k1` already maps to a card in `ready` and a keyed replay create requests `columnId: "ready"`
- **THEN** no claim or stale dispatcher pass is enqueued for that apply

### Requirement: Optional idempotency key on create wire and replay

Guest/plugin create wire MUST allow optional `idempotencyKey` beside `title` and `columnId` and MUST still omit guest `id` and `nowIso`. Missing field, JSON `null`, or a string empty after `trim()` MUST mean an absent key (ordinary create: new id every time). Any other non-string key value MUST be rejected by the service as `Invalid apply wire` before domain. A present key MUST be stored and compared as `trim()` with case preserved (`Ab` is not equal to `ab`). This slice MUST NOT install a length or alphabet cap on keys.

Every successful service `createCard` response MUST include top-level `cardId` naming the created or existing card. The guest create form MUST remain title-only with no idempotency control. `onCreateCard(columnId, title)` MUST omit `idempotencyKey` from apply input.

`applyBoardCommand` for keyed create when the trimmed key maps to an id present in `tasks` MUST return `{ board, events: [] }` without calling `createCard` and without appending `card.created`. HTTP replay MUST use the full catalog journal plus that `cardId`, not the empty domain delta.

Internal triage decompose child creates MUST omit `idempotencyKey`. A replay MUST NOT re-trigger auto-decompose: historical `card.created` in the returned journal MUST NOT be treated as a new create.

#### Scenario: First keyed create records mapping and cardId

- **WHEN** `POST /v1/apply` createCard runs with non-blank trimmed `idempotencyKey` `k1`, title `Alpha`, and column `todo` on board `default`
- **THEN** the response is 200 with top-level `cardId` equal to the new card id, the board has one new task with title `Alpha`, `idempotencyKeys` own entry `k1` equals that id, and one `card.created` is appended

#### Scenario: Replay returns same current card without second create

- **WHEN** key `k1` already maps to card `c1` with title `Alpha` and column `todo`, an unkeyed card `c2` was created later, and `c1` was then edited to title `AlphaEdited`, and a second createCard uses key `k1` with title `Beta` and column `ready`
- **THEN** the 200 body `cardId` is `c1` (not `c2`), `board.tasks` still contains both cards with `c1.title` equal to `AlphaEdited` and `c1.columnId` equal to `todo`, task count is unchanged, no new `card.created` is appended, catalog bytes are unchanged, and `kanban-flow.board-changed` is not emitted

#### Scenario: Trimmed key matches stored key

- **WHEN** a card was created with key `k1` and a later create sends `idempotencyKey: "  k1  "`
- **THEN** the response `cardId` is the original card and the map key remains exactly `k1`

#### Scenario: Case-sensitive keys are distinct

- **WHEN** create runs with key `Ab` then create runs with key `ab` on the same board
- **THEN** two distinct cards exist and the map has both `Ab` and `ab`

#### Scenario: Absent blank and null key create ordinarily

- **WHEN** create runs with missing key
- **THEN** a new card id is allocated
- **WHEN** create runs with `idempotencyKey: null`
- **THEN** a distinct new card id is allocated
- **WHEN** create runs twice with `idempotencyKey: "  "`
- **THEN** two distinct card ids are allocated and the map gains no entry for a blank key

#### Scenario: Empty title rejects before key lookup even when mapped

- **WHEN** key `k1` already maps to an existing card and create runs with `idempotencyKey: "k1"` and blank trimmed title
- **THEN** the response is 400 with message `Card title is required`, the board and map are unchanged, and the body is not a successful card return

#### Scenario: Unknown column rejects before key lookup even when mapped

- **WHEN** key `k1` already maps to an existing card and create runs with `idempotencyKey: "k1"`, non-empty title, and `columnId: "backlog"`
- **THEN** the response is 400 with message `Unknown column: backlog`, the board and map are unchanged, and the existing card is not returned as success

#### Scenario: Guest form omits the key control

- **WHEN** the panel and page create form markup is inspected
- **THEN** there is no idempotency key field; only the living Title / Create / Cancel controls appear

---

### Requirement: CreateCard tenant inheritance and parentIds

`CreateCardInput` MUST allow optional `tenant?: string | null` and optional `parentIds?: readonly string[]` beside living fields. Domain `createCard` MUST accept only `string | null | absent` for `tenant` and `readonly string[] | absent` for `parentIds` (service rejects other types as `Invalid apply wire` before domain on non-replay paths).

On a keyed idempotent **hit**, request `tenant` and `parentIds` MUST NOT be read or validated. Living empty-title and unknown-column gates MUST still run before key lookup.

Non-replay order after living title/column/id gates:

1. `parentIds` absent or `[]` → omit on card. Otherwise validate the full list in array order with living link messages as if linking each parent onto the new id (first failure aborts; board unchanged).
2. Persist the requested `columnId` (parent openness MUST NOT demote `ready`). `card.created.columnId` MUST equal that column. Create still prepends the card and appends only `card.created` (no `card.linked`).
3. Tenant: key absent → first accepted parent with non-empty `tenant`, else omit. Key present: value equal to `NO_TENANT_FILTER_OPTION_ID` → throw `Tenant label is reserved`; `null` / `''` / whitespace-only → omit; other string → store verbatim (no inherit).

Guest create form MUST remain title-only. Human `onCreateCard(columnId, title)` MUST omit `tenant` and `parentIds`.

#### Scenario: Inherit first non-empty parent tenant in pass order

- **WHEN** parents `p1` (no tenant), `p2` (`tenant: 'acme'`), `p3` (`tenant: 'other'`) exist and create runs without a `tenant` key with `parentIds: ['p1', 'p2', 'p3']`
- **THEN** the new card has `tenant: 'acme'` and `parentIds: ['p1', 'p2', 'p3']`

#### Scenario: Explicit empty overrides inheritance

- **WHEN** parent `p1` has `tenant: 'acme'` and create runs with `tenant: ''` and `parentIds: ['p1']`
- **THEN** the new card has no `tenant` key and still stores `parentIds: ['p1']`

#### Scenario: Explicit non-empty overrides inheritance

- **WHEN** parent `p1` has `tenant: 'acme'` and create runs with `tenant: 'other'` and `parentIds: ['p1']`
- **THEN** the new card has `tenant: 'other'`

#### Scenario: Reserved tenant label rejected

- **WHEN** create runs with `tenant` equal to `NO_TENANT_FILTER_OPTION_ID`
- **THEN** create throws `Tenant label is reserved` and the board is unchanged

#### Scenario: Replay ignores tenant and parentIds

- **WHEN** key `k1` maps to an existing card and a replay create sends different `tenant` and `parentIds`
- **THEN** the response `cardId` is the existing card, the stored tenant and parentIds are unchanged, and no parent validation runs for the replay payload

#### Scenario: Guest form omits tenant

- **WHEN** panel and page create form markup is inspected
- **THEN** there is no tenant field; only living Title / Create / Cancel controls appear

#### Scenario: Missing parent id aborts before insert

- **WHEN** create runs with `parentIds: ['ghost']` and no such card exists
- **THEN** create throws `Card not found: ghost` and the board is unchanged

#### Scenario: Self parent id rejected

- **WHEN** create runs with `input.id` `c1` and `parentIds: ['c1']`
- **THEN** create throws `Card cannot depend on itself: c1` and the board is unchanged

#### Scenario: Persisted ready with closed parents still wakes

- **WHEN** create requests `ready` with only closed parents
- **THEN** the card is stored in `ready`, `card.created.columnId` is `ready`, and a claim+stale wake is enqueued as today

Living wake rule “create into ready” is interpreted as **persisted** `columnId === 'ready'` only.

### Requirement: CreateCard optional runtime pin

Non-replay `createCard` / create-wire MUST accept optional `skills`, `model`, and `modelProvider` with the same storage and validation rules as `updateCard` (including newline reject, provider-requires-model, and `/` reject). When a pin key is absent, the new card MUST omit that field (MUST NOT inherit pin from parents). Keyed idempotent replay MUST NOT read or validate request pin fields and MUST return the existing `cardId` unchanged. The human create form MUST remain title-only.

#### Scenario: Create with model and skills

- **WHEN** create runs with `skills: ['s1']`, `model: 'm1'`, `modelProvider: 'p1'`
- **THEN** the new card stores those fields and omits none of them

#### Scenario: Absent pin does not inherit from parents

- **WHEN** create runs with `parentIds` whose parents have `model`/`skills` and the request omits pin keys
- **THEN** the new card omits `skills`, `model`, and `modelProvider`

#### Scenario: Replay ignores pin

- **WHEN** a keyed create hits an existing card and the request carries different `skills`/`model`
- **THEN** the response is the existing `cardId` and the stored pin is unchanged

### Requirement: Optional goal keys on create wire

Create-wire and `kanban_create` MUST accept optional `goal` / `goalMoveLimit` with the same omit/validate rules as update. Absent keys MUST omit goal fields (no parent inherit). Keyed idempotent replay MUST ignore goal keys like tenant/pin. Human create form MUST stay title-only.

#### Scenario: Create without goal omits fields

- **WHEN** a card is created without goal keys
- **THEN** the card omits `goal` and `goalMoveLimit`

### Requirement: Swarm expand create-time parents keep workers ready

When swarm expand creates the root in `done` and then creates a worker with `columnId: 'ready'` and `parentIds: [rootId]`, `createCard` MUST persist the worker in `ready` because the root parent is closed. Swarm create steps MUST omit goal and runtime-pin fields. Optional wire `tenant` MUST be passed through to each `createCard` per slice-22 rules; when omitted, inheritance along `parentIds` MUST apply.

#### Scenario: Worker under done root stays ready

- **WHEN** a card is created with `columnId: 'ready'` and `parentIds` containing only a `done` parent
- **THEN** the persisted card `columnId` is `ready`

### Requirement: Hotspot file card create via composite

The `ensureHotspotFileCard` expand path MUST create cards through domain `createCard` in column `triage` with `title` equal to the wire `path` and `idempotencyKey` `hotspot-file:` concatenated with the same `path` string. The create MUST NOT set tenant, skills, model, modelProvider, goal, or PR fields. Living idempotent `createCard` behavior when the idempotency map already holds an id MUST still apply inside the chain.

#### Scenario: Idempotency key format

- **WHEN** expand runs for `path: 'pkg/mod.ts'`
- **THEN** the first command includes `idempotencyKey: 'hotspot-file:pkg/mod.ts'`

### Requirement: Create form primary and secondary actions

Inline `div.board-card-form` MUST style Create as primary and Cancel as secondary per `surface-form-chrome`. Field, busy, error, and `formId` semantics MUST remain as in the living Create form requirement.

#### Scenario: Create is primary

- **WHEN** the create form is open in a column
- **THEN** Create is visually primary and Cancel is secondary
