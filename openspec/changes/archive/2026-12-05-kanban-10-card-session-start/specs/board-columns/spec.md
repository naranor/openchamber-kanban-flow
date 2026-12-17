## MODIFIED Requirements

### Requirement: Empty board document

`ColumnId` MUST be exactly `triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done`, and `archived`. The domain MUST expose `BOARD_COLUMNS` in that order with titles Triage, To Do, Ready, Running, Blocked, Review, Done, and Archived. `createEmptyBoard()` MUST return `{ columns: BOARD_COLUMNS, tasks: [] }` without `userLabel` or `filters` keys. `TaskCard` MUST keep the fields `id`, `title`, `description`, `columnId`, `createdAtIso`, and `updatedAtIso`, MAY carry the optional integer `priority`, the optional non-empty array `comments?: readonly CardComment[]` (never an empty array from domain functions), the optional non-blank string `assigneeProjectId?: string` (absent when unassigned), the optional non-blank string `assigneeSessionId?: string` (coupled with `assigneeProjectId` in storage; absent when no session is attached), and the optional non-empty array `parentIds?: readonly string[]` (absent when unlinked; validated per `card-dependencies`), and MUST NOT add a `status` field. `BoardState` MAY carry the optional `userLabel?: string` and optional `filters?: BoardFilters`. `moveTaskToColumn` MUST be deleted from the domain module, and the domain barrel MUST NOT export it.

#### Scenario: Empty document

- **WHEN** `createEmptyBoard()` is called
- **THEN** `columns` equals `BOARD_COLUMNS` in the order above, `tasks` is an empty array, and both `userLabel` and `filters` are absent

#### Scenario: Drag helper is gone

- **WHEN** the domain module and the domain barrel are imported
- **THEN** `moveTaskToColumn` is neither declared in the domain module nor exported from the barrel

---

### Requirement: Board storage load

`BOARD_STORAGE_KEY` MUST be exported from the store barrel and MUST equal `kanban-flow.board`. `createHostBoardRepository` MUST call `storage.get` only with explicit storage keys passed by the caller (`BOARD_STORAGE_KEY` for board reads, `EVENT_LOG_STORAGE_KEY` for event-log reads and two-key saves), so the scope stays instance. `deserializeBoardState(undefined)` MUST return `createEmptyBoard()` and MUST NOT write storage. A missing key MUST stay missing. `deserializeBoardState` MUST check, in order: `undefined` -> `createEmptyBoard()`; a stored `null`, a non-object, or an object without a `tasks` array -> throw `Invalid board payload in storage`; every task element in `tasks` in array order; top-level dependency graph integrity (per `card-dependencies`), `userLabel`, and `filters`.

For each task element: an element that is `null`, an array, or not a plain object MUST throw `Invalid task record: expected object`; an object whose `id`, `title`, `description`, `createdAtIso`, or `updatedAtIso` is not a string, or whose `columnId` is outside the eight ids, or that has a `priority` key whose value is not an integer number, MUST throw `Invalid task record: malformed fields`. When a task has a `comments` key, it MUST be a non-empty array of plain objects whose `author`, `text`, and `createdAtIso` are strings, whose `author.trim()` and `text.trim()` are non-empty, and whose `authorKind` is `'human'`; any other value (`null`, `[]`, a non-array, a non-object element, blank `author` or `text`, or a missing or non-`'human'` `authorKind`) MUST throw `Invalid task record: malformed fields`. Extra keys on a comment object MUST be ignored and omitted from the returned `CardComment`. When a task has an `assigneeProjectId` key, it MUST be a string with a non-empty `trim()`, returned verbatim as stored without re-trimming; `null`, empty/whitespace strings, or non-strings MUST throw `Invalid task record: malformed fields`. Absent `assigneeProjectId` MUST leave the key omitted on the returned `TaskCard`. When a task has an `assigneeSessionId` key, it MUST be a string with a non-empty `trim()` returned verbatim without re-trimming AND `assigneeProjectId` MUST also be present on that task; `null`, empty/whitespace strings, non-strings, or `assigneeSessionId` without `assigneeProjectId` MUST throw `Invalid task record: malformed fields`. Absent `assigneeSessionId` MUST leave the key omitted on the returned `TaskCard`. Per-task and board-level `parentIds` validation and serialization MUST conform to `card-dependencies` (`Dependency storage persistence and graph integrity`), placing `parentIds` as the last canonical task key (`id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `parentIds`).

When the board payload has a `userLabel` key, it MUST be a string with a non-empty `trim()`, returned as stored without re-trimming; `null`, empty/whitespace strings, or non-strings MUST throw `Invalid board payload in storage`.

When the board payload has a `filters` key:
- `raw.filters` MUST be a plain object (`isRecord`; `null`, arrays, and primitives MUST throw `Invalid board payload in storage`);
- every own key in `raw.filters` MUST be one of `'search'`, `'assigneeProjectId'`, or `'showArchived'` (any unrecognized key—whether alone or alongside valid keys—MUST throw `Invalid board payload in storage`), and at least one key MUST be present (`{}` MUST throw `Invalid board payload in storage`);
- when `'search' in raw.filters`, it MUST be a string with `!== ''` (stored verbatim including whitespace);
- when `'assigneeProjectId' in raw.filters`, it MUST be a string with `trim() !== ''` (stored verbatim without re-trimming);
- when `'showArchived' in raw.filters`, it MUST be strictly boolean `true` (`false`, `'true'`, numbers, or `null` MUST throw `Invalid board payload in storage`).
- Absent `filters` MUST leave `filters` omitted on the returned `BoardState`.

`backlog` and `in_progress` MUST be that malformed task case and MUST NOT be rewritten. A payload whose `tasks` array is empty and has neither `userLabel` nor `filters` MUST yield `createEmptyBoard()`; when it has valid `userLabel` and/or `filters`, it MUST return `{ columns: BOARD_COLUMNS, tasks: [], ... }` with those present fields preserved. Validation MUST check all tasks, then the dependency graph (`validateDependencyGraph`), then `userLabel`, then `filters`, so a task error wins over any board-level `Invalid board payload in storage` error and a graph or `userLabel` error wins over a `filters` error. A payload of valid task records MUST return task records equal to the validated input records (with each comment reduced to `author`, `authorKind`, `text`, and `createdAtIso`), `columns` equal to `BOARD_COLUMNS`, `userLabel` only when present, and normalized `filters` (keys in canonical order `search`, `assigneeProjectId`, `showArchived`) only when present. Load MUST ignore a JSON `columns` field.

`serializeBoardState` MUST throw `Invalid board payload in storage` if `state.filters?.assigneeProjectId` is defined and has `trim() === ''`, if `task.assigneeProjectId` is defined and has `trim() === ''`, if `task.assigneeSessionId` is defined with blank/non-string value or missing `task.assigneeProjectId`, or if dependency validation fails per `card-dependencies` (so `saveBoard` rejects without calling `storage.set`). It MUST omit `columns`, MUST keep the JSON key `columnId`, MUST write `comments` and `parentIds` on a task only when defined and non-empty (an empty `comments: []` or `parentIds: []` MUST be omitted), MUST write `assigneeProjectId` and `assigneeSessionId` on a task only when defined, MUST write `userLabel` at the top level only when defined, and MUST write `filters` at the top level after `userLabel` only when `state.filters` has at least one active value (`search !== ''`, defined non-blank `assigneeProjectId`, or `showArchived === true`), with top-level keys `tasks`, `userLabel`, `filters`, filter keys `search`, `assigneeProjectId`, `showArchived`, task keys `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `parentIds`, and comment keys `author`, `authorKind`, `text`, `createdAtIso`.

Note: `validateDependencyGraph`, `userLabel`, and `filters` errors all throw `Invalid board payload in storage`, so only task-before-board error precedence is observable; relative order among malformed graph, `userLabel`, and `filters` errors is unobservable.

Loading MUST NOT write storage. `saveBoard` MUST serialize with `serializeBoardState(state)`. When `new TextEncoder().encode(JSON.stringify(value)).length` of that value is greater than `GUEST_STORAGE_VALUE_BYTES` it MUST reject with `Board is too large for host storage: <bytes> bytes, limit <limit>` and MUST NOT call `storage.set`. Otherwise it MUST write the value through `storage.set` (and, when given `eventsOptions` with `appendedEvents.length > 0`, persist `EVENT_LOG_STORAGE_KEY` alongside it per `board-persistence`). The only caller of `saveBoard` MUST be the shared persist function of the create, edit, move, comment, user-label, assign, unassign, board-filter, link-parent, unlink-parent, and session-start commands in `src/ui/boardReady.ts`, which MUST contain exactly one `saveBoard(` call. `src/panel.ts`, `src/page.ts`, `src/ui/boardFilters.ts`, `src/ui/cardDependencies.ts`, `src/ui/cardEvents.ts`, `src/ui/formatTime.ts`, and `SurfaceRenderer` MUST NOT call `saveBoard`, `storage.set`, `storage.delete`, or `storage.get`. Code outside `src/store/boardRepository.ts` MUST NOT call `storage.delete`; inside `src/store/boardRepository.ts`, `storage.delete` MUST be called only by `saveBoard` conditional rollback of `EVENT_LOG_STORAGE_KEY` when that key was absent before the command and the `BOARD_STORAGE_KEY` write rejected. Event persistence uses `EVENT_LOG_STORAGE_KEY` (`kanban-flow.events`) per `board-persistence`. Load and `deserializeBoardState` MUST NOT reject a payload because of its byte length.

#### Scenario: Missing value

- **WHEN** `deserializeBoardState` receives `undefined`
- **THEN** the result is `createEmptyBoard()` and storage is not written

#### Scenario: Empty task array

- **WHEN** the payload is `{ tasks: [] }` with neither `userLabel` nor `filters`
- **THEN** the result is `createEmptyBoard()`
- **WHEN** the payload is `{ tasks: [], userLabel: 'Ann' }`
- **THEN** the result is `{ columns: BOARD_COLUMNS, tasks: [], userLabel: 'Ann' }`
- **WHEN** the payload is `{ tasks: [], filters: { showArchived: true } }`
- **THEN** the result is `{ columns: BOARD_COLUMNS, tasks: [], filters: { showArchived: true } }` without collapsing to `createEmptyBoard()`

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
- **WHEN** that same task is stored only under a different key and `kanban-flow.events` is absent
- **THEN** the headings are the seven zero headings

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

- **WHEN** the stored payload is larger than `GUEST_STORAGE_VALUE_BYTES` and valid per `card-dependencies` (including pairwise distinct task ids)
- **THEN** `deserializeBoardState` returns its tasks and does not throw, and the heading counts include them

#### Scenario: Slice 4 payload stays compatible

- **WHEN** a slice-4 payload without `comments`, `assigneeProjectId`, `userLabel`, `filters`, and `parentIds` whose keys are in canonical serialization order is loaded and serialized
- **THEN** `JSON.stringify(serializeBoardState(deserializeBoardState(raw)))` equals `JSON.stringify(raw)`, and load makes no write call

#### Scenario: Slice 6 payload stays byte-identical

- **WHEN** a slice-6 payload with `assigneeProjectId`, `comments`, and `userLabel` and without `filters` and `parentIds` is loaded and serialized
- **THEN** `JSON.stringify(serializeBoardState(deserializeBoardState(raw)))` equals `JSON.stringify(raw)`

#### Scenario: Slice 7 payload stays byte-identical

- **WHEN** a slice-7 payload with `filters`, `assigneeProjectId`, `comments`, `userLabel`, unique task ids, and without `parentIds` is loaded and serialized
- **THEN** `JSON.stringify(serializeBoardState(deserializeBoardState(raw)))` equals `JSON.stringify(raw)`

#### Scenario: Comments and label round trip

- **WHEN** a raw payload with `userLabel` `' Ann '`, a card with two comments (including an unknown key `x` on a stored comment) and `assigneeProjectId: ' proj-1 '`, and a second card with only `assigneeProjectId: 'proj-2'` (no `priority` or `comments`) is deserialized and then serialized
- **THEN** the two comments round-trip in order without `x`, `userLabel` is `' Ann '` verbatim, `assigneeProjectId` is `' proj-1 '` verbatim, the serialized JSON keys appear in canonical order (`tasks`, `userLabel`; `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`; `author`, `authorKind`, `text`, `createdAtIso`), the second card writes `assigneeProjectId` right after `updatedAtIso`, and a task with `comments: []` or without `assigneeProjectId` omits those keys

#### Scenario: Filters round trip and canonical serialize

- **WHEN** a payload with `{ tasks: [], userLabel: 'Ann', filters: { showArchived: true, assigneeProjectId: ' p1 ', search: '  hi ' } }` is deserialized and serialized, and an in-memory board with `filters: { search: '', showArchived: false }` or `{ assigneeProjectId: '   ' }` is serialized
- **THEN** the valid payload preserves `'  hi '`, `' p1 '`, and `true` with serialized top-level key order `tasks`, `userLabel`, `filters` and filter key order `search`, `assigneeProjectId`, `showArchived`, inactive in-memory `search: ''` / `showArchived: false` omit `filters`, and in-memory blank `assigneeProjectId` throws `Invalid board payload in storage`

#### Scenario: Malformed comments

- **WHEN** a task has `comments` equal to `null`, `[]`, `{}`, `[null]`, `[[]]`, an object with numeric `text`, a numeric `author`, a missing `createdAtIso`, a numeric `createdAtIso`, an all-whitespace `author` (`"   "`), an all-whitespace `text` (`"   "`), a missing `authorKind`, `authorKind: 'agent'`, or `authorKind: 'Human'`
- **THEN** deserialization throws `Invalid task record: malformed fields`

#### Scenario: Malformed assignee project id

- **WHEN** a task has `assigneeProjectId` equal to `null`, `""`, `"   "`, `"\t\n"`, `42`, `true`, `[]`, or `{}`
- **THEN** deserialization throws `Invalid task record: malformed fields`

#### Scenario: Malformed user label and check order

- **WHEN** the payload has `userLabel` equal to `null`, `""`, `"  "`, or `42`
- **THEN** deserialization throws `Invalid board payload in storage`
- **WHEN** a payload has both a malformed task (including malformed `assigneeProjectId`, `assigneeSessionId`, or `parentIds`) and a malformed `userLabel`, malformed `filters`, or graph error
- **THEN** deserialization throws the task error first

#### Scenario: Malformed filters

- **WHEN** `raw.filters` is `null`, `[]`, `'x'`, `{}`, `{ unknown: 1 }`, `{ unknown: 1, showArchived: true }`, `{ search: '' }`, `{ search: 12 }`, `{ assigneeProjectId: '' }`, `{ assigneeProjectId: '   ' }`, `{ assigneeProjectId: null }`, `{ showArchived: false }`, `{ showArchived: 'true' }`, or `{ showArchived: 1 }`
- **THEN** deserialization throws `Invalid board payload in storage`

#### Scenario: Coupled assigneeSessionId round trip and validation

- **WHEN** `deserializeBoardState` and `serializeBoardState` receive a task with `assigneeProjectId: ' p1 '` and `assigneeSessionId: ' ses-1 '`, and when they receive blank/non-string `assigneeSessionId` or `assigneeSessionId` without `assigneeProjectId`
- **THEN** the valid card preserves `' ses-1 '` verbatim right after `assigneeProjectId` and before `parentIds`, cards without `assigneeSessionId` stay byte-identical, `deserializeBoardState` rejects malformed or uncoupled `assigneeSessionId` with `Invalid task record: malformed fields`, and `serializeBoardState` rejects them with `Invalid board payload in storage`

---

### Requirement: Column headings

Each of the panel and the page, when `onContextReady(context, host)` fires, MUST run the ready function from `createBoardReady`, which MUST assign `latestHost = host`, cancel any previous project subscription, reset `latestProjects = { status: 'loading', projects: [] }`, start `subscribeHostProjects(host, (projects) => { if (host !== latestHost) return; latestProjects = projects; renderer.setProjects(projects); })` without awaiting it, take the next load token `++current`, and then call `repository.loadBoard(BOARD_STORAGE_KEY)` (checking `token !== current`) followed by `repository.loadEvents(EVENT_LOG_STORAGE_KEY)` (checking `token !== current`) on `createHostBoardRepository(host.storage)` passing no `GuestStorageOptions`. A repeated `ready(host)` MUST therefore reset both `latestProjects` and the renderer's project state to `{ status: 'loading', projects: [] }` until the new subscription emits (unless `host.onProjects` emits synchronously). The ready promise MUST settle strictly with those storage reads (never blocked or rejected by `onProjects`). Until BOTH `loadBoard` and `loadEvents` settle, the surface MUST mount nothing new (neither headings, nor `section.board-filters`, nor `nav.board-switcher`, nor `mountEmpty`, nor an error, even if `renderer.setProjects` has already been called), keeping any previously painted board in place across a repeated `ready(host)`. When both succeed and `token === current`, `ready` MUST call `renderer.setEvents(events)` followed by `renderer.renderBoard(state, handlers)`. On fulfillment the surface MUST NOT call `mountEmpty`. `SurfaceRenderer` MUST NOT have `render(context: HostReadyContext)` or a `mode` constructor argument. `panel.ts` and `page.ts` MUST construct it with the root element only. The UI barrel MUST NOT export `SurfaceMode`.

`renderBoard(state, handlers)` MUST mount `section.board-filters` as `#root`'s first child when not yet mounted (or sync it in place via `syncBoardFilters` when already mounted), mount `nav.board-switcher[aria-label="Columns"]` (containing one `<Title> <Count>` button per entry in `visibleColumns(state)` using `visibleCardsInColumn(state, column.id).length`, synced to scroll position via `aria-current="true"`), and append one `.board-columns[role="region"][aria-label="Kanban board"]` row under `#root` (preserving `.board-columns.scrollLeft` across repaints). That row MUST have one `section.board-column` child per entry in `visibleColumns(state)` in order (7 columns `Triage` through `Done` by default, and 8 adding `Archived` when `state.filters?.showArchived === true`), each with `data-column-id` equal to the column id. Each section MUST have one `div.board-column-header` containing `span.board-column-dot[aria-hidden="true"]`, `h2.board-column-heading#board-column-heading-<id>` (`span.board-column-title`, one U+0020 space, `span.board-column-count` with the base-10 integer count of `visibleCardsInColumn(state, column.id)` with no grouping separator), and `+` (`aria-label="Add card to <Title>"`). For an empty unfiltered task list the headings MUST be `Triage 0`, `To Do 0`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, and `Done 0` (plus `Archived 0` when `showArchived` is `true`). A heading MUST be read only from `.board-column-header > h2.board-column-heading`, and a card title MUST NOT count as a heading. Each section MUST also have one `div.board-cards` that holds one `div.board-card` for each card returned by `visibleCardsInColumn(state, column.id)` in that order, with `data-card-id` equal to the card id, `mountText` with the card title, `aria-current="true"` when open in `section.card-detail`, and an optional `div.board-card-meta` footer containing `span` facts strictly in order when present: `span.board-card-priority` (`Priority <formatPriority(priority)>`), `span.board-card-assignee` (matched project `name` when listed in `ProjectsState`), `span.board-card-comments` (`1 comment` or `<n> comments`), and `span.board-card-children` (`<closed>/<total>` with `title="<closed> of <total> children closed"` when `childProgressOf(state, card.id).total > 0`), omitting `div.board-card-meta` completely when zero facts exist. The renderer MUST NOT call storage.

Before painting a board, `paint()` MUST dispose previous body handles (`this.assigneeView?.selectHandle`, `this.sessionView?.buttonHandle`, and `this.handles`) and remove `.board-switcher, .board-columns, .card-detail, .card-move, .board-error` while keeping `section.board-filters` mounted for in-place update. Before painting `renderError` or stopping on a non-`Error` rejection (`clear()`), the renderer MUST dispose `this.filterView` (if non-null) and set `this.filterView = null` as well as disposing body handles and removing `.board-switcher, .board-columns, .card-detail, .card-move, .board-error`. Each `onContextReady` MUST take the next integer token. A load that settles (fulfilled or rejected) MUST call none of `setEvents`, `renderBoard`, `renderError`, or `clear` unless its token is still the latest.

#### Scenario: Empty headings on both surfaces

- **WHEN** storage has no value for `kanban-flow.board` and no value for `kanban-flow.events`, and the panel becomes ready, and the same happens for the page
- **THEN** each surface reads `BOARD_STORAGE_KEY` then `EVENT_LOG_STORAGE_KEY` and shows `section.board-filters`, `nav.board-switcher` (7 buttons), and `.board-columns` with the seven default headings listed above (`Archived` hidden), and no `div.board-card` is mounted

#### Scenario: Pending load

- **WHEN** `loadBoard` or `loadEvents` has not settled for the panel, and the same for the page
- **THEN** that surface has no headings, no `nav.board-switcher`, no `section.board-filters`, no `mountEmpty`, and no error text

#### Scenario: Project subscription starts before load without blocking ready

- **WHEN** `onProjects` is still pending or throws/rejects and `loadBoard` + `loadEvents` resolve
- **THEN** `host.onProjects` was called before `storage.get`, the `ready` promise resolves with no board delay, and the board still paints
- **WHEN** a second `ready(host)` runs after a previous subscription emitted `[p1]`
- **THEN** the old subscription is cancelled before the new `host.onProjects` call, and `renderer.setProjects` (alongside `latestProjects` for Start pre-flight) resets to `{ status: 'loading', projects: [] }` until the new subscription emits (unless it emits synchronously during `onProjects`)

#### Scenario: Count without card nodes

- **WHEN** storage holds one valid task with `columnId` `triage` and one thousand valid tasks with `columnId` `todo` having pairwise distinct ids (default `showArchived` off)
- **THEN** the headings read from `.board-column-header > h2.board-column-heading` and `nav.board-switcher` button labels are `Triage 1`, `To Do 1000`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, and `Done 0`, so both count visible tasks and not card titles
- **WHEN** `filters: { search: 'missing' }` is set on the same board
- **THEN** all seven headings and switcher buttons read `Triage 0`, `To Do 0`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, and `Done 0`
- **WHEN** `filters: { showArchived: true }` is set on the same board
- **THEN** headings and switcher buttons include `Triage 1`, `To Do 1000`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, `Done 0`, and `Archived 0`

#### Scenario: Count with card nodes

- **WHEN** the same one thousand and one tasks are loaded
- **THEN** the `triage` section has one `div.board-card` and the `todo` section has one thousand

#### Scenario: Cards stay in their column

- **WHEN** storage holds tasks `a` in `triage` and `b` in `done`
- **THEN** `div.board-card[data-card-id="a"]` is only in the `triage` section and `div.board-card[data-card-id="b"]` is only in the `done` section

#### Scenario: Second paint keeps one panel

- **WHEN** a panel is open and the board is painted again by a second ready and by a command result
- **THEN** exactly one `section.card-detail`, one `section.board-filters`, and one `nav.board-switcher` exist after each paint, and no `.board-columns` row is duplicated

#### Scenario: Second ready does not stack rows

- **WHEN** a second `loadBoard` + `loadEvents` fulfills after a board is painted
- **THEN** the root contains one `section.board-filters`, one `nav.board-switcher`, one `.board-columns` row, seven default headings (eight with `showArchived`), the Search `<input>` element is kept in place, and the previous body handles are disposed

#### Scenario: Stale load does not paint

- **WHEN** an earlier `loadBoard` (or `loadEvents`) settles (fulfilled or rejected) after a newer `loadBoard` + `loadEvents` has already painted
- **THEN** the newer board remains and the earlier result calls none of `setEvents`, `renderBoard`, `renderError`, or `clear`

#### Scenario: Card tile footer renders facts in order including child progress

- **WHEN** a card carries `priority: 2`, listed assignee `'App'`, `1` comment, and `1` closed child out of `2` children (and in another case a bare card has exactly one direct child in an open column such as `todo`)
- **THEN** the first card's `.board-card-meta > span` elements are `['Priority 2', 'App', '1 comment', '1/2']`, the bare child-only card renders `.board-card-meta` with `['0/1']` (and `title="0 of 1 children closed"`), and cards with `0` children omit `.board-card-children`

---

### Requirement: All columns stay on one row

`panel/style.css` MUST set `.board-columns` to `display: flex`, `flex-wrap: nowrap`, and `overflow-x: auto`. `panel/index.html` and `panel/page.html` MUST keep their link to that stylesheet. On the panel and on the page, when `.board-columns` has `clientWidth` smaller than its `scrollWidth`, all visible columns (7 by default, 8 when `showArchived` is `true`) MUST stay in one row and the row MUST scroll on the x-axis.

The renderer MUST mount, besides headings, `section.board-filters`, and `nav.board-switcher` (one `<Title> <Count>` button per visible column), only `div.board-card` nodes (each with `role="button"`, `tabindex="0"`, and `draggable="true"`), one `+` button per visible column header, the create form (its field, `Create`, and `Cancel`), the card detail panel (its title, priority, and description views, in view mode `section.card-assignee` with the `@openchamber/sdk/ui` `mountSelect` trigger for `Assignee`, optional `Unassign` button when assigned, and optional missing-project/loading/error status rows, in view mode conditional `section.card-session` per `session-start` with `Start` or `Open session` + session info/notes/errors when `columnId === 'ready' || assigneeSessionId !== undefined || sessionError !== undefined || sessionWarning !== undefined` and omitted otherwise, in view mode `section.card-dependencies` with Parents list + `Remove` buttons, `Add parent` `mountSelect` trigger, Children list + `Remove` buttons, and optional dependency error, its three edit fields, the buttons `Edit`, `Close`, `Save`, and `Cancel`, in view mode `div.card-detail-move` with the `@openchamber/sdk/ui` `mountSelect` trigger `'Choose column'` listing every other column in `BOARD_COLUMNS`, in view mode `section.card-comments` with its comment feed and either the `Your name` field with `Save name` and optional `Cancel`, or `Change name`, the `Comment` field, and `Send`, and in view mode read-only `section.card-events` with zero interactive controls), and the move prompt `section.card-move` (its text, its error, and the buttons `Move` and `Cancel`). Inside `section.board-filters`, it MUST mount the `Search` field (input + `.oc-sdk-search-clear` button), `Filter by assignee` `mountSelect` trigger (plus conditional `Clear assignee` button when `filters.assigneeProjectId` is set), and `Show archived` switch (plus conditional status/error notes). It MUST mount no drag handle (a card is draggable as a whole) and no status menu (no `[role="menu"]` and no native `<select>`; the `Move to` `mountSelect` inside `div.card-detail-move` is the only status control). `@media (pointer: coarse)` MUST keep `2.75rem` touch targets for header `+`, `.board-switcher .oc-sdk-btn`, `.card-detail-move .oc-sdk-trigger`, `.card-dependencies-add .oc-sdk-trigger`, `.card-dependency-item .oc-sdk-btn`, and `.card-session-row .oc-sdk-btn`. The manifest (`package.json`) MUST declare `openchamber.contributes.capabilities` as `['sessions', 'prompt']`. Only `src/host/sessions.ts` MAY reference `startSession` and `openSession`; all other files in `src/` MUST NOT call `startSession` or `openSession`, and NO file in `src/` MAY call `listProjects`, `listWorktrees`, or `listSessions`.

#### Scenario: Narrow width

- **WHEN** `.board-columns` has `clientWidth` smaller than `scrollWidth` on the panel and on the page
- **THEN** all visible columns (7 by default, 8 when `showArchived` is `true`) remain in one row, `flex-wrap` is `nowrap`, and the row scrolls on the x-axis

#### Scenario: No controls

- **WHEN** the empty unfiltered board is painted
- **THEN** no drag handle, status menu, card-level assignee control (`section.card-assignee`), session control (`section.card-session`), dependency control (`section.card-dependencies`), event timeline (`section.card-events`), or comment control is mounted, `.board-column-header` holds the 7 `+` buttons, `nav.board-switcher` holds the 7 column jump buttons, and `section.board-filters` contains the 3 filter bar buttons (`.oc-sdk-search-clear`, `Filter by assignee` trigger, and `Show archived` switch — 17 buttons total)

#### Scenario: Only the allowed controls

- **WHEN** an unfiltered board with cards (unassigned unlinked unstarted `a` in `todo`, `b` in `done`, unset `userLabel`), one open create form, one open detail panel in view mode with popups closed, and one shown move prompt is painted
- **THEN** `section.card-session` is omitted for unstarted `todo` card `a`, the buttons are the 3 `section.board-filters` buttons (`.oc-sdk-search-clear`, `Filter by assignee` trigger, `Show archived` switch), the 7 `nav.board-switcher` buttons, the 7 `+` buttons, `Create` and `Cancel` inside `div.board-card-form`, the `Assignee` `mountSelect` trigger inside `section.card-assignee`, the `Add parent` `mountSelect` trigger (plus 1 `Remove` button per direct parent and per direct child link, 0 when unlinked) inside `section.card-dependencies`, `Edit` and `Close` inside `div.card-detail-actions`, the `Move to` `mountSelect` trigger (`'Choose column'`) inside `div.card-detail-move`, `Save name` inside `section.card-comments`, and `Move` and `Cancel` inside `section.card-move` (27 buttons total when unlinked, plus `1` per parent/child `Remove` button when linked; `section.card-events` mounts 0 interactive controls), every card node has `role="button"` and `draggable="true"`, and no drag handle, `[role="menu"]`, or native `<select>` is mounted
- **WHEN** the board has `userLabel` set in the same unlinked `todo` state
- **THEN** `section.card-comments` holds `Change name` and `Send` (28 buttons total)
- **WHEN** `todo` card `a` has `assigneeProjectId` set in view mode (unlinked, no session)
- **THEN** `section.card-assignee` additionally holds `Unassign` (28 buttons total with unset `userLabel`, 29 with `userLabel` set)
- **WHEN** `filters.showArchived` is `true`
- **THEN** `Archived` adds its switcher button and its header `+` button (+2 relative to the matching `showArchived`-off total: `29` buttons total with unassigned unlinked `todo` `a` and unset `userLabel`)
- **WHEN** `filters.assigneeProjectId` is set (on an otherwise unassigned unlinked `todo` `a` with unset `userLabel`, `detail`, and `move` open)
- **THEN** `section.board-filters` additionally holds `Clear assignee` (+1 relative to the matching unfiltered total: `28` buttons total), and card `a` is hidden from `.board-columns` while its open `section.card-detail` and `section.card-move` remain mounted
- **WHEN** a `ready` card without session or any card with `assigneeSessionId` opens in view mode
- **THEN** `section.card-session` mounts `Start` (when `ready` without session) or `Open session` (when `assigneeSessionId` is set) (+1 button relative to the matching `todo` card total)
- **WHEN** the panel is in edit mode
- **THEN** `section.board-filters` remains mounted, the buttons inside `section.card-detail` are `Save` and `Cancel`, and neither `section.card-assignee`, `section.card-session`, `section.card-dependencies`, `div.card-detail-move`, `section.card-comments`, nor `section.card-events` exists

#### Scenario: Style rules stay

- **WHEN** `panel/style.css`, `package.json`, and `src/` are read
- **THEN** `panel/style.css` contains the three `.board-columns` declarations above, defines `--board-column-width` and `--board-gap`, sets `.board-column` to `flex: 0 0 var(--board-column-width)`, `package.json` `openchamber.contributes.capabilities` is `['sessions', 'prompt']`, no file in `src/` other than `src/host/sessions.ts` matches `startSession` or `openSession`, and no file in `src/` calls `listProjects`, `listWorktrees`, or `listSessions`
