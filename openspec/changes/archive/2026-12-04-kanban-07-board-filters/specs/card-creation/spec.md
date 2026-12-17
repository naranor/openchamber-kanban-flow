## MODIFIED Requirements

### Requirement: Domain function createCard

The domain module and the domain barrel MUST export `createCard(board, input)` with `input = { id: string, title: string, columnId: ColumnId, nowIso: string }`. It MUST return a new `BoardState` and MUST NOT mutate `board` or any of its tasks. It MUST NOT read the clock and MUST NOT generate an id. The checks MUST run in this order. If `input.title.trim()` is empty it MUST throw `Card title is required`. If `input.columnId` is not one of the eight column ids at run time it MUST throw `Unknown column: <columnId>`. If a task with `input.id` already exists it MUST throw `Card id already exists: <id>`. Otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }`, preserving `board.userLabel` and `board.filters` when defined (and omitting them when absent), where `tasks` is the new card followed by every previous task in the previous order. The new card MUST be `{ id, title: input.title.trim(), description: '', columnId, createdAtIso: nowIso, updatedAtIso: nowIso }` and MUST have no other field. `columns` MUST equal `BOARD_COLUMNS`.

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

### Requirement: Create form

Each visible column header MUST contain one `+` button after the heading text. The renderer MUST keep at most one form. The form MUST be one `div.board-card-form` placed between the header and the `div.board-cards` of its column, containing one `mountTextField` with label `Title` and the buttons `Create` and `Cancel`. The form state MUST hold a `formId` from a renderer counter, the column id, the draft, an error, and a busy flag. Every newly opened form, including one that replaces another, MUST take a new `formId`. `+` while busy MUST do nothing (including when a busy form's column is hidden by turning `Show archived` off, showing no extra UI note). `+` on the column of the open form MUST do nothing. `+` on any other column, when not busy, MUST replace the form with an empty form on that column. The draft MUST be stored on the field `onChange` and that handler MUST NOT repaint. `Create` while busy MUST do nothing. Otherwise `Create` MUST set busy and clear the error, repaint with the `Create` button `loading` and `Cancel` and the field disabled, and call `handlers.onCreateCard(columnId, draft)`. When it resolves and the open form still has the same `formId`, the renderer MUST set the form state to none and call `renderBoard(next, handlers)`. When it rejects and the open form still has the same `formId`, the renderer MUST clear busy, set the error to `error.message` (`String(reason)` for a non-`Error`), and repaint with the same draft, the form still open on the same column, and the field `error` set to that text. If the rejection arrives while `this.form.columnId` is not in `visibleColumns(state)`, the form MUST be dropped without showing the error (accepted loss when the user hides the form's column before rejection). When the form has no longer the same `formId`, the result MUST be ignored: the renderer MUST NOT paint and MUST NOT delete or rewrite the saved card, and the painted state stays as the other paint left it. `Cancel` MUST close the form, drop the draft, and call no handler and no storage method.

Every `renderBoard` call, from a load or from the result of a command, other than the one that the form's own success path makes, MUST keep an open form with its draft, error, and busy flag—EXCEPT that when `!this.form.busy` and `this.form.columnId` is no longer in `visibleColumns(state)` (such as `archived` after turning `Show archived` off), `paint()` MUST cleanly drop `this.form = null`. Creating a card MUST NOT clear active board filters; if the newly created card passes `matchesBoardFilters`, it MUST appear in the column in `visibleCardsInColumn` order (`cardsInColumn` order), so a card without a priority comes after every card with a priority and after older cards without one; if it does not match active filters, it MUST be persisted in storage, omitted from the visible column cards and counts, and close the create form cleanly.

#### Scenario: Empty board has eight plus buttons

- **WHEN** an empty unfiltered board is painted
- **THEN** exactly seven `+` buttons exist inside `.board-column-header` (one per visible column `triage`..`done`), `nav.board-switcher` holds seven buttons, `section.board-filters` holds the three filter buttons, no form, and no `div.board-card` exists
- **WHEN** `filters: { showArchived: true }` is set on the empty board
- **THEN** eight `+` buttons exist inside `.board-column-header` and eight buttons exist in `nav.board-switcher` (one per column including `archived`)

#### Scenario: Create a card

- **WHEN** the user presses `+` in `todo`, types `Write spec`, and presses `Create`
- **THEN** the form is gone, `To Do 1` is the heading, and the first `div.board-card` in `todo` has the text `Write spec`
- **WHEN** `filters` is `{ assigneeProjectId: 'p1' }` and `Create` succeeds in `todo` with title `'Write spec'`
- **THEN** the form closes, `To Do 0` remains the heading, `storage.set` persists `'Write spec'` and preserves `{ assigneeProjectId: 'p1' }`, and the card is omitted from visible columns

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
- **THEN** the result is not painted, the screen shows what the load error left, and the card stays in storage

#### Scenario: New card is first

- **WHEN** a column holds cards `a` and `b` in that order, none has a priority, all three cards have the same `createdAtIso`, and a card `c` is created there
- **THEN** its `div.board-card` nodes are `c`, `a`, `b` in that order and each has `data-card-id` equal to its id

#### Scenario: New card follows the order rule

- **WHEN** a column holds a card `p` with priority `1` and an older card `o` without a priority, and a card `c` is created there with a later `createdAtIso`
- **THEN** its `div.board-card` nodes are `p`, `o`, `c` in that order
