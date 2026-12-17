## MODIFIED Requirements

### Requirement: Domain function moveCard

The domain MUST export `CONFIRMED_MOVE_COLUMNS`, `moveNeedsConfirmation`, `MoveCardInput`, and `moveCard` from `src/domain/index.ts`. `CONFIRMED_MOVE_COLUMNS` MUST be `['blocked', 'done', 'archived']`. `moveNeedsConfirmation(columnId)` MUST return `true` when `columnId` is in that list and `false` for every other value, an unknown id included. `moveCard(board, input)` MUST take `input = { id, columnId, nowIso }` and MUST check, in this order:
1. `input.columnId` is not one of the eight column ids -> throw `Unknown column: <columnId>`;
2. no task has `input.id` -> throw `Card not found: <id>`;
3. the card already has that `columnId` -> throw `Card already in column: <columnId>`;
4. when `input.columnId === 'done' || input.columnId === 'review'`, resolve direct parents via `openParentsOf(board, input.id)` (throwing `Card not found: <pid>` if any direct parent id is dangling): if any direct parent is open (`!isClosedColumn`), throw ``Cannot move card to ${columnTitle(input.columnId)} while direct parents are open: ${openParents.map(formatCardRef).join(', ')}`` (where `formatCardRef(card)` is `"${card.title}" (${card.id})` in `parentIds` order). Moves to `archived`, `ready`, `todo`, `triage`, `blocked`, and `running` MUST NOT be gated by open direct parents.

Otherwise `moveCard` MUST build `movedTasks` with the same length and order as `board.tasks`, replacing the matching element at its index by a moved card derived from `{ ...old, columnId, updatedAtIso: nowIso }` such that when `input.columnId` is neither `done` nor `archived`, the moved card MUST omit `completionSummary` even when `old` had one; when `input.columnId` is `done` or `archived`, an existing `completionSummary` on `old` MUST be preserved unchanged (moves between `done` and `archived` included). `completeCard` sets or replaces `completionSummary` per `board-persistence`. It MUST construct `movedBoard = { ...board, columns: BOARD_COLUMNS, tasks: movedTasks }`. When `!isClosedColumn(old.columnId) && isClosedColumn(input.columnId)` (closing) or `isClosedColumn(old.columnId) && !isClosedColumn(input.columnId)` (reopening)—and NEVER on `done <-> archived` or `open <-> open`—it MUST operate on direct children `task.id !== input.id && (task.parentIds?.includes(input.id) ?? false)` in `movedTasks` order: first validate every direct child's `parentIds` in `movedTasks` and `parentIds` array order (throwing `Card not found: <pid>` on the first missing parent id before updating any child), then on close promote every direct child in `'todo'` with `openParentsOf(movedBoard, child.id).length === 0` to `{ ...child, columnId: 'ready', updatedAtIso: nowIso }`, and on reopen demote every direct child in `'ready'` to `{ ...child, columnId: 'todo', updatedAtIso: nowIso }`. Cascaded transitions MUST NOT propagate transitively.

`moveCard` MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }` (preserving `board.userLabel` and `board.filters` when defined, and omitting them when absent). Every other key of the moved card and affected children (`priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `parentIds`, and in-memory extra keys) MUST be kept, and cards without those keys MUST stay without them. Every unaffected task MUST remain the exact same object reference as in the input. `moveCard` MUST NOT mutate its input, also when it throws. It MUST write no reason, no block kind, no event, and no attempt. The place of moved or cascaded cards in their columns MUST come from `cardsInColumn` and not from the move. `src/ui/surfaceRenderer.ts` MUST import `moveNeedsConfirmation` and `columnTitle`, and MUST NOT contain `/blocked|done|archived/` in any quote style, identifier, or comment.

#### Scenario: Move changes the column and the time

- **WHEN** `moveCard` runs on a board with card `a` in `todo` and `input = { id: 'a', columnId: 'ready', nowIso: '2026-12-04T05:00:00.000Z' }`
- **THEN** card `a` has `columnId` `ready` and `updatedAtIso` `2026-12-04T05:00:00.000Z`, its `id`, `title`, `description`, and `createdAtIso` are unchanged, and `columns` equals `BOARD_COLUMNS`

#### Scenario: Position in tasks and other cards stay

- **WHEN** the middle card of three unlinked tasks is moved
- **THEN** `tasks` has the same length and the moved card keeps its index, and the other two elements are the same objects as in the input board

#### Scenario: Priority key stays or stays absent

- **WHEN** a card with `priority` `3` is moved, and then a card without a priority is moved
- **THEN** the first moved card has `priority` equal to `3` and the second has no `priority` key

#### Scenario: Move out of running

- **WHEN** a card in `running` (with optional `assigneeSessionId`) is moved to `todo`
- **THEN** only `columnId` and `updatedAtIso` differ from the old card, and `assigneeSessionId` stays preserved when set or omitted when absent

#### Scenario: Unknown column

- **WHEN** `moveCard` runs with `columnId` `backlog`
- **THEN** it throws `Unknown column: backlog`

#### Scenario: Card not found

- **WHEN** `moveCard` runs with an id that no task has
- **THEN** it throws `Card not found: <id>`

#### Scenario: Same column

- **WHEN** `moveCard` runs for a card that is already in the target column
- **THEN** it throws `Card already in column: <columnId>`

#### Scenario: Check order

- **WHEN** `moveCard` runs (1) with column `backlog` and id `nope`, (2) with column `ready` and id `nope`, (3) with card `a`, which is in `todo`, and column `todo`, and (4) with card `c` in `todo` having open parent `p` titled `Parent` and column `done`
- **THEN** the errors are `Unknown column: backlog`, `Card not found: nope`, `Card already in column: todo`, and `Cannot move card to Done while direct parents are open: "Parent" (p)`

#### Scenario: Input is not mutated

- **WHEN** `moveCard` succeeds, and then throws for each of the four errors (including open direct parents)
- **THEN** the input board and its tasks are deep equal to their copies taken before the call

#### Scenario: Confirmation columns

- **WHEN** `CONFIRMED_MOVE_COLUMNS` is read and `moveNeedsConfirmation` runs for each of the eight column ids and for `nope`
- **THEN** the list deep-equals `['blocked', 'done', 'archived']` and the function returns `true` for those three ids and `false` for the other five ids and for `nope`

#### Scenario: Place by creation time

- **WHEN** `todo` holds three cards without a priority with `createdAtIso` `2026-12-04T01:00:00.000Z`, `2026-12-04T03:00:00.000Z`, and `2026-12-04T05:00:00.000Z`, and a card without a priority with `2026-12-04T02:00:00.000Z` is moved in from `ready`
- **THEN** `cardsInColumn` for `todo` lists the cards with times `01`, `02`, `03`, and `05` in that order

#### Scenario: Place by priority

- **WHEN** `todo` holds `x` (priority `1`, index 0 in `tasks`) and `z` (priority `1`, index 2) and card `m` (priority `1`, index 1) is moved in from `ready`
- **THEN** `cardsInColumn` for `todo` lists `x`, `m`, `z`
- **WHEN** a card with a priority is moved into a column of cards without a priority
- **THEN** it is listed before them

#### Scenario: Source stays clean

- **WHEN** `src/ui/surfaceRenderer.ts` is read
- **THEN** it has no match for `/blocked|done|archived/` and it contains imports of `moveNeedsConfirmation` and `columnTitle`

#### Scenario: Board user label is preserved

- **WHEN** `moveCard` runs on a board with `userLabel` `'Ann'` and `filters` `{ search: 'x' }`
- **THEN** the returned board keeps `userLabel` `'Ann'` and `filters` `{ search: 'x' }`

#### Scenario: Direct open parents reject moves to done and review

- **WHEN** card `c` has open direct parents `p1` (`todo`) and `p2` (`running`) and moves to `done` or `review`, and in a second board `c`'s direct parent `p1` is `done` or `archived` while grandparent `g` is open (`todo`)
- **THEN** the first case throws `Cannot move card to Done while direct parents are open: "P1" (p1), "P2" (p2)` and `Cannot move card to Review while direct parents are open: "P1" (p1), "P2" (p2)`, and the second case succeeds because only direct parents are checked

#### Scenario: Moves to archived and open columns stay ungated

- **WHEN** card `c` has an open direct parent `p1` and `moveCard` targets `archived`, `ready`, `running`, `blocked`, or `triage`
- **THEN** every move succeeds (with `archived` counting as closed for `c`'s own children)

#### Scenario: Closing parent promotes eligible todo children and reopening demotes ready children

- **WHEN** parent `p1` closes into `done` or `archived` while child `c1` (`todo`) has only `p1` (and `done` `p2`), child `c2` (`todo`) still has open `p3`, and child `c3` is in `triage`; and then `p1` moves from `done` to `archived` (no cascade) and later reopens to `todo`
- **THEN** on close only `c1` promotes to `ready` (`updatedAtIso: nowIso`) while `c2`, `c3`, and unrelated tasks stay untouched; `done -> archived` keeps all children unchanged; reopening `p1` demotes `ready` `c1` back to `todo` (`updatedAtIso: nowIso`) without touching `running`/`triage`/`done` children; and dangling child parent references reject before modifying any card

#### Scenario: Leaving done or archived omits completionSummary

- **WHEN** card `a` in `done` has `completionSummary` `'Shipped'` and `moveCard` runs with `columnId` `todo` or `ready`
- **THEN** the returned card is in the target column, omits `completionSummary`, and keeps other keys per the prior scenarios

#### Scenario: Moves within done and archived preserve completionSummary

- **WHEN** card `a` in `done` has `completionSummary` `'Shipped'` and `moveCard` runs with `columnId` `archived`, or card `b` in `archived` has `completionSummary` `'Old'` and `moveCard` runs with `columnId` `done`
- **THEN** each returned card keeps the same `completionSummary` verbatim

---

### Requirement: Move command

`BoardHandlers` MUST have `onMoveCard(cardId: string, columnId: ColumnId): Promise<BoardState>`. The command MUST use the same private `applyAndSave` as the create and edit commands: it MUST run, in order, `POST /v1/apply` with wire `{ type: 'moveCard', input: { id: cardId, columnId } }` (no guest `nowIso`; service injects `nowIso`), applying `applyBoardCommand` (emitting the primary `card.moved` event followed in `next.tasks` order by one `card.moved` with `cascade: true` per direct child transitioning `todo <-> ready`). Human UI and raw guest `moveCard` apply MUST retain full domain column rules including moves to `done`, `blocked`, and `archived` without requiring `completionSummary`. Agent `kanban_move` column gates remain plugin-only per `agent-board-tools`. After apply resolves, when `host === latestHost` it MUST increase the load token by one and call `renderer.setEvents(nextEvents)` when present; in every case it MUST resolve `outcome.board`. Every throw MUST reject with that same error and MUST NOT change the load token or update `renderer.setEvents`, and no successful apply MUST occur after a domain error. It MUST run in the same one-at-a-time queue of its surface as the create and edit commands, and a rejection MUST NOT stop later commands. `src/ui/boardReady.ts` MUST contain exactly **zero** `saveBoard(` call sites, and the command MUST add no guest `storage` calls. The command MUST be reachable on the panel and on the page. Persistence ordering is defined by the service sole writer mutex; overlapping guest commands MUST NOT use guest `kanban-flow.board` last-writer-wins. Moves to `done` without `completionSummary` remain valid on the human path; agent completion MUST use `completeCard` per `agent-board-tools`. The command rejects with `Host is not ready` through the shared function when no ready call set the host; the public API cannot reach this guard, so it has no scenario.

#### Scenario: Move writes once

- **WHEN** the service document holds a board with card `a` in `todo` and `onMoveCard('a', 'ready')` runs with service-injected clock `2026-12-04T05:00:00.000Z`
- **THEN** `POST /v1/apply` runs once, appending `{ kind: 'card.moved', cardId: 'a', fromColumnId: 'todo', toColumnId: 'ready', timestamp: '2026-12-04T05:00:00.000Z' }` and saving board state with card `a` in `ready`, updates `renderer.setEvents`, and resolves that board

#### Scenario: Move failures do not write

- **WHEN** apply rejects with an error `e`, or the id is missing, or the card already sits in the target column, or `columnId` is `backlog` (passed through a cast)
- **THEN** `onMoveCard` rejects with that error (`Card not found: <id>`, `Card already in column: <columnId>`, or `Unknown column: backlog` for the last three), no successful apply occurs, and the load token is unchanged

#### Scenario: Open-parent gate rejection never writes

- **WHEN** the document holds card `c` in `todo` with open direct parent `p` titled `P` and `onMoveCard('c', 'done')` (or `'review'`) runs
- **THEN** `onMoveCard` rejects with `Cannot move card to Done while direct parents are open: "P" (p)` (or `Review`), no successful apply occurs, and the load token is unchanged

#### Scenario: Close cascade persists in one write

- **WHEN** the document holds open parent `p` and direct child `c` in `todo` (no other open parent), and `onMoveCard('p', 'done')` runs
- **THEN** one apply persists events with primary `card.moved` (`p`, `todo -> done`) followed by cascaded `card.moved` (`c`, `todo -> ready`, `cascade: true`) alongside board state with `p` in `done` and `c` in `ready`

#### Scenario: Write failure

- **WHEN** `POST /v1/apply` rejects with an error `e`
- **THEN** `onMoveCard` rejects with `e` and the load token is unchanged

#### Scenario: Oversize move

- **WHEN** the service rejects apply for the moved board
- **THEN** `onMoveCard` rejects with the service error and no document mutation occurs

#### Scenario: Event log oversize

- **WHEN** `POST /v1/apply` rejects with a write failure while appending `card.moved` event(s)
- **THEN** `onMoveCard` rejects with that service error, the document stays unchanged, and the load token is unchanged

#### Scenario: Earlier load does not overwrite a move

- **WHEN** a load starts, then `onMoveCard` succeeds, then the earlier load settles with the old board
- **THEN** the earlier load calls neither `setEvents`, `renderBoard`, nor `renderError`, because the move increased the load token

#### Scenario: Move shares the queue

- **WHEN** `onCreateCard('todo', 'c')` and then `onMoveCard('a', 'ready')` are called before either settles
- **THEN** applies run in queue order on this surface, and the service document holds both commands' results

#### Scenario: Rejection does not stop the queue

- **WHEN** `onMoveCard('x', 'ready')` rejects with `Card not found: x` and `onMoveCard('a', 'ready')` was called right after
- **THEN** the second runs after the first settled and applies successfully

#### Scenario: Both surfaces

- **WHEN** the panel and the page each paint a board with card `a` in `todo` and each moves `a` to `ready` by a drop, one after the other, against the same service
- **THEN** each surface calls `onMoveCard` once, the first apply wins in the service, the second request rejects with `Card already in column: ready` when it reads stale state or succeeds if still in `todo` per fresh document read, and the service document ends with `a` in `ready`

#### Scenario: Move after a create on the other surface

- **WHEN** the panel creates card `x` and finishes, and then the page, after reload, moves card `a` to `ready`
- **THEN** the service document contains both `x` and `a` in `ready`

#### Scenario: Overlapping move and edit

- **WHEN** a move and an edit of the same card on two surfaces both apply through the service mutex
- **THEN** the service document reflects both operations in serialized apply order without guest storage last-writer-wins