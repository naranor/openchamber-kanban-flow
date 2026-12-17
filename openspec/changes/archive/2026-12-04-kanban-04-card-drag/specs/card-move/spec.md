## ADDED Requirements

### Requirement: Domain function moveCard

The domain MUST export `CONFIRMED_MOVE_COLUMNS`, `moveNeedsConfirmation`, `MoveCardInput`, and `moveCard` from `src/domain/index.ts`. `CONFIRMED_MOVE_COLUMNS` MUST be `['blocked', 'done', 'archived']`. `moveNeedsConfirmation(columnId)` MUST return `true` when `columnId` is in that list and `false` for every other value, an unknown id included. `moveCard(board, input)` MUST take `input = { id, columnId, nowIso }` and MUST check, in this order: `input.columnId` is not one of the eight column ids and then it MUST throw `Unknown column: <columnId>`; no task has `input.id` and then it MUST throw `Card not found: <id>`; the card already has that `columnId` and then it MUST throw `Card already in column: <columnId>`. Otherwise it MUST return `{ columns: BOARD_COLUMNS, tasks }`, where `tasks` has the same length and order as `board.tasks` and only the matching element is replaced by `{ ...old, columnId, updatedAtIso: nowIso }`. Every other key of the card, `priority` included, MUST be kept, and a card without `priority` MUST stay without that key. Every other task MUST be the same object as in the input. `moveCard` MUST NOT mutate its input, also when it throws. It MUST write no reason, no block kind, no event, and no attempt, and it MUST accept every move between two different known columns, so a move out of `running` changes only `columnId` and `updatedAtIso`. The place of the card in its new column MUST come from `cardsInColumn` and not from the move. `src/ui/surfaceRenderer.ts` MUST import `moveNeedsConfirmation` and MUST NOT contain the words `blocked`, `done`, or `archived` in any quote style or comment.

#### Scenario: Move changes the column and the time

- **WHEN** `moveCard` runs on a board with card `a` in `todo` and `input = { id: 'a', columnId: 'ready', nowIso: '2026-12-04T05:00:00.000Z' }`
- **THEN** card `a` has `columnId` `ready` and `updatedAtIso` `2026-12-04T05:00:00.000Z`, its `id`, `title`, `description`, and `createdAtIso` are unchanged, and `columns` equals `BOARD_COLUMNS`

#### Scenario: Position in tasks and other cards stay

- **WHEN** the middle card of three tasks is moved
- **THEN** `tasks` has the same length and the moved card keeps its index, and the other two elements are the same objects as in the input board

#### Scenario: Priority key stays or stays absent

- **WHEN** a card with `priority` `3` is moved, and then a card without a priority is moved
- **THEN** the first moved card has `priority` equal to `3` and the second has no `priority` key

#### Scenario: Move out of running

- **WHEN** a card in `running` is moved to `todo`
- **THEN** only `columnId` and `updatedAtIso` differ from the old card

#### Scenario: Unknown column

- **WHEN** `moveCard` runs with `columnId` `backlog`
- **THEN** it throws `Unknown column: backlog`

#### Scenario: Card not found

- **WHEN** `moveCard` runs with an id that no task has
- **THEN** it throws `Card not found: <id>`

#### Scenario: Same column

- **WHEN** `moveCard` runs for a card that is already in the target column
- **THEN** it throws `Card already in column: <columnId>`

#### Scenario: Check order

- **WHEN** `moveCard` runs (1) with column `backlog` and id `nope`, (2) with column `ready` and id `nope`, and (3) with card `a`, which is in `todo`, and column `todo`
- **THEN** the errors are `Unknown column: backlog`, `Card not found: nope`, and `Card already in column: todo`

#### Scenario: Input is not mutated

- **WHEN** `moveCard` succeeds, and then throws for each of the three errors
- **THEN** the input board and its tasks are deep equal to their copies taken before the call

#### Scenario: Confirmation columns

- **WHEN** `CONFIRMED_MOVE_COLUMNS` is read and `moveNeedsConfirmation` runs for each of the eight column ids and for `nope`
- **THEN** the list deep-equals `['blocked', 'done', 'archived']` and the function returns `true` for those three ids and `false` for the other five ids and for `nope`

#### Scenario: Place by creation time

- **WHEN** `todo` holds three cards without a priority with `createdAtIso` `2026-12-04T01:00:00.000Z`, `2026-12-04T03:00:00.000Z`, and `2026-12-04T05:00:00.000Z`, and a card without a priority with `2026-12-04T02:00:00.000Z` is moved in from `ready`
- **THEN** `cardsInColumn` for `todo` lists the cards with times `01`, `02`, `03`, and `05` in that order

#### Scenario: Place by priority

- **WHEN** `todo` holds `x` (priority `1`, index 0 in `tasks`) and `z` (priority `1`, index 2) and card `m` (priority `1`, index 1) is moved in from `ready`
- **THEN** `cardsInColumn` for `todo` lists `x`, `m`, `z`
- **WHEN** a card with a priority is moved into a column of cards without a priority
- **THEN** it is listed before them

#### Scenario: Source stays clean

- **WHEN** `src/ui/surfaceRenderer.ts` is read
- **THEN** it has no match for `/blocked|done|archived/` and it contains the import of `moveNeedsConfirmation`

### Requirement: Move command

`BoardHandlers` MUST have `onMoveCard(cardId: string, columnId: ColumnId): Promise<BoardState>`. The command MUST use the same private function as the create and edit commands: it MUST run, in order, `loadBoard(BOARD_STORAGE_KEY)` on the host stored by the latest ready call, `moveCard(board, { id: cardId, columnId, nowIso: deps.nowIso() })`, and the shared persist step that calls `saveBoard(BOARD_STORAGE_KEY, next)`. After `saveBoard` resolves it MUST increase the load token by one and resolve `next` in the same synchronous step. Every throw MUST reject with that same error and MUST NOT change the load token, and `storage.set` MUST NOT be called after a domain or size error. It MUST run in the same one-at-a-time queue of its surface as the create and edit commands, and a rejection MUST NOT stop later commands. `src/ui/boardReady.ts` MUST keep exactly one `saveBoard(` call, and the command MUST add no other storage call. The command MUST be reachable on the panel and on the page. Each surface MUST re-read the stored board before the move write, MUST NOT merge boards, and MUST NOT refresh the other surface. If a move and a create or an edit read the same board, the one whose `storage.set` call is made last MUST win. The command rejects with `Host is not ready` through the shared function when no ready call set the host; the public API cannot reach this guard, so it has no scenario.

#### Scenario: Move writes once

- **WHEN** storage holds a board with card `a` in `todo` and `onMoveCard('a', 'ready')` runs with a clock returning `2026-12-04T05:00:00.000Z`
- **THEN** `storage.set` is called once with key `kanban-flow.board` and the board with card `a` in `ready`, and the promise resolves that board

#### Scenario: Move failures do not write

- **WHEN** the read rejects with an error `e`, or the id is missing, or the card already sits in the target column in storage, or `columnId` is `backlog` (passed through a cast)
- **THEN** `onMoveCard` rejects with that error (`Card not found: <id>`, `Card already in column: <columnId>`, or `Unknown column: backlog` for the last three), `storage.set` is not called, and the load token is unchanged

#### Scenario: Write failure

- **WHEN** `storage.set` rejects with an error `e`
- **THEN** `onMoveCard` rejects with `e`, `storage.set` was called once, and the load token is unchanged

#### Scenario: Oversize move

- **WHEN** the moved board serializes to more than 65536 UTF-8 bytes
- **THEN** `onMoveCard` rejects with `Board is too large for host storage: <bytes> bytes, limit 65536` and `storage.set` is not called

#### Scenario: Earlier load does not overwrite a move

- **WHEN** a load starts, then `onMoveCard` succeeds, then the earlier load settles with the old board
- **THEN** the earlier load calls neither `renderBoard` nor `renderError`, because the move increased the load token

#### Scenario: Move shares the queue

- **WHEN** `onCreateCard('todo', 'c')` and then `onMoveCard('a', 'ready')` are called before either settles
- **THEN** the second reads only after the first has saved, and the stored board holds the new card and card `a` in `ready`

#### Scenario: Rejection does not stop the queue

- **WHEN** `onMoveCard('x', 'ready')` rejects with `Card not found: x` and `onMoveCard('a', 'ready')` was called right after
- **THEN** the second reads after the first settled and saves

#### Scenario: Both surfaces

- **WHEN** the panel and the page each paint a board with card `a` in `todo` and each moves `a` to `ready` by a drop, one after the other, on a shared store
- **THEN** each surface calls `onMoveCard` once, `storage.set` is called once in total (by the first surface), the second request rejects with `Card already in column: ready` and writes nothing, and the stored board holds `a` in `ready`

#### Scenario: Move after a create on the other surface

- **WHEN** the panel creates card `x`, and then the page, painted before the create, moves card `a` to `ready`
- **THEN** the stored board holds `x` and `a` in `ready`

#### Scenario: Overlapping move and edit

- **WHEN** a move and an edit of the same card on two surfaces read the same board and the edit's `storage.set` call is made last
- **THEN** the stored board is the result of the edit

### Requirement: Drag and drop

`paintCard` MUST give each `div.board-card` the attribute `draggable` with the value `true`. The renderer MUST define the named constants `DRAG_DATA_TYPE` with the value `application/x-kanban-card` and `DRAG_EFFECT` with the value `move`, and MUST use no other literal of them. A `dragstart` event on a card MUST record the card id as the id of the drag in progress, and when `event.dataTransfer` is not `null` it MUST call `setData(DRAG_DATA_TYPE, <card id>)` and set `effectAllowed` to `DRAG_EFFECT`. A `dragend` event on a card MUST clear the drag in progress only when it still has that card's id. A repaint MUST NOT clear it; `clear()` and `renderError()` MUST clear it. Each `section.board-column` MUST listen for `dragover` and `drop`, also for events that bubble from its children. `dragover` MUST act only when a drag is in progress, `event.dataTransfer` is not `null`, its `types` include `DRAG_DATA_TYPE`, and a move of the dragged card to this column is possible (as defined in `Move prompt`): it MUST call `preventDefault` and set `dropEffect` to `DRAG_EFFECT`. `drop` MUST act only when a drag is in progress, `event.dataTransfer` is not `null`, `getData(DRAG_DATA_TYPE)` equals the id of the drag in progress, and a move of that card to this column is possible: it MUST call `preventDefault`, clear the drag in progress, and request the move of `Move prompt`. When a condition fails, `dragover` and `drop` MUST call no `preventDefault`, MUST NOT clear the drag in progress, and MUST NOT request a move. A drop MUST NOT change the card id, the mode, or the drafts of a detail panel. The renderer MUST NOT use `dataTransfer` for anything else than this exchange.

#### Scenario: Cards are draggable

- **WHEN** a board with cards is painted
- **THEN** every `div.board-card` has `draggable` equal to `true`

#### Scenario: Named drag constants

- **WHEN** `src/ui/surfaceRenderer.ts` is read
- **THEN** it defines `DRAG_DATA_TYPE` and `DRAG_EFFECT` and the strings `application/x-kanban-card` and `'move'` each occur once, in those definitions

#### Scenario: Drag start

- **WHEN** a `dragstart` event with a `dataTransfer` stub fires on card `a`
- **THEN** the stub holds `a` under `application/x-kanban-card` and its `effectAllowed` is `move`
- **WHEN** a `dragstart` fires with `dataTransfer` `null`
- **THEN** no error is thrown and no drop moves card `a`

#### Scenario: Drag over a valid column

- **WHEN** card `a` in `todo` is dragged and a `dragover` with a stub whose `types` include `application/x-kanban-card` fires on the `ready` column section, and also on a child node of it
- **THEN** each event is default-prevented and the stub `dropEffect` is `move`
- **WHEN** an unanswered prompt of another card is shown and the same `dragover` fires
- **THEN** the event is default-prevented

#### Scenario: Drag over is refused

- **WHEN** a `dragover` fires on the own column of the card, or with `types` that miss `application/x-kanban-card`, or with `dataTransfer` `null`, or with no drag started, or while a move is busy, or after a load removed the dragged card
- **THEN** the event is not default-prevented

#### Scenario: Drop moves the card

- **WHEN** card `a` in `todo` is dragged and a `drop` with a stub that holds `a` fires on a child of the `ready` column section
- **THEN** `onMoveCard('a', 'ready')` is called once and the event is default-prevented

#### Scenario: Foreign drop does nothing

- **WHEN** a `drop` fires with a stub that holds `x` while the drag in progress is `a`, or with `dataTransfer` `null`, or with no drag started
- **THEN** `onMoveCard` is not called and the event is not default-prevented

#### Scenario: Drop on the own column or while busy

- **WHEN** a `drop` fires on the own column of the card, or while a move is busy, or after a load removed the dragged card
- **THEN** `onMoveCard` is not called and the event is not default-prevented

#### Scenario: Drag end

- **WHEN** a `dragend` fires on card `a` and then a `drop` fires
- **THEN** no move is requested
- **WHEN** card `b` is dragged, and then a late `dragend` fires on card `a`
- **THEN** a `drop` still moves card `b`

#### Scenario: Repaint keeps the drag

- **WHEN** card `a` is dragged, a load repaints the board, and a `drop` follows on another column
- **THEN** `onMoveCard('a', <column>)` is called once

#### Scenario: Clear drops the drag

- **WHEN** card `a` is dragged, a load then rejects with an `Error`, a later load paints the board, and a `drop` fires
- **THEN** `onMoveCard` is not called

#### Scenario: Drop leaves the panel alone

- **WHEN** card `a` is moved by a drop while no panel is open
- **THEN** no `section.card-detail` exists afterwards
- **WHEN** card `a` is moved by a drop while the panel of card `b` is in edit mode with the draft `D`
- **THEN** the panel has card id `b`, mode `edit`, and the draft `D`

### Requirement: Move prompt

The renderer MUST keep at most one move state `{ moveId, cardId, columnId, shown, error, busy }` with a `moveId` from a counter that rises by one for each new state. A move of card `c` to column `k` is possible when the painted board has `c`, the painted card is not in `k`, a handlers object is set, and there is no move state or the state is `shown` and not `busy`. `requestMove(cardId, columnId)` MUST do nothing when the move is not possible. Otherwise it MUST replace the state by a new one with `shown` equal to `moveNeedsConfirmation(columnId)`, no error, and `busy` false (an unanswered prompt is replaced, and its own move is never written). When `shown` is true it MUST repaint and wait. When it is false it MUST submit at once. Submit MUST do nothing when there is no state or it is busy; otherwise it MUST set `busy` true, clear the error, repaint (so a replaced prompt is removed and the `Move to` buttons are disabled), and call `handlers.onMoveCard(cardId, columnId)`. When that promise resolves, the renderer MUST drop the state when its `moveId` is still the open one and MUST call `renderBoard(next, handlers)` in every case. When it rejects and the open state has the same `moveId`, the renderer MUST set `busy` false, `shown` true, and the error to `error.message` (`String(reason)` for a non-`Error`) and repaint; otherwise it MUST ignore the rejection. A prompt MUST be painted only when `shown` is true and the card is in the painted board, as one `section.card-move` that is a child of the `section.board-column` of the target column, after the create form when there is one and before `div.board-cards`. It MUST hold a `div.card-move-text`, a `div.card-move-error` only when there is an error, and a `div.card-move-actions` with the two buttons whose labels are exactly `Move` and `Cancel`. The text and the error MUST be set with `textContent`. The text MUST be `Move "<title>" to <Column title>?` when `moveNeedsConfirmation(columnId)` is true, also while busy and after a failure, and `Could not move "<title>" to <Column title>` otherwise, where `<title>` is the title of the painted card at each paint. While busy, `Move` MUST be `loading` and `Cancel` MUST be disabled. `Move` MUST submit. `Cancel` MUST do nothing while busy; otherwise it MUST drop the state and repaint, and the card stays where it is. A direct move that has not failed yet MUST paint no `section.card-move` while it is busy (`shown` is false); after a failure `shown` is true and the prompt stays painted during a retry. `paint()` MUST drop a state that is not busy when its card is not in the painted board or the painted card is already in the state's column, and MUST show no error for that. A busy state MUST live until its own result, except that `clear()` and `renderError()` drop it; a rejection of a dropped state is ignored, and its result repaints the saved board. An open create form and an open detail panel (card id, mode, drafts) MUST be unchanged by showing, submitting, failing, or closing a prompt, and a busy prompt MUST NOT disable the create form. The renderer MUST NOT scroll and MUST NOT move the focus when it paints a prompt.

#### Scenario: Direct move is submitted at once

- **WHEN** a drop moves card `a` from `todo` to `ready` and `onMoveCard` has not settled
- **THEN** `onMoveCard('a', 'ready')` was called once, there is no `section.card-move`, and the card is still painted in `todo`
- **WHEN** the promise resolves with the board that holds `a` in `ready`
- **THEN** the board is painted with `a` in `ready` and there is no prompt

#### Scenario: Confirmed columns ask first

- **WHEN** a drop moves card `a` to `done`, to `archived`, or to `blocked`
- **THEN** `onMoveCard` is not called, one `section.card-move` is a child of that column section before its `div.board-cards`, its text is `Move "<title>" to <Column title>?`, and its buttons are `Move` and `Cancel`

#### Scenario: Cancel keeps the card

- **WHEN** the prompt is shown and `Cancel` is pressed
- **THEN** no `section.card-move` exists, `onMoveCard` was not called, and the card is still in its old column

#### Scenario: Move confirms

- **WHEN** the prompt is shown and `Move` is pressed
- **THEN** `onMoveCard` is called once, `Move` is `loading`, and `Cancel` is disabled until the promise settles
- **WHEN** the promise resolves
- **THEN** the board shows the card in the target column and no prompt exists

#### Scenario: Failed confirmed move

- **WHEN** `onMoveCard` rejects with `new Error('boom')`, or with the non-`Error` value `7`
- **THEN** the prompt stays with `div.card-move-error` equal to `boom` (or `7`), the text is still the question, `Move` is not loading, and `Cancel` closes the prompt

#### Scenario: Failed direct move

- **WHEN** a direct move rejects with `new Error('boom')`
- **THEN** one `section.card-move` exists with the text `Could not move "<title>" to <Column title>`, `div.card-move-error` `boom`, and the buttons `Move` and `Cancel`
- **WHEN** `Move` is pressed
- **THEN** `onMoveCard` is called a second time with no new confirmation, the prompt stays painted with the text `Could not move ...` while busy, and a resolve paints the board and drops the prompt

#### Scenario: Prompt is replaced

- **WHEN** a prompt for card `a` and column `done` is shown and a drop moves card `b` to `archived`
- **THEN** one prompt exists, for card `b` and `archived`, and `onMoveCard` was not called
- **WHEN** a prompt for card `a` and column `done` is shown and a drop moves card `b` to `ready`
- **THEN** `onMoveCard('b', 'ready')` is called once and no `section.card-move` exists
- **WHEN** a prompt that shows an error is replaced by a prompt
- **THEN** the new prompt has no error

#### Scenario: Busy move blocks others

- **WHEN** a confirmed move is busy and a drop on another column fires
- **THEN** `onMoveCard` was called once in total and `Move` is still `loading`
- **WHEN** a direct move is busy and a drop fires
- **THEN** `onMoveCard` was called once in total

#### Scenario: Second move after a load error

- **WHEN** a move is busy, a load rejects with an `Error`, a later load paints the board, and a drop moves card `b`
- **THEN** `onMoveCard('b', <column>)` is called, and when the first move then resolves its board is painted

#### Scenario: Prompt shows the current title

- **WHEN** a prompt is shown for card `a` and a load paints the board with the title of `a` changed
- **THEN** the prompt text has the new title

#### Scenario: Load removes a stale prompt

- **WHEN** a prompt for card `a` and column `done` is shown and a load paints a board without `a`, or with `a` already in `done`
- **THEN** no `section.card-move` exists and no error is shown, and a later load that holds `a` in `todo` does not bring the prompt back

#### Scenario: Moved on the other surface

- **WHEN** a prompt for card `a` and column `done` is shown with no load in between, and `a` is in `done` in storage when `Move` is pressed
- **THEN** `onMoveCard` rejects with `Card already in column: done`, the prompt shows that error, and `Cancel` closes it

#### Scenario: Prompt and the other panes are independent

- **WHEN** a prompt is shown while the create form is open with a draft and the detail panel is open in edit mode with a draft
- **THEN** the form and the panel keep their drafts and modes, and a busy prompt does not disable the create form
- **WHEN** a create or an edit is busy and a drop on `done` requests a move
- **THEN** the prompt is shown
- **WHEN** a create or an edit is busy and a drop on `ready` requests a move
- **THEN** `onMoveCard` is called

#### Scenario: Move during edit mode

- **WHEN** card `a` is moved by a drop while its panel is open in edit mode with a draft, and `Save` is pressed
- **THEN** the panel stayed in edit mode with its draft after the move, and the saved card is in the new column with the new title

#### Scenario: No scroll and no focus

- **WHEN** a prompt is painted
- **THEN** `document.activeElement` is unchanged and no `scrollIntoView` or `focus` call was made

### Requirement: Move buttons

In the view mode of the card detail panel, the renderer MUST paint one `div.card-detail-move` after `div.card-detail-actions`. It MUST hold one button for each column of `BOARD_COLUMNS` other than the `columnId` of the painted card, in column order, labelled exactly `Move to <Column title>`. A press MUST request the move of that card to that column as in `Move prompt`, so a confirmed column asks first. Each button MUST be disabled while a move is busy. Edit mode MUST paint no `div.card-detail-move`. The buttons MUST be mounted at every width and MUST NOT depend on a width. In view mode `section.card-detail` MUST hold exactly the buttons `Edit`, `Close`, and the seven `Move to` buttons; the phrase "the buttons `Edit` and `Close`" of `card-editing` `Detail panel` describes `div.card-detail-actions` only.

#### Scenario: Buttons for the other seven columns

- **WHEN** the panel for a card in `todo` is open in view mode
- **THEN** `div.card-detail-move` holds seven buttons, `Move to Triage`, `Move to Ready`, `Move to Running`, `Move to Blocked`, `Move to Review`, `Move to Done`, and `Move to Archived`, in that order, `div.card-detail-actions` holds only `Edit` and `Close`, and all buttons of `section.card-detail` are those nine

#### Scenario: Direct button press

- **WHEN** `Move to Ready` is pressed
- **THEN** `onMoveCard(<card id>, 'ready')` is called once and no prompt is painted

#### Scenario: Confirmed button press

- **WHEN** `Move to Done` is pressed
- **THEN** `onMoveCard` is not called and the prompt of `Move prompt` is painted in the `done` column

#### Scenario: Buttons follow the card

- **WHEN** the card moves to `ready` and the board is repainted
- **THEN** the panel is still open in view mode, the buttons list the seven columns other than `ready`, and the panel stays after `.board-columns`

#### Scenario: No buttons in edit mode

- **WHEN** the panel is in edit mode
- **THEN** no `div.card-detail-move` exists

#### Scenario: Buttons are disabled while busy

- **WHEN** a move is busy
- **THEN** every `Move to` button is disabled

### Requirement: Move follows renders and loads

Every `renderBoard` call (a load, or the result of a create, edit, or move command) MUST keep the move state, subject to the drop rule of `Move prompt`. `clear()` and `renderError()` MUST set the move state to `null`, so a load error (`Error` or not) drops an open prompt and a later successful load MUST NOT bring it back. Unlike a create or an edit result, a move result MUST be painted even when no form, panel, or prompt matches it, and it MUST replace the text or the empty surface left by a load error with the saved board, which has no form, no panel, and no prompt. A create or an edit result MUST keep an open prompt.

#### Scenario: Load error drops the prompt

- **WHEN** a prompt is shown and a load then rejects with an `Error`, or with a non-`Error` value
- **THEN** no `section.card-move` exists after each, and a later successful load does not bring it back

#### Scenario: Move result after a load error

- **WHEN** a move is busy, a load rejects with an `Error` (and in a second run with a non-`Error` value), and the move then resolves
- **THEN** the board is painted with the card in its new column, replacing the error text or the empty surface, with no form, panel, or prompt

#### Scenario: Create and edit results keep the prompt

- **WHEN** a prompt is shown and a create or an edit result is painted
- **THEN** the prompt is still there

#### Scenario: Second paint keeps one prompt

- **WHEN** a prompt is shown and the board is painted three more times
- **THEN** exactly one `section.card-move` exists and no `.board-columns` row is duplicated

### Requirement: Move styles

`panel/style.css` MUST define `.card-move` as a flex container with `flex-direction: column` and `gap: var(--board-gap)`, `.card-move-actions` and `.card-detail-move` as flex containers with `flex-wrap: wrap` and `gap: var(--board-gap)`, and `min-width: 0` with `overflow-wrap: anywhere` for `.card-move`, `.card-move-text`, and `.card-move-error`. These rules MUST NOT define a new custom property and MUST contain no `px` value.

#### Scenario: Move styles

- **WHEN** `panel/style.css` is read
- **THEN** it holds those rules, and the rules for `.card-move`, `.card-move-actions`, `.card-detail-move`, `.card-move-text`, and `.card-move-error` contain no `--` definition and no `px`
