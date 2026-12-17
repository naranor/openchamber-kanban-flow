## Context

Slice 1 is archived. `SurfaceRenderer` draws eight heading texts as direct children of `.board-columns` and has `clear`, `renderBoard(state)`, and `renderError(message)`. `createBoardReady(renderer)` returns `(host) => Promise<void>` with a load token `current`. `saveBoard` exists in `createHostBoardRepository` and has no caller. `TaskCard` has six fields. The goal design names one writer for slices 1–10. The SDK exports `GUEST_STORAGE_VALUE_BYTES` (65536) and the host rejects a value whose UTF-8 JSON is longer than that. `mountTextField.update(next)` rewrites the input from `props.value`.

## Goals / Non-Goals

**Goals:**

- A person creates a card in any of the eight columns from the panel or the page.
- A bad title, a duplicate id, a host error, and an oversize board keep the form open with its draft and show the message.
- The board a create saves is the board it read from storage at that moment plus one card.

**Non-Goals:**

- Editing, priority, description input, drag, comments, filters, dependencies, an event log, and a service.
- Merging two writers, or live refresh.

## Decisions

### Domain: `createCard`

`createCard(board, input)` takes `input = { id: string, title: string, columnId: ColumnId, nowIso: string }` and returns a new `BoardState`. The stored title is `input.title.trim()`. The checks run in this order: title, then column, then id. If the trimmed title is empty it throws `Card title is required`. If `input.columnId` is not one of the eight ids at run time (a caller that bypassed the type) it throws `Unknown column: <columnId>`. If a task with `input.id` exists it throws `Card id already exists: <id>`. The new card is `{ id, title, description: '', columnId, createdAtIso: nowIso, updatedAtIso: nowIso }` and is placed first in `tasks`. `board` is not mutated and the other tasks keep their order. The function does not read the clock and does not generate an id.

The return type is a `BoardState`. The goal design says a command returns a document plus events. That arrives in slice 9, which changes every command at once. Adding a half event type here would be dead code.

### Store: size guard in `saveBoard`

`saveBoard` builds `serializeBoardState(state)`, measures `new TextEncoder().encode(JSON.stringify(value)).length`, and rejects with `Board is too large for host storage: <bytes> bytes, limit <limit>` when it is greater than `GUEST_STORAGE_VALUE_BYTES`. It then does not call `storage.set`. The measure is the one the host uses, so a board the guard lets through is not refused for size by the host. Load does not check size.

### Command in `boardReady`

`createBoardReady(renderer, deps)` takes `deps = { newId, nowIso }`, both `() => string`. There are no default values. `panel.ts` and `page.ts` pass `() => crypto.randomUUID()` and `() => new Date().toISOString()`.

The returned function stores its `host` argument in a local on every call, loads as in slice 1, and on success calls `renderer.renderBoard(state, { onCreateCard })`. `onCreateCard(columnId, title)` is a closure over that local, so it uses the latest host. It builds `createHostBoardRepository(host.storage)` from that local, reads the board with `loadBoard(BOARD_STORAGE_KEY)`, calls `createCard` with `id: newId()`, the given title, the given column id, and `nowIso: nowIso()`, calls `saveBoard(BOARD_STORAGE_KEY, next)`, then does `current += 1` and returns `next`. Any throw rejects and does not touch `current`. A failed read never reaches `createCard`, and a failed `createCard` never reaches `saveBoard`.

The bump and the return are in one synchronous step after `saveBoard` resolves. A load that started before the bump and settles after it carries an older token and does not paint. A load that settled before the bump is not affected. A load that starts after the bump paints normally.

### Renderer: columns, cards, form

`renderBoard(state, handlers)` stores `state` and `handlers` and calls one private `paint()`. `paint()` disposes all handles, removes `.board-columns`, and rebuilds from the stored state and the form state. All state changes (open, close, busy, error) call `paint()`. The draft is stored on `onChange` only and does not repaint, so typing does not lose focus.

No SDK `update` call is used. Each paint creates fresh components, so the field always starts with `value` equal to the stored draft and the `error` and `disabled` of that moment.

Structure per column, for each column of `BOARD_COLUMNS` in order: `section.board-column` with `data-column-id` equal to the column id, then `div.board-column-header` holding the `mountText` heading (`<title> <count>`) and the `+` `mountButton`, then the form if it belongs to this column, then `div.board-cards` with one `div.board-card` per card whose `columnId` equals this column, in `tasks` order, each with `data-card-id` equal to the card id and a `mountText` of the title. The count in the heading is the number of those cards. The form is `div.board-card-form` with a `mountTextField` (`label: 'Title'`, `value: draft`, `error` when set, `disabled` when busy) and the buttons `Create` (`loading` when busy) and `Cancel` (`disabled` when busy). Handles are kept in one list and disposed together.

Form state is `null` or `{ formId, columnId, draft, error, busy }`. `formId` is an integer from a renderer counter, assigned when a form opens. The record is changed in place for draft, error, and busy, so `formId` stays the same while one form lives. A submission captures the `formId` of the form that set busy. Rules:

- `+` when busy does nothing. `+` on the open column does nothing. `+` on another column replaces the form state with `{ formId: <next counter value>, columnId, draft: '', error: undefined, busy: false }`.
- `Create` when busy does nothing. Otherwise it sets busy and no error, paints, and awaits `handlers.onCreateCard(columnId, draft)`.
- On resolve, if the form state is not `null` and its `formId` equals the captured one, set form state to `null` and call `renderBoard(next, handlers)`. Otherwise (a load error cleared the form) the result is ignored: the card is already in storage, the error paint stays, and the next load shows the card.
- On reject, if the form state is not `null` and its `formId` equals the captured one, set busy to false and `error` to `error.message` (`String(reason)` for a non-`Error`) and paint. Otherwise the rejection is ignored.
- `Cancel` sets form state to `null` and paints. It calls no handler.
- `clear()` and `renderError()` set form state to `null`. `renderBoard` called by a normal load keeps the form state, including busy, and the draft.

The slice-1 `renderBoard(state)` signature disappears. In `tests/surface.test.ts` the `headings` helper reads `.board-column-header > .oc-sdk-text`. The assertion that `button` is null becomes an assertion that exactly eight `+` buttons exist and no other button, no `[role="menu"]`, and no card node exist on an empty board. The assertion `[data-card]` is null becomes: `.board-card` count equals the number of loaded tasks and each has `data-card-id`. Every `createBoardReady(renderer)` call passes `deps`. The test for `onCreateCard` and the form states are new tests.

### CSS

`panel/style.css` keeps `.board-columns` as `display: flex; flex-wrap: nowrap; overflow-x: auto` and adds, with the values as custom properties on `:root`: `--board-column-width: 14rem` and `--board-gap: 0.5rem`. `.board-column` is `flex: 0 0 var(--board-column-width)`. `.board-column-header` is `display: flex; align-items: center; justify-content: space-between`. `.board-cards` and `.board-card-form` are `display: flex; flex-direction: column; gap: var(--board-gap)`. `.board-columns` gets `gap: var(--board-gap)`. No JavaScript layout is added. The newest card is at the top because `.board-cards` is not reversed.

### Writer exception

Both surfaces call `saveBoard`. Two surfaces that read the same board both save and the later save wins. The re-read before the write narrows the window and does not remove it. Slice 11 moves writing to the service and removes both UI writes.

## Risks / Trade-offs

- [Two writers lose a card] → Accepted for slices 2–10. The user sees the board they saved. No merge is built.
- [A repaint by a load or a state change rebuilds the field and drops focus] → The draft is stored on every `onChange`, so no typed text is lost. Typing itself never repaints.
- [A load error clears a busy form, the user opens a new form and creates before the first save returns] → Both saves follow the writer exception: the later `storage.set` wins. Accepted.
- [A failed write after a successful re-read leaves the form open on a stale board] → The form keeps the draft. A repeat press re-reads and tries again.
- [A card list repaint is O(cards)] → Accepted until a slice needs virtualization.

## Migration Plan

Add `createCard`, the size guard, the command and the new renderer, update slice-1 tests, update the CSS, rebuild `panel/main.js` and `panel/page.js`. Rollback restores the slice-1 renderer and removes the command; stored boards stay readable because the document shape does not change. No data migration.

## Open Questions

None.
