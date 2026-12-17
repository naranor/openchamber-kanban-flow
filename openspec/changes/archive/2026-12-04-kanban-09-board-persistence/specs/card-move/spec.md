## MODIFIED Requirements

### Requirement: Move command

`BoardHandlers` MUST have `onMoveCard(cardId: string, columnId: ColumnId): Promise<BoardState>`. The command MUST use the same private function as the create and edit commands: it MUST run, in order, `loadBoard(BOARD_STORAGE_KEY)` on the host stored by the latest ready call, `applyBoardCommand(board, { type: 'moveCard', input: { id: cardId, columnId, nowIso: deps.nowIso() } })` (emitting the primary `card.moved` event followed in `next.tasks` order by one `card.moved` with `cascade: true` per direct child transitioning `todo <-> ready`), and the shared persist step that calls `saveBoard(BOARD_STORAGE_KEY, outcome.board, outcome.events.length === 0 ? undefined : { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: outcome.events })`. After `saveBoard` resolves, when `host === latestHost` it MUST increase the load token by one and call `renderer.setEvents(nextEvents)` (when `nextEvents !== undefined`); in every case it MUST resolve `outcome.board`. Every throw MUST reject with that same error (or the composite rollback error defined in `board-persistence` if rollback itself fails) and MUST NOT change the load token or update `renderer.setEvents`, and `storage.set` MUST NOT be called after a domain or size error. It MUST run in the same one-at-a-time queue of its surface as the create and edit commands, and a rejection MUST NOT stop later commands. `src/ui/boardReady.ts` MUST keep exactly one `saveBoard(` call, and the command MUST add no other storage call. The command MUST be reachable on the panel and on the page. Each surface MUST re-read the stored board before the move write, MUST NOT merge boards, and MUST NOT refresh the other surface. If a move and a create or an edit read the same board, the one whose `BOARD_STORAGE_KEY` write is made last MUST win for `kanban-flow.board`, and the one whose `EVENT_LOG_STORAGE_KEY` write is made last MUST win for `kanban-flow.events` (the other command's appended events may be lost; accepted until slice 11). The command rejects with `Host is not ready` through the shared function when no ready call set the host; the public API cannot reach this guard, so it has no scenario.

#### Scenario: Move writes once

- **WHEN** storage holds a board with card `a` in `todo` and `onMoveCard('a', 'ready')` runs with a clock returning `2026-12-04T05:00:00.000Z`
- **THEN** `saveBoard` runs once, appending `{ kind: 'card.moved', cardId: 'a', fromColumnId: 'todo', toColumnId: 'ready', timestamp: '2026-12-04T05:00:00.000Z' }` to `kanban-flow.events` and saving `kanban-flow.board` with card `a` in `ready`, updates `renderer.setEvents`, and resolves that board

#### Scenario: Move failures do not write

- **WHEN** the read rejects with an error `e`, or the id is missing, or the card already sits in the target column in storage, or `columnId` is `backlog` (passed through a cast)
- **THEN** `onMoveCard` rejects with that error (`Card not found: <id>`, `Card already in column: <columnId>`, or `Unknown column: backlog` for the last three), `storage.set` is not called, and the load token is unchanged

#### Scenario: Open-parent gate rejection never writes

- **WHEN** storage holds card `c` in `todo` with open direct parent `p` titled `P` and `onMoveCard('c', 'done')` (or `'review'`) runs
- **THEN** `onMoveCard` rejects with `Cannot move card to Done while direct parents are open: "P" (p)` (or `Review`), `storage.set` is not called, and the load token is unchanged

#### Scenario: Close cascade persists in one write

- **WHEN** storage holds open parent `p` and direct child `c` in `todo` (no other open parent), and `onMoveCard('p', 'done')` runs
- **THEN** `saveBoard` persists `kanban-flow.events` with primary `card.moved` (`p`, `todo -> done`) followed by cascaded `card.moved` (`c`, `todo -> ready`, `cascade: true`) alongside `kanban-flow.board` with `p` in `done` and `c` in `ready`

#### Scenario: Write failure

- **WHEN** `storage.set` rejects with an error `e` on `kanban-flow.events` or on `kanban-flow.board` (rolling back `kanban-flow.events`)
- **THEN** `onMoveCard` rejects with `e`, `kanban-flow.events` stays unchanged, and the load token is unchanged

#### Scenario: Oversize move

- **WHEN** the moved board serializes to more than 65536 UTF-8 bytes
- **THEN** `onMoveCard` rejects with `Board is too large for host storage: <bytes> bytes, limit 65536` and `storage.set` is not called

#### Scenario: Event log oversize

- **WHEN** `kanban-flow.events` plus the appended `card.moved` event(s) exceeds 65536 UTF-8 bytes
- **THEN** `onMoveCard` rejects with `Event log is too large for host storage: <bytes> bytes, limit 65536`, `storage.set` is not called on either key, and the load token is unchanged

#### Scenario: Earlier load does not overwrite a move

- **WHEN** a load starts, then `onMoveCard` succeeds, then the earlier load settles with the old board
- **THEN** the earlier load calls neither `setEvents`, `renderBoard`, nor `renderError`, because the move increased the load token

#### Scenario: Move shares the queue

- **WHEN** `onCreateCard('todo', 'c')` and then `onMoveCard('a', 'ready')` are called before either settles
- **THEN** the second reads only after the first has saved, and the stored board and event log hold both commands' results

#### Scenario: Rejection does not stop the queue

- **WHEN** `onMoveCard('x', 'ready')` rejects with `Card not found: x` and `onMoveCard('a', 'ready')` was called right after
- **THEN** the second reads after the first settled and saves

#### Scenario: Both surfaces

- **WHEN** the panel and the page each paint a board with card `a` in `todo` and each moves `a` to `ready` by a drop, one after the other, on a shared store
- **THEN** each surface calls `onMoveCard` once, only the first surface writes `kanban-flow.events` and `kanban-flow.board`, the second request rejects with `Card already in column: ready` and writes nothing, and the stored board holds `a` in `ready`

#### Scenario: Move after a create on the other surface

- **WHEN** the panel creates card `x`, and then the page, painted before the create, moves card `a` to `ready`
- **THEN** the stored board holds `x` and `a` in `ready`

#### Scenario: Overlapping move and edit

- **WHEN** a move and an edit of the same card on two surfaces read the same board and the edit's `BOARD_STORAGE_KEY` write is made last (with its `EVENT_LOG_STORAGE_KEY` write also landing last)
- **THEN** the stored board is the result of the edit and the stored event log holds the edit's appended event
