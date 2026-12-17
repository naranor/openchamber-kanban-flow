# board-columns Specification

## Purpose

The panel and the page show one board: seven default statuses (eight with the archive filter on), heading counts of visible cards, cards per column, and a load of kanban-flow.board that never writes storage.

## Requirements

### Requirement: Empty board document

`ColumnId` MUST be exactly `triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done`, and `archived`. The domain MUST expose `BOARD_COLUMNS` in that order with titles Triage, To Do, Ready, Running, Blocked, Review, Done, and Archived. `createEmptyBoard()` MUST return `{ columns: BOARD_COLUMNS, tasks: [] }` without `userLabel` or `filters` keys. `TaskCard` MUST keep the fields `id`, `title`, `description`, `columnId`, `createdAtIso`, and `updatedAtIso`, MAY carry the optional integer `priority`, the optional non-empty array `comments?: readonly CardComment[]` (never an empty array from domain functions), the optional non-blank string `assigneeProjectId?: string` (absent when unassigned), the optional non-blank string `assigneeSessionId?: string` (coupled with `assigneeProjectId` in storage; absent when no session is attached), the optional non-blank string `completionSummary?: string` (set by `completeCard`; omitted when unset), and the optional non-empty array `parentIds?: readonly string[]` (absent when unlinked; validated per `card-dependencies`), and MUST NOT add a `status` field. `BoardState` MAY carry the optional `userLabel?: string` and optional `filters?: BoardFilters`. `moveTaskToColumn` MUST be deleted from the domain module, and the domain barrel MUST NOT export it.

#### Scenario: Empty document

- **WHEN** `createEmptyBoard()` is called
- **THEN** `columns` equals `BOARD_COLUMNS` in the order above, `tasks` is an empty array, and both `userLabel` and `filters` are absent

#### Scenario: Drag helper is gone

- **WHEN** the domain module and the domain barrel are imported
- **THEN** `moveTaskToColumn` is neither declared in the domain module nor exported from the barrel

---

### Requirement: Board storage load

`BOARD_STORAGE_KEY` MUST be exported from the store barrel and MUST equal `kanban-flow.board`. `createHostBoardRepository` MUST call `storage.get` only with explicit storage keys passed by the caller (`BOARD_STORAGE_KEY` for board reads, `EVENT_LOG_STORAGE_KEY` for event-log reads and guest `saveBoard`), so the scope stays instance. Shared `deserializeBoardState` / `serializeBoardState` MUST validate service document board JSON the same as migrated guest storage. `deserializeBoardState(undefined)` MUST return `createEmptyBoard()` and MUST NOT write storage. A missing key MUST stay missing. `deserializeBoardState` MUST check, in order: `undefined` -> `createEmptyBoard()`; a stored `null`, a non-object, or an object without a `tasks` array -> throw `Invalid board payload in storage`; every task element in `tasks` in array order; top-level dependency graph integrity (per `card-dependencies`), `userLabel`, and `filters`.

For each task element: an element that is `null`, an array, or not a plain object MUST throw `Invalid task record: expected object`; an object whose `id`, `title`, `description`, `createdAtIso`, or `updatedAtIso` is not a string, or whose `columnId` is outside the eight ids, or that has a `priority` key whose value is not an integer number, MUST throw `Invalid task record: malformed fields`. When a task has a `comments` key, it MUST be a non-empty array of plain objects whose `author`, `text`, and `createdAtIso` are strings, whose `author.trim()` and `text.trim()` are non-empty, and whose `authorKind` when present MUST be `'human'` or `'agent'`; any other value (`null`, `[]`, a non-array, a non-object element, blank `author` or `text`, or a non-`'human'`/non-`'agent'` `authorKind`) MUST throw `Invalid task record: malformed fields`. When `authorKind` is absent on a stored comment, deserialization MUST coerce it to `'human'` on the returned `CardComment`. Extra keys on a comment object MUST be ignored and omitted from the returned `CardComment`. When a task has an `assigneeProjectId` key, it MUST be a string with a non-empty `trim()`, returned verbatim as stored without re-trimming; `null`, empty/whitespace strings, or non-strings MUST throw `Invalid task record: malformed fields`. Absent `assigneeProjectId` MUST leave the key omitted on the returned `TaskCard`. When a task has an `assigneeSessionId` key, it MUST be a string with a non-empty `trim()` returned verbatim without re-trimming AND `assigneeProjectId` MUST also be present on that task; `null`, empty/whitespace strings, non-strings, or `assigneeSessionId` without `assigneeProjectId` MUST throw `Invalid task record: malformed fields`. Absent `assigneeSessionId` MUST leave the key omitted on the returned `TaskCard`. When a task has `completionSummary`, it MUST be a string with non-empty `trim()` returned verbatim; otherwise the key MUST be omitted on the returned `TaskCard`. Per-task and board-level `parentIds` validation and serialization MUST conform to `card-dependencies`, placing `completionSummary` after `assigneeSessionId` and `parentIds` last (`id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `completionSummary`, `parentIds`).

When the board payload has a `userLabel` key, it MUST be a string with a non-empty `trim()`, returned as stored without re-trimming; `null`, empty/whitespace strings, or non-strings MUST throw `Invalid board payload in storage`.

When the board payload has a `filters` key:
- `raw.filters` MUST be a plain object (`isRecord`; `null`, arrays, and primitives MUST throw `Invalid board payload in storage`);
- every own key in `raw.filters` MUST be one of `'search'`, `'assigneeProjectId'`, or `'showArchived'` (any unrecognized key—whether alone or alongside valid keys—MUST throw `Invalid board payload in storage`), and at least one key MUST be present (`{}` MUST throw `Invalid board payload in storage`);
- when `'search' in raw.filters`, it MUST be a string with `!== ''` (stored verbatim including whitespace);
- when `'assigneeProjectId' in raw.filters`, it MUST be a string with `trim() !== ''` (stored verbatim without re-trimming);
- when `'showArchived' in raw.filters`, it MUST be strictly boolean `true` (`false`, `'true'`, numbers, or `null` MUST throw `Invalid board payload in storage`).
- Absent `filters` MUST leave `filters` omitted on the returned `BoardState`.

`backlog` and `in_progress` MUST be that malformed task case and MUST NOT be rewritten. A payload whose `tasks` array is empty and has neither `userLabel` nor `filters` MUST yield `createEmptyBoard()`; when it has valid `userLabel` and/or `filters`, it MUST return `{ columns: BOARD_COLUMNS, tasks: [], ... }` with those present fields preserved. Validation MUST check all tasks, then the dependency graph (`validateDependencyGraph`), then `userLabel`, then `filters`, so a task error wins over any board-level `Invalid board payload in storage` error and a graph or `userLabel` error wins over a `filters` error. A payload of valid task records MUST return task records equal to the validated input records (with each comment reduced to `author`, `authorKind` (`'human'` when absent in storage), `text`, and `createdAtIso`), `columns` equal to `BOARD_COLUMNS`, `userLabel` only when present, and normalized `filters` (keys in canonical order `search`, `assigneeProjectId`, `showArchived`) only when present. Load MUST ignore a JSON `columns` field.

`serializeBoardState` MUST throw `Invalid board payload in storage` if `state.filters?.assigneeProjectId` is defined and has `trim() === ''`, if `task.assigneeProjectId` is defined and has `trim() === ''`, if `task.assigneeSessionId` is defined with blank/non-string value or missing `task.assigneeProjectId`, if `task.completionSummary` is defined with blank/non-string value, or if dependency validation fails per `card-dependencies` (guest `saveBoard` rejects without calling `storage.set`; service live writes do not enforce `GUEST_STORAGE_VALUE_BYTES` per `board-service`). It MUST omit `columns`, MUST keep the JSON key `columnId`, MUST write `comments`, `completionSummary`, and `parentIds` on a task only when defined and non-empty (an empty `comments: []` or `parentIds: []` MUST be omitted), MUST write `assigneeProjectId` and `assigneeSessionId` on a task only when defined, MUST write `userLabel` at the top level only when defined, and MUST write `filters` at the top level after `userLabel` only when `state.filters` has at least one active value (`search !== ''`, defined non-blank `assigneeProjectId`, or `showArchived === true`), with canonical task and comment keys as above.

Note: `validateDependencyGraph`, `userLabel`, and `filters` errors all throw `Invalid board payload in storage`, so only task-before-board error precedence is observable; relative order among malformed graph, `userLabel`, and `filters` errors is unobservable.

Loading MUST NOT write storage. Guest `saveBoard` remains for migration courier/tests only. Live guest UI MUST NOT call `saveBoard` from `src/ui/boardReady.ts` (**zero** `saveBoard(` call sites). `src/panel.ts`, `src/page.ts`, `src/ui/boardFilters.ts`, `src/ui/cardDependencies.ts`, `src/ui/cardEvents.ts`, `src/ui/formatTime.ts`, and `SurfaceRenderer` MUST NOT call `saveBoard`, `storage.set`, `storage.delete`, or `storage.get` for live board SoT after migrate. `deserializeBoardState` MUST NOT reject a payload because of its byte length.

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
- **THEN** the returned tasks equal the input tasks, `columns` is `BOARD_COLUMNS`, and the Triage heading is `Triage 1` after service-backed paint

#### Scenario: Serialize omits columns

- **WHEN** `serializeBoardState` runs on a board with one task
- **THEN** the JSON has no `columns` key and that task has `columnId`

#### Scenario: Key is the board key

- **WHEN** one valid task is migrated from `kanban-flow.board` into the service document and the panel becomes ready
- **THEN** the matching heading count includes it
- **WHEN** the service document is absent and only a non-board storage key holds a task while migrate posts empty payloads
- **THEN** the headings are the seven zero headings

#### Scenario: Oversize save is refused

- **WHEN** guest `saveBoard` runs on a board whose serialized JSON is `GUEST_STORAGE_VALUE_BYTES` plus one UTF-8 byte (migration/test path)
- **THEN** it rejects with `Board is too large for host storage: 65537 bytes, limit 65536` and `storage.set` is not called

#### Scenario: Save at the limit

- **WHEN** guest `saveBoard` runs on a board whose serialized JSON is exactly `GUEST_STORAGE_VALUE_BYTES` UTF-8 bytes
- **THEN** `storage.set` is called once with the serialized value

#### Scenario: Multi-byte size

- **WHEN** a title has fewer characters than 65536 but more UTF-8 bytes than 65536 in the serialized JSON and guest `saveBoard` runs
- **THEN** `saveBoard` rejects with the size error

#### Scenario: Large payload still loads

- **WHEN** the stored or service payload is larger than `GUEST_STORAGE_VALUE_BYTES` and valid per `card-dependencies` (including pairwise distinct task ids)
- **THEN** `deserializeBoardState` returns its tasks and does not throw, and the heading counts include them after service-backed load

#### Scenario: Slice 4 payload stays compatible

- **WHEN** a slice-4 payload without `comments`, `assigneeProjectId`, `userLabel`, `filters`, `completionSummary`, and `parentIds` whose keys are in canonical serialization order is loaded and serialized
- **THEN** `JSON.stringify(serializeBoardState(deserializeBoardState(raw)))` equals `JSON.stringify(raw)`, and deserialize makes no storage write

#### Scenario: Slice 6 payload stays byte-identical

- **WHEN** a slice-6 payload with `assigneeProjectId`, `comments`, and `userLabel` and without `filters`, `completionSummary`, and `parentIds` is loaded and serialized
- **THEN** `JSON.stringify(serializeBoardState(deserializeBoardState(raw)))` equals `JSON.stringify(raw)`

#### Scenario: Slice 7 payload stays byte-identical

- **WHEN** a slice-7 payload with `filters`, `assigneeProjectId`, `comments`, `userLabel`, unique task ids, and without `completionSummary` and `parentIds` is loaded and serialized
- **THEN** `JSON.stringify(serializeBoardState(deserializeBoardState(raw)))` equals `JSON.stringify(raw)`

#### Scenario: Comments and label round trip

- **WHEN** a raw payload with `userLabel` `' Ann '`, a card with human and agent comments (including an unknown key `x` on a stored comment) and `assigneeProjectId: ' proj-1 '`, and a second card with only `assigneeProjectId: 'proj-2'` (no `priority` or `comments`) is deserialized and then serialized
- **THEN** comments round-trip in order without `x`, `userLabel` is `' Ann '` verbatim, `assigneeProjectId` is `' proj-1 '` verbatim, serialized JSON keys appear in canonical order, the second card writes `assigneeProjectId` right after `updatedAtIso`, and a task with `comments: []` or without `assigneeProjectId` omits those keys

#### Scenario: Filters round trip and canonical serialize

- **WHEN** a payload with `{ tasks: [], userLabel: 'Ann', filters: { showArchived: true, assigneeProjectId: ' p1 ', search: '  hi ' } }` is deserialized and serialized, and an in-memory board with `filters: { search: '', showArchived: false }` or `{ assigneeProjectId: '   ' }` is serialized
- **THEN** the valid payload preserves `'  hi '`, `' p1 '`, and `true` with serialized top-level key order `tasks`, `userLabel`, `filters` and filter key order `search`, `assigneeProjectId`, `showArchived`, inactive in-memory `search: ''` / `showArchived: false` omit `filters`, and in-memory blank `assigneeProjectId` throws `Invalid board payload in storage`

#### Scenario: Malformed comments

- **WHEN** a task has `comments` equal to `null`, `[]`, `{}`, `[null]`, `[[]]`, an object with numeric `text`, a numeric `author`, a missing `createdAtIso`, a numeric `createdAtIso`, an all-whitespace `author` (`"   "`), an all-whitespace `text` (`"   "`), or `authorKind: 'Human'` or `authorKind: 'bot'`
- **THEN** deserialization throws `Invalid task record: malformed fields`
- **WHEN** a task has a valid comment with `authorKind: 'agent'`
- **THEN** deserialization succeeds and preserves `authorKind: 'agent'`
- **WHEN** a task has a valid comment that omits `authorKind`
- **THEN** deserialization succeeds and returns `authorKind: 'human'`

#### Scenario: Malformed assignee project id

- **WHEN** a task has `assigneeProjectId` equal to `null`, `""`, `"   "`, `"\t\n"`, `42`, `true`, `[]`, or `{}`
- **THEN** deserialization throws `Invalid task record: malformed fields`

#### Scenario: Malformed user label and check order

- **WHEN** the payload has `userLabel` equal to `null`, `""`, `"  "`, or `42`
- **THEN** deserialization throws `Invalid board payload in storage`
- **WHEN** a payload has both a malformed task (including malformed `assigneeProjectId`, `assigneeSessionId`, `completionSummary`, or `parentIds`) and a malformed `userLabel`, malformed `filters`, or graph error
- **THEN** deserialization throws the task error first

#### Scenario: Malformed filters

- **WHEN** `raw.filters` is `null`, `[]`, `'x'`, `{}`, `{ unknown: 1 }`, `{ unknown: 1, showArchived: true }`, `{ search: '' }`, `{ search: 12 }`, `{ assigneeProjectId: '' }`, `{ assigneeProjectId: '   ' }`, `{ assigneeProjectId: null }`, `{ showArchived: false }`, `{ showArchived: 'true' }`, or `{ showArchived: 1 }`
- **THEN** deserialization throws `Invalid board payload in storage`

#### Scenario: Coupled assigneeSessionId round trip and validation

- **WHEN** `deserializeBoardState` and `serializeBoardState` receive a task with `assigneeProjectId: ' p1 '` and `assigneeSessionId: ' ses-1 '`, and when they receive blank/non-string `assigneeSessionId` or `assigneeSessionId` without `assigneeProjectId`
- **THEN** the valid card preserves `' ses-1 '` verbatim after `assigneeProjectId` and before `completionSummary`/`parentIds`, cards without `assigneeSessionId` stay byte-identical when `completionSummary` is absent, `deserializeBoardState` rejects malformed or uncoupled `assigneeSessionId` with `Invalid task record: malformed fields`, and `serializeBoardState` rejects them with `Invalid board payload in storage`

---

### Requirement: Column headings

Each of the panel and the page, when `onContextReady(context, host)` fires, MUST run the ready function from `createBoardReady`, which MUST assign `latestHost = host`, cancel any previous project subscription, reset `latestProjects = { status: 'loading', projects: [] }`, start `subscribeHostProjects(host, (projects) => { if (host !== latestHost) return; latestProjects = projects; renderer.setProjects(projects); })` without awaiting it, take the next load token `++current`, subscribe `host.onServiceEvent` for `kanban-flow.board-changed`, and then load board and events from the service (`GET /v1/document`, with optional one-shot migrate from both storage keys on HTTP 404 only per `board-service`), checking `token !== current` on each async step. A repeated `ready(host)` MUST reset both `latestProjects` and the renderer's project state to `{ status: 'loading', projects: [] }` until the new subscription emits (unless `host.onProjects` emits synchronously). The ready promise MUST settle with the service document load (never blocked or rejected by `onProjects`). Until board and events load settles, the surface MUST mount nothing new (neither headings, nor `section.board-filters`, nor `nav.board-switcher`, nor `mountEmpty`, nor an error, even if `renderer.setProjects` has already been called), keeping any previously painted board in place across a repeated `ready(host)`. When load succeeds and `token === current`, `ready` MUST call `renderer.setEvents(events)` followed by `renderer.renderBoard(state, handlers)`. On fulfillment the surface MUST NOT call `mountEmpty`. `SurfaceRenderer` MUST NOT have `render(context: HostReadyContext)` or a `mode` constructor argument. `panel.ts` and `page.ts` MUST construct it with the root element only. The UI barrel MUST NOT export `SurfaceMode`.

`renderBoard(state, handlers)` MUST mount `section.board-filters` as `#root`'s first child when not yet mounted (or sync it in place via `syncBoardFilters` when already mounted), mount `nav.board-switcher[aria-label="Columns"]` (containing one `<Title> <Count>` button per entry in `visibleColumns(state)` using `visibleCardsInColumn(state, column.id).length`, synced to scroll position via `aria-current="true"`), and append one `.board-columns[role="region"][aria-label="Kanban board"]` row under `#root` (preserving `.board-columns.scrollLeft` across repaints). That row MUST have one `section.board-column` child per entry in `visibleColumns(state)` in order (7 columns `Triage` through `Done` by default, and 8 adding `Archived` when `state.filters?.showArchived === true`), each with `data-column-id` equal to the column id. Each section MUST have one `div.board-column-header` containing `span.board-column-dot[aria-hidden="true"]`, `h2.board-column-heading#board-column-heading-<id>` (`span.board-column-title`, one U+0020 space, `span.board-column-count` with the base-10 integer count of `visibleCardsInColumn(state, column.id)` with no grouping separator), and `+` (`aria-label="Add card to <Title>"`). For an empty unfiltered task list the headings MUST be `Triage 0`, `To Do 0`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, and `Done 0` (plus `Archived 0` when `showArchived` is `true`). A heading MUST be read only from `.board-column-header > h2.board-column-heading`, and a card title MUST NOT count as a heading. Each section MUST also have one `div.board-cards` that holds one `div.board-card` for each card returned by `visibleCardsInColumn(state, column.id)` in that order, with `data-card-id` equal to the card id, `mountText` with the card title, `aria-current="true"` when open in `section.card-detail`, and an optional `div.board-card-meta` footer containing `span` facts strictly in order when present: `span.board-card-priority` (`Priority <formatPriority(priority)>`), `span.board-card-assignee` (matched project `name` when listed in `ProjectsState`), `span.board-card-comments` (`1 comment` or `<n> comments`), and `span.board-card-children` (`<closed>/<total>` with `title="<closed> of <total> children closed"` when `childProgressOf(state, card.id).total > 0`), omitting `div.board-card-meta` completely when zero facts exist. The renderer MUST NOT call storage. Service `kanban-flow.board-changed` events MUST trigger document reload and repaint when `token === current`.

Before painting a board, `paint()` MUST dispose previous body handles (`this.assigneeView?.selectHandle`, `this.sessionView?.buttonHandle`, and `this.handles`) and remove `.board-switcher, .board-columns, .card-detail, .card-move, .board-error` while keeping `section.board-filters` mounted for in-place update. Before painting `renderError` or stopping on a non-`Error` rejection (`clear()`), the renderer MUST dispose `this.filterView` (if non-null) and set `this.filterView = null` as well as disposing body handles and removing `.board-switcher, .board-columns, .card-detail, .card-move, .board-error`. Each `onContextReady` MUST take the next integer token. A load that settles (fulfilled or rejected) MUST call none of `setEvents`, `renderBoard`, `renderError`, or `clear` unless its token is still the latest.

#### Scenario: Empty headings on both surfaces

- **WHEN** the service reports no document and migrate creates an empty board, and the panel becomes ready, and the same happens for the page
- **THEN** each surface loads the service document (after optional migrate) and shows `section.board-filters`, `nav.board-switcher` (7 buttons), and `.board-columns` with the seven default headings listed above (`Archived` hidden), and no `div.board-card` is mounted

#### Scenario: Pending load

- **WHEN** service document load has not settled for the panel, and the same for the page
- **THEN** that surface has no headings, no `nav.board-switcher`, no `section.board-filters`, no `mountEmpty`, and no error text

#### Scenario: Project subscription starts before load without blocking ready

- **WHEN** `onProjects` is still pending or throws/rejects and service document load resolves
- **THEN** `host.onProjects` was called before the service document request, the `ready` promise resolves with no board delay, and the board still paints
- **WHEN** a second `ready(host)` runs after a previous subscription emitted `[p1]`
- **THEN** the old subscription is cancelled before the new `host.onProjects` call, and `renderer.setProjects` (alongside `latestProjects` for Start pre-flight) resets to `{ status: 'loading', projects: [] }` until the new subscription emits (unless it emits synchronously during `onProjects`)

#### Scenario: Count without card nodes

- **WHEN** the service document holds one valid task with `columnId` `triage` and one thousand valid tasks with `columnId` `todo` having pairwise distinct ids (default `showArchived` off)
- **THEN** the headings read from `.board-column-header > h2.board-column-heading` and `nav.board-switcher` button labels are `Triage 1`, `To Do 1000`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, and `Done 0`, so both count visible tasks and not card titles
- **WHEN** `filters: { search: 'missing' }` is set on the same board
- **THEN** all seven headings and switcher buttons read `Triage 0`, `To Do 0`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, and `Done 0`
- **WHEN** `filters: { showArchived: true }` is set on the same board
- **THEN** headings and switcher buttons include `Triage 1`, `To Do 1000`, `Ready 0`, `Running 0`, `Blocked 0`, `Review 0`, `Done 0`, and `Archived 0`

#### Scenario: Count with card nodes

- **WHEN** the same one thousand and one tasks are loaded from the service
- **THEN** the `triage` section has one `div.board-card` and the `todo` section has one thousand

#### Scenario: Cards stay in their column

- **WHEN** the service document holds tasks `a` in `triage` and `b` in `done`
- **THEN** `div.board-card[data-card-id="a"]` is only in the `triage` section and `div.board-card[data-card-id="b"]` is only in the `done` section

#### Scenario: Second paint keeps one panel

- **WHEN** a panel is open and the board is painted again by a second ready and by a command result
- **THEN** exactly one `section.card-detail`, one `section.board-filters`, and one `nav.board-switcher` exist after each paint, and no `.board-columns` row is duplicated

#### Scenario: Second ready does not stack rows

- **WHEN** a second service load fulfills after a board is painted
- **THEN** the root contains one `section.board-filters`, one `nav.board-switcher`, one `.board-columns` row, seven default headings (eight with `showArchived`), the Search `<input>` element is kept in place, and the previous body handles are disposed

#### Scenario: Stale load does not paint

- **WHEN** an earlier service load settles (fulfilled or rejected) after a newer service load has already painted
- **THEN** the newer board remains and the earlier result calls none of `setEvents`, `renderBoard`, `renderError`, or `clear`

#### Scenario: Card tile footer renders facts in order including child progress

- **WHEN** a card carries `priority: 2`, listed assignee `'App'`, `1` comment, and `1` closed child out of `2` children (and in another case a bare card has exactly one direct child in an open column such as `todo`)
- **THEN** the first card's `.board-card-meta > span` elements are `['Priority 2', 'App', '1 comment', '1/2']`, the bare child-only card renders `.board-card-meta` with `['0/1']` (and `title="0 of 1 children closed"`), and cards with `0` children omit `.board-card-children`

---

### Requirement: Load error

When service document load (including deserialize of returned board/events) rejects with an `Error` while `token === current`, `renderError(message, onRetry)` MUST call `clear()` (removing `section.board-filters`, `nav.board-switcher`, `.board-columns`, `.card-detail`, `.card-move`, and `.board-error` and invalidating `filterGeneration`) and mount `div.board-error[role="alert"]` containing `error.message` (`mountText`) and a `Retry` button (`mountButton`), mounting no headings, no filter bar, no column switcher, and no card nodes. Clicking `Retry` invokes `onRetry` (which in `boardReady` re-enters `ready` with service document load and optional migrate). It MUST add no prefix, MUST NOT save, and MUST NOT substitute an empty board or empty event log `[]`. When the rejection reason is not an `Error` while `token === current`, `clear()` MUST leave `#root` empty with no text, no headings, no switcher, no filter bar, no card nodes, no `mountEmpty`, and no substitute board. In both cases any open create form and its draft, any open move prompt, and any open card detail panel and its drafts MUST be dropped.

#### Scenario: Malformed payload

- **WHEN** the panel and the page have already painted a board and service load then rejects with `new Error("Invalid board payload in storage")` or `new Error("Invalid event log in storage")`
- **THEN** `section.board-filters`, `nav.board-switcher`, `.board-columns`, and `.card-move` are removed, `div.board-error[role="alert"]` displays that message and `Retry`, there is no `.board-columns` row, no filter control, no card node, and guest `storage.set` is not called

#### Scenario: Non-error rejection

- **WHEN** the panel and the page have already painted a board and service load then rejects with a non-`Error` value
- **THEN** the surface shows no text node, no heading, no `nav.board-switcher`, no `section.board-filters`, no card node, no `mountEmpty`, and no empty-board substitute, and the previous `.board-columns` row is gone

#### Scenario: Open form is dropped

- **WHEN** a create form is open with draft `abc` and a load then rejects with an `Error`
- **THEN** no form exists, and a later successful load paints no form

#### Scenario: Open panel is dropped

- **WHEN** a card detail panel is open in edit mode with a draft and a load then rejects with an `Error` or with a non-`Error` value
- **THEN** no `section.card-detail` exists after each, and a later successful load does not bring it back

#### Scenario: Open form is dropped on a non-Error rejection

- **WHEN** a create form is open with draft `abc` and a load then rejects with a non-`Error` value
- **THEN** no form exists, and a later successful load paints no form

---

### Requirement: All columns stay on one row

`panel/style.css` MUST set `.board-columns` to `display: flex`, `flex-wrap: nowrap`, and `overflow-x: auto`. `panel/index.html` and `panel/page.html` MUST keep their link to that stylesheet. On the panel and on the page, when `.board-columns` has `clientWidth` smaller than its `scrollWidth`, all visible columns (7 by default, 8 when `showArchived` is `true`) MUST stay in one row and the row MUST scroll on the x-axis.

The renderer MUST mount, besides headings, `section.board-filters`, and `nav.board-switcher` (one `<Title> <Count>` button per visible column), only `div.board-card` nodes (each with `role="button"`, `tabindex="0"`, and `draggable="true"`), one `+` button per visible column header, the create form (its field, `Create`, and `Cancel`), the card detail panel (its title, priority, and description views, in view mode `section.card-assignee` with the `@openchamber/sdk/ui` `mountSelect` trigger for `Assignee`, optional `Unassign` button when assigned, and optional missing-project/loading/error status rows, in view mode conditional `section.card-session` per `session-start` with `Start` or `Open session` + session info/notes/errors when `columnId === 'ready' || assigneeSessionId !== undefined || sessionError !== undefined || sessionWarning !== undefined` and omitted otherwise, in view mode `section.card-triage` per `triage-orchestration` with `Specify` and `Decompose` when `columnId === 'triage'` and omitted otherwise, in view mode `section.card-dependencies` with Parents list + `Remove` buttons, `Add parent` `mountSelect` trigger, Children list + `Remove` buttons, and optional dependency error, its three edit fields, the buttons `Edit`, `Close`, `Save`, and `Cancel`, in view mode `div.card-detail-move` with the `@openchamber/sdk/ui` `mountSelect` trigger `'Choose column'` listing every other column in `BOARD_COLUMNS`, in view mode `section.card-comments` with its comment feed and either the `Your name` field with `Save name` and optional `Cancel`, or `Change name`, the `Comment` field, and `Send`, and in view mode read-only `section.card-events` with zero interactive controls), and the move prompt `section.card-move` (its text, its error, and the buttons `Move` and `Cancel`). Inside `section.board-filters`, primary controls in `.board-filters-controls` MUST include the `Search` field (input + `.oc-sdk-search-clear` button), `Filter by project` `mountSelect` trigger (plus conditional `Clear project` when `filters.assigneeProjectId` is set), `Filter by tenant` `mountSelect` trigger (plus conditional `Clear tenant` when a tenant filter is set), `Show archived` switch, and `button.board-select-cards` labeled `Select cards`; `Auto-decompose` and dispatcher Save MUST live inside `details.board-settings` (summary `Board settings`), not directly after archived in controls (plus conditional status/error notes). It MUST mount no drag handle (a card is draggable as a whole) and no status menu (no `[role="menu"]` and no native `<select>`; the `Move to` `mountSelect` inside `div.card-detail-move` is the only status control). `@media (pointer: coarse)` MUST keep `2.75rem` touch targets for header `+`, `.board-switcher .oc-sdk-btn`, `.card-detail-move .oc-sdk-trigger`, `.card-dependencies-add .oc-sdk-trigger`, `.card-dependency-item .oc-sdk-btn`, `.card-session-row .oc-sdk-btn`, and `.card-triage-row .oc-sdk-btn`. The manifest (`package.json`) MUST declare `openchamber.contributes.capabilities` as `['sessions', 'prompt', 'model']`, MUST declare `contributes.service` with `{ entry: 'service/main.js', runtime: 'host', keepRunning: true }`, and MUST declare `contributes.opencodePlugin: 'plugin'`. Only `src/host/sessions.ts` MAY reference `startSession`, `openSession`, `listSessions`, and `onSessions`; only `src/host/generate.ts` MAY call `host.generate`; all other files in `src/` MUST NOT call `startSession`, `openSession`, `listSessions`, `onSessions`, or `host.generate`, and NO file in `src/` MAY call `listProjects` or `listWorktrees`.

#### Scenario: Narrow width

- **WHEN** `.board-columns` has `clientWidth` smaller than `scrollWidth` on the panel and on the page
- **THEN** all visible columns (7 by default, 8 when `showArchived` is `true`) remain in one row, `flex-wrap` is `nowrap`, and the row scrolls on the x-axis

#### Scenario: No controls

- **WHEN** the empty unfiltered board is painted
- **THEN** no drag handle, status menu, card-level assignee control (`section.card-assignee`), session control (`section.card-session`), triage control (`section.card-triage`), dependency control (`section.card-dependencies`), event timeline (`section.card-events`), or comment control is mounted, `.board-column-header` holds the 7 `+` buttons, `nav.board-switcher` holds the 7 column jump buttons, and `section.board-filters` primary controls in `.board-filters-controls` are `.oc-sdk-search-clear`, `Filter by project` trigger, `Filter by tenant` trigger, `Show archived` switch, and `Select cards` (`button.board-select-cards`), with `Auto-decompose` and dispatcher `Save dispatcher settings` inside `details.board-settings` (21 buttons total)

#### Scenario: Only the allowed controls

- **WHEN** an unfiltered board with cards (unassigned unlinked unstarted `a` in `todo`, `b` in `done`, unset `userLabel`), one open create form, one open detail panel in view mode with popups closed, and one shown move prompt is painted
- **THEN** `section.card-session` is omitted for unstarted `todo` card `a`, the buttons are the `.board-filters-controls` primary set (`.oc-sdk-search-clear`, `Filter by project` trigger, `Filter by tenant` trigger, `Show archived` switch, `Select cards`) plus `Auto-decompose` and `Save dispatcher settings` inside `details.board-settings`, the 7 `nav.board-switcher` buttons, the 7 `+` buttons, `Create` and `Cancel` inside `div.board-card-form`, the `Assignee` `mountSelect` trigger inside `section.card-assignee`, the `Add parent` `mountSelect` trigger (plus 1 `Remove` button per direct parent and per direct child link, 0 when unlinked) inside `section.card-dependencies`, `Edit` and `Close` inside `div.card-detail-actions`, the `Move to` `mountSelect` trigger (`'Choose column'`) inside `div.card-detail-move`, `Save name` inside `section.card-comments`, and `Move` and `Cancel` inside `section.card-move` (31 buttons total when unlinked, plus `1` per parent/child `Remove` button when linked; `section.card-events` mounts 0 interactive controls), every card node has `role="button"` and `draggable="true"`, and no drag handle, `[role="menu"]`, or native `<select>` is mounted
- **WHEN** the board has `userLabel` set in the same unlinked `todo` state
- **THEN** `section.card-comments` holds `Change name` and `Send` (32 buttons total)
- **WHEN** `todo` card `a` has `assigneeProjectId` set in view mode (unlinked, no session)
- **THEN** `section.card-assignee` additionally holds `Unassign` (32 buttons total with unset `userLabel`, 33 with `userLabel` set)
- **WHEN** `filters.showArchived` is `true`
- **THEN** `Archived` adds its switcher button and its header `+` button (+2 relative to the matching `showArchived`-off total: `33` buttons total with unassigned unlinked `todo` `a` and unset `userLabel`)
- **WHEN** `filters.assigneeProjectId` is set (on an otherwise unassigned unlinked `todo` `a` with unset `userLabel`, `detail`, and `move` open)
- **THEN** `section.board-filters` additionally holds `Clear project` (+1 relative to the matching unfiltered total: `32` buttons total), and card `a` is hidden from `.board-columns` while its open `section.card-detail` and `section.card-move` remain mounted
- **WHEN** a `ready` card without session or any card with `assigneeSessionId` opens in view mode
- **THEN** `section.card-session` mounts `Start` (when `ready` without session) or `Open session` (when `assigneeSessionId` is set) (+1 button relative to the matching `todo` card total)
- **WHEN** detail is open on a `triage` card in view mode
- **THEN** `section.card-triage` mounts `Specify` and `Decompose` (+2 buttons relative to the matching non-triage detail total)
- **WHEN** the panel is in edit mode
- **THEN** `section.board-filters` remains mounted, the buttons inside `section.card-detail` are `Save` and `Cancel`, and neither `section.card-assignee`, `section.card-session`, `section.card-triage`, `section.card-dependencies`, `div.card-detail-move`, `section.card-comments`, nor `section.card-events` exists

#### Scenario: Style rules stay

- **WHEN** `panel/style.css`, `package.json`, and `src/` are read
- **THEN** `panel/style.css` contains the three `.board-columns` declarations above, defines `--board-column-width` and `--board-gap`, sets `.board-column` to `flex: 0 0 var(--board-column-width)`, `package.json` `openchamber.contributes.capabilities` is `['sessions', 'prompt', 'model']` with `service` and `opencodePlugin` contributes present, no file in `src/` other than `src/host/sessions.ts` matches `startSession`, `openSession`, `listSessions`, or `onSessions`, only `src/host/generate.ts` matches `host.generate`, and no file in `src/` calls `listProjects` or `listWorktrees`

---

### Requirement: Review text does not change board columns

The domain and both renderers MUST keep exactly the eight existing columns in their existing order and MUST treat review summaries and work reports as card text only. Adding, clearing, or displaying either review field MUST NOT add, remove, rename, reorder, or implicitly hide a column. An empty board MUST still render the existing empty headings and no review text or review controls.

#### Scenario: Empty board remains unchanged

- **WHEN** an empty board is rendered with no review cards
- **THEN** it renders the existing eight-column model and no review text or review control is mounted

#### Scenario: Review text stays inside cards

- **WHEN** a card has `reviewSummary` or `workReport`
- **THEN** the same eight columns remain, and the text appears only in the card detail/body surfaces

### Requirement: Block column title and detail block UI visibility

The eight column model MUST keep the existing `blocked` column with title `Blocked` in `BOARD_COLUMNS` and heading labels such as `Blocked <count>`. Block-specific product controls MUST NOT add a ninth column or rename the `blocked` column id. Typed block reasons and retry memory MUST appear only in card detail surfaces (`section.card-block`, `div.card-block-prompt`) and event timeline labels, not in column headings or `nav.board-switcher` button text beyond the locked `Blocked` title and card counts.

#### Scenario: Blocked heading unchanged

- **WHEN** cards exist in column `blocked`
- **THEN** the column heading still reads `Blocked <n>` from `columnTitle('blocked')` and no block reason text is shown in the header

#### Scenario: Block prompt does not mount on column headers

- **WHEN** the board is painted with cards in multiple columns
- **THEN** `div.card-block-prompt` exists only inside an open `section.card-detail`, not under `div.board-column-header`

### Requirement: Header hosts board switcher for selected board columns

Both panel and page MUST render the multi-board header controls from `multi-board` above the column row. Column headings and empty-column rules MUST apply to the **selected** board’s `BoardState` only. An empty selected board MUST still show eight columns with zero counts for that board’s tasks.

#### Scenario: Empty selected board shows eight columns

- **WHEN** the selected board has `tasks: []`
- **THEN** both surfaces show eight columns with zero card counts for that board

#### Scenario: Switching boards changes visible cards

- **WHEN** board `ops` has a card in Triage and `default` is empty, and the user switches from `default` to `ops`
- **THEN** the Triage column shows that card and the switcher selection is `ops`

### Requirement: Running column tiles show live session status

When a card has `columnId === 'running'` and non-blank `assigneeSessionId` / `assigneeProjectId`, its `div.board-card` tile MUST show the live session projection supplied by the `live-board` session registry (loading, unavailable, activity, and outcome when present). Session projection MUST NOT invent idle or completed values. The guest session projection MUST NOT change the card’s column and MUST NOT apply any board command; the service moves a `running` card on terminal turn events per `session-turn-review` (goal cards excluded), and the board reloads that move through `kanban-flow.board-changed`.

#### Scenario: Running tile reflects host activity

- **WHEN** a running card’s matched session reports `activity: 'running'` and later `activity: 'idle'` with `outcome: null`
- **THEN** the column tile updates to those activity labels, shows no outcome label while `outcome` is null, and adds no interactive controls on the tile beyond the living card button role

#### Scenario: Style scan allows listSessions only in sessions adapter

- **WHEN** style-ban tests scan `src/` for `listSessions` and `onSessions`
- **THEN** matches are allowed only in `src/host/sessions.ts` and forbidden in every other `src/**` path

#### Scenario: Guest projection alone never moves the card

- **WHEN** the guest receives `activity: 'idle'` with `outcome: 'completed'` for a running card’s session and no `board-changed` has arrived
- **THEN** the guest applies no board command and the card stays in its column

### Requirement: Triage detail section on panel and page

When `section.card-detail` is painted in view mode for a card with `columnId === 'triage'`, `SurfaceRenderer` MUST mount `section.card-triage` after `div.card-detail-description` (description comes early in detail) and after `section.card-session` when present, containing buttons labeled `Specify` and `Decompose`, optional error or notice text, and minimal `.card-triage*` styling. While triage busy is set for that `cardId`, both buttons MUST be disabled. Handlers MUST call `onSpecifyTriageCard(cardId)` and `onDecomposeTriageCard(cardId)` from `boardReady`. For non-triage columns `section.card-triage` MUST NOT exist.

#### Scenario: Triage section mounts only in triage column

- **WHEN** detail opens card `x` in `triage`
- **THEN** `section.card-triage` exists with both buttons

#### Scenario: Todo detail omits triage section

- **WHEN** detail opens card `y` in `todo`
- **THEN** `section.card-triage` is not in the DOM

### Requirement: Manifest sessionControl and service sessions.start purity

`package.json` MUST declare `contributes.sessionControl: { content: true, answers: true }` and `contributes.sessionEvents: { events: ['turn-finished', 'turn-failed', 'permission-asked', 'question-asked'], content: true }` while keeping `capabilities` as `['sessions', 'prompt', 'model']`. Guest HostClient session APIs (`startSession`, `openSession`, `listSessions`, `onSessions`) MUST remain only in `src/host/sessions.ts`. Service-host `sessions.start` MAY appear only under `src/service/**`. `host.generate` purity and the ban on `listProjects`/`listWorktrees` remain unchanged.

#### Scenario: Source purity allows service sessions.start

- **WHEN** `src/` is scanned for session start call sites
- **THEN** guest `startSession` matches only `src/host/sessions.ts` and service `sessions.start` matches only under `src/service/`

#### Scenario: Manifest declares sessionControl with content and sessionEvents

- **WHEN** `package.json` `openchamber.contributes` is read
- **THEN** `sessionControl` equals `{ content: true, answers: true }`, `sessionEvents` equals `{ events: ['turn-finished','turn-failed','permission-asked','question-asked'], content: true }`, and `capabilities` equals `['sessions','prompt','model']`

### Requirement: Dual-surface selection checkboxes

Panel and full-page board surfaces MUST each mount a selection checkbox on every painted card from `visibleCardsInColumn`. Checkboxes MUST use the same selection set and bulk bar module on both surfaces.

#### Scenario: Page and panel both expose checkbox

- **WHEN** the same board is shown on panel and page
- **THEN** each visible painted card on either surface has a selection checkbox

---

### Requirement: Interactive control inventory includes bulk controls

The `board-columns` interactive control inventory MUST document selection checkboxes on cards and bulk-bar controls: Clear, change status, archive, change project, delete. Inventory entries MUST note `stopPropagation` on checkboxes.

#### Scenario: Inventory lists checkbox and bar actions

- **WHEN** the board-columns spec control inventory is read after kanban-19
- **THEN** it names checkboxes and the bulk bar action set

### Requirement: Interactive control inventory includes attachment controls

The `board-columns` interactive control inventory MUST document dual-surface attachment controls in card detail: Add attachment, Remove attachment (per id), and download/open when offered, plus the board settings `maxAttachmentBytes` field. Inventory MUST note that attachment controls appear only in view mode under `section.card-attachments` and that edit mode omits them.

#### Scenario: Inventory lists attachment actions

- **WHEN** the board-columns spec control inventory is read after kanban-20
- **THEN** it names Add/Remove/download attachment controls and the `maxAttachmentBytes` settings field

---

### Requirement: Dual-surface attachment mounts

Panel and full-page board surfaces MUST each mount `section.card-attachments` behavior from `card-attachments` / `card-editing` when a card detail is open in view mode.

#### Scenario: Page and panel both expose attachment section

- **WHEN** the same card with attachments is opened on panel and on page
- **THEN** each surface mounts `section.card-attachments`

### Requirement: Interactive inventory unchanged for idempotency key

This slice MUST NOT add an idempotency key control to the column create form on panel or page. The living interactive control inventory for create remains Title / Create / Cancel only. Dual-surface create behavior for humans is otherwise unchanged.

#### Scenario: No new create-form control

- **WHEN** the panel and page interactive create-form controls are inventoried
- **THEN** no idempotency key input, button, or label is present

### Requirement: Column inventory unchanged by tenant filter

The eight living columns and their titles MUST remain unchanged. The filter bar MUST gain the tenant select without adding or removing columns. Empty-board create `+` buttons MUST still follow `visibleColumns` (7 default, 8 with show archived).

#### Scenario: Columns unchanged when tenant filter set

- **WHEN** `filters.tenant` is `''` on an empty board
- **THEN** `visibleColumns` still returns the living seven columns `triage`..`done`

### Requirement: Columns unchanged by runtime pin

Runtime pin MUST NOT add, remove, or rename board columns. Column inventory and empty-board column headers remain the living eight statuses.

#### Scenario: Empty board still eight columns

- **WHEN** an empty board renders after this slice
- **THEN** the eight living columns are present and no new column appears for skills or model

### Requirement: Goal loop does not change column inventory

Column ids and order MUST remain the living eight statuses. Guest model calls for goal judge MUST go only through `src/host/generate.ts` (same purity rule as triage).

#### Scenario: Columns unchanged

- **WHEN** the board renders after goal-loop is implemented
- **THEN** columns are still triage, todo, ready, running, blocked, review, done, archived in that order

### Requirement: Interactive inventory uses settings dialog opener

Empty-board and detail interactive-control inventories that previously counted Auto-decompose and Save dispatcher settings inside `details.board-settings` MUST instead count the Board settings chrome opener (and, when the settings dialog is open for a scenario that opens it, the controls inside that dialog). Gate prompts (`div.card-complete-prompt`, `div.card-block-prompt`, `div.card-review-prompt`) MUST be allowed under `dialog.board-chrome-dialog` and MUST NOT be required under `div.board-column-header`.

#### Scenario: Block prompt not under column header

- **WHEN** a block prompt is open
- **THEN** `div.card-block-prompt` is not under `div.board-column-header` and lives under a chrome dialog

#### Scenario: Settings opener replaces in-flow settings switches in base inventory

- **WHEN** an empty unfiltered board is painted with settings closed
- **THEN** base filter chrome includes a Board settings opener and does not require Auto-decompose or Save dispatcher settings as in-flow siblings of Search

### Requirement: Empty column exposes text in the DOM

A column with no visible cards MUST include a DOM element inside `div.board-cards` whose text is `No cards. Drag one here or press +`. That element MUST be in the accessibility tree. The empty state MUST NOT depend on a CSS `::before` content string alone. The stylesheet MUST NOT also put that same sentence in `::before` content.

#### Scenario: Empty column is readable without CSS content

- **WHEN** a visible column has no cards
- **THEN** `div.board-cards` contains an element with text `No cards. Drag one here or press +` and that text is not only a `::before` rule

#### Scenario: Populated column omits the empty text

- **WHEN** a column has at least one visible card
- **THEN** that empty-state text is not shown in the column

### Requirement: Empty column acknowledges active filters

When a column has no visible cards because board filters hide cards that exist in that column, the empty-column node MUST state that filters hide cards and MUST offer a way to clear filters (or activate Clear filters). It MUST NOT invite creating a card as the only explanation when filters are the reason the column looks empty.

#### Scenario: Filtered empty column copy

- **WHEN** a column has cards that filters hide and the column list is empty
- **THEN** the empty message says filters hide cards and does not only say to drag or press +

#### Scenario: Unfiltered empty still invites create

- **WHEN** a column truly has no cards and no filters are active
- **THEN** the empty message may invite drag or press +

### Requirement: Column inventory unchanged by placement gate

Placement MUST NOT add, remove, rename, or reorder the eight columns. Empty headings stay the living set. Only the card Move control's options change, and they MUST follow `column-placement`.

#### Scenario: Empty board columns stay

- **WHEN** an empty board is painted after this change
- **THEN** the visible columns are still Triage through Done, plus Archived when that filter is on

#### Scenario: Move options are not a new column

- **WHEN** a card's Move list contains only Triage
- **THEN** the board still paints the other columns

---

### Requirement: Column header hosts select-all when bulk chrome is on

When bulk card checkboxes are shown on the board, each painted `.board-column-header` MUST host the column select-all checkbox required by `bulk-card-actions` (class `board-column-select-all`) in addition to the existing column title, count, and `+` add control. The select-all control MUST NOT replace or remove the `+` button. When bulk checkboxes are not shown, the header MUST omit the select-all control.

#### Scenario: Header gains select-all only in bulk chrome

- **WHEN** select mode is on and the Ready column is painted
- **THEN** `.board-column-header` for Ready contains `input.board-column-select-all` and still contains the `+` add control

#### Scenario: Header omits select-all outside bulk chrome

- **WHEN** select mode is off and the selection set is empty
- **THEN** no `.board-column-select-all` is mounted in any column header

