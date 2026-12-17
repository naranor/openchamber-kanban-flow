## MODIFIED Requirements

### Requirement: Domain function createCard

The domain module and the domain barrel MUST export `createCard(board, input)` with `input = { id: string, title: string, columnId: ColumnId, nowIso: string }`. It MUST return a new `BoardState` and MUST NOT mutate `board` or any of its tasks. It MUST NOT read the clock and MUST NOT generate an id. The checks MUST run in this order. If `input.title.trim()` is empty it MUST throw `Card title is required`. If `input.columnId` is not one of the eight column ids at run time it MUST throw `Unknown column: <columnId>`. If a task with `input.id` already exists it MUST throw `Card id already exists: <id>`. Otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }`, preserving `board.userLabel` when defined (and omitting it when absent), where `tasks` is the new card followed by every previous task in the previous order. The new card MUST be `{ id, title: input.title.trim(), description: '', columnId, createdAtIso: nowIso, updatedAtIso: nowIso }` and MUST have no other field. `columns` MUST equal `BOARD_COLUMNS`.

#### Scenario: Card goes first

- **WHEN** `createCard` runs on a board whose `tasks` are `[a, b]` with `input.id` `c` and `columnId` `todo`
- **THEN** the result `tasks` ids are `c`, `a`, `b`, and the card `c` has exactly the keys `id`, `title`, `description`, `columnId`, `createdAtIso`, and `updatedAtIso`, `description` equal to the empty string, both timestamps equal to `nowIso`, and the result `columns` equals `BOARD_COLUMNS`

#### Scenario: Title is trimmed

- **WHEN** `input.title` is `"  Write spec  "`
- **THEN** the stored title is `Write spec`

#### Scenario: Blank title

- **WHEN** `input.title` is `""`, `"   "`, or a string of tabs and newlines
- **THEN** `createCard` throws `Card title is required`

#### Scenario: Unknown column

- **WHEN** `input.columnId` is `backlog` (passed through a cast)
- **THEN** `createCard` throws `Unknown column: backlog`

#### Scenario: Duplicate id

- **WHEN** a task with the same id exists
- **THEN** `createCard` throws `Card id already exists: <that id>`

#### Scenario: Check order

- **WHEN** the title is blank and the column is unknown
- **THEN** `createCard` throws `Card title is required`
- **WHEN** the title is not blank, the column is unknown, and the id is a duplicate
- **THEN** `createCard` throws `Unknown column: <columnId>`

#### Scenario: Input board is untouched

- **WHEN** `createCard` returns
- **THEN** the input board still has its original `tasks` array contents and length, and each original task is the same object with unchanged fields

#### Scenario: Throwing does not mutate

- **WHEN** `createCard` throws for any of the three reasons
- **THEN** the input board is unchanged

#### Scenario: Board user label is preserved

- **WHEN** `createCard` runs on a board with `userLabel` `'Ann'`
- **THEN** the returned board has `userLabel` `'Ann'`
- **WHEN** `createCard` runs on a board without `userLabel`
- **THEN** the returned board has no `userLabel` key
