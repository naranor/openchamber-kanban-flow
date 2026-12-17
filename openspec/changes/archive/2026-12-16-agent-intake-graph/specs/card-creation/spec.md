## MODIFIED Requirements

### Requirement: Domain function createCard

The domain module and the domain barrel MUST export `createCard(board, input)` with `input = { id: string, title: string, columnId: ColumnId, nowIso: string, idempotencyKey?: string, description?: string, priority?: number | null, assigneeProjectId?: string | null, agentPlacement?: true }`. It MUST return a new `BoardState` and MUST NOT mutate `board` or any of its tasks. It MUST NOT read the clock and MUST NOT generate an id. The checks MUST run in this order. If `input.title.trim()` is empty it MUST throw `Card title is required`. If `input.columnId` is not one of the eight column ids at run time it MUST throw `Unknown column: <columnId>`. If a task with `input.id` already exists it MUST throw `Card id already exists: <id>`. Parent id checks, when `parentIds` is present, keep their living messages and run before agent column policy. Otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, tasks, idempotencyKeys? }`, preserving `board.userLabel`, `board.filters`, and existing `idempotencyKeys` when defined (and omitting them when absent), where `tasks` is the new card followed by every previous task in the previous order. When `input.idempotencyKey` is present and non-empty after `trim()`, the returned board MUST include a null-prototype own-key map with `trimmedKey → input.id`, preserving other prior entries and replacing a prior entry for that trimmed key. When the key is absent or blank after trim, the returned board MUST leave `idempotencyKeys` exactly as on the input board (including absent). A minimal input that sets only `id`, `title`, `columnId`, and `nowIso` MUST produce a card `{ id, title: input.title.trim(), description: '', columnId, createdAtIso: nowIso, updatedAtIso: nowIso }` and MUST omit `priority` and `assigneeProjectId` (the idempotency key MUST NOT be stored on the card). Other living optional create fields, when present, keep their existing specs. `columns` MUST equal `BOARD_COLUMNS`. Keyed **hits** are handled by `applyBoardCommand` / the service and MUST NOT be implemented by calling this mutating `createCard` on a hit.

When `description` is present it MUST be stored verbatim, including blank. When it is absent the stored description MUST be `''`. When `priority` is absent or `null` the card MUST omit `priority`. When `priority` is an integer number it MUST be stored, with `-0` stored as `0`. When `priority` is any other number it MUST throw `Priority must be an integer`. When `assigneeProjectId` is a string whose trim is empty it MUST throw `Project id is required`, unless an earlier agent-ready check already threw. When it is a non-blank string it MUST be stored as given. When it is absent or `null` the card MUST omit `assigneeProjectId`.

When `agentPlacement` is `true`, after the checks above, `columnId` `running` MUST throw `Cannot create a card in running`, `done` MUST throw `Use kanban_complete to move a card to done`, and `review` MUST throw `Use kanban_request_review to move a card to review`. `ready` MUST throw `Project is required to create a ready card` when `assigneeProjectId` is absent, `null`, or blank after trim. `ready` with an open accepted parent MUST throw `Cannot create a ready card while direct parents are open: ` plus each open parent as `"<title>" (<id>)` joined with `, `, and MUST NOT store the card as `todo`. When `agentPlacement` is not `true`, a requested `ready` card with an open accepted parent MUST be stored as `todo` (living demotion) and MUST NOT throw for that reason.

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

- **WHEN** `createCard` runs on a board with `userLabel` `'Ann'` and `filters` `{ search: 'x' }`
- **THEN** the returned board has `userLabel` `'Ann'` and `filters` `{ search: 'x' }`
- **WHEN** `createCard` runs on a board without `userLabel` or `filters`
- **THEN** the returned board has neither key

#### Scenario: Keyed miss records map entry

- **WHEN** `createCard` runs with `idempotencyKey: "  k1  "` and `input.id` `c`
- **THEN** the returned board map own entry `k1` equals `c` and the card itself has no idempotency field

#### Scenario: Unkeyed create preserves existing map

- **WHEN** the input board already has `idempotencyKeys` own entry `k0 → old` and `createCard` runs without a key
- **THEN** the returned board still has `k0 → old`

#### Scenario: Description and priority are stored when provided

- **WHEN** `createCard` runs with `description` `  keep  ` and `priority` `2` on column `todo`
- **THEN** the card description is `  keep  ` and `priority` is `2`

#### Scenario: Agent ready without a project is rejected

- **WHEN** `createCard` runs with `agentPlacement: true`, `columnId` `ready`, and no `assigneeProjectId`
- **THEN** it throws `Project is required to create a ready card` and the board is unchanged

#### Scenario: Agent ready with an open parent is rejected

- **WHEN** `createCard` runs with `agentPlacement: true`, `columnId` `ready`, a non-blank `assigneeProjectId`, and a parent whose column is `todo`
- **THEN** it throws `Cannot create a ready card while direct parents are open: ` including that parent’s title and id, and the board is unchanged

#### Scenario: Human ready with an open parent still demotes

- **WHEN** `createCard` runs without `agentPlacement`, `columnId` `ready`, and a parent whose column is `todo`
- **THEN** the new card’s `columnId` is `todo`

#### Scenario: Agent cannot create running, done, or review

- **WHEN** `createCard` runs with `agentPlacement: true` and `columnId` `running`, then `done`, then `review`
- **THEN** the errors are `Cannot create a card in running`, `Use kanban_complete to move a card to done`, and `Use kanban_request_review to move a card to review`, and the board is unchanged after each call
