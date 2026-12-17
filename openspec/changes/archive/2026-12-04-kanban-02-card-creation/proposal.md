## Why

The board shows eight empty columns and nothing can be added. A person needs to create a card from either surface so the board holds data and later slices (editing, drag, comments) have something to act on.

## What Changes

**Create command**
- From: no way to add a card. `saveBoard` has no caller. Surfaces never write.
- To: each column header has a `+` button. It opens one inline form with a single field, the title, and the buttons `Create` and `Cancel`. Only one form is open at a time. `+` on another column drops the open draft and opens the new form. `+` on the open column and any press while a create is running do nothing. `Create` calls the domain function `createCard` and then `saveBoard` under `kanban-flow.board`.
- The new card has six fields: a fresh id from `newId()` (returns a string), the trimmed title, an empty description, the chosen `columnId`, and `createdAtIso` and `updatedAtIso` both equal to `nowIso()` (returns an ISO 8601 string). It has no priority and no parents because `TaskCard` has no such fields yet. It is inserted first in `tasks`, so it is first in its column. The relative order of the other cards does not change.
- A title is blank when `trim()` leaves an empty string. A blank title is rejected with `Card title is required`. The title is stored trimmed.
- On success the form closes, and the board is repainted from the saved state. On any error of the create command the form stays open on the same column with the draft, and the error text is shown in the form. The one exception is a load error painted by another load while the form is open: that clears the form (see `Load error` below). The errors are `Card title is required`, `Card id already exists: <id>`, `Unknown column: <columnId>`, the size error below, and the message of whatever the host storage threw (`String(reason)` for a non-`Error`). `Cancel` closes the form, drops the draft, and calls no storage method.
- Reason: queue item 2.
- Impact: non-breaking for the manifest (no capability).

**Card rendering**
- From: the renderer draws only headings. `renderBoard(state)`.
- To: `renderBoard(state, handlers)`. Each column is a `section.board-column[data-column-id]` with a header (heading text `<title> <count>`, then `+`), the open form if any, and a `div.board-cards` list. Each card is a `div.board-card[data-card-id]` showing the title. The heading count equals the number of cards in that column. The heading texts are read only from `.board-column-header`.
- Reason: a created card has to be visible.
- Impact: breaking for slice-1 tests that read headings from `.board-columns` children or assert no button.

**Storage write guard**
- From: `saveBoard` writes any size.
- To: `saveBoard` rejects with `Board is too large for host storage: <bytes> bytes, limit <limit>` and does not call `storage.set` when `new TextEncoder().encode(JSON.stringify(value)).length` is greater than `GUEST_STORAGE_VALUE_BYTES`, where `value` is the serialized board. This is the same measure the host applies to a value. `deserializeBoardState` and `createHostBoardRepository.loadBoard` stay unchanged: they still do not reject by byte length.
- Reason: the goal design requires an explicit error for slices 1–10, and this is the first write.
- Impact: none for readers.

**Domain contract**
- `createCard(board, input)` returns the new `BoardState`, not a document plus events. Slice 9 adds the event log and changes the return type of every command then. That change is recorded in slice 9 and is not made here.

**Writer**
- From: no writer. To: both the panel and the page can write until slice 11. Each create re-reads the stored board before saving, which narrows but does not remove the window: two surfaces that read the same board both save, and the later save erases the earlier card. There is no merge and no live refresh, so an open surface does not show the other surface's card until it loads again. This is an explicit exception to the goal design ("only one writer"), accepted for slices 2–10. Slice 11 moves writing to the service and removes the UI writes on both surfaces.

## Capabilities

### New Capabilities

- `card-creation`: the domain function `createCard`, the create command with its load-token rule (the token rises only after a successful `saveBoard`; a load that started earlier then does not paint), the `+` form on each column, and the saved result.

### Modified Capabilities

- `board-columns`: the requirements `Board storage load`, `Column headings`, `Load error`, and `All columns stay on one row` change.
  - `Load error` keeps its rules and adds that an error paint, and a non-`Error` rejection, close any open form and drop its draft.
  - `Board storage load` keeps all its current rules, including no rejection by payload byte length and no event-log key, and adds that creating a card is the only write and goes through `saveBoard`.
  - `Column headings` now reads the headings from `.board-column-header` inside `.board-column` sections and counts cards per column.
  - `All columns stay on one row` keeps the flex, no-wrap, and horizontal-scroll rules and the inclusion of `archived`, now over `.board-column` sections, and it allows the card nodes, the `+` buttons, and the create form. It still forbids a drag handle, a status menu, a filter control, and a comment control.

## Impact

- `src/domain/board.ts`, `src/domain/index.ts`: add `createCard` and its input type.
- `src/store/boardRepository.ts`: size guard in `saveBoard`.
- `src/ui/surfaceRenderer.ts`: column wrappers, cards, form state, handlers.
- `src/ui/boardReady.ts`: `deps`, `onCreateCard`, token bump.
- `src/panel.ts`, `src/page.ts`: pass `newId` and `nowIso`.
- `panel/style.css`: column, card, and form layout.
- `tests/`: domain, store, surface tests and the slice-1 surface test updates.
- `panel/main.js`, `panel/page.js`: rebuilt. No new manifest capability.
