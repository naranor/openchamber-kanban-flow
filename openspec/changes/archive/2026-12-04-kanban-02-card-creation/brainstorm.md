## Design Summary

The second slice lets a person create a card from either surface. Every column header gets a `+` button. The button opens an inline form with one required field, the title. Confirm creates a card in that column and saves the board to `host.storage`. Cancel closes the form and writes nothing.

This is the first slice that draws card nodes and the first slice that writes. It explicitly changes the archived slice-1 contract (`openspec/specs/board-columns/spec.md`):

- Columns become `section.board-column` wrappers with a header and a card list. The eight heading texts are read only from `.board-column-header`. A card's title text is not a heading and is not counted in the heading list.
- The renderer takes handlers and keeps form state.
- The slice-1 sentences "mount no card nodes", "mount no create button", "`.board-columns` has the heading texts as direct children", and "the panel, the page, and the renderer MUST NOT call `storage.set`" are replaced. Only the create command writes, and it does so through `saveBoard`.
- `saveBoard` gains a size check (below).

### Contract

Domain (`src/domain`):

- `createCard(board, input)` with `input = { id, title, columnId, nowIso }` returns a new `BoardState`. It never mutates `board`.
- The stored title is `input.title.trim()`. If that is empty, it throws `Card title is required`.
- The checks run in this order: title, column, id. If `input.columnId` is not one of the eight ids at run time, it throws `Unknown column: <columnId>`. If `board.tasks` already has `input.id`, it throws `Card id already exists: <id>`.
- The new card is `{ id, title, description: '', columnId, createdAtIso: nowIso, updatedAtIso: nowIso }` placed first in `tasks`. A column shows its cards in `tasks` order, so the newest card is on top.
- `TaskCard` keeps its six fields. There is no priority field and no parent field yet. A card without them is a card with priority unset and no parents. Slice 3 adds priority and slice 8 adds parents.

Store (`src/store`):

- `saveBoard(storageKey, state)` serializes the state, measures the UTF-8 byte length of `JSON.stringify` of that value, and when it is greater than `GUEST_STORAGE_VALUE_BYTES` (exported by `@openchamber/sdk`) throws `Board is too large for host storage: <bytes> bytes, limit <limit>` and does not call `storage.set`. Otherwise it calls `storage.set(storageKey, value)`. No event log exists yet. Slice 9 adds it.

UI (`src/ui`):

- `SurfaceRenderer.renderBoard(state, handlers)` where `handlers.onCreateCard(columnId, title)` returns `Promise<BoardState>`.
- Each column is `section.board-column[data-column-id]` inside `.board-columns`. Its header `div.board-column-header` holds the slice-1 heading text (`<title> <count>`, `mountText`) and one `mountButton` labeled `+`. Under the header is `div.board-cards` with one `div.board-card[data-card-id]` per card in that column, in `tasks` order. The card node shows the title through `mountText`.
- The form is `div.board-card-form` between the header and the card list of the open column. It holds a `mountTextField` (label `Title`) and two buttons, `Create` and `Cancel`.
- The renderer holds form state: open column id, draft, error, busy. `renderBoard` removes the previous handles and the previous `.board-columns`, then rebuilds the columns and the open form from that state. It never closes the form. `clear` and `renderError` reset the form state to closed and remove the row.
- `onChange` of the field only writes the draft. It does not call `update` and does not re-render. Every `update` of the field passes the stored draft as `value` together with `error` or `disabled`.
- Pressing `+` while busy does nothing. Pressing `+` on another column when not busy closes the open form, drops its draft, and opens the new one. Pressing `+` on the open column changes nothing.
- `Create` while busy does nothing. A press sets busy (`Create` shows `loading`, `Cancel` is disabled), clears the error, and calls `handlers.onCreateCard(columnId, draft)`. Success and failure belong only to the submission that set busy.
- Success: the form state becomes closed, then the renderer paints the returned state with `renderBoard`. Failure: the form stays open on the same column with the draft, shows `error.message` (or `String(reason)` for a non-`Error`), and busy clears.
- `Cancel` sets closed and re-renders. It calls no handler and no storage.

Command (`src/ui/boardReady.ts`):

- `createBoardReady(renderer, deps)` with `deps = { newId, nowIso }`, both functions. It returns `(host) => Promise<void>`. The callback remembers the latest `host`, loads the board as in slice 1, and on success calls `renderBoard(state, { onCreateCard })`. `onCreateCard` uses `createHostBoardRepository(host.storage)` of that remembered host.
- `panel.ts` and `page.ts` pass `() => crypto.randomUUID()` and `() => new Date().toISOString()`.
- `onCreateCard(columnId, title)` runs: `loadBoard(BOARD_STORAGE_KEY)`, `createCard`, `saveBoard(BOARD_STORAGE_KEY, next)`. A throw from any of the three rejects the promise, does not bump the load token, and never causes a second `saveBoard`. After a successful `saveBoard` the command bumps the load token and resolves `next`.
- The bump and the resolve happen in the same synchronous step, so the create result is always the latest paint at that moment. A load that started before the bump is now stale and does not paint. A load that starts after the bump paints normally and, if the form is open, keeps the form.
- `saveBoard` runs once per successful create. It never runs for cancel, empty title, a duplicate id, or a failed read.
- Each create re-reads the stored board first. Until slice 11 there is no service, so both surfaces write. Last save wins, there is no merge, and there is no live refresh. This is an explicit exception to the goal design, which names one writer. Slice 11 restores a single writer.

## Alternatives Considered

### Alternative A: Inline form in the column (chosen)

- **Approach**: The form opens under the column header.
- **Pros**: Works in a narrow rail and on mobile. No overlay stacking. Queue says the form opens on `+`.
- **Cons**: One form at a time. Re-render needs care to keep the draft.
- **Why chosen**: Smallest surface that fits a rail panel and matches the queue text.

### Alternative B: Popup or modal form

- **Approach**: `+` opens an SDK popup anchored on the button.
- **Pros**: Does not shift columns.
- **Cons**: Popup anchoring in a sandboxed rail is untested here, and focus handling adds slice-sized work.
- **Why not chosen**: Inline is enough for one field.

### Alternative C: Create on click with a placeholder title

- **Approach**: `+` creates `New card` at once.
- **Pros**: No form.
- **Cons**: Contradicts the queue (form, cancel, empty-title error) and writes on every misclick.
- **Why not chosen**: The queue requires a form and a cancel that writes nothing.

## Agreed Approach

Alternative A with the contract above. Both surfaces use the same renderer and the same command factory, so the behavior is the same on the panel and the page.

## Key Decisions

- Creation is a domain function. The UI never builds a card itself.
- The id comes from `crypto.randomUUID()` through an injected function, so tests pass fixed ids. The clock is injected the same way. `createBoardReady` has no built-in default for either.
- The command re-reads the stored board before writing. No cached board is saved.
- The 64 KiB limit is the SDK constant, enforced in `saveBoard` as an explicit error, as the goal design requires for slices 1–10. The error text reaches the form.
- Only the create command writes. It writes only after `createCard` returned and the size check passed.
- No event log yet. Slice 9 adds it.

## Open Questions

None.
