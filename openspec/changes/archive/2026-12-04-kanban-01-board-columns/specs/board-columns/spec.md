## ADDED Requirements

### Requirement: Empty board document

`ColumnId` MUST be exactly `triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done`, and `archived`. The domain MUST expose `BOARD_COLUMNS` in that order with titles Triage, To Do, Ready, Running, Blocked, Review, Done, and Archived. `createEmptyBoard()` MUST return `{ columns: BOARD_COLUMNS, tasks: [] }`. `TaskCard` MUST keep the fields `id`, `title`, `description`, `columnId`, `createdAtIso`, and `updatedAtIso` and MUST NOT add a `status` field. `moveTaskToColumn` MUST be deleted from the domain module, and the domain barrel MUST NOT export it.

#### Scenario: Empty document

- **WHEN** `createEmptyBoard()` is called
- **THEN** `columns` equals `BOARD_COLUMNS` in the order above and `tasks` is an empty array

#### Scenario: Drag helper is gone

- **WHEN** the domain module and the domain barrel are imported
- **THEN** `moveTaskToColumn` is neither declared in the domain module nor exported from the barrel

### Requirement: Board storage load

`BOARD_STORAGE_KEY` MUST be exported from the store barrel and MUST equal `kanban-flow.board`. `createHostBoardRepository` MUST call `storage.get` with that key only, so the scope stays instance. `deserializeBoardState(undefined)` MUST return `createEmptyBoard()` and MUST NOT write storage. A missing key MUST stay missing. A stored `null`, a non-object, or an object without a `tasks` array MUST throw `Invalid board payload in storage`. A payload whose `tasks` array is empty MUST yield `createEmptyBoard()`. A payload of valid task records MUST return those same tasks and `columns` equal to `BOARD_COLUMNS`. Load MUST ignore a JSON `columns` field. `serializeBoardState` MUST omit `columns` and MUST keep the JSON key `columnId`. A task element that is `null`, an array, or not a plain object MUST throw `Invalid task record: expected object`. An object whose `id`, `title`, `description`, `createdAtIso`, or `updatedAtIso` is not a string, or whose `columnId` is outside the eight ids, MUST throw `Invalid task record: malformed fields`. `backlog` and `in_progress` MUST be that malformed case and MUST NOT be rewritten. `saveBoard` MUST remain, MUST write `serializeBoardState(state)` through `storage.set`, and MUST have no caller in the panel or the page. The panel, the page, and the renderer MUST NOT call `storage.set` or `storage.delete`. This slice MUST NOT create an event-log key and MUST NOT reject a payload because of its byte length.

#### Scenario: Missing value

- **WHEN** `deserializeBoardState` receives `undefined`
- **THEN** the result is `createEmptyBoard()` and storage is not written

#### Scenario: Empty task array

- **WHEN** the payload is an object whose `tasks` array is empty
- **THEN** the result is `createEmptyBoard()`

#### Scenario: Null or non-object payload

- **WHEN** the payload is `null`, `{}`, `"x"`, `[]`, `{ tasks: null }`, or `{ tasks: {} }`
- **THEN** deserialization throws `Invalid board payload in storage`

#### Scenario: Unknown column id

- **WHEN** a task has `columnId` `backlog` or `in_progress`
- **THEN** deserialization throws `Invalid task record: malformed fields` and the value is not rewritten

#### Scenario: Bad task field

- **WHEN** a task object has `title` set to a number
- **THEN** deserialization throws `Invalid task record: malformed fields`

#### Scenario: Non-object task

- **WHEN** a task element is `null` or an array
- **THEN** deserialization throws `Invalid task record: expected object`

#### Scenario: Stored columns are ignored

- **WHEN** the payload is `{ tasks: [validTask], columns: [{ id: "triage", title: "Foo" }] }` and `validTask` has `columnId` `triage`
- **THEN** the returned tasks equal the input tasks, `columns` is `BOARD_COLUMNS`, and the Triage heading is `Triage 1`

#### Scenario: Serialize omits columns

- **WHEN** `serializeBoardState` runs on a board with one task
- **THEN** the JSON has no `columns` key and that task has `columnId`

#### Scenario: Key is the board key

- **WHEN** one valid task is stored only under `kanban-flow.board`
- **THEN** the matching heading count includes it
- **WHEN** that same task is stored only under a different key
- **THEN** the headings are the eight zero headings

### Requirement: Column headings

Each of the panel and the page, in `onContextReady(context, host)`, MUST call `createHostBoardRepository(host.storage).loadBoard(BOARD_STORAGE_KEY)` and MUST pass no `GuestStorageOptions`. Until that promise settles, the surface MUST mount neither headings, nor `mountEmpty`, nor an error. On fulfillment the surface MUST NOT call `mountEmpty`. `SurfaceRenderer` MUST drop `render(context: HostReadyContext)` and the `mode` constructor argument. `panel.ts` and `page.ts` MUST construct it with the root element only. The UI barrel MUST NOT export `SurfaceMode`. `renderBoard` MUST append one `.board-columns` row under `#root` and MUST call `mountText` on that row once per column, in `BOARD_COLUMNS` order. The text MUST be the column title, one U+0020 space, and the base-10 integer count of loaded tasks with that `columnId`, with no grouping separator. For an empty task list the texts MUST be exactly `Triage 0`, `To Do 0`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, `Done 0`, and `Archived 0`. `renderBoard` MUST mount no card nodes. A stored non-empty task list MUST change the counts and MUST still mount no card nodes. The renderer MUST NOT call storage. Before painting headings, painting `renderError`, or stopping on a non-`Error` rejection, the renderer MUST dispose previous text handles and remove the previous `.board-columns` row. Each `onContextReady` MUST take the next integer token. A load that settles MUST paint only when its token is still the latest.

#### Scenario: Empty headings on both surfaces

- **WHEN** storage has no value for `kanban-flow.board` and the panel becomes ready, and the same happens for the page
- **THEN** each surface shows exactly the eight headings listed above, those nodes are children of `.board-columns`, and no card node is mounted

#### Scenario: Pending load

- **WHEN** `loadBoard` has not settled for the panel, and the same for the page
- **THEN** that surface has no headings, no `mountEmpty`, and no error text

#### Scenario: Count without card nodes

- **WHEN** storage holds one valid task with `columnId` `triage` and one thousand valid tasks with `columnId` `todo`
- **THEN** the texts are exactly `Triage 1`, `To Do 1000`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, `Done 0`, and `Archived 0`, those nodes are children of `.board-columns`, and no card node is mounted

#### Scenario: Second ready does not stack rows

- **WHEN** a second `loadBoard` fulfills after a board is painted
- **THEN** the root contains one `.board-columns` row, exactly eight heading texts, and the previous text handles are disposed

#### Scenario: Stale load does not paint

- **WHEN** an earlier `loadBoard` settles after a newer `loadBoard` has already painted
- **THEN** the newer board remains and the earlier result is not painted

### Requirement: Load error

When `loadBoard` rejects with an `Error`, `renderError` MUST mount `error.message` through one `mountText` under `#root` and MUST mount no headings and no card nodes. It MUST add no prefix, MUST NOT save, and MUST NOT substitute an empty board. When the rejection reason is not an `Error`, the surface MUST mount no text, no headings, no card nodes, no `mountEmpty`, and no substitute board, and MUST remove a previous `.board-columns` row.

#### Scenario: Malformed payload

- **WHEN** the panel and the page have already painted a board and `loadBoard` then rejects with `new Error("Invalid board payload in storage")`
- **THEN** the previous row is removed, the only text is that message, there is no `.board-columns` row, no card node, and `storage.set` is not called

#### Scenario: Non-error rejection

- **WHEN** the panel and the page have already painted a board and `loadBoard` then rejects with a non-`Error` value
- **THEN** the surface shows no text node, no heading, no card node, no `mountEmpty`, and no empty-board substitute, and the previous `.board-columns` row is gone

### Requirement: All columns stay on one row

`panel/style.css` MUST set `.board-columns` to `display: flex`, `flex-wrap: nowrap`, and `overflow-x: auto`. `panel/index.html` and `panel/page.html` MUST keep their link to that stylesheet. On the panel and on the page, when `.board-columns` has `clientWidth` smaller than its `scrollWidth`, all eight columns MUST stay in one row and the row MUST scroll on the x-axis. The slice MUST mount no create button, drag handle, status menu, filter control, or comment control. The `archived` column MUST be included. The manifest MUST gain no capability.

#### Scenario: Narrow width

- **WHEN** `.board-columns` has `clientWidth` smaller than `scrollWidth` on the panel and on the page
- **THEN** all eight columns remain in one row, `flex-wrap` is `nowrap`, and the row scrolls on the x-axis

#### Scenario: No controls

- **WHEN** the empty board is painted
- **THEN** no create button, drag handle, status menu, filter control, or comment control is mounted
