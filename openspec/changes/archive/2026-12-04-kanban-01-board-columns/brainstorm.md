## Design Summary

The first slice shows an empty Kanban on both OpenChamber surfaces. The panel and the full-screen page load one board document and render it: eight fixed columns and no card nodes. Each visible heading is `ColumnDefinition.title`, one U+0020 space, and the decimal count of loaded tasks whose `columnId` equals that column. There is no thousands separator.

For `createEmptyBoard()` the headings are exactly:

- `Triage 0`
- `To Do 0`
- `Ready 0`
- `Running 0`
- `Blocked 0`
- `Review 0`
- `Done 0`
- `Archived 0`

There is no create button, no drag, no status menu, and no filter. A narrow rail and a mobile layout paint all eight columns in that order. A column is never dropped. The row scrolls horizontally when the eight headings do not fit. An empty column stays in the board.

The current code shows five columns (`backlog`, `todo`, `in_progress`, `review`, `done`) and a placeholder empty state. This slice replaces that column set.

## Alternatives Considered

### Alternative A: Keep the five placeholder columns

- **Approach**: Leave `BOARD_COLUMNS` as it is and paint those five headings with a zero count.
- **Pros**: Smaller diff. Existing move tests keep compiling.
- **Cons**: The goal locks eight statuses. A later slice would have to migrate every card and every stored column id.
- **Why not chosen**: The queue item is the empty board of those eight statuses, not a temporary five-column skin.

### Alternative B: Paint eight headings in the DOM only

- **Approach**: Hard-code the headings in the renderer and skip the domain document.
- **Pros**: No change to `src/domain`.
- **Cons**: The queue says the data is a document with a fixed column list and an empty card list. Slice 2 would invent a second model.
- **Why not chosen**: One domain document is the architecture in `openspec/goals/hermes-kanban-board/design.md`.

### Alternative C: Domain document, both surfaces

- **Approach**: `createEmptyBoard()` returns the eight statuses in queue order and `tasks: []`. Both surfaces render that document. A missing storage value is that same empty document. This slice does not append an event log and does not call `saveBoard`.
- **Pros**: Matches queue item 1. Later slices add cards to the same document and the same JSON key `columnId`.
- **Cons**: Existing column ids and `moveTaskToColumn` go away in this slice.
- **Why chosen**: Matches queue item 1 and the single domain document in `design.md`.

## Agreed Approach

Alternative C. The visible value is eight columns on the rail panel and on the full-screen page.

Column order and titles, stored as `BOARD_COLUMNS` (`id` and `title`):

| `columnId` | `title` |
| --- | --- |
| `triage` | Triage |
| `todo` | To Do |
| `ready` | Ready |
| `running` | Running |
| `blocked` | Blocked |
| `review` | Review |
| `done` | Done |
| `archived` | Archived |

`TaskCard` keeps the field name `columnId`. There is no second field named `status`. `ColumnId` is only the eight ids in the table. `serializeBoardState` and `deserializeBoardState` keep the JSON key `columnId`. `serializeBoardState` still omits `columns`. Load substitutes `BOARD_COLUMNS` for the in-memory column list and does not read columns from JSON.

`moveTaskToColumn` is deleted. The tests in `tests/domain.test.ts` that call it are deleted. Drag is `kanban-04-card-drag`. Do not map `backlog` or `in_progress` onto a new id. A stored `columnId` outside the eight ids throws `Invalid task record: malformed fields`. A value that is not an object with a `tasks` array throws `Invalid board payload in storage`. `deserializeBoardState(undefined)` returns `createEmptyBoard()`.

Both surfaces call `loadBoard` with the storage key `kanban-flow.board`. That string is the value of one exported constant, `BOARD_STORAGE_KEY`, and both call sites pass the constant. Neither surface calls `saveBoard` or `storage.set`. The page is the only writer in the goal design, and this slice has no write. A missing key stays missing. The event-log key is not created. The 64 KiB rejection is not implemented in this slice.

This slice never draws a card node. If the stored task list is already non-empty, load returns those tasks, the heading count includes them, and the card bodies stay absent until `kanban-02-card-creation`. This slice itself never writes tasks.

The placeholder `mountEmpty` copy is replaced by the column board on both surfaces. The manifest gains no capabilities.

Queue item 1 says the user sees eight columns in status order, so this slice paints `archived` (`Archived 0`). The preamble of `queue.md`, queue item 7, and `design.md` hide `archived` until the archive filter exists. That hide rule starts in `kanban-07-board-filters`, which adds the switch «показать архив»: while the switch is off the column is not drawn, and turning it on shows the column. This slice has no filter. The document still lists all eight ids.

## Key Decisions

- Eight columns, in the status order from `openspec/goals/hermes-kanban-board/queue.md`, including `archived`.
- The visible heading is `title`, one space, and the decimal count of loaded tasks with that `columnId`. A missing storage value yields the eight `0` headings listed above. The count is not a stored field, and it is not hard-coded as zero once tasks exist in the loaded document.
- The status of a card is `TaskCard.columnId`. No `status` field is added.
- Storage key is `kanban-flow.board` via `BOARD_STORAGE_KEY`. This slice only loads. It does not save.
- Columns live on the in-memory document through `BOARD_COLUMNS`. JSON stores tasks only.
- No create, drag, filter, or comment control is rendered.
- Panel, page, and mobile keep every column. Narrow width scrolls; it does not remove a column.
- `backlog` and `in_progress` are not statuses and are not migrated.

## Open Questions

None. The contract in this file is the title table, the field `columnId`, the key `kanban-flow.board`, the load matrix, and the eight visible headings for an empty task list.
