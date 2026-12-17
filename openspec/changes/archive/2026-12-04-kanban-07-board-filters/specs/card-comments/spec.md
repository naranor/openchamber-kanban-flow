## MODIFIED Requirements

### Requirement: Domain comment and label functions

The domain MUST export `CommentAuthorKind`, `CardComment`, `AddCommentInput`, `SetUserLabelInput`, `addComment`, and `setUserLabel` from `src/domain/index.ts`. `CommentAuthorKind` MUST be `'human'`. `CardComment` MUST have `readonly` fields `author: string`, `authorKind: CommentAuthorKind`, `text: string`, and `createdAtIso: string`, and MUST have no `id` field. `TaskCard` MAY carry `readonly comments?: readonly CardComment[]`; the domain MUST never create a card with an empty `comments` array (`comments` is absent when empty or has at least one item). `BoardState` MAY carry `readonly userLabel?: string` and `readonly filters?: BoardFilters`. `addComment(board, input)` MUST take `input = { id, text, nowIso }` and MUST check, in this order: if `input.text.trim()` is empty it MUST throw `Comment text is required`; if no task has `input.id` it MUST throw `Card not found: <id>`; if `board.userLabel` is `undefined` or `board.userLabel.trim()` is empty it MUST throw `User label is not set`. Otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }`, preserving `board.filters` when defined (and omitting it when absent), where `tasks` has the same length and order as `board.tasks`, every other task is the same object reference, and only the matching task is replaced at the same index by `{ ...old, comments: [...(old.comments ?? []), { author: board.userLabel, authorKind: 'human', text: input.text, createdAtIso: input.nowIso }] }`. `addComment` MUST accept a card in any of the eight columns (`archived` included), MUST keep all other fields of the card (`updatedAtIso`, `columnId`, `priority`, `title`, and `description` included) unchanged, MUST store `input.text` as given without trimming (only the emptiness check trims), MUST read `author` exclusively from `board.userLabel` (never passed by the caller), and MUST preserve `board.userLabel`. `setUserLabel(board, input)` MUST take `input = { label }` and, when `input.label.trim()` is empty, MUST throw `User label is required`; otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, userLabel: input.label.trim() }` with the exact same `board.tasks` array reference, preserving `board.filters` when defined (and omitting it when absent). Setting an equal label again MUST succeed, and `setUserLabel` MUST NOT rewrite the `author` of existing comments. `addComment` and `setUserLabel` MUST NOT mutate their input board or input argument, also when they throw. `addComment` and `setUserLabel` MUST NOT impose a limit on label length, comment length, or number of comments per card.

#### Scenario: Add a comment

- **WHEN** `addComment` runs on a board with card `a` (no comments), `userLabel` `'Ann'`, and `filters` `{ search: 'x' }`, with `text: 'Hi'` and `nowIso: 'T'`
- **THEN** card `a` has `comments` equal to `[{ author: 'Ann', authorKind: 'human', text: 'Hi', createdAtIso: 'T' }]`, its `updatedAtIso`, `columnId`, `priority`, `title`, and `description` are unchanged, `board.userLabel` is kept as `'Ann'`, `board.filters` is kept as `{ search: 'x' }`, and `columns` equals `BOARD_COLUMNS`

#### Scenario: Second comment goes last

- **WHEN** card `a` already has one comment and `addComment` adds a second comment on index 1 of three tasks
- **THEN** the new comment is appended after the first, `tasks` keeps length 3 and the same index for `a`, and tasks 0 and 2 are the same objects as in the input board

#### Scenario: Check order of addComment

- **WHEN** `addComment` runs (1) with blank text, missing id, and unset `userLabel`, (2) with text `'x'`, missing id, and unset `userLabel`, (3) with text `'x'`, existing id `'a'`, and unset `userLabel`, and (4) with text `'x'`, existing id `'a'`, and `userLabel: '  '`
- **THEN** the thrown messages are `Comment text is required`, `Card not found: <id>`, `User label is not set`, and `User label is not set`

#### Scenario: Comment on any column

- **WHEN** `addComment` runs for a card in each of the eight columns, `archived` included
- **THEN** the comment is appended in each case and the card stays in its column

#### Scenario: Text is stored as given

- **WHEN** `addComment` runs with `'  a\nb  '` and then with `'   '`
- **THEN** the first stores `'  a\nb  '` verbatim and the second throws `Comment text is required`

#### Scenario: Set user label

- **WHEN** `setUserLabel` runs on a board with `label: '  Ann  '` and `filters` `{ showArchived: true }`, and then runs again with `label: 'Ann'`
- **THEN** both succeed, `userLabel` is `'Ann'`, `tasks` is the exact same array reference, `filters` is preserved, and `columns` equals `BOARD_COLUMNS`

#### Scenario: Setting an empty label rejects

- **WHEN** `setUserLabel` runs with `""`, `"   "`, or `"\t\n"`
- **THEN** it throws `User label is required`

#### Scenario: Existing comments keep their author

- **WHEN** card `a` has a comment with `author` `'Ann'` and `setUserLabel` sets `'Bob'`
- **THEN** the existing comment keeps `author` `'Ann'`

#### Scenario: Input board is not mutated

- **WHEN** `addComment` succeeds and throws for each error, and `setUserLabel` succeeds and throws
- **THEN** the input board and input objects are deep-equal to their copies taken before each call

#### Scenario: No domain limit

- **WHEN** `addComment` receives a 100000-character comment text and `setUserLabel` receives a long label
- **THEN** both succeed at the domain level without truncation (the only limit is the serialized board byte limit in `saveBoard`)
