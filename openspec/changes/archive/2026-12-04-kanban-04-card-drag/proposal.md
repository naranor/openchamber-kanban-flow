## Why

A card has a status, but a person cannot change it. Work moves through the eight columns, so a card must move too: by dragging it onto another column, or, where dragging is not possible, by a button in the card detail panel. Moves into `blocked`, `done`, or `archived` change how a card is read, so they ask first.

## What Changes

**Move rules**
- From: `columnId` of a card is set at creation and never changes. There is no move function.
- To: a pure `moveCard(board, { id, columnId, nowIso })` puts a card into another column. It throws `Unknown column: <id>`, then `Card not found: <id>`, then `Card already in column: <columnId>`. It sets `columnId` and `updatedAtIso` and keeps every other key (a card without `priority` stays without that key) and the index in `tasks`. It does not mutate its input, also when it throws. `moveCard` is the only domain function that changes the `columnId` of an existing card. `moveNeedsConfirmation(columnId)` is true for `blocked`, `done`, and `archived` (the domain constant `CONFIRMED_MOVE_COLUMNS`) and false for everything else, also for an unknown id. `src/ui/surfaceRenderer.ts` has no literal of those three ids.
- The place in the target column comes from the order of slice 3, not from the drop point: a card with a priority sorts above one without, the others by `createdAtIso`. An old card without a priority lands among the older cards, not on top.
- A move out of `running` changes only the status. Attempts do not exist before slice 13. Moves into `running`, `ready`, and `review` start no session and check no parent. Slices 8, 10, 12, and 13 extend this capability. Until slice 10 a card in `running` may have no session.
- Reason: queue item 4.
- Impact: non-breaking for the manifest (no capability).

**Drag**
- From: card nodes are not draggable.
- To: each `div.board-card` has `draggable="true"`. A drop on another column calls the move request of the renderer. A drop does nothing when the dragged card is not in the painted board, when it already is in that column, when a move is busy, or when the drop does not carry the id of the dragged card under the private type `application/x-kanban-card` (a foreign file or text never moves a card). A drop does not create or change a detail panel. Touch has no drag and drop in the browser guest; touch and keyboard use the move buttons.

**Confirmation**
- From: no prompt exists.
- To: a move into `blocked`, `done`, or `archived` paints one `section.card-move` in the target column, between the header and the card list, with `Move "<title>" to <Column>?` and the buttons `Move` and `Cancel` (exact labels). `Cancel` leaves the card where it is. `Move` writes. Every other move is submitted at once and paints no prompt. If it fails, the prompt appears with `Could not move "<title>" to <Column>`, the error message, and the same two buttons; `Move` retries. While a prompt is shown and not busy, a new request (a drop or a `Move to` press) replaces it without a write. While a move is busy new requests are ignored. The prompt is inline because the guest iframe has no modal dialog.
- Two outcomes for a card that already sits in the target column (for example moved by the other surface): a load that shows it there before the submit closes the prompt without an error; with no such load the command rejects with `Card already in column: <columnId>` and the prompt shows that error until `Cancel`.

**Move buttons**
- From: the detail panel has `Edit` and `Close`.
- To: the view mode of the panel also has `div.card-detail-move` with one button labelled `Move to <Column title>` for every other column. They are mounted at every width. Queue item 4 asks for them on a narrow screen; no breakpoint is defined and none is invented, so this is a superset. Edit mode shows none. Keyboard path: focus the card, `Enter`, then a `Move to` button. A card moved while its panel is in edit mode keeps the drafts and the mode.
- Reason: queue item 4.

**Write path**
- From: the shared persist step serves the create and edit commands.
- To: it also serves `onMoveCard(cardId, columnId)`. It re-reads the stored board before it writes, runs in the same one-at-a-time queue of its surface, and keeps the single `saveBoard(` call. A move result always repaints the saved board. The queues of the panel and the page are separate and the write has no version check: a move on one surface and an edit on the other that read the same board lose one of them, and the later `storage.set` wins (the rule of slice 2, removed by the host service of slice 11).

**Renders and loads**
- Every `renderBoard` (a load, or the result of a create, edit, or move command) keeps the prompt, unless its card is gone from the board or already in the prompt's column. A load error (`Error` or not) drops it, like the form and the panel.

## Capabilities

### New Capabilities

- `card-move`: `moveCard`, `moveNeedsConfirmation`, the move command, drag and drop, the confirmation prompt, the move buttons, and how renders and loads treat the prompt.

### Modified Capabilities

- `board-columns`: `All columns stay on one row` (the allowed controls: draggable card nodes, the move prompt, and the move buttons; scenario `Only the allowed controls`).

Statements of earlier slices about "the create and edit commands" stay true as written; the move command is a third command that uses the same function and queue, and `card-move` says so.

## Impact

- `src/domain/board.ts`, `src/domain/index.ts`: `CONFIRMED_MOVE_COLUMNS`, `moveNeedsConfirmation`, `MoveCardInput`, `moveCard`.
- `src/ui/surfaceRenderer.ts`: drag listeners, move state, prompt, move buttons, `onMoveCard` in `BoardHandlers`.
- `src/ui/boardReady.ts`: `onMoveCard` through the shared persist step.
- `panel/style.css`: layout of the prompt and the move buttons.
- `tests/`: domain, command, drag, prompt, and button tests; `tests/support/dom.ts` (`UNUSED_HANDLERS`) and every fixture that builds `BoardHandlers` get `onMoveCard`; the slice-2 and slice-3 tests that list the allowed controls are updated.
- `panel/main.js`, `panel/page.js`: rebuilt. No new manifest capability.
