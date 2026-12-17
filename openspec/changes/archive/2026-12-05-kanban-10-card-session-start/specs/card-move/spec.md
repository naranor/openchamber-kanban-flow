## MODIFIED Requirements

### Requirement: Domain function moveCard

The domain MUST export `CONFIRMED_MOVE_COLUMNS`, `moveNeedsConfirmation`, `MoveCardInput`, and `moveCard` from `src/domain/index.ts`. `CONFIRMED_MOVE_COLUMNS` MUST be `['blocked', 'done', 'archived']`. `moveNeedsConfirmation(columnId)` MUST return `true` when `columnId` is in that list and `false` for every other value, an unknown id included. `moveCard(board, input)` MUST take `input = { id, columnId, nowIso }` and MUST check, in this order:
1. `input.columnId` is not one of the eight column ids -> throw `Unknown column: <columnId>`;
2. no task has `input.id` -> throw `Card not found: <id>`;
3. the card already has that `columnId` -> throw `Card already in column: <columnId>`;
4. when `input.columnId === 'done' || input.columnId === 'review'`, resolve direct parents via `openParentsOf(board, input.id)` (throwing `Card not found: <pid>` if any direct parent id is dangling): if any direct parent is open (`!isClosedColumn`), throw ``Cannot move card to ${columnTitle(input.columnId)} while direct parents are open: ${openParents.map(formatCardRef).join(', ')}`` (where `formatCardRef(card)` is `"${card.title}" (${card.id})` in `parentIds` order). Moves to `archived`, `ready`, `todo`, `triage`, `blocked`, and `running` MUST NOT be gated by open direct parents.

Otherwise `moveCard` MUST build `movedTasks` with the same length and order as `board.tasks`, replacing the matching element at its index by `{ ...old, columnId, updatedAtIso: nowIso }`, and construct `movedBoard = { ...board, columns: BOARD_COLUMNS, tasks: movedTasks }`. When `!isClosedColumn(old.columnId) && isClosedColumn(input.columnId)` (closing) or `isClosedColumn(old.columnId) && !isClosedColumn(input.columnId)` (reopening)—and NEVER on `done <-> archived` or `open <-> open`—it MUST operate on direct children `task.id !== input.id && (task.parentIds?.includes(input.id) ?? false)` in `movedTasks` order: first validate every direct child's `parentIds` in `movedTasks` and `parentIds` array order (throwing `Card not found: <pid>` on the first missing parent id before updating any child), then on close promote every direct child in `'todo'` with `openParentsOf(movedBoard, child.id).length === 0` to `{ ...child, columnId: 'ready', updatedAtIso: nowIso }`, and on reopen demote every direct child in `'ready'` to `{ ...child, columnId: 'todo', updatedAtIso: nowIso }`. Cascaded transitions MUST NOT propagate transitively.

`moveCard` MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }` (preserving `board.userLabel` and `board.filters` when defined, and omitting them when absent). Every other key of the moved card and affected children (`priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `parentIds`, and in-memory extra keys) MUST be kept, and cards without those keys MUST stay without them. Every unaffected task MUST remain the exact same object reference as in the input. `moveCard` MUST NOT mutate its input, also when it throws. It MUST write no reason, no block kind, no event, and no attempt. The place of moved or cascaded cards in their columns MUST come from `cardsInColumn` and not from the move. `src/ui/surfaceRenderer.ts` MUST import `moveNeedsConfirmation` and `columnTitle`, and MUST NOT contain `/blocked|done|archived/` in any quote style, identifier, or comment.

#### Scenario: Move changes the column and the time

- **WHEN** `moveCard` runs on a board with card `a` in `todo` and `input = { id: 'a', columnId: 'ready', nowIso: '2026-12-04T05:00:00.000Z' }`
- **THEN** card `a` has `columnId` `ready` and `updatedAtIso` `2026-12-04T05:00:00.000Z`, its `id`, `title`, `description`, and `createdAtIso` are unchanged, and `columns` equals `BOARD_COLUMNS`

#### Scenario: Position in tasks and other cards stay

- **WHEN** the middle card of three unlinked tasks is moved
- **THEN** `tasks` has the same length and the moved card keeps its index, and the other two elements are the same objects as in the input board

#### Scenario: Priority key stays or stays absent

- **WHEN** a card with `priority` `3` is moved, and then a card without a priority is moved
- **THEN** the first moved card has `priority` equal to `3` and the second has no `priority` key

#### Scenario: Move out of running

- **WHEN** a card in `running` (with optional `assigneeSessionId`) is moved to `todo`
- **THEN** only `columnId` and `updatedAtIso` differ from the old card, and `assigneeSessionId` stays preserved when set or omitted when absent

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

- **WHEN** `moveCard` runs (1) with column `backlog` and id `nope`, (2) with column `ready` and id `nope`, (3) with card `a`, which is in `todo`, and column `todo`, and (4) with card `c` in `todo` having open parent `p` titled `Parent` and column `done`
- **THEN** the errors are `Unknown column: backlog`, `Card not found: nope`, `Card already in column: todo`, and `Cannot move card to Done while direct parents are open: "Parent" (p)`

#### Scenario: Input is not mutated

- **WHEN** `moveCard` succeeds, and then throws for each of the four errors (including open direct parents)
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
- **THEN** it has no match for `/blocked|done|archived/` and it contains imports of `moveNeedsConfirmation` and `columnTitle`

#### Scenario: Board user label is preserved

- **WHEN** `moveCard` runs on a board with `userLabel` `'Ann'` and `filters` `{ search: 'x' }`
- **THEN** the returned board keeps `userLabel` `'Ann'` and `filters` `{ search: 'x' }`

#### Scenario: Direct open parents reject moves to done and review

- **WHEN** card `c` has open direct parents `p1` (`todo`) and `p2` (`running`) and moves to `done` or `review`, and in a second board `c`'s direct parent `p1` is `done` or `archived` while grandparent `g` is open (`todo`)
- **THEN** the first case throws `Cannot move card to Done while direct parents are open: "P1" (p1), "P2" (p2)` and `Cannot move card to Review while direct parents are open: "P1" (p1), "P2" (p2)`, and the second case succeeds because only direct parents are checked

#### Scenario: Moves to archived and open columns stay ungated

- **WHEN** card `c` has an open direct parent `p1` and `moveCard` targets `archived`, `ready`, `running`, `blocked`, or `triage`
- **THEN** every move succeeds (with `archived` counting as closed for `c`'s own children)

#### Scenario: Closing parent promotes eligible todo children and reopening demotes ready children

- **WHEN** parent `p1` closes into `done` or `archived` while child `c1` (`todo`) has only `p1` (and `done` `p2`), child `c2` (`todo`) still has open `p3`, and child `c3` is in `triage`; and then `p1` moves from `done` to `archived` (no cascade) and later reopens to `todo`
- **THEN** on close only `c1` promotes to `ready` (`updatedAtIso: nowIso`) while `c2`, `c3`, and unrelated tasks stay untouched; `done -> archived` keeps all children unchanged; reopening `p1` demotes `ready` `c1` back to `todo` (`updatedAtIso: nowIso`) without touching `running`/`triage`/`done` children; and dangling child parent references reject before modifying any card

---

### Requirement: Drag and drop

`paintCard` MUST give each `div.board-card` the attribute `draggable` with the value `true`. The renderer MUST define the named constants `DRAG_DATA_TYPE` with the value `application/x-kanban-card` and `DRAG_EFFECT` with the value `move`, and MUST use no other literal of them. A `dragstart` event on a card MUST prevent default and return without recording a drag or adding `is-dragging` when `this.detail?.cardId === cardId && this.detail.sessionBusy === 'start'`; otherwise it MUST record the card id as the id of the drag in progress, and when `event.dataTransfer` is not `null` it MUST call `setData(DRAG_DATA_TYPE, <card id>)` and set `effectAllowed` to `DRAG_EFFECT`. A `dragend` event on a card MUST clear the drag in progress only when it still has that card's id. A repaint MUST NOT clear it; `clear()` and `renderError()` MUST clear it. Each `section.board-column` MUST listen for `dragover` and `drop`, also for events that bubble from its children. `dragover` MUST act only when a drag is in progress, `event.dataTransfer` is not `null`, its `types` include `DRAG_DATA_TYPE`, and a move of the dragged card to this column is possible (as defined in `Move prompt`): it MUST call `preventDefault` and set `dropEffect` to `DRAG_EFFECT`. `drop` MUST act only when a drag is in progress, `event.dataTransfer` is not `null`, `getData(DRAG_DATA_TYPE)` equals the id of the drag in progress, and a move of that card to this column is possible: it MUST call `preventDefault`, clear the drag in progress, and request the move of `Move prompt`. When a condition fails, `dragover` and `drop` MUST call no `preventDefault`, MUST NOT clear the drag in progress, and MUST NOT request a move. A drop MUST NOT change the card id, the mode, or the drafts of a detail panel. The renderer MUST NOT use `dataTransfer` for anything else than this exchange.

#### Scenario: Cards are draggable

- **WHEN** a board with cards is painted
- **THEN** every `div.board-card` has `draggable` equal to `true`

#### Scenario: Named drag constants

- **WHEN** `src/ui/surfaceRenderer.ts` is read
- **THEN** it defines `DRAG_DATA_TYPE` and `DRAG_EFFECT` and the strings `application/x-kanban-card` and `'move'` each occur once, in those definitions

#### Scenario: Drag start

- **WHEN** a `dragstart` event with a `dataTransfer` stub fires on card `a`
- **THEN** the stub holds `a` under `application/x-kanban-card` and its `effectAllowed` is `move`
- **WHEN** a `dragstart` fires while `sessionBusy === 'start'` on card `a`
- **THEN** `dragstart` is default-prevented, no drag starts on `a`, and `is-dragging` is not applied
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

---

### Requirement: Move prompt

The renderer MUST keep at most one move state `{ moveId, cardId, columnId, shown, error, busy }` with a `moveId` from a counter that rises by one for each new state. A move of card `c` to column `k` is possible when `state.tasks` (the painted board) has `c`, the painted card is not in `k`, `!(this.detail?.cardId === c && this.detail.sessionBusy === 'start')`, a handlers object is set, and there is no move state or the state is `shown` and not `busy` (even if active filters hide card `c` or target column `k`). Drag-and-drop onto column `k` requires column `k` to be mounted in `visibleColumns(state)` (so dropping onto `archived` requires `showArchived: true`), while picking any other column (including `Archived`) from the `Move to` `mountSelect` in `div.card-detail-move` remains available. The UI MUST NOT duplicate domain gate checks before submitting; gate errors returned by `onMoveCard` MUST surface in `div.card-move-error` via the standard `submitMove` error path.

`requestMove(cardId, columnId)` MUST do nothing when the move is not possible. Otherwise it MUST replace the state by a new one with `shown` equal to `moveNeedsConfirmation(columnId)`, no error, and `busy` false (an unanswered prompt is replaced, and its own move is never written). When `shown` is true it MUST repaint and wait. When it is false it MUST submit at once. Submit MUST do nothing when there is no state, it is busy, or `this.detail?.cardId === move.cardId && this.detail.sessionBusy === 'start'`; otherwise it MUST set `busy` true, clear the error, repaint (so a replaced prompt is removed and the `Move to` select is disabled), and call `handlers.onMoveCard(cardId, columnId)`. When that promise resolves, the renderer MUST drop the state when its `moveId` is still the open one and MUST call `renderBoard(next, handlers)` in every case (which repaints any cascaded `todo <-> ready` child cards across columns). When it rejects and the open state has the same `moveId`, the renderer MUST set `busy` false, `shown` true, and the error to `error.message` (`String(reason)` for a non-`Error`) and repaint; otherwise it MUST ignore the rejection.

A prompt MUST be painted only when `shown` is true and the card is in `state.tasks`:
- when `columnId` is in `visibleColumns(state)`, as one `section.card-move` that is a child of that target `section.board-column`, after `div.board-card-form` when present and before `div.board-cards`;
- when `columnId` is NOT in `visibleColumns(state)` (such as `archived` while `showArchived` is off), as one `section.card-move` directly under `#root` immediately after `.board-columns` (between `.board-columns` and `section.card-detail` when a detail panel is open, or as the last child of `#root` when no detail panel is open), resolving `<Column title>` via `columnTitle(move.columnId)`.

`section.card-move` MUST hold a `div.card-move-text`, a `div.card-move-error` only when there is an error, and a `div.card-move-actions` with the two buttons whose labels are exactly `Move` and `Cancel`. The text and the error MUST be set with `textContent`. The text MUST be `Move "<title>" to <Column title>?` when `moveNeedsConfirmation(columnId)` is true, also while busy and after a failure, and `Could not move "<title>" to <Column title>` otherwise, where `<title>` is the title of the card in `state.tasks` at each paint. While busy, `Move` MUST be `loading` and `Cancel` MUST be disabled; while `this.detail?.cardId === move.cardId && this.detail.sessionBusy === 'start'`, `Move` MUST be `disabled`. `Move` MUST submit. `Cancel` MUST do nothing while busy; otherwise it MUST drop the state and repaint, and the card stays where it is. A direct move that has not failed yet MUST paint no `section.card-move` while it is busy (`shown` is false); after a failure `shown` is true and the prompt stays painted during a retry. `paint()` MUST drop a state that is not busy when its card is not in `state.tasks` or the card in `state.tasks` is already in the state's column, and MUST show no error for that. Moving a card MUST NOT clear active board filters. A busy state MUST live until its own result, except that `clear()` and `renderError()` drop it; a rejection of a dropped state is ignored, and its result repaints the saved board. An open create form and an open detail panel (card id, mode, drafts) MUST be unchanged by showing, submitting, failing, or closing a prompt, and a busy prompt MUST NOT disable the create form. The renderer MUST NOT scroll and MUST NOT move the focus when it paints a prompt.

#### Scenario: Direct move is submitted at once

- **WHEN** a drop moves card `a` from `todo` to `ready` and `onMoveCard` has not settled
- **THEN** `onMoveCard('a', 'ready')` was called once, there is no `section.card-move`, and the card is still painted in `todo`
- **WHEN** the promise resolves with the board that holds `a` in `ready`
- **THEN** the board is painted with `a` in `ready` and there is no prompt

#### Scenario: Confirmed columns ask first

- **WHEN** a drop moves card `a` to `done`, to `archived` (with `filters: { showArchived: true }`), or to `blocked`
- **THEN** `onMoveCard` is not called, one `section.card-move` is a child of that column section before its `div.board-cards`, its text is `Move "<title>" to <Column title>?`, and its buttons are `Move` and `Cancel`

#### Scenario: Root prompt when target column is hidden and migration on archive toggle

- **WHEN** `showArchived` is off, the user picks `Archived` from the `Move to` select inside `section.card-detail`, then closes the detail panel with `Close`
- **THEN** `section.card-move` mounts as a direct child of `#root` after `.board-columns` and before `section.card-detail` with text `Move "<title>" to Archived?`, and after `Close` remains the last child of `#root` right after `.board-columns`
- **WHEN** the prompt is open for `archived` under `#root` and `Show archived` is turned on, then turned back off, and `Move` is confirmed
- **THEN** `section.card-move` moves inside `section.board-column[data-column-id="archived"]` when shown, returns to `#root` when hidden without duplicate prompts, and confirming `Move` saves the card in `archived` with active filters preserved (removing the card from visible columns) and keeps `section.card-detail` open if still open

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

- **WHEN** `filters: { showArchived: true }`, a prompt for card `a` and column `done` is shown, and a drop moves card `b` to `archived`
- **THEN** one prompt exists, for card `b` and `archived`, and `onMoveCard` was not called
- **WHEN** a prompt for card `a` and column `done` is shown and a drop moves card `b` to `ready`
- **THEN** `onMoveCard('b', 'ready')` is called once and no `section.card-move` exists
- **WHEN** a prompt that shows an error is replaced by a prompt
- **THEN** the new prompt has no error

#### Scenario: Busy move blocks others

- **WHEN** a confirmed move is busy and a drop on another column fires
- **THEN** `onMoveCard` was called once in total and `Move` is still `loading`
- **WHEN** a direct move is busy and a drop fires
- **THEN** `onMoveCard` is called once in total

#### Scenario: Second move after a load error

- **WHEN** a move is busy, a load rejects with an `Error`, a later load paints the board, and a drop moves card `b`
- **THEN** `onMoveCard('b', <column>)` is called, and when the first move then resolves its board is painted

#### Scenario: Prompt shows the current title

- **WHEN** a prompt is shown for card `a` and a load paints the board with the title of `a` changed
- **THEN** the prompt text has the new title

#### Scenario: Load removes a stale prompt

- **WHEN** a prompt for card `a` and column `done` is shown and a load paints a board without `a` in `state.tasks`, or with `a` already in `done`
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

#### Scenario: Open-parent gate errors display in move prompt and cascaded children repaint

- **WHEN** child card `c` (titled `Child`) with open direct parent `p1` (titled `P1`) is dragged or selected via `Move to` to `done` (and after `Move` confirm) or to `review`, and when `p1` moves to `done` or reopens to `todo`
- **THEN** on `done`, `div.card-move-text` is `Move "Child" to Done?` and `div.card-move-error` is `Cannot move card to Done while direct parents are open: "P1" (p1)`; on `review`, `div.card-move-text` is `Could not move "Child" to Review` and `div.card-move-error` is `Cannot move card to Review while direct parents are open: "P1" (p1)`; and closing/reopening `p1` repaints promoted/demoted children in `ready`/`todo` on the surface that issued the command, while the second surface shows the updated states after its next load or command

#### Scenario: Dangling parent on child blocks move or cascade

- **WHEN** `moveCard` runs on card `c` (moving to `done` or `review`) whose `parentIds` includes missing `'ghost'`, or closes/reopens `p1` when direct child `c` has `parentIds: ['p1', 'ghost']`
- **THEN** `moveCard` throws `Card not found: ghost` (where `ghost` is the missing parent id, not the moved card id) without modifying any card in `board.tasks`

#### Scenario: Start in flight disables Move and blocks requestMove and submitMove

- **WHEN** a move prompt for `ready` card `a` is already open (`Move` / `Cancel`), `Start` becomes in flight on card `a` (`detail.sessionBusy === 'start'`), and the user clicks `Move`, triggers a drop of `a`, or clicks `Cancel` (while another card `b` is still draggable and movable)
- **THEN** `Move` inside `section.card-move` is disabled without replacing `Start`'s busy spinner, clicking `Move` or dropping `a` does not call `onMoveCard`, `Cancel` remains enabled and closes `section.card-move`, and card `b` can still be moved normally

---

### Requirement: Move buttons

In the view mode of the card detail panel, the renderer MUST paint one `div.card-detail-move` after `div.card-detail-actions` and before `section.card-comments`. It MUST hold one `@openchamber/sdk/ui` `mountSelect` (`label: 'Move to'`, `value: null`, `placeholder: 'Choose column'`, options for every column of `BOARD_COLUMNS` other than the `columnId` of the painted card in column order, and `disabled: this.move?.busy === true || detail.sessionBusy === 'start'`). Picking an option MUST request the move of that card to that column as in `Move prompt`, so a confirmed column asks first. Edit mode MUST paint no `div.card-detail-move`. The `Move to` select MUST be mounted at every width and MUST NOT depend on a width. In view mode, `div.card-detail-actions` MUST hold only `Edit` and `Close`, `div.card-detail-move` MUST hold only the `Move to` trigger `'Choose column'`, and all buttons of `section.card-detail` outside `section.card-assignee`, `section.card-session`, `section.card-dependencies`, and `section.card-comments` MUST be those three (`['Edit', 'Close', 'Choose column']`).

#### Scenario: Buttons for the other seven columns

- **WHEN** the panel for a card in `todo` is open in view mode
- **THEN** `div.card-detail-move` holds the `Move to` select trigger `'Choose column'` whose options list `Triage`, `Ready`, `Running`, `Blocked`, `Review`, `Done`, and `Archived` in order, `div.card-detail-actions` holds only `Edit` and `Close`, and all buttons of `section.card-detail` outside `section.card-assignee`, `section.card-session`, `section.card-dependencies`, and `section.card-comments` are `['Edit', 'Close', 'Choose column']`

#### Scenario: Direct button press

- **WHEN** `Ready` is picked from the `Move to` select
- **THEN** `onMoveCard(<card id>, 'ready')` is called once and no prompt is painted

#### Scenario: Confirmed button press

- **WHEN** `Done` is picked from the `Move to` select
- **THEN** `onMoveCard` is not called and the prompt of `Move prompt` is painted in the `done` column

#### Scenario: Buttons follow the card

- **WHEN** the card moves to `ready` and the board is repainted
- **THEN** the panel is still open in view mode, the `Move to` options list the seven columns other than `ready`, and the panel stays after `.board-columns`

#### Scenario: No buttons in edit mode

- **WHEN** the panel is in edit mode
- **THEN** no `div.card-detail-move` exists

#### Scenario: Buttons are disabled while busy

- **WHEN** a move is busy or `detail.sessionBusy === 'start'`
- **THEN** the `Move to` trigger inside `div.card-detail-move` is disabled

---

### Requirement: Move follows renders and loads

Every `renderBoard` call (a load, or the result of a create, edit, move, comment, user-label, assign, unassign, board-filter, link-parent, unlink-parent, or session-start command) MUST keep the move state, subject to the drop rule of `Move prompt`. `clear()` and `renderError()` MUST set the move state to `null`, so a load error (`Error` or not) drops an open prompt and a later successful load MUST NOT bring it back. Unlike a create or an edit result, a move, comment, user-label, assign, unassign, board-filter, link-parent, unlink-parent, or session-start result MUST be painted even when no form, panel, or prompt matches it, and it MUST replace the text or the empty surface left by a load error with the saved board, which has no form, no panel, and no prompt. A create, edit, comment, user-label, assign, unassign, board-filter, link-parent, unlink-parent, or session-start result MUST keep an open prompt, subject to the drop rule of `Move prompt` (so if a link-parent or unlink-parent cascade moves the prompt's card into the prompt's target column, or a session-start moves the prompt's card into `running`, `paint()` drops a matching non-busy prompt without error).

#### Scenario: Load error drops the prompt

- **WHEN** a prompt is shown and a load then rejects with an `Error`, or with a non-`Error` value
- **THEN** no `section.card-move` exists after each, and a later successful load does not bring it back

#### Scenario: Move result after a load error

- **WHEN** a move is busy, a load rejects with an `Error` (and in a second run with a non-`Error` value), and the move then resolves
- **THEN** the board is painted with the card in its new column, replacing the error text or the empty surface, with no form, panel, or prompt

#### Scenario: Assign result after a load error

- **WHEN** `onSetCardAssignee`, `onClearCardAssignee`, or `onStartCardSession` is pending, a load rejects with an `Error` (and in another run with a non-`Error` value), and the command then resolves
- **THEN** the saved board replaces the error screen or empty surface, with no form, no `section.card-detail`, and no `section.card-move`

#### Scenario: Create and edit results keep the prompt

- **WHEN** a prompt is shown and a create or an edit result is painted
- **THEN** the prompt is still there

#### Scenario: Second paint keeps one prompt

- **WHEN** a prompt is shown and the board is painted three more times
- **THEN** exactly one `section.card-move` exists and no `.board-columns` row is duplicated

#### Scenario: Comment and label results keep the prompt

- **WHEN** a prompt is shown and a comment, user-label, assign, unassign, board-filter, link-parent, unlink-parent, or session-start result is painted (or an assign/unassign/filter/dependency/session command rejects while the prompt is open)
- **THEN** the prompt is still there

#### Scenario: Dependency command results keep open prompt and paint over load error

- **WHEN** `onLinkCardParent` or `onUnlinkCardParent` resolves after a load error while no panel matches, while a move prompt for an unrelated card/column is open, or while a move prompt targets `todo` / `ready` and the link/unlink cascade already transitions that card into the prompt's target column
- **THEN** the load-error case paints the saved board without form/panel/prompt, the unrelated open-prompt case preserves `section.card-move`, and the cascaded-match case drops `section.card-move` with no error
