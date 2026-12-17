## MODIFIED Requirements

### Requirement: Empty board document

`ColumnId` MUST be exactly `triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done`, and `archived`. The domain MUST expose `BOARD_COLUMNS` in that order with titles Triage, To Do, Ready, Running, Blocked, Review, Done, and Archived. `createEmptyBoard()` MUST return `{ columns: BOARD_COLUMNS, tasks: [] }` without a `userLabel` key. `TaskCard` MUST keep the fields `id`, `title`, `description`, `columnId`, `createdAtIso`, and `updatedAtIso`, MAY carry the optional integer `priority`, the optional non-empty array `comments?: readonly CardComment[]` (never an empty array from domain functions), and the optional non-blank string `assigneeProjectId?: string` (absent when unassigned), and MUST NOT add a `status` field. `BoardState` MAY carry the optional `userLabel?: string`. `moveTaskToColumn` MUST be deleted from the domain module, and the domain barrel MUST NOT export it.

#### Scenario: Empty document

- **WHEN** `createEmptyBoard()` is called
- **THEN** `columns` equals `BOARD_COLUMNS` in the order above, `tasks` is an empty array, and `userLabel` is absent

#### Scenario: Drag helper is gone

- **WHEN** the domain module and the domain barrel are imported
- **THEN** `moveTaskToColumn` is neither declared in the domain module nor exported from the barrel

### Requirement: Board storage load

`BOARD_STORAGE_KEY` MUST be exported from the store barrel and MUST equal `kanban-flow.board`. `createHostBoardRepository` MUST call `storage.get` with that key only, so the scope stays instance. `deserializeBoardState(undefined)` MUST return `createEmptyBoard()` and MUST NOT write storage. A missing key MUST stay missing. `deserializeBoardState` MUST check, in order: `undefined` -> `createEmptyBoard()`; a stored `null`, a non-object, or an object without a `tasks` array -> throw `Invalid board payload in storage`; every task element in `tasks` in array order; then top-level `userLabel`. For each task element: an element that is `null`, an array, or not a plain object MUST throw `Invalid task record: expected object`; an object whose `id`, `title`, `description`, `createdAtIso`, or `updatedAtIso` is not a string, or whose `columnId` is outside the eight ids, or that has a `priority` key whose value is not an integer number, MUST throw `Invalid task record: malformed fields`. When a task has a `comments` key, it MUST be a non-empty array of plain objects whose `author`, `text`, and `createdAtIso` are strings, whose `author.trim()` and `text.trim()` are non-empty, and whose `authorKind` is `'human'`; any other value (`null`, `[]`, a non-array, a non-object element, blank `author` or `text`, or a missing or non-`'human'` `authorKind`) MUST throw `Invalid task record: malformed fields`. Extra keys on a comment object MUST be ignored and omitted from the returned `CardComment`. When a task has an `assigneeProjectId` key, it MUST be a string with a non-empty `trim()`, returned verbatim as stored without re-trimming; `null`, empty/whitespace strings, or non-strings MUST throw `Invalid task record: malformed fields`. Absent `assigneeProjectId` MUST leave the key omitted on the returned `TaskCard`. When the board payload has a `userLabel` key, it MUST be a string with a non-empty `trim()`, returned as stored without re-trimming; `null`, empty/whitespace strings, or non-strings MUST throw `Invalid board payload in storage`. `backlog` and `in_progress` MUST be that malformed task case and MUST NOT be rewritten. A payload whose `tasks` array is empty and has no `userLabel` key MUST yield `createEmptyBoard()`; when it has a valid `userLabel` it MUST return `{ columns: BOARD_COLUMNS, tasks: [], userLabel }`. When a board has a `userLabel` key, `deserializeBoardState` validates every task element first and then `userLabel`, so a payload with both errors throws the task error first. A payload of valid task records MUST return task records equal to the validated input records (with each comment reduced to `author`, `authorKind`, `text`, and `createdAtIso`), `columns` equal to `BOARD_COLUMNS`, and `userLabel` only when present. Load MUST ignore a JSON `columns` field. `serializeBoardState` MUST omit `columns`, MUST keep the JSON key `columnId`, MUST write `comments` on a task only when defined and non-empty (an empty `comments: []` MUST be omitted), MUST write `assigneeProjectId` on a task only when defined, and MUST write `userLabel` at the top level only when defined, with top-level keys `tasks` then `userLabel`, task keys `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, and comment keys `author`, `authorKind`, `text`, `createdAtIso`. Loading MUST NOT write storage. `saveBoard` MUST serialize with `serializeBoardState(state)`. When `new TextEncoder().encode(JSON.stringify(value)).length` of that value is greater than `GUEST_STORAGE_VALUE_BYTES` it MUST reject with `Board is too large for host storage: <bytes> bytes, limit <limit>` and MUST NOT call `storage.set`. Otherwise it MUST write the value through `storage.set`. The only caller of `saveBoard` MUST be the shared persist function of the create, edit, move, comment, user-label, assign, and unassign commands in `src/ui/boardReady.ts`, which MUST contain exactly one `saveBoard(` call. `src/panel.ts`, `src/page.ts`, and `SurfaceRenderer` MUST NOT call `saveBoard`, `storage.set`, `storage.delete`, or `storage.get`. No code MUST call `storage.delete`. This slice MUST NOT create an event-log key. Load and `deserializeBoardState` MUST NOT reject a payload because of its byte length.

#### Scenario: Missing value

- **WHEN** `deserializeBoardState` receives `undefined`
- **THEN** the result is `createEmptyBoard()` and storage is not written

#### Scenario: Empty task array

- **WHEN** the payload is `{ tasks: [] }` with no `userLabel` key
- **THEN** the result is `createEmptyBoard()`
- **WHEN** the payload is `{ tasks: [], userLabel: 'Ann' }`
- **THEN** the result is `{ columns: BOARD_COLUMNS, tasks: [], userLabel: 'Ann' }`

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

#### Scenario: Slice 4 payload stays compatible

- **WHEN** a slice-4 payload without `comments`, `assigneeProjectId`, and `userLabel` whose keys are in canonical serialization order is loaded and serialized
- **THEN** `JSON.stringify(serializeBoardState(deserializeBoardState(raw)))` equals `JSON.stringify(raw)`, and load makes no write call

#### Scenario: Comments and label round trip

- **WHEN** a raw payload with `userLabel` `' Ann '`, a card with two comments (including an unknown key `x` on a stored comment) and `assigneeProjectId: ' proj-1 '`, and a second card with only `assigneeProjectId: 'proj-2'` (no `priority` or `comments`) is deserialized and then serialized
- **THEN** the two comments round-trip in order without `x`, `userLabel` is `' Ann '` verbatim, `assigneeProjectId` is `' proj-1 '` verbatim, the serialized JSON keys appear in canonical order (`tasks`, `userLabel`; `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`; `author`, `authorKind`, `text`, `createdAtIso`), the second card writes `assigneeProjectId` right after `updatedAtIso`, and a task with `comments: []` or without `assigneeProjectId` omits those keys

#### Scenario: Malformed comments

- **WHEN** a task has `comments` equal to `null`, `[]`, `{}`, `[null]`, `[[]]`, an object with numeric `text`, a numeric `author`, a missing `createdAtIso`, a numeric `createdAtIso`, an all-whitespace `author` (`"   "`), an all-whitespace `text` (`"   "`), a missing `authorKind`, `authorKind: 'agent'`, or `authorKind: 'Human'`
- **THEN** deserialization throws `Invalid task record: malformed fields`

#### Scenario: Malformed assignee project id

- **WHEN** a task has `assigneeProjectId` equal to `null`, `""`, `"   "`, `"\t\n"`, `42`, `true`, `[]`, or `{}`
- **THEN** deserialization throws `Invalid task record: malformed fields`

#### Scenario: Malformed user label and check order

- **WHEN** the payload has `userLabel` equal to `null`, `""`, `"  "`, or `42`
- **THEN** deserialization throws `Invalid board payload in storage`
- **WHEN** a payload has both a malformed task (including malformed `assigneeProjectId`) and a malformed `userLabel`
- **THEN** deserialization throws the task error first

### Requirement: Column headings

Each of the panel and the page, when `onContextReady(context, host)` fires, MUST run the ready function from `createBoardReady`, which MUST assign `latestHost = host`, cancel any previous project subscription, start `subscribeHostProjects(host, (projects) => renderer.setProjects(projects))` without awaiting it, take the next load token `++current`, and then call `createHostBoardRepository(host.storage).loadBoard(BOARD_STORAGE_KEY)` passing no `GuestStorageOptions`. A repeated `ready(host)` MUST therefore reset the renderer's project state to `{ status: 'loading', projects: [] }` until the new subscription emits (unless `host.onProjects` emits synchronously). The ready promise MUST settle strictly with `loadBoard` (never blocked or rejected by `onProjects`). Until `loadBoard` settles, the surface MUST mount neither headings, nor `mountEmpty`, nor an error (even if `renderer.setProjects` has already been called). On fulfillment the surface MUST NOT call `mountEmpty`. `SurfaceRenderer` MUST NOT have `render(context: HostReadyContext)` or a `mode` constructor argument. `panel.ts` and `page.ts` MUST construct it with the root element only. The UI barrel MUST NOT export `SurfaceMode`. `renderBoard(state, handlers)` MUST append one `.board-columns` row under `#root`. That row MUST have exactly eight `section.board-column` children in `BOARD_COLUMNS` order, each with `data-column-id` equal to the column id. Each section MUST have one `div.board-column-header` whose first `mountText` is the heading: the column title, one U+0020 space, and the base-10 integer count of loaded tasks with that `columnId`, with no grouping separator. For an empty task list the headings MUST be exactly `Triage 0`, `To Do 0`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, `Done 0`, and `Archived 0`. A heading MUST be read only from `.board-column-header`, and a card title MUST NOT count as a heading. Each section MUST also have one `div.board-cards` that holds one `div.board-card` for each loaded task with that `columnId`, in the order of `cardsInColumn`, with `data-card-id` equal to the card id and one `mountText` with the card title. The renderer MUST NOT call storage. Before painting a board, painting `renderError`, or stopping on a non-`Error` rejection, the renderer MUST dispose previous handles and remove the previous `.board-columns` row and any previous `section.card-detail`. Each `onContextReady` MUST take the next integer token. A load that settles MUST paint only when its token is still the latest.

#### Scenario: Empty headings on both surfaces

- **WHEN** storage has no value for `kanban-flow.board` and the panel becomes ready, and the same happens for the page
- **THEN** each surface shows exactly the eight headings listed above, read from the eight `.board-column-header` nodes, and no `div.board-card` is mounted

#### Scenario: Pending load

- **WHEN** `loadBoard` has not settled for the panel, and the same for the page
- **THEN** that surface has no headings, no `mountEmpty`, and no error text

#### Scenario: Project subscription starts before load without blocking ready

- **WHEN** `onProjects` is still pending or throws/rejects and `loadBoard` resolves
- **THEN** `host.onProjects` was called before `storage.get`, the `ready` promise resolves with no board delay, and the board still paints
- **WHEN** a second `ready(host)` runs after a previous subscription emitted `[p1]`
- **THEN** the old subscription is cancelled before the new `host.onProjects` call, and `renderer.setProjects` receives `{ status: 'loading', projects: [] }` until the new subscription emits (unless it emits synchronously during `onProjects`)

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

### Requirement: All columns stay on one row

`panel/style.css` MUST set `.board-columns` to `display: flex`, `flex-wrap: nowrap`, and `overflow-x: auto`. `panel/index.html` and `panel/page.html` MUST keep their link to that stylesheet. On the panel and on the page, when `.board-columns` has `clientWidth` smaller than its `scrollWidth`, all eight columns MUST stay in one row and the row MUST scroll on the x-axis. The renderer MUST mount, besides headings, only `div.board-card` nodes (each with `role="button"` and `draggable="true"`), one `+` button per column header, the create form (its field, `Create`, and `Cancel`), the card detail panel (its title, priority, and description views, in view mode `section.card-assignee` with the `@openchamber/sdk/ui` `mountSelect` trigger for `Assignee`, optional `Unassign` button when assigned, and optional missing-project/loading/error status rows, its three edit fields, the buttons `Edit`, `Close`, `Save`, and `Cancel`, in view mode `div.card-detail-move` with one `Move to <Column title>` button for every other column, and in view mode `section.card-comments` with its comment feed and either the `Your name` field with `Save name` and optional `Cancel`, or `Change name`, the `Comment` field, and `Send`), and the move prompt `section.card-move` (its text, its error, and the buttons `Move` and `Cancel`). It MUST mount no drag handle (a card is draggable as a whole), no status menu (no `[role="menu"]`, no `<select>`, and no popup list of columns; the `Move to <Column title>` buttons of `div.card-detail-move` are the only status control), and no filter control. The `archived` column MUST be included. The manifest (`package.json`) MUST declare `openchamber.contributes.capabilities` as `['sessions']` (`@openchamber/sdk` gates `host.onProjects` behind `sessions`; the grant also permits session and worktree creation, which source code in `src/` MUST NOT call).

#### Scenario: Narrow width

- **WHEN** `.board-columns` has `clientWidth` smaller than `scrollWidth` on the panel and on the page
- **THEN** all eight columns remain in one row, `flex-wrap` is `nowrap`, and the row scrolls on the x-axis

#### Scenario: No controls

- **WHEN** the empty board is painted
- **THEN** no drag handle, status menu, filter control, assignee control, or comment control is mounted, and the only buttons are the eight `+` buttons

#### Scenario: Only the allowed controls

- **WHEN** a board with cards (unassigned `a`, unset `userLabel`), one open create form, one open detail panel in view mode with popup closed, and one shown move prompt is painted
- **THEN** the buttons are the eight `+` buttons, `Create` and `Cancel` inside `div.board-card-form`, the `Assignee` `mountSelect` trigger inside `section.card-assignee`, `Edit` and `Close` inside `div.card-detail-actions`, the seven `Move to <Column title>` buttons inside `div.card-detail-move`, `Save name` inside `section.card-comments`, and `Move` and `Cancel` inside `section.card-move` (23 buttons total), every card node has `role="button"` and `draggable="true"`, and no drag handle, `[role="menu"]`, `<select>`, or filter control is mounted
- **WHEN** the board has `userLabel` set in the same state
- **THEN** `section.card-comments` holds `Change name` and `Send` (24 buttons total)
- **WHEN** card `a` has `assigneeProjectId` set in view mode
- **THEN** `section.card-assignee` additionally holds the `Unassign` button (24 buttons total with unset `userLabel`, 25 with `userLabel` set)
- **WHEN** the panel is in edit mode
- **THEN** the buttons inside `section.card-detail` are `Save` and `Cancel` and neither `section.card-assignee`, `div.card-detail-move`, nor `section.card-comments` exists

#### Scenario: Style rules stay

- **WHEN** `panel/style.css` and `src/` are read
- **THEN** `panel/style.css` contains the three `.board-columns` declarations above, defines `--board-column-width` and `--board-gap`, sets `.board-column` to `flex: 0 0 var(--board-column-width)`, `package.json` `openchamber.contributes.capabilities` is `['sessions']`, and `src/` contains no call to `startSession`, `openSession`, `listProjects`, `listWorktrees`, or `listSessions`
