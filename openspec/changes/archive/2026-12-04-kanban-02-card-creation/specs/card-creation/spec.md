## ADDED Requirements

### Requirement: Domain function createCard

The domain module and the domain barrel MUST export `createCard(board, input)` with `input = { id: string, title: string, columnId: ColumnId, nowIso: string }`. It MUST return a new `BoardState` and MUST NOT mutate `board` or any of its tasks. It MUST NOT read the clock and MUST NOT generate an id. The checks MUST run in this order. If `input.title.trim()` is empty it MUST throw `Card title is required`. If `input.columnId` is not one of the eight column ids at run time it MUST throw `Unknown column: <columnId>`. If a task with `input.id` already exists it MUST throw `Card id already exists: <id>`. Otherwise it MUST return a board whose `tasks` is the new card followed by every previous task in the previous order. The new card MUST be `{ id, title: input.title.trim(), description: '', columnId, createdAtIso: nowIso, updatedAtIso: nowIso }` and MUST have no other field. `columns` MUST equal `BOARD_COLUMNS`.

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

### Requirement: Create command

`createBoardReady(renderer, deps)` MUST require `deps = { newId, nowIso }`, two functions that each take no argument and return a string. It MUST have no default for either. `panel.ts` and `page.ts` MUST pass `() => crypto.randomUUID()` and `() => new Date().toISOString()`. The function it returns MUST store its `host` argument on each call, MUST load as before, and on success MUST call `renderer.renderBoard(state, handlers)` where `handlers.onCreateCard(columnId, title)` returns a promise of `BoardState`. `onCreateCard` MUST use the host stored by the latest call. It MUST run, in order: `createHostBoardRepository(host.storage).loadBoard(BOARD_STORAGE_KEY)`; `createCard(board, { id: deps.newId(), title, columnId, nowIso: deps.nowIso() })`; `saveBoard(BOARD_STORAGE_KEY, next)`. It MUST call `saveBoard` at most once per invocation and MUST NOT call it when an earlier step threw. Every throw MUST reject the promise with that same error and MUST NOT change the load token. After `saveBoard` resolves it MUST increase the load token by one and resolve `next` in the same synchronous step. A load that started before that increase and settles after it MUST NOT paint. A load that starts after it MUST paint normally. A load that settled before it is not affected.

#### Scenario: Surfaces inject the id and the clock

- **WHEN** the sources of `src/panel.ts` and `src/page.ts` are read
- **THEN** each contains `crypto.randomUUID()` and `new Date().toISOString()`, and `src/ui/boardReady.ts` contains neither `randomUUID` nor `toISOString`

#### Scenario: Save is one write of the stored board plus the card

- **WHEN** storage holds board `B` and `onCreateCard('todo', 'Write spec')` runs with `newId` returning `id-1` and `nowIso` returning `2026-12-04T00:00:00.000Z`
- **THEN** `storage.set` is called once with key `kanban-flow.board` and the serialized `B` plus one card `{ id: 'id-1', title: 'Write spec', description: '', columnId: 'todo', createdAtIso: '2026-12-04T00:00:00.000Z', updatedAtIso: '2026-12-04T00:00:00.000Z' }` first in `tasks`, and the promise resolves that board

#### Scenario: Latest host is used

- **WHEN** the ready function is called with host `h1` and then with host `h2`, and the handlers painted by the first call are invoked
- **THEN** the reads and the write go to `h2.storage`

#### Scenario: Read failure

- **WHEN** `loadBoard` rejects with an error `e`
- **THEN** `onCreateCard` rejects with `e`, `storage.set` is not called, and the load token is unchanged

#### Scenario: Domain failure

- **WHEN** the title is blank
- **THEN** `onCreateCard` rejects with `Card title is required`, `storage.set` is not called, and the load token is unchanged

#### Scenario: Write failure

- **WHEN** `storage.set` rejects with an error `e`
- **THEN** `onCreateCard` rejects with `e`, `storage.set` was called exactly once, and the load token is unchanged

#### Scenario: Oversize failure

- **WHEN** the board plus the new card serializes to more than 65536 UTF-8 bytes
- **THEN** `onCreateCard` rejects with `Board is too large for host storage: <bytes> bytes, limit 65536` and `storage.set` is not called

#### Scenario: Earlier load does not overwrite a created card

- **WHEN** a load starts, then `onCreateCard` succeeds, then the earlier load settles with the board without the card
- **THEN** the painted board still contains the created card

#### Scenario: Later load paints

- **WHEN** `onCreateCard` succeeds and then a new load starts and settles with a board that has another card
- **THEN** that board is painted

#### Scenario: Only the command writes

- **WHEN** the sources of `src/panel.ts`, `src/page.ts`, and `src/ui/surfaceRenderer.ts` are read
- **THEN** none contains `saveBoard`, `.set(`, or `.delete(`, and `src/ui/boardReady.ts` calls `saveBoard` once

### Requirement: Create form

Each column header MUST contain one `+` button after the heading text. The renderer MUST keep at most one form. The form MUST be one `div.board-card-form` placed between the header and the `div.board-cards` of its column, containing one `mountTextField` with label `Title` and the buttons `Create` and `Cancel`. The form state MUST hold a `formId` from a renderer counter, the column id, the draft, an error, and a busy flag. Every newly opened form, including one that replaces another, MUST take a new `formId`. `+` while busy MUST do nothing. `+` on the column of the open form MUST do nothing. `+` on any other column, when not busy, MUST replace the form with an empty form on that column. The draft MUST be stored on the field `onChange` and that handler MUST NOT repaint. `Create` while busy MUST do nothing. Otherwise `Create` MUST set busy and clear the error, repaint with the `Create` button `loading` and `Cancel` and the field disabled, and call `handlers.onCreateCard(columnId, draft)`. When it resolves and the open form still has the same `formId`, the renderer MUST set the form state to none and call `renderBoard(next, handlers)`. When it rejects and the open form still has the same `formId`, the renderer MUST clear busy, set the error to `error.message` (`String(reason)` for a non-`Error`), and repaint with the same draft, the form still open on the same column, and the field `error` set to that text. When the form has no longer the same `formId`, the result MUST be ignored: the renderer MUST NOT paint and MUST NOT delete or rewrite the saved card, and the painted state stays as the other paint left it. `Cancel` MUST close the form, drop the draft, and call no handler and no storage method. `renderBoard` called by a load MUST keep an open form with its draft, error, and busy flag. A new card MUST be the first `div.board-card` of its column.

#### Scenario: Empty board has eight plus buttons

- **WHEN** an empty board is painted
- **THEN** exactly eight `+` buttons exist, one in each column header, no other button, no form, and no `div.board-card`

#### Scenario: Create a card

- **WHEN** the user presses `+` in `todo`, types `Write spec`, and presses `Create`
- **THEN** the form is gone, `To Do 1` is the heading, and the first `div.board-card` in `todo` has the text `Write spec`

#### Scenario: Blank title keeps the form

- **WHEN** the title is `"   "` and `Create` is pressed
- **THEN** the form stays open on the same column, the draft is `   `, the shown error is `Card title is required`, no `storage.set` call happened, and `Create` is not `loading`

#### Scenario: Host error keeps the draft

- **WHEN** `storage.set` rejects with `Error("quota")`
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
- **THEN** the form is gone, the board is unchanged, and `storage.get` and `storage.set` are not called by the press

#### Scenario: One form at a time

- **WHEN** a form is open on `todo` with draft `x` and the user presses `+` on `ready`
- **THEN** only one `div.board-card-form` exists, it is in `ready`, and its draft is empty
- **WHEN** the user then presses `+` on `ready`
- **THEN** the form and its draft are unchanged

#### Scenario: Busy ignores presses

- **WHEN** `Create` was pressed and `onCreateCard` has not settled
- **THEN** `Create` is `loading`, `Cancel` and the field are disabled, a second `Create` press does not call the handler again, and a `+` press changes nothing

#### Scenario: Repaint by a load keeps the form

- **WHEN** a form is open with draft `abc` and a load paints the board
- **THEN** the form is still open on the same column with draft `abc`

#### Scenario: Repaint keeps error and busy

- **WHEN** a form shows error `Card title is required`, or is busy, and a load paints the board
- **THEN** the form keeps that error, or keeps `Create` `loading` and `Cancel` disabled

#### Scenario: Result after the form is gone

- **WHEN** `Create` was pressed, a load error cleared the form, and `onCreateCard` then resolves
- **THEN** the result is not painted, the screen shows what the load error left, and the card stays in storage

#### Scenario: New card is first

- **WHEN** a column holds cards `a` and `b` in that order and a card `c` is created there
- **THEN** its `div.board-card` nodes are `c`, `a`, `b` in that order and each has `data-card-id` equal to its id

### Requirement: Two surfaces may write

Until the service slice replaces this rule, the panel and the page MUST both be able to run the create command. Each create MUST re-read the stored board before the write. The slice MUST NOT merge boards and MUST NOT refresh an open surface when the other surface writes. If two creates read the same board, the one whose `storage.set` call is made last MUST win.

#### Scenario: Sequential creates on two surfaces

- **WHEN** the panel creates a card and finishes, and then the page creates a card
- **THEN** the stored board contains both cards

#### Scenario: Other surface is not refreshed

- **WHEN** the panel creates a card while the page has a painted board
- **THEN** the page makes no `storage.get` call because of that write and its painted board is unchanged

#### Scenario: Overlapping creates

- **WHEN** both surfaces read the same empty board and both save
- **THEN** the stored board contains only the card of the later save
