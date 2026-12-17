## MODIFIED Requirements

### Requirement: Domain comment and label functions

The domain MUST export `CommentAuthorKind`, `CardComment`, `AddCommentInput`, `AddAgentCommentInput`, `SetUserLabelInput`, `addComment`, `addAgentComment`, and `setUserLabel` from `src/domain/index.ts`. `CommentAuthorKind` MUST be `'human' | 'agent'`. `CardComment` MUST have `readonly` fields `author: string`, `authorKind: CommentAuthorKind`, `text: string`, and `createdAtIso: string`, and MUST have no `id` field. `TaskCard` MAY carry `readonly comments?: readonly CardComment[]`; the domain MUST never create a card with an empty `comments` array (`comments` is absent when empty or has at least one item). `BoardState` MAY carry `readonly userLabel?: string` and `readonly filters?: BoardFilters`. `addComment(board, input)` MUST take `input = { id, text, nowIso }` and MUST check, in this order: if `input.text.trim()` is empty it MUST throw `Comment text is required`; if no task has `input.id` it MUST throw `Card not found: <id>`; if `board.userLabel` is `undefined` or `board.userLabel.trim()` is empty it MUST throw `User label is not set`. Otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }`, preserving `board.filters` when defined (and omitting it when absent), where `tasks` has the same length and order as `board.tasks`, every other task is the same object reference, and only the matching task is replaced at the same index by `{ ...old, comments: [...(old.comments ?? []), { author: board.userLabel, authorKind: 'human', text: input.text, createdAtIso: input.nowIso }] }`. `addComment` MUST accept a card in any of the eight columns (`archived` included), MUST keep all other fields of the card unchanged, MUST store `input.text` as given without trimming (only the emptiness check trims), MUST read `author` exclusively from `board.userLabel`, and MUST preserve `board.userLabel`.

`addAgentComment(board, input)` MUST take `input = { id, author, text, nowIso }` and MUST check, in this order: if `input.author.trim()` is empty it MUST throw `Comment author is required`; if `input.text.trim()` is empty it MUST throw `Comment text is required`; if no task has `input.id` it MUST throw `Card not found: <id>`. Otherwise it MUST append `{ author: input.author, authorKind: 'agent', text: input.text, createdAtIso: input.nowIso }` without changing `updatedAtIso` or `columnId`, preserving `board.userLabel` and `board.filters` when defined.

`setUserLabel(board, input)` MUST take `input = { label }` and, when `input.label.trim()` is empty, MUST throw `User label is required`; otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, userLabel: input.label.trim() }` with the exact same `board.tasks` array reference, preserving `board.filters` when defined (and omitting it when absent). Setting an equal label again MUST succeed, and `setUserLabel` MUST NOT rewrite the `author` of existing comments. `addComment`, `addAgentComment`, and `setUserLabel` MUST NOT mutate their input board or input argument, also when they throw. `addComment`, `addAgentComment`, and `setUserLabel` MUST NOT impose a limit on label length, comment length, or number of comments per card.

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
- **THEN** both succeed at the domain level without truncation (the service installs no document size cap in slice 11; guest `saveBoard` 64 KiB guard applies only to migration courier and repository tests per `board-persistence`)

---

### Requirement: Comment and label commands

`BoardHandlers` MUST include `onAddComment(cardId: string, text: string): Promise<BoardState>` and `onSetUserLabel(label: string): Promise<BoardState>`. In `src/ui/boardReady.ts`, both commands MUST run through the same private `applyAndSave` function as create, edit, and move: on each call, wait behind the per-surface queue `tail`, reject with `Host is not ready` if `latestHost` is unset, `POST /v1/apply` with `{ type: 'addComment', input: { id: cardId, text } }` or `{ type: 'setUserLabel', input: { label } }` (no guest `nowIso`; service injects `nowIso` for logged commands), and after apply resolves, when `host === latestHost` increase the load token by one and call `renderer.setEvents(nextEvents)` when present; in every case `applyAndSave` MUST resolve `outcome.board`. Every throw MUST reject with that same error, MUST NOT change the load token or update `renderer.setEvents` on failure, and MUST NOT stop later queued commands. Both commands MUST persist `card.commented` (`onAddComment`, human event without `authorKind`) or `board.user_label_set` (`onSetUserLabel`) through the service document. Agent comments MUST use `addAgentComment` only via plugin/service, not guest `onAddComment`. After migrate, guest MUST NOT read or write `kanban-flow.board` / `kanban-flow.events` for live SoT. Both the panel and the page MUST expose both commands; open guests reload on `kanban-flow.board-changed` per `board-service`.

#### Scenario: Add comment command writes once

- **WHEN** the service document holds a board with card `a` and `userLabel` `'Ann'` and `onAddComment('a', 'Hi')` runs with service-injected clock `'2026-12-04T05:00:00.000Z'`
- **THEN** `POST /v1/apply` runs once, appending `{ kind: 'card.commented', cardId: 'a', author: 'Ann', timestamp: '2026-12-04T05:00:00.000Z' }` without `authorKind` and board state with the appended comment on `a`, updates `renderer.setEvents`, and resolves that board

#### Scenario: Set user label command writes once

- **WHEN** the service document holds a board with card `a` and `onSetUserLabel('  Ann  ')` runs with service-injected clock `'2026-12-04T05:00:00.000Z'`
- **THEN** `POST /v1/apply` runs once, appending `{ kind: 'board.user_label_set', userLabel: 'Ann', timestamp: '2026-12-04T05:00:00.000Z' }` and board state with `userLabel` `'Ann'`, updates `renderer.setEvents`, and resolves that board

#### Scenario: Command failures do not write

- **WHEN** apply rejects with `e`, or `text` is blank, or `cardId` is missing, or `userLabel` is unset on `onAddComment`, or `label` is blank on `onSetUserLabel`
- **THEN** the command rejects with that error, no successful apply occurs, and the load token is unchanged

#### Scenario: Write failure

- **WHEN** `POST /v1/apply` rejects with `e` on `onAddComment` or `onSetUserLabel`
- **THEN** the command rejects with `e` and the load token is unchanged

#### Scenario: Oversize comment is refused

- **WHEN** adding a comment or setting a label makes the service reject apply
- **THEN** the command rejects with the service error and no document mutation occurs

#### Scenario: Event log oversize

- **WHEN** `POST /v1/apply` rejects with a write failure while appending comment or label events
- **THEN** the command rejects with that service error, the document stays unchanged, and the load token is unchanged

#### Scenario: Earlier load does not overwrite a comment

- **WHEN** a load starts, then `onAddComment` succeeds, then the earlier load settles with the old board
- **THEN** the earlier load does not paint

#### Scenario: Comment and label commands share the queue

- **WHEN** `onSetUserLabel('Ann')` and `onAddComment('a', 'Hi')` are called before the first apply settles
- **THEN** applies run in queue order, and the service document holds `'Ann'`, the comment by `'Ann'`, `board.user_label_set`, and `card.commented`

#### Scenario: Rejection does not stop the queue

- **WHEN** `onAddComment('a', ' ')` rejects and `onSetUserLabel('Ann')` was queued right after
- **THEN** `onSetUserLabel('Ann')` still runs and applies successfully

#### Scenario: One save site and no storage in renderers

- **WHEN** `src/ui/boardReady.ts`, `src/panel.ts`, `src/page.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/cardEvents.ts`, and `src/ui/formatTime.ts` are read
- **THEN** `src/ui/boardReady.ts` contains exactly zero `saveBoard(` calls and none of the other five files contains `saveBoard`, `.get(`, `.set(`, or `.delete(`

#### Scenario: Both surfaces share storage

- **WHEN** the panel and the page each send one comment sequentially via `onAddComment` against the same service
- **THEN** the service document holds both comments and `card.commented` events in apply order

#### Scenario: Only the board key

- **WHEN** `onAddComment` and `onSetUserLabel` complete successfully
- **THEN** guest live mutations occur only via `host.serviceRequest` apply, and guest does not `storage.set` board/events keys after migrate

#### Scenario: Setting the same label still writes

- **WHEN** the document holds `userLabel` `'Ann'` and `onSetUserLabel('Ann')` runs
- **THEN** apply writes `board.user_label_set` and board state with `userLabel` `'Ann'`

#### Scenario: Commenting on a card deleted elsewhere fails without writing

- **WHEN** `onAddComment('a', 'Hi')` runs after card `a` was removed from the service document
- **THEN** the promise rejects with `Card not found: a` and no successful apply occurs

#### Scenario: Comment uses the label currently in storage

- **WHEN** the panel painted `userLabel` `'A'`, the service document was updated to `userLabel` `'B'` by another client, and `onAddComment('a', 'Hi')` runs after apply reads fresh board
- **THEN** the saved comment has `author` `'B'` and the appended `card.commented` event has `author` `'B'`

#### Scenario: Overlapping cross-surface commands follow last write

- **WHEN** the panel's `onAddComment` and the page's `onSetUserLabel` both apply through the service while the guest queues serialize per surface
- **THEN** the service document event log order matches service mutex apply order