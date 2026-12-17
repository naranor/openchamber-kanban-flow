## ADDED Requirements

### Requirement: Optional idempotency key on create wire and replay

Guest/plugin create wire MUST allow optional `idempotencyKey` beside `title` and `columnId` and MUST still omit guest `id` and `nowIso`. Missing field, JSON `null`, or a string empty after `trim()` MUST mean an absent key (ordinary create: new id every time). Any other non-string key value MUST be rejected by the service as `Invalid apply wire` before domain. A present key MUST be stored and compared as `trim()` with case preserved (`Ab` is not equal to `ab`). This slice MUST NOT install a length or alphabet cap on keys.

Every successful service `createCard` response MUST include top-level `cardId` naming the created or existing card. The guest create form MUST remain title-only with no idempotency control. `onCreateCard(columnId, title)` MUST omit `idempotencyKey` from apply input.

`applyBoardCommand` for keyed create when the trimmed key maps to an id present in `tasks` MUST return `{ board, events: [] }` without calling `createCard` and without appending `card.created`. HTTP replay MUST use the full catalog journal plus that `cardId`, not the empty domain delta.

Internal triage decompose child creates MUST omit `idempotencyKey`. A replay MUST NOT re-trigger auto-decompose: historical `card.created` in the returned journal MUST NOT be treated as a new create.

#### Scenario: First keyed create records mapping and cardId

- **WHEN** `POST /v1/apply` createCard runs with non-blank trimmed `idempotencyKey` `k1`, title `Alpha`, and column `todo` on board `default`
- **THEN** the response is 200 with top-level `cardId` equal to the new card id, the board has one new task with title `Alpha`, `idempotencyKeys` own entry `k1` equals that id, and one `card.created` is appended

#### Scenario: Replay returns same current card without second create

- **WHEN** key `k1` already maps to card `c1` with title `Alpha` and column `todo`, an unkeyed card `c2` was created later, and `c1` was then edited to title `AlphaEdited`, and a second createCard uses key `k1` with title `Beta` and column `ready`
- **THEN** the 200 body `cardId` is `c1` (not `c2`), `board.tasks` still contains both cards with `c1.title` equal to `AlphaEdited` and `c1.columnId` equal to `todo`, task count is unchanged, no new `card.created` is appended, catalog bytes are unchanged, and `kanban-flow.board-changed` is not emitted

#### Scenario: Trimmed key matches stored key

- **WHEN** a card was created with key `k1` and a later create sends `idempotencyKey: "  k1  "`
- **THEN** the response `cardId` is the original card and the map key remains exactly `k1`

#### Scenario: Case-sensitive keys are distinct

- **WHEN** create runs with key `Ab` then create runs with key `ab` on the same board
- **THEN** two distinct cards exist and the map has both `Ab` and `ab`

#### Scenario: Absent blank and null key create ordinarily

- **WHEN** create runs with missing key
- **THEN** a new card id is allocated
- **WHEN** create runs with `idempotencyKey: null`
- **THEN** a distinct new card id is allocated
- **WHEN** create runs twice with `idempotencyKey: "  "`
- **THEN** two distinct card ids are allocated and the map gains no entry for a blank key

#### Scenario: Empty title rejects before key lookup even when mapped

- **WHEN** key `k1` already maps to an existing card and create runs with `idempotencyKey: "k1"` and blank trimmed title
- **THEN** the response is 400 with message `Card title is required`, the board and map are unchanged, and the body is not a successful card return

#### Scenario: Unknown column rejects before key lookup even when mapped

- **WHEN** key `k1` already maps to an existing card and create runs with `idempotencyKey: "k1"`, non-empty title, and `columnId: "backlog"`
- **THEN** the response is 400 with message `Unknown column: backlog`, the board and map are unchanged, and the existing card is not returned as success

#### Scenario: Guest form omits the key control

- **WHEN** the panel and page create form markup is inspected
- **THEN** there is no idempotency key field; only the living Title / Create / Cancel controls appear

---

## MODIFIED Requirements

### Requirement: Domain function createCard

The domain module and the domain barrel MUST export `createCard(board, input)` with `input = { id: string, title: string, columnId: ColumnId, nowIso: string, idempotencyKey?: string }`. It MUST return a new `BoardState` and MUST NOT mutate `board` or any of its tasks. It MUST NOT read the clock and MUST NOT generate an id. The checks MUST run in this order. If `input.title.trim()` is empty it MUST throw `Card title is required`. If `input.columnId` is not one of the eight column ids at run time it MUST throw `Unknown column: <columnId>`. If a task with `input.id` already exists it MUST throw `Card id already exists: <id>`. Otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, tasks, idempotencyKeys? }`, preserving `board.userLabel`, `board.filters`, and existing `idempotencyKeys` when defined (and omitting them when absent), where `tasks` is the new card followed by every previous task in the previous order. When `input.idempotencyKey` is present and non-empty after `trim()`, the returned board MUST include a null-prototype own-key map with `trimmedKey → input.id`, preserving other prior entries and replacing a prior entry for that trimmed key. When the key is absent or blank after trim, the returned board MUST leave `idempotencyKeys` exactly as on the input board (including absent). The new card MUST be `{ id, title: input.title.trim(), description: '', columnId, createdAtIso: nowIso, updatedAtIso: nowIso }` and MUST have no other field (the idempotency key MUST NOT be stored on the card). `columns` MUST equal `BOARD_COLUMNS`. Keyed **hits** are handled by `applyBoardCommand` / the service and MUST NOT be implemented by calling this mutating `createCard` on a hit.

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

### Requirement: Create into ready enqueues dispatcher wake

Creating a card directly into `ready` MUST enqueue a claim+stale dispatcher pass for that `boardSlug` after the successful apply write/emit. A keyed **replay** create MUST NOT enqueue any dispatcher pass even when the existing card’s column is `ready` or the request names `ready`.

#### Scenario: Create ready wakes claim pass

- **WHEN** a non-replay `createCard` inserts a new card into `ready` on a board with `maxConcurrentRunning` set and free capacity
- **THEN** a claim+stale pass is enqueued for that board

#### Scenario: Replay create into ready does not wake

- **WHEN** key `k1` already maps to a card in `ready` and a keyed replay create requests `columnId: "ready"`
- **THEN** no claim or stale dispatcher pass is enqueued for that apply
