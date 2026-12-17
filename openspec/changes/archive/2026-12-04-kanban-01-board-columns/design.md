## Context

Both surfaces mount `mountEmpty`. The domain still has five column ids and `moveTaskToColumn`. `deserializeBoardState` already turns `undefined` into `createEmptyBoard()` and throws on a malformed payload. `parseTaskCard` throws `Invalid task record: expected object` when a task element is not an object, and `Invalid task record: malformed fields` when a required field is the wrong type. Nothing calls `loadBoard`. `createHostBoardRepository(storage)` returns `loadBoard(storageKey)`, which calls `storage.get(storageKey)` with no `GuestStorageOptions` (instance scope). `bootstrapHostSurface` already passes `(context, host)` into `onContextReady`. `panel.ts` and `page.ts` ignore the host. `panel/index.html` and `panel/page.html` both link `panel/style.css`. The goal design says slices 1–10 store the board in `host.storage` and the open page is the writer. This slice has no command that writes.

## Goals / Non-Goals

**Goals:**

- Both surfaces render one board document: eight queue statuses from `BOARD_COLUMNS` and the loaded tasks. A missing document has `tasks: []`. A stored non-empty task list still loads, changes the heading counts, and mounts no card nodes.
- Headings from `BOARD_COLUMNS` plus the count of loaded tasks.
- A load path that keeps the messages below and does not invent a second empty board on failure.
- `archived` visible, because this slice has no archive filter.

**Non-Goals:**

- Creating, editing, dragging, filtering, or commenting.
- An event-log key.
- The 64 KiB rejection.
- Hiding `archived`. That starts in `kanban-07-board-filters`.
- A `status` field, a migration of `backlog` or `in_progress`, or a new manifest capability.
- Drawing card nodes. Those start in `kanban-02-card-creation`.

## Decisions

### Eight ids replace the five

`ColumnId` and `BOARD_COLUMNS` are exactly, in this order: `triage` / Triage, `todo` / To Do, `ready` / Ready, `running` / Running, `blocked` / Blocked, `review` / Review, `done` / Done, `archived` / Archived. `createEmptyBoard()` returns `{ columns: BOARD_COLUMNS, tasks: [] }`. `moveTaskToColumn` is deleted, including the barrel export, because drag is slice 4 and the old ids are not legal values.

The card status stays `TaskCard.columnId`. Adding `status` would fork the JSON key the store already writes. `TaskCard` keeps `id`, `title`, `description`, `columnId`, `createdAtIso`, and `updatedAtIso`.

### Columns are not stored

`serializeBoardState` keeps writing `tasks` only, with JSON key `columnId`. Load ignores a JSON `columns` field and substitutes `BOARD_COLUMNS`. The heading title always comes from that constant, so a stored document cannot rename a column.

### Load only

`BOARD_STORAGE_KEY` is exported from `src/store/boardRepository.ts` and re-exported from `src/store/index.ts`. Its value is `kanban-flow.board`. `panel.ts` and `page.ts` import that constant. In `onContextReady` they call `createHostBoardRepository(host.storage).loadBoard(BOARD_STORAGE_KEY)`. They pass no `GuestStorageOptions`, so the read stays on instance scope. They do not pass `HostClient` as the key. The renderer does not touch storage. `saveBoard` remains for slice 2 and has no caller here. A missing key stays missing: `storage.get` returns `undefined`, and this slice does not call `storage.set`.

A missing key is passed to `deserializeBoardState` as `undefined`. That returns `createEmptyBoard()` and does not write the key. A stored `null`, a non-object, or an object without a `tasks` array throws `Invalid board payload in storage`. A payload whose `tasks` array is empty yields `createEmptyBoard()`. A payload of valid task records returns those tasks and `columns: BOARD_COLUMNS`.

A task element that is `null`, an array, or not a plain object throws `Invalid task record: expected object`. An object whose `id`, `title`, `description`, `createdAtIso`, or `updatedAtIso` is not a string, or whose `columnId` is outside the eight ids, throws `Invalid task record: malformed fields`. `backlog` and `in_progress` are that second case and are not rewritten.

`src/panel.ts` and `src/page.ts` export the ready function and pass it to `bootstrapHostSurface`. The function lives in a module that does not call `connectHost`, so a test invokes it with a storage fake. The callback is `async` and uses `try/catch`. `bootstrapHostSurface` is not changed to await it. The parameter `context` is not bound, so `noUnusedParameters` stays green. The `onContextReady` callback awaits that promise. Until it settles, the surface mounts neither headings, nor `mountEmpty`, nor an error. On fulfillment it paints the board. On rejection, when the reason is an `Error`, it mounts `error.message` through one `mountText` and mounts no headings and no card nodes. It adds no prefix. When the reason is not an `Error`, it mounts no text node, no headings, no card nodes, no `mountEmpty`, and no substitute board, and the previous `.board-columns` row is removed.

### Headings

`SurfaceRenderer` drops `render(context: HostReadyContext)` and the `mode` constructor argument. `panel.ts` and `page.ts` construct it with the root element only. It exposes `renderBoard(state: BoardState)` and `renderError(message: string)`. `renderBoard` mounts the eight headings and no card nodes. `renderError` mounts one `mountText` with that message and no headings. Neither method reads storage.

The renderer appends one row element under `#root`, class `board-columns`, and calls `mountText` on that row once per column, in `BOARD_COLUMNS` order. Each text is `title`, U+0020, and the base-10 count of tasks with that `columnId`, with no grouping separator. For an empty task list the headings are exactly `Triage 0`, `To Do 0`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, `Done 0`, and `Archived 0`.

`panel/style.css` sets `.board-columns` to `display: flex`, `flex-wrap: nowrap`, and `overflow-x: auto`. The same stylesheet is linked from `panel/index.html` and `panel/page.html`. On the panel and on the page, when `.board-columns` has `clientWidth` smaller than `scrollWidth`, all eight columns stay in one row and the row scrolls on the x-axis.

No create button, drag handle, status menu, filter control, or comment control is mounted.

Before painting headings, painting `renderError`, or stopping on a non-`Error` rejection, the renderer disposes the previous text handles and removes the previous `.board-columns` row. Each entry file has its own integer counter. The ready function increments it before the await and captures the value. After the promise settles, a token that is not current does not call `renderBoard`, `renderError`, or `clear`. A stale rejection leaves the newer board in place.

## Risks / Trade-offs

- [Stored tasks from a future test or a hand-edited value have no card body] → The count includes them. Card nodes wait for slice 2. This slice never writes tasks.
- [A failed load shows an error instead of an empty board] → Substituting an empty board would hide a bad payload. The error text is `error.message` with no prefix.
- [`archived` is visible before the filter exists] → Queue item 1 requires eight columns. Slice 7 adds the hide switch. The document still lists all eight ids.
- [`saveBoard` has no caller] → Deleting it would make slice 2 rebuild the writer. It stays.
- [`mountText` inserts a block `div`] → The row is a flex container with `flex-wrap: nowrap`, so the eight text roots stay on one line.

## Migration Plan

Replace the column type, delete the move function and its barrel export, point both entry files at `loadBoard(BOARD_STORAGE_KEY)`, add the column-row rule, and rebuild `panel/main.js` and `panel/page.js`. Rollback restores the five column ids, `moveTaskToColumn` and its barrel export, `mountEmpty` on both surfaces, and removes the `loadBoard(BOARD_STORAGE_KEY)` call sites and the column-row scroll rule. Unknown stored ids are not rewritten. No production board exists to migrate.

## Open Questions

None.
