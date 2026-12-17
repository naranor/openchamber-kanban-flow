## Context

Slices 1 to 3 are archived. `SurfaceRenderer` holds `state`, `handlers`, a create form state with `formId`, a detail panel state with `detailId`, and `paint()` that rebuilds everything from that state. `createBoardReady(renderer, deps)` owns a load token `current`, a per-surface command queue `tail`, and the private `applyAndSave(apply)` that reads, applies, saves (the only `saveBoard(` call), bumps the token, and returns the board. `onCreateCard` and `onUpdateCard` use it. `TaskCard` has an optional `priority`. A column lists cards by `cardsInColumn`. The `section.board-column` holds the header, the create form when open, and `div.board-cards`.

## Goals / Non-Goals

**Goals:**

- Move a card to another column by drag and drop or by a button in the detail panel, and ask first for `blocked`, `done`, and `archived`.
- Keep the earlier rules: no `update` calls, repaint from state, ids that make late results harmless (with the one stated exception of the move result), one `saveBoard(` call.

**Non-Goals:**

- Choosing a place inside the target column, attempts and runs (slice 13), parent gates (slice 8), a block reason or kind (slices 11 and 14), the event log (slice 9), session start (slice 10), review rules (slice 12), bulk moves (slice 19), touch drag, focus and scroll management, and a width breakpoint.

## Decisions

### Domain

`CONFIRMED_MOVE_COLUMNS: readonly ColumnId[] = ['blocked', 'done', 'archived']` and `moveNeedsConfirmation(columnId: ColumnId): boolean` that is `CONFIRMED_MOVE_COLUMNS.includes(columnId)`. An unknown id gives `false`. Both are exported from `src/domain/index.ts` with `MoveCardInput` and `moveCard`. `src/ui/surfaceRenderer.ts` imports `moveNeedsConfirmation` and contains none of the literals `'blocked'`, `'done'`, `'archived'`, also not in a comment.

`moveCard(board, input)` with `input = { id, columnId, nowIso }`. It throws `Unknown column: <columnId>` when `BOARD_COLUMNS` has no such id, then `Card not found: <id>` (`const old = board.tasks[index]; if (old === undefined)`, as `updateCard` does), then `Card already in column: <columnId>`. It returns `{ columns: BOARD_COLUMNS, tasks }`, where `tasks` is `board.tasks.map` replacing only the matching element with `{ ...old, columnId, updatedAtIso: nowIso }`. The spread keeps `priority` when the card has it and leaves it absent otherwise. The other elements are the same objects. The input is not mutated, also when it throws. It is the only domain function that changes `columnId` of an existing card.

It writes no reason, no block kind, no event, and no attempt. Until slices 8, 9, 11, 12, 13, and 14 every move between two different columns is accepted: into `done` with open parents, into `blocked` without a reason, and into `review` from any column. Those slices add their rules on top of `moveCard` (slice 9 logs the move), not beside it.

The target column order is `cardsInColumn`; nothing in `moveCard` or in the UI picks a place. Among cards with an equal priority the moved card keeps its index in `tasks`, so it takes the place that index gives (the rule of `card-ordering`).

### Command

`BoardHandlers` gets `onMoveCard(cardId: string, columnId: ColumnId): Promise<BoardState>`. In `boardReady.ts` it is `applyAndSave((board) => moveCard(board, { id: cardId, columnId, nowIso: deps.nowIso() }))`. It shares the host lookup, the queue, the single `saveBoard(` call, and the token bump with the other two commands, and adds no `saveBoard(` call and no storage call. Every throw (the read, `moveCard`, the size guard, `storage.set`) rejects with that same error, `storage.set` is not called after a domain or size error, and the load token is unchanged. It rejects with `Host is not ready` when no ready call set a host (the same unreachable guard as the other commands, no scenario).

### UI: drag

Named constants in `surfaceRenderer.ts`: `DRAG_DATA_TYPE = 'application/x-kanban-card'` and `DRAG_EFFECT = 'move'`; no other literal of these. A private type keeps the id from being dropped as text into an input field and keeps foreign drags (files, text) from matching.

`paintCard` sets `draggable` to `true` through `setAttribute`. A `dragstart` listener sets the private `dragCardId: string | null`, and when `event.dataTransfer` is not `null` calls `setData(DRAG_DATA_TYPE, card.id)` and sets `effectAllowed` to `DRAG_EFFECT`. A `dragend` listener sets `dragCardId` to `null` only when it still equals `card.id`. `paint()` does not touch `dragCardId`; `clear()` (and so `renderError()`) sets it to `null`.

`paintColumn` adds `dragover` and `drop` listeners on the `section`. They also receive events that bubble from the children (cards, form, prompt, header), so the whole section is the drop target.

- `dragover`: when `dragCardId !== null`, `event.dataTransfer !== null`, its `types` include `DRAG_DATA_TYPE`, and `canMove(dragCardId, id)`, call `event.preventDefault()` and set `dropEffect` to `DRAG_EFFECT`.
- `drop`: read `const dragged = this.dragCardId`; require `dragged !== null`, `event.dataTransfer !== null`, `event.dataTransfer.getData(DRAG_DATA_TYPE) === dragged`, and `canMove(dragged, id)`; then `event.preventDefault()`, `this.dragCardId = null`, and `this.requestMove(dragged, id)`. When any requirement fails the listener returns with no `preventDefault`, no change of the field, and no move.

`canMove(cardId, columnId)` is true when `this.state` and `this.handlers` are defined, `this.state` has a task with that id whose `columnId` differs from `columnId`, and `this.move` is `null` or `this.move.shown && !this.move.busy`.

### UI: move state and prompt

`MoveState = { readonly moveId: number; readonly cardId: string; readonly columnId: ColumnId; shown: boolean; error: string | undefined; busy: boolean }`, a `moveCounter`, and `private move: MoveState | null = null`.

`requestMove(cardId, columnId)`: return when `!canMove`. Set `this.move` to a new state with a new `moveId` (this replaces an unanswered prompt), `shown = moveNeedsConfirmation(columnId)`, `error = undefined`, `busy = false`. When `shown` call `paint()`; else call `submitMove()`.

`submitMove()`: return when `this.move === null`, `busy`, or `this.handlers === undefined`. Take `moveId`, set `busy = true` and `error = undefined`, call `paint()` (so a replaced prompt is removed and the `Move to` buttons are disabled; a direct move paints no prompt because `shown` is false), and call `handlers.onMoveCard(cardId, columnId)`.

- Resolve: `if (this.move?.moveId === moveId) { this.move = null; }` then `this.renderBoard(next, handlers)` in every case. The result is the freshest saved board, so it is painted even when the prompt is gone, and also over a screen left by a load error (`card-move` has a scenario for it). This is the one place where a command result is not guarded by its form or panel id.
- Reject: when `this.move?.moveId === moveId`, set `busy = false`, `shown = true`, and `error = messageOf(reason)` and call `paint()`; otherwise return.

`cancelMove()`: return when `this.move === null` or `busy`; set `this.move = null`; `paint()`.

`paint()` first drops the state when it is not busy and (its card is not in the painted board or the painted card's `columnId` equals the state's `columnId`). A busy state lives until its own result, so a second move stays blocked; when its card is gone from the board it is not drawn. `paintColumn` draws the prompt in the section of `this.move.columnId` when `this.move.shown` and the card is in the painted board: after the create form, before `div.board-cards`. The prompt is `section.card-move` with `div.card-move-text` (`textContent`), `div.card-move-error` when `error` is set, and `div.card-move-actions` with `mountButton` `Move` (`loading: busy`) and `mountButton` `Cancel` (`disabled: busy`). The text follows `moveNeedsConfirmation(this.move.columnId)`: `Move "<title>" to <Column title>?` when true (also while busy and after a failure), and `Could not move "<title>" to <Column title>` when false (a failed direct move, also while retrying). `<Column title>` is the `title` argument of `paintColumn`.

`clear()` (and so `renderError()`) sets `this.move = null` with the form, the detail, and `dragCardId`. `removeRendered()` is unchanged, because the prompt lives inside the board row. The renderer neither scrolls nor moves focus when a prompt is painted.

### UI: move buttons

`paintDetailView` adds, after `div.card-detail-actions`, a `div.card-detail-move` with one `mountButton` per column of `BOARD_COLUMNS` whose id differs from `card.columnId`, in order. The label is `` `Move to ${column.title}` `` and `onClick` is `() => this.requestMove(card.id, column.id)`. Each button is `disabled` while `this.move?.busy === true`. `paintDetailEdit` adds none.

### CSS

`.card-move { display: flex; flex-direction: column; gap: var(--board-gap); }`, `.card-move-actions` and `.card-detail-move { display: flex; flex-wrap: wrap; gap: var(--board-gap); }`, and `.card-move, .card-move-text, .card-move-error { min-width: 0; overflow-wrap: anywhere; }` so a long title wraps inside the column. No new custom property and no pixel value.

### Spec impact

- ADDED `card-move`: the domain function, the command, drag and drop, the prompt, the move buttons, and how renders and loads treat the prompt. It also states that `onMoveCard` is a third command on the same function, queue, token, and `saveBoard(` call.
- MODIFIED `board-columns` `All columns stay on one row` (the allowed controls and the ban of a status menu and drag handle; scenario `Only the allowed controls`).
- Not edited and still true: `board-columns` `Board storage load` and `Load error`, `card-creation` `Create command`, `Create form`, and `Two surfaces may write`, `card-editing` `Edit command`, `Detail panel`, and `Panel follows loads`; their sentences about "the create and edit commands" do not forbid a third command.

### Tests

Drag events are built with `new window.DragEvent(type, { bubbles: true, cancelable: true })` (happy-dom aliases `DragEvent` to `Event`, whose defaults are not bubbling and not cancelable). Every event gets a `dataTransfer` property through `Object.defineProperty`: `null` or a small in-memory stub with `setData`, `getData`, `types`, `effectAllowed`, and `dropEffect`, so the value is never `undefined`. The browser drag lifecycle is not modelled: the tests assert `dragover` (`defaultPrevented`, `dropEffect`) and `drop` separately.

Tests that become false and are rewritten: `tests/createCard.test.ts` (`mounts only the allowed controls`: the `[draggable="true"]` assertion and the button lists), `tests/support/panel.ts` (`panelButtons` is narrowed to `div.card-detail-actions`, so the view-mode assertions of `tests/cardDetail.test.ts` stay valid), and `tests/support/dom.ts` (`UNUSED_HANDLERS`, the one `BoardHandlers` fixture, gets `onMoveCard`).

New tests cover: `dragover` prevented and not, `drop` with a foreign type or id, with `dataTransfer` `null`, on the own column, and while busy.

## Risks / Trade-offs

- A drag whose source node was removed by a repaint may leave `dragCardId` set until the next `dragstart`, `dragend`, or `drop`. `dragover` and `drop` check `dataTransfer`, so a foreign drag is harmless.
- `Card already in column` after a move on the other surface is shown as an error with a `Move` that retries and fails the same way; `Cancel` closes it. A hidden `Move` for that message would need a string match on an error text, and none is added.
- Two surfaces still lose writes when they read the same board (the slice-2 rule).
- The prompt sits in the target column. That column may be outside the visible part of the scrolling row; nothing scrolls or focuses it.
- The move buttons need an open panel, so a move by keyboard or touch takes two presses.
- A move result repaints over a screen left by a load error, so the error text can disappear.
- `clear()` and `renderError()` drop a busy move state, so after a load error a second move may start while the first is still in flight. Both run in the surface queue and each re-reads the board, so the stored board stays consistent; the rejection of the dropped move is ignored.
