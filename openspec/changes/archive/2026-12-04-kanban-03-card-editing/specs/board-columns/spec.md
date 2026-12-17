## MODIFIED Requirements

### Requirement: Empty board document

`ColumnId` MUST be exactly `triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done`, and `archived`. The domain MUST expose `BOARD_COLUMNS` in that order with titles Triage, To Do, Ready, Running, Blocked, Review, Done, and Archived. `createEmptyBoard()` MUST return `{ columns: BOARD_COLUMNS, tasks: [] }`. `TaskCard` MUST keep the fields `id`, `title`, `description`, `columnId`, `createdAtIso`, and `updatedAtIso`, MAY carry the optional integer `priority`, and MUST NOT add a `status` field. `moveTaskToColumn` MUST be deleted from the domain module, and the domain barrel MUST NOT export it.

#### Scenario: Empty document

- **WHEN** `createEmptyBoard()` is called
- **THEN** `columns` equals `BOARD_COLUMNS` in the order above and `tasks` is an empty array

#### Scenario: Drag helper is gone

- **WHEN** the domain module and the domain barrel are imported
- **THEN** `moveTaskToColumn` is neither declared in the domain module nor exported from the barrel

### Requirement: Board storage load

`BOARD_STORAGE_KEY` MUST be exported from the store barrel and MUST equal `kanban-flow.board`. `createHostBoardRepository` MUST call `storage.get` with that key only, so the scope stays instance. `deserializeBoardState(undefined)` MUST return `createEmptyBoard()` and MUST NOT write storage. A missing key MUST stay missing. A stored `null`, a non-object, or an object without a `tasks` array MUST throw `Invalid board payload in storage`. A payload whose `tasks` array is empty MUST yield `createEmptyBoard()`. A payload of valid task records MUST return those same tasks and `columns` equal to `BOARD_COLUMNS`. Load MUST ignore a JSON `columns` field. `serializeBoardState` MUST omit `columns` and MUST keep the JSON key `columnId`. A task element that is `null`, an array, or not a plain object MUST throw `Invalid task record: expected object`. An object whose `id`, `title`, `description`, `createdAtIso`, or `updatedAtIso` is not a string, or whose `columnId` is outside the eight ids, or that has a `priority` key whose value is not an integer number, MUST throw `Invalid task record: malformed fields`. `backlog` and `in_progress` MUST be that malformed case and MUST NOT be rewritten. Loading MUST NOT write storage. `saveBoard` MUST serialize with `serializeBoardState(state)`. When `new TextEncoder().encode(JSON.stringify(value)).length` of that value is greater than `GUEST_STORAGE_VALUE_BYTES` it MUST reject with `Board is too large for host storage: <bytes> bytes, limit <limit>` and MUST NOT call `storage.set`. Otherwise it MUST write the value through `storage.set`. The only caller of `saveBoard` MUST be the shared persist function of the create and edit commands in `src/ui/boardReady.ts`, which MUST contain exactly one `saveBoard(` call. `src/panel.ts`, `src/page.ts`, and `SurfaceRenderer` MUST NOT call `saveBoard`, `storage.set`, `storage.delete`, or `storage.get`. No code MUST call `storage.delete`. This slice MUST NOT create an event-log key. Load and `deserializeBoardState` MUST NOT reject a payload because of its byte length.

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

#### Scenario: Oversize save is refused

- **WHEN** `saveBoard` runs on a board whose serialized JSON is `GUEST_STORAGE_VALUE_BYTES` plus one UTF-8 bytes
- **THEN** it rejects with `Board is too large for host storage: 65537 bytes, limit 65536` and `storage.set` is not called

#### Scenario: Save at the limit

- **WHEN** `saveBoard` runs on a board whose serialized JSON is exactly `GUEST_STORAGE_VALUE_BYTES` UTF-8 bytes
- **THEN** `storage.set` is called once with the serialized value

#### Scenario: Multi-byte size

- **WHEN** a title has fewer characters than 65536 but more UTF-8 bytes than 65536 in the serialized JSON
- **THEN** `saveBoard` rejects with the size error

#### Scenario: Large payload still loads

- **WHEN** the stored payload is larger than `GUEST_STORAGE_VALUE_BYTES` and valid
- **THEN** `deserializeBoardState` returns its tasks and does not throw, and the heading counts include them

### Requirement: Column headings

Each of the panel and the page, when `onContextReady(context, host)` fires, MUST run the ready function from `createBoardReady`, which MUST call `createHostBoardRepository(host.storage).loadBoard(BOARD_STORAGE_KEY)` and MUST pass no `GuestStorageOptions`. Until that promise settles, the surface MUST mount neither headings, nor `mountEmpty`, nor an error. On fulfillment the surface MUST NOT call `mountEmpty`. `SurfaceRenderer` MUST NOT have `render(context: HostReadyContext)` or a `mode` constructor argument. `panel.ts` and `page.ts` MUST construct it with the root element only. The UI barrel MUST NOT export `SurfaceMode`. `renderBoard(state, handlers)` MUST append one `.board-columns` row under `#root`. That row MUST have exactly eight `section.board-column` children in `BOARD_COLUMNS` order, each with `data-column-id` equal to the column id. Each section MUST have one `div.board-column-header` whose first `mountText` is the heading: the column title, one U+0020 space, and the base-10 integer count of loaded tasks with that `columnId`, with no grouping separator. For an empty task list the headings MUST be exactly `Triage 0`, `To Do 0`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, `Done 0`, and `Archived 0`. A heading MUST be read only from `.board-column-header`, and a card title MUST NOT count as a heading. Each section MUST also have one `div.board-cards` that holds one `div.board-card` for each loaded task with that `columnId`, in the order of `cardsInColumn`, with `data-card-id` equal to the card id and one `mountText` with the card title. The renderer MUST NOT call storage. Before painting a board, painting `renderError`, or stopping on a non-`Error` rejection, the renderer MUST dispose previous handles and remove the previous `.board-columns` row and any previous `section.card-detail`. Each `onContextReady` MUST take the next integer token. A load that settles MUST paint only when its token is still the latest.

#### Scenario: Empty headings on both surfaces

- **WHEN** storage has no value for `kanban-flow.board` and the panel becomes ready, and the same happens for the page
- **THEN** each surface shows exactly the eight headings listed above, read from the eight `.board-column-header` nodes, and no `div.board-card` is mounted

#### Scenario: Pending load

- **WHEN** `loadBoard` has not settled for the panel, and the same for the page
- **THEN** that surface has no headings, no `mountEmpty`, and no error text

#### Scenario: Count without card nodes

- **WHEN** storage holds one valid task with `columnId` `triage` and one thousand valid tasks with `columnId` `todo`
- **THEN** the headings read from `.board-column-header` are exactly `Triage 1`, `To Do 1000`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, `Done 0`, and `Archived 0`, so the heading text counts tasks and not card titles

#### Scenario: Count with card nodes

- **WHEN** the same one thousand and one tasks are loaded
- **THEN** the `triage` section has one `div.board-card` and the `todo` section has one thousand

#### Scenario: Cards stay in their column

- **WHEN** storage holds tasks `a` in `triage` and `b` in `done`
- **THEN** `div.board-card[data-card-id="a"]` is only in the `triage` section and `div.board-card[data-card-id="b"]` is only in the `done` section

#### Scenario: Second paint keeps one panel

- **WHEN** a panel is open and the board is painted again by a second ready and by a command result
- **THEN** exactly one `section.card-detail` exists after each paint, and no `.board-columns` row is duplicated

#### Scenario: Second ready does not stack rows

- **WHEN** a second `loadBoard` fulfills after a board is painted
- **THEN** the root contains one `.board-columns` row, exactly eight headings, and the previous handles are disposed

#### Scenario: Stale load does not paint

- **WHEN** an earlier `loadBoard` settles after a newer `loadBoard` has already painted
- **THEN** the newer board remains and the earlier result is not painted

### Requirement: Load error

When `loadBoard` rejects with an `Error`, `renderError` MUST mount `error.message` through one `mountText` under `#root` and MUST mount no headings and no card nodes. It MUST add no prefix, MUST NOT save, and MUST NOT substitute an empty board. When the rejection reason is not an `Error`, the surface MUST mount no text, no headings, no card nodes, no `mountEmpty`, and no substitute board, and MUST remove a previous `.board-columns` row. In both cases any open create form and its draft, and any open card detail panel and its drafts, MUST be dropped.

#### Scenario: Malformed payload

- **WHEN** the panel and the page have already painted a board and `loadBoard` then rejects with `new Error("Invalid board payload in storage")`
- **THEN** the previous row is removed, the only text is that message, there is no `.board-columns` row, no card node, and `storage.set` is not called

#### Scenario: Non-error rejection

- **WHEN** the panel and the page have already painted a board and `loadBoard` then rejects with a non-`Error` value
- **THEN** the surface shows no text node, no heading, no card node, no `mountEmpty`, and no empty-board substitute, and the previous `.board-columns` row is gone

#### Scenario: Open form is dropped

- **WHEN** a create form is open with draft `abc` and a load then rejects with an `Error`
- **THEN** no form exists, and a later successful load paints no form

#### Scenario: Open panel is dropped

- **WHEN** a card detail panel is open in edit mode with a draft and a load then rejects with an `Error` or with a non-`Error` value
- **THEN** no `section.card-detail` exists after each, and a later successful load does not bring it back

#### Scenario: Open form is dropped on a non-Error rejection

- **WHEN** a create form is open with draft `abc` and a load then rejects with a non-`Error` value
- **THEN** no form exists, and a later successful load paints no form

### Requirement: All columns stay on one row

`panel/style.css` MUST set `.board-columns` to `display: flex`, `flex-wrap: nowrap`, and `overflow-x: auto`. `panel/index.html` and `panel/page.html` MUST keep their link to that stylesheet. On the panel and on the page, when `.board-columns` has `clientWidth` smaller than its `scrollWidth`, all eight columns MUST stay in one row and the row MUST scroll on the x-axis. The renderer MUST mount, besides headings, only `div.board-card` nodes, one `+` button per column header, the create form (its field, `Create`, and `Cancel`), and the card detail panel (its title, priority, and description views, its three fields, and the buttons `Edit`, `Close`, `Save`, and `Cancel`). It MUST mount no drag handle, status menu, filter control, or comment control. The `archived` column MUST be included. The manifest MUST gain no capability.

#### Scenario: Narrow width

- **WHEN** `.board-columns` has `clientWidth` smaller than `scrollWidth` on the panel and on the page
- **THEN** all eight columns remain in one row, `flex-wrap` is `nowrap`, and the row scrolls on the x-axis

#### Scenario: No controls

- **WHEN** the empty board is painted
- **THEN** no drag handle, status menu, filter control, or comment control is mounted, and the only buttons are the eight `+` buttons

#### Scenario: Only the allowed controls

- **WHEN** a board with cards, one open create form, and one open detail panel in view mode is painted
- **THEN** the only buttons are the eight `+` buttons, `Create` and `Cancel` inside `div.board-card-form`, and `Edit` and `Close` inside `section.card-detail`, plus the card nodes with `role="button"`, and no drag handle, `[role="menu"]`, filter control, or comment control is mounted
- **WHEN** the panel is in edit mode
- **THEN** the buttons inside `section.card-detail` are `Save` and `Cancel`

#### Scenario: Style rules stay

- **WHEN** `panel/style.css` is read
- **THEN** it contains the three `.board-columns` declarations above, defines `--board-column-width` and `--board-gap`, sets `.board-column` to `flex: 0 0 var(--board-column-width)`, and the manifest has no `capabilities`
