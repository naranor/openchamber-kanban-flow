## Why

The rail panel and the full-screen page still mount placeholder copy, and the domain still uses five column ids, so the first queue slice is not on screen. Replacing that placeholder now locks the eight statuses and an empty card list on both surfaces before any later slice adds a card.

## What Changes

**Column set**
- From: five column ids (`backlog`, `todo`, `in_progress`, `review`, `done`) and `moveTaskToColumn`.
- To: eight columns in queue order (`triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done`, `archived`) with titles Triage, To Do, Ready, Running, Blocked, Review, Done, Archived. `moveTaskToColumn` and its export from `src/domain/index.ts` are removed. `TaskCard` keeps `id`, `title`, `description`, `columnId`, `createdAtIso`, and `updatedAtIso`. No `status` field is added. `backlog` and `in_progress` are not mapped.
- Reason: queue item 1 is this empty board, and drag arrives in slice 4.
- Impact: breaking for tests that expect `backlog`, `in_progress`, and `moveTaskToColumn`. There is no migration of a stored board. A test may still load a non-empty `tasks` array.

**Empty board view**
- From: `mountEmpty` placeholder text. Neither surface reads storage.
- To: `src/panel.ts` and `src/page.ts` call `loadBoard(BOARD_STORAGE_KEY)` with the `HostClient` from the second argument of `onContextReady`. `BOARD_STORAGE_KEY` is the only key string, value `kanban-flow.board`. `SurfaceRenderer` receives that `BoardState` and paints it. It does not call storage. `createEmptyBoard()` returns `{ columns: BOARD_COLUMNS, tasks: [] }` in queue order. `deserializeBoardState(undefined)` and a payload whose `tasks` array is empty both yield that empty board. A missing storage key stays missing. Only `undefined` becomes `createEmptyBoard()`. `null`, a non-object, or an object without a `tasks` array throws `Invalid board payload in storage`. A `columnId` outside the eight ids throws `Invalid task record: malformed fields`. `backlog` and `in_progress` are that case and are not rewritten. Load ignores a JSON `columns` field and uses `BOARD_COLUMNS`. `serializeBoardState` still omits `columns` and keeps the JSON key `columnId`. `saveBoard` stays and has no caller. Neither surface calls `storage.set`. If `loadBoard` rejects with an `Error`, the surface shows `error.message` through `mountText` and paints no column headings and no card nodes. It does not save and does not substitute an empty board. A non-`Error` rejection mounts no text and no empty-board substitute. No create button, drag handle, status menu, filter control, or comment control is mounted. An earlier load that settles after a newer one does not paint. The heading text is the column `title`, one U+0020 space, and the base-10 integer count of loaded tasks with that `columnId`, with no grouping separator, mounted with `mountText`. For an empty task list the headings are exactly `Triage 0`, `To Do 0`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, `Done 0`, and `Archived 0`. A stored non-empty task list updates those counts and still draws no card nodes.  Panel, page, and mobile keep all eight columns in that order. A column is not removed. When the headings do not fit, `panel/style.css` scrolls the row horizontally. Queue item 1 shows eight columns, so this slice draws `archived`. The hide rule in the queue preamble and in `design.md` starts at `kanban-07-board-filters`. This slice has no filter. The document still lists all eight ids. The event log and the 64 KiB rejection stay out. The manifest gains no capability.
- Reason: Queue item 1 shows eight columns in status order, so this slice draws `archived` (`Archived 0`). The hide rule in the queue preamble and in `design.md` starts at `kanban-07-board-filters` (switch «показать архив»). This slice has no filter. The document still lists all eight ids.
- Impact: non-breaking for host capabilities.

## Capabilities

### New Capabilities

- `board-columns`: The empty eight-column board document, its storage load, and the headings on the panel and the page.

### Modified Capabilities

None. `openspec/specs/` has no existing capability.

## Impact

- `src/domain/board.ts`: replace `ColumnId`, `BOARD_COLUMNS`, and `createEmptyBoard()`. Delete `moveTaskToColumn`.
- `src/domain/index.ts`: drop the `moveTaskToColumn` export.
- `src/store/boardRepository.ts`: keep the load matrix above, the JSON key `columnId`, and omission of `columns` from JSON. Add `BOARD_STORAGE_KEY`. `saveBoard` stays without a caller.
- `src/panel.ts` and `src/page.ts`: call `loadBoard(BOARD_STORAGE_KEY)` with the host from `onContextReady`.
- `src/ui/surfaceRenderer.ts`: paint the board or the load error. No storage calls. Replace `mountEmpty`.
- `panel/style.css`: horizontal scroll of the column row.
- `tests/domain.test.ts`: delete the two move tests. Keep the round-trip, the `undefined` case, and the malformed-payload case. Add the `null` throw and the unknown-`columnId` throw.
- A renderer test asserts the eight heading strings, a non-zero count with zero card nodes, no create, drag, or filter control, and all eight columns kept when the width is narrow.
- `panel/main.js` and `panel/page.js`: rebuilt bundles. No new manifest capability.
