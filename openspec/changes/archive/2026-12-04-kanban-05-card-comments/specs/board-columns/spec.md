## MODIFIED Requirements

### Requirement: Empty board document

`ColumnId` MUST be exactly `triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done`, and `archived`. The domain MUST expose `BOARD_COLUMNS` in that order with titles Triage, To Do, Ready, Running, Blocked, Review, Done, and Archived. `createEmptyBoard()` MUST return `{ columns: BOARD_COLUMNS, tasks: [] }` without a `userLabel` key. `TaskCard` MUST keep the fields `id`, `title`, `description`, `columnId`, `createdAtIso`, and `updatedAtIso`, MAY carry the optional integer `priority` and the optional non-empty array `comments?: readonly CardComment[]` (never an empty array from domain functions), and MUST NOT add a `status` field. `BoardState` MAY carry the optional `userLabel?: string`. `moveTaskToColumn` MUST be deleted from the domain module, and the domain barrel MUST NOT export it.

#### Scenario: Empty document

- **WHEN** `createEmptyBoard()` is called
- **THEN** `columns` equals `BOARD_COLUMNS` in the order above, `tasks` is an empty array, and `userLabel` is absent

#### Scenario: Drag helper is gone

- **WHEN** the domain module and the domain barrel are imported
- **THEN** `moveTaskToColumn` is neither declared in the domain module nor exported from the barrel

### Requirement: Board storage load

`BOARD_STORAGE_KEY` MUST be exported from the store barrel and MUST equal `kanban-flow.board`. `createHostBoardRepository` MUST call `storage.get` with that key only, so the scope stays instance. `deserializeBoardState(undefined)` MUST return `createEmptyBoard()` and MUST NOT write storage. A missing key MUST stay missing. `deserializeBoardState` MUST check, in order: `undefined` -> `createEmptyBoard()`; a stored `null`, a non-object, or an object without a `tasks` array -> throw `Invalid board payload in storage`; every task element in `tasks` in array order; then top-level `userLabel`. For each task element: an element that is `null`, an array, or not a plain object MUST throw `Invalid task record: expected object`; an object whose `id`, `title`, `description`, `createdAtIso`, or `updatedAtIso` is not a string, or whose `columnId` is outside the eight ids, or that has a `priority` key whose value is not an integer number, MUST throw `Invalid task record: malformed fields`. When a task has a `comments` key, it MUST be a non-empty array of plain objects whose `author`, `text`, and `createdAtIso` are strings, whose `author.trim()` and `text.trim()` are non-empty, and whose `authorKind` is `'human'`; any other value (`null`, `[]`, a non-array, a non-object element, blank `author` or `text`, or a missing or non-`'human'` `authorKind`) MUST throw `Invalid task record: malformed fields`. Extra keys on a comment object MUST be ignored and omitted from the returned `CardComment`. When the board payload has a `userLabel` key, it MUST be a string with a non-empty `trim()`, returned as stored without re-trimming; `null`, empty/whitespace strings, or non-strings MUST throw `Invalid board payload in storage`. `backlog` and `in_progress` MUST be that malformed task case and MUST NOT be rewritten. A payload whose `tasks` array is empty and has no `userLabel` key MUST yield `createEmptyBoard()`; when it has a valid `userLabel` it MUST return `{ columns: BOARD_COLUMNS, tasks: [], userLabel }`. When a board has a `userLabel` key, `deserializeBoardState` validates every task element first and then `userLabel`, so a payload with both errors throws the task error first. A payload of valid task records MUST return task records equal to the validated input records (with each comment reduced to `author`, `authorKind`, `text`, and `createdAtIso`), `columns` equal to `BOARD_COLUMNS`, and `userLabel` only when present. Load MUST ignore a JSON `columns` field. `serializeBoardState` MUST omit `columns`, MUST keep the JSON key `columnId`, MUST write `comments` on a task only when defined and non-empty (an empty `comments: []` MUST be omitted), and MUST write `userLabel` at the top level only when defined, with top-level keys `tasks` then `userLabel`, task keys `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, and comment keys `author`, `authorKind`, `text`, `createdAtIso`. Loading MUST NOT write storage. `saveBoard` MUST serialize with `serializeBoardState(state)`. When `new TextEncoder().encode(JSON.stringify(value)).length` of that value is greater than `GUEST_STORAGE_VALUE_BYTES` it MUST reject with `Board is too large for host storage: <bytes> bytes, limit <limit>` and MUST NOT call `storage.set`. Otherwise it MUST write the value through `storage.set`. The only caller of `saveBoard` MUST be the shared persist function of the create, edit, move, comment, and user-label commands in `src/ui/boardReady.ts`, which MUST contain exactly one `saveBoard(` call. `src/panel.ts`, `src/page.ts`, and `SurfaceRenderer` MUST NOT call `saveBoard`, `storage.set`, `storage.delete`, or `storage.get`. No code MUST call `storage.delete`. This slice MUST NOT create an event-log key. Load and `deserializeBoardState` MUST NOT reject a payload because of its byte length.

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

- **WHEN** a slice-4 payload without `comments` and `userLabel` whose keys are in canonical serialization order is loaded and serialized
- **THEN** `JSON.stringify(serializeBoardState(deserializeBoardState(raw)))` equals `JSON.stringify(raw)`, and load makes no write call

#### Scenario: Comments and label round trip

- **WHEN** a raw payload with `userLabel` `' Ann '` and a card with two comments (including an unknown key `x` on a stored comment) is deserialized and then serialized
- **THEN** the two comments round-trip in order without `x`, `userLabel` is `' Ann '` verbatim, the serialized JSON keys appear in canonical order (`tasks`, `userLabel`; `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`; `author`, `authorKind`, `text`, `createdAtIso`), and a task with `comments: []` serializes without the `comments` key

#### Scenario: Malformed comments

- **WHEN** a task has `comments` equal to `null`, `[]`, `{}`, `[null]`, `[[]]`, an object with numeric `text`, a numeric `author`, a missing `createdAtIso`, a numeric `createdAtIso`, an all-whitespace `author` (`"   "`), an all-whitespace `text` (`"   "`), a missing `authorKind`, `authorKind: 'agent'`, or `authorKind: 'Human'`
- **THEN** deserialization throws `Invalid task record: malformed fields`

#### Scenario: Malformed user label and check order

- **WHEN** the payload has `userLabel` equal to `null`, `""`, `"  "`, or `42`
- **THEN** deserialization throws `Invalid board payload in storage`
- **WHEN** a payload has both a malformed task and a malformed `userLabel`
- **THEN** deserialization throws the task error first

### Requirement: All columns stay on one row

`panel/style.css` MUST set `.board-columns` to `display: flex`, `flex-wrap: nowrap`, and `overflow-x: auto`. `panel/index.html` and `panel/page.html` MUST keep their link to that stylesheet. On the panel and on the page, when `.board-columns` has `clientWidth` smaller than its `scrollWidth`, all eight columns MUST stay in one row and the row MUST scroll on the x-axis. The renderer MUST mount, besides headings, only `div.board-card` nodes (each with `role="button"` and `draggable="true"`), one `+` button per column header, the create form (its field, `Create`, and `Cancel`), the card detail panel (its title, priority, and description views, its three edit fields, the buttons `Edit`, `Close`, `Save`, and `Cancel`, in view mode `div.card-detail-move` with one `Move to <Column title>` button for every other column, and in view mode `section.card-comments` with its comment feed and either the `Your name` field with `Save name` and optional `Cancel`, or `Change name`, the `Comment` field, and `Send`), and the move prompt `section.card-move` (its text, its error, and the buttons `Move` and `Cancel`). It MUST mount no drag handle (a card is draggable as a whole), no status menu (no `[role="menu"]`, no `select`, and no popup list of columns; the `Move to <Column title>` buttons of `div.card-detail-move` are the only status control), and no filter control. The `archived` column MUST be included. The manifest MUST gain no capability.

#### Scenario: Narrow width

- **WHEN** `.board-columns` has `clientWidth` smaller than `scrollWidth` on the panel and on the page
- **THEN** all eight columns remain in one row, `flex-wrap` is `nowrap`, and the row scrolls on the x-axis

#### Scenario: No controls

- **WHEN** the empty board is painted
- **THEN** no drag handle, status menu, filter control, or comment control is mounted, and the only buttons are the eight `+` buttons

#### Scenario: Only the allowed controls

- **WHEN** a board with cards (and unset `userLabel`), one open create form, one open detail panel in view mode, and one shown move prompt is painted
- **THEN** the buttons are the eight `+` buttons, `Create` and `Cancel` inside `div.board-card-form`, `Edit` and `Close` inside `div.card-detail-actions`, the seven `Move to <Column title>` buttons inside `div.card-detail-move`, `Save name` inside `section.card-comments`, and `Move` and `Cancel` inside `section.card-move` (22 buttons total), every card node has `role="button"` and `draggable="true"`, and no drag handle, `[role="menu"]`, `select`, or filter control is mounted
- **WHEN** the board has `userLabel` set in the same state
- **THEN** `section.card-comments` holds `Change name` and `Send` (23 buttons total)
- **WHEN** the panel is in edit mode
- **THEN** the buttons inside `section.card-detail` are `Save` and `Cancel` and neither `div.card-detail-move` nor `section.card-comments` exists

#### Scenario: Style rules stay

- **WHEN** `panel/style.css` is read
- **THEN** it contains the three `.board-columns` declarations above, defines `--board-column-width` and `--board-gap`, sets `.board-column` to `flex: 0 0 var(--board-column-width)`, and the manifest has no `capabilities`
