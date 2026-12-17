## Design Summary

The fourth slice lets a person change the status of a card: by dragging the card onto another column, or with buttons in the card detail panel. Moves into `blocked`, `done`, or `archived` ask for a confirmation first. Every other move runs at once.

### Contract

Domain (`src/domain/board.ts`, exported from `src/domain/index.ts`):

- `CONFIRMED_MOVE_COLUMNS: readonly ColumnId[] = ['blocked', 'done', 'archived']` and `moveNeedsConfirmation(columnId): boolean` (true only when the id is in that list; false for every other value, also an unknown id). `src/ui/surfaceRenderer.ts` reads `moveNeedsConfirmation` and contains no literal `'blocked'`, `'done'`, or `'archived'`.
- `MoveCardInput = { id, columnId, nowIso }` and `moveCard(board, input)`. Checks in this order: `input.columnId` is not one of the eight ids → `Unknown column: <id>`; no task with `input.id` → `Card not found: <id>`; the card is already in that column → `Card already in column: <columnId>`. Otherwise it returns `{ columns: BOARD_COLUMNS, tasks }` where only that task is replaced at the same index by `{ ...old, columnId, updatedAtIso: nowIso }`. Every other key (`priority`, `createdAtIso`, `title`, `description`) is kept. Other tasks are the same objects, and the length and order of `tasks` do not change. The input is not mutated, also when it throws.
- The drop point does not choose a place in the target column. The place comes from the column order of slice 3 (`cardsInColumn`): by priority, then by `createdAtIso`, ties in `tasks` order. A moved old card therefore may land among older cards and not on top.
- A move out of `running` changes only `columnId` and `updatedAtIso`. Runs and attempts do not exist before slice 13, so there is nothing to close. A move into `running`, `ready`, or `review` starts no session, writes no attempt, and checks no parent; slices 8, 10, 12, and 13 add those rules on top of `moveCard`. Until then every move is accepted except the three that need a confirmation, which are accepted after it.

Command (`src/ui/boardReady.ts`):

- `handlers.onMoveCard(cardId, columnId)` returns `Promise<BoardState>`. It goes through the same queued read, apply, save, bump-token function as create and edit (`moveCard` with `nowIso: deps.nowIso()`). It re-reads the stored board, so a card moved or deleted on the other surface is caught by the domain checks. The module keeps exactly one `saveBoard(` call.

UI (`src/ui/surfaceRenderer.ts`, `panel/style.css`):

- A card node `div.board-card` gets `draggable="true"`. On `dragstart` the renderer stores the card id in a private field `dragCardId`, and when `event.dataTransfer` exists it calls `setData('application/x-kanban-card', cardId)` (a private type, so the id is never dropped as text into an input) and sets `effectAllowed` to `move`. On `dragend` (only when the field still equals that card id) and on `drop` the field is cleared. A repaint does not clear it (a source node removed by a repaint may never get its `dragend`); `clear()` and `renderError()` do.
- `canMove(cardId, columnId)` is one private check shared by `dragover`, `drop`, and `requestMove`: the card is in the painted board, it is not already in that column, and the move state is `null` or is shown and not busy.
- Each `section.board-column` listens for `dragover` and `drop` (a drop on any child of the section counts for the column). `dragover` does something only when `dragCardId` is set, `dataTransfer` exists and its `types` include `application/x-kanban-card`, and `canMove(dragCardId, columnId)`: it calls `preventDefault` and, when `dataTransfer` exists, sets `dropEffect` to `move`. `drop` does something only when `dragCardId` is set, `canMove(dragCardId, columnId)` holds, and `event.dataTransfer` exists and `dataTransfer.getData('application/x-kanban-card')` equals `dragCardId` (so a foreign drag, such as a file or text, never moves a card, also when a stale `dragCardId` is left): it calls `preventDefault`, clears the field, and calls `requestMove(cardId, columnId)`. A drop does not create or change a detail panel. Drag and drop with a finger is not supported by the browser guest; the path for touch and for the keyboard is the move buttons.
- The move state is `{ moveId, cardId, columnId, shown, error, busy }` with a `moveId` from a renderer counter. `requestMove(cardId, columnId)` does nothing when `canMove` is false. When the existing state is shown and not busy (an unanswered prompt, also one that shows an error), the new request replaces it without a write. Otherwise it creates the state. When `moveNeedsConfirmation(columnId)` the state is `shown: true, busy: false` and the prompt waits for the user. Otherwise the state is `shown: false` and it is submitted at once, so a direct move paints no prompt. While a move is busy every new request is ignored.
- The prompt is one `section.card-move`, painted only when `shown` is true, as a child of the `section.board-column` of the target column, after the header and the create form (when there is one) and before `div.board-cards`, like the create form, so it is next to where the card is going. It shows `div.card-move-text`, built on every paint from the painted card title through `textContent`: `Move "<title>" to <Column title>?` for a move that needed a confirmation, and `Could not move "<title>" to <Column title>` after a failed direct move. It shows `div.card-move-error` when there is an error, and `div.card-move-actions` with the buttons labelled exactly `Move` and `Cancel`. `Cancel` drops the state and repaints; the card stays where it is. It does nothing while busy. `Move` does nothing while busy; otherwise it submits.
- Submit sets busy, clears the error, repaints, and calls `handlers.onMoveCard(cardId, columnId)`; `Move` shows `loading` and `Cancel` is disabled while busy. On resolve the renderer drops the state when the open state still has the same `moveId`, and always calls `renderBoard(next, handlers)`, because `next` is the board that was just saved (a result must not leave a card painted in its old column). On reject with the same `moveId` it sets busy false, `shown` true, and the error to `error.message` (`String(reason)` for a non-`Error`) and repaints; `Move` retries without a new confirmation. A rejection for another `moveId` or with no state is ignored.
- Every `renderBoard` (a load, or the result of a create, edit, or move command) keeps the state. It drops the state, when it is not busy, if the card is not in the painted board or the painted card already is in the state's column (nothing is written and no error is shown). A busy state lives until its own result, so a second move stays blocked. When no such load happened before the submit, the command rejects with `Card already in column: <columnId>` and the prompt shows that error, and `Cancel` closes it. `clear()` and `renderError()` drop the state, like the form and the panel.
- Move buttons: in the view mode of the detail panel, a `div.card-detail-move` after `div.card-detail-actions` holds one button per column other than the card's current column in the painted board, in column order, labelled exactly `Move to <Column title>`, each `disabled` while a move is busy. A press calls `requestMove(card.id, column.id)`. Edit mode shows no move buttons. The buttons are mounted at every width: queue item 4 asks for them on a narrow screen, but no breakpoint is defined and none is invented without approval, so this is a superset. Keyboard path: focus the card, Enter, then the `Move to` buttons.
- The create form and the detail panel are independent of the prompt: neither is changed or blocked by it. Only a second move request is held back, while a move is busy. A drag of any card works in every panel state. A card moved while its panel is open in edit mode keeps the drafts and the mode; `Save` afterwards keeps the stored column (the edit command re-reads the board).

### Deviations and conflicts with earlier text

- Queue item 4 says the buttons are for a narrow screen. They are always mounted (see above).
- The browser dialog `window.confirm` is not available (the guest iframe is `sandbox="allow-scripts"`), so the confirmation is an inline prompt.
- One requirement that this slice makes false is modified: `board-columns` `All columns stay on one row` (the list of allowed controls and the ban of a status menu and a drag handle). Its scenario `Only the allowed controls` is rewritten; `No controls` (the empty board) stays true.
- Statements of earlier slices about "the create and edit commands" (one shared function, one `saveBoard(` call, one at a time, both surfaces may write) stay true as they are written. The move command is a third command that uses the same function and the same queue; `card-move` states that, and no earlier requirement is rewritten for it. The same holds for `Load error` (it lists what is dropped; `card-move` adds the prompt) and `Detail panel` (the panel keeps `div.card-detail-actions` with `Edit` and `Close`; `div.card-detail-move` is a separate element).
- The scenario in `board-columns` that says `moveTaskToColumn` is not declared stays true: the new function is `moveCard`.

## Alternatives Considered

### Alternative A: Inline prompt plus buttons in the detail panel (chosen)

- **Approach**: HTML drag and drop on the existing card nodes; a `section.card-move` prompt; move buttons in the panel.
- **Pros**: No dialog API, works in the sandbox, works on touch through the buttons, one code path (`requestMove`).
- **Cons**: A card must be opened to use the buttons.
- **Why chosen**: Smallest change that meets the queue item in the sandbox.

### Alternative B: `window.confirm`

- **Approach**: Ask with the browser dialog.
- **Cons**: Blocked by the sandbox without `allow-modals`.
- **Why not chosen**: Does not work.

### Alternative C: A status menu on every card

- **Approach**: A `select` or menu in each card node.
- **Cons**: A 14rem column has no room, and the queue lists the buttons for the card.
- **Why not chosen**: Space.

## Agreed Approach

Alternative A with the contract above.

## Key Decisions

- The confirmation list is a domain constant; the UI reads it, it does not repeat it.
- The drop point does not choose a position. Order stays derived.
- A same-column move is an error in the domain (`Card already in column: <id>`) and is ignored by the UI before it reaches the command. When the other surface already made the same move, the prompt shows that error and `Cancel` closes it.
- The move command re-reads the stored board before it writes, like create and edit.
- A move result always repaints the saved board. Create and edit results for a gone form or panel stay ignored (slices 2 and 3).
- `moveCard` is the only domain function that changes the `columnId` of an existing card. Slices 8, 10, 12, and 13 extend this capability (`card-move`), not a second path. Until slice 10 a card in `running` may have no session; that is allowed in this slice.
- The queues of the panel and the page are separate, and the storage write is read, change, write without a version check. A move on one surface and an edit on the other that read the same board lose one of them; the later `storage.set` wins (rule of slice 2, removed by the host service of slice 11).
- The manifest gains no capability. `panel/main.js` and `panel/page.js` are rebuilt.

## Open Questions

None.
