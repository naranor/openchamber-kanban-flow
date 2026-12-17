## MODIFIED Requirements

### Requirement: Board filter command

`BoardHandlers` (in `src/ui/surfaceRenderer.ts`) MUST include `onSetBoardFilters(input: SetBoardFiltersInput): Promise<BoardState>`. In `src/ui/boardReady.ts`, `onSetBoardFilters` MUST run through the shared private `applyAndSave` helper alongside all other board commands: wait behind `tail`, call `loadBoard(BOARD_STORAGE_KEY)` on `latestHost` (rejecting with `Host is not ready` if unset), apply `applyBoardCommand(board, { type: 'setBoardFilters', input })` (which delegates to `setBoardFilters(board, input)` and returns `{ board: next, events: [] }` without calling `deps.nowIso()`), persist via the single `saveBoard(BOARD_STORAGE_KEY, outcome.board, outcome.events.length === 0 ? undefined : { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: outcome.events })` call site in `src/ui/boardReady.ts` (passing `undefined` because `events` is `[]`), and after `saveBoard` resolves, when `host === latestHost` increment the load token `current` by one (without calling `renderer.setEvents` because `nextEvents` is `undefined`); in every case `applyAndSave` MUST resolve `outcome.board`.

Sequential re-reads before applying the patch MUST preserve changes to cards or independent filter keys saved earlier by another surface, while overlapping reads across two surfaces still follow last `BOARD_STORAGE_KEY` write wins per `card-creation`. Repeating equal filter values or calling `onSetBoardFilters({})` MUST still call `storage.set` once on `kanban-flow.board` and increment the load token by one. Errors (read, domain, oversize `GUEST_STORAGE_VALUE_BYTES`, or write) MUST reject without advancing the load token, MUST NOT call `storage.set` on read/domain/oversize errors, and MUST NOT stall subsequent queued commands. This command MUST write only `kanban-flow.board`, MUST NOT call `storage.delete`, and MUST NOT read or write `kanban-flow.events` or append any event (`setBoardFilters` is view state: not logged, narrowing `queue.md` entry 9). Both panel and page MUST execute `onSetBoardFilters` identically.

#### Scenario: Filter command patches stored board once under board key

- **WHEN** storage holds a board with `filters: { search: 'bug' }` and card `a`, `onSetBoardFilters({ assigneeProjectId: 'p1' })` runs, and then `onSetBoardFilters({})` and `onSetBoardFilters({ assigneeProjectId: 'p1' })` run
- **THEN** the first call calls `storage.set` once on `kanban-flow.board` with `filters: { search: 'bug', assigneeProjectId: 'p1' }` and card `a` intact, each idempotent repeat also calls `storage.set` once and advances the load token, `kanban-flow.events` is never read or written, `renderer.setEvents` and `storage.delete` are never called, and no event log entry is written

#### Scenario: Concurrent surface patches compose cleanly

- **WHEN** the panel paints `board` and saves `{ search: 'alpha' }`, and the page (painted from the earlier board) then calls `onSetBoardFilters({ showArchived: true })`
- **THEN** storage holds `{ search: 'alpha', showArchived: true }` and `kanban-flow.events` stays untouched

#### Scenario: Filter command failures do not write or stall queue

- **WHEN** `onSetBoardFilters` encounters a read rejection, `{ assigneeProjectId: '   ' }` (`Project id is required`), oversize payload (`Board is too large for host storage: <bytes> bytes, limit 65536`), or write rejection, and a valid `onSetBoardFilters` or `onCreateCard` is queued immediately after
- **THEN** load token stays unchanged on failure, `storage.set` is skipped on read/domain/oversize failures, `kanban-flow.events` is untouched by `onSetBoardFilters`, and the queued follow-up command succeeds and saves

#### Scenario: Queue sharing, stale load guard, and single save site

- **WHEN** `onCreateCard('todo', 'New')` and `onSetBoardFilters({ showArchived: true })` are queued concurrently, and an earlier `loadBoard` resolves after `onSetBoardFilters` finishes
- **THEN** `onSetBoardFilters` reads after `onCreateCard` writes so both card and filter persist (`onCreateCard` appends `card.created` to `kanban-flow.events` and `onSetBoardFilters` writes only `kanban-flow.board`), the earlier load calls none of `setEvents`, `renderBoard`, `renderError`, or `clear`, and `src/ui/boardReady.ts` keeps exactly one `saveBoard(` call
