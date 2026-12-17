## MODIFIED Requirements

### Requirement: Board filter command

`BoardHandlers` (in `src/ui/surfaceRenderer.ts`) MUST include `onSetBoardFilters(input: SetBoardFiltersInput): Promise<BoardState>`. In `src/ui/boardReady.ts`, `onSetBoardFilters` MUST run through the shared private `applyAndSave` helper alongside all other board commands: wait behind `tail`, reject with `Host is not ready` if `latestHost` is unset, `POST /v1/apply` with `{ type: 'setBoardFilters', input }` (delegating to `setBoardFilters(board, input)` and returning `{ board: next, events: [] }` without guest or service injecting `nowIso`), and after apply resolves, when `host === latestHost` increment the load token `current` by one (without calling `renderer.setEvents` because no events append); in every case `applyAndSave` MUST resolve `outcome.board`.

Apply reads the service-backed board state before patching filters. Repeating equal filter values or calling `onSetBoardFilters({})` MUST still call apply once and increment the load token by one. Errors (read, domain, apply/write) MUST reject without advancing the load token, MUST NOT stall subsequent queued commands, and MUST NOT append any event (`setBoardFilters` is view state). Agent tools and future dispatcher code MUST read unfiltered `board.tasks` / `cardsInColumn`, never `visibleCardsInColumn` helpers, per slice 7. Both panel and page MUST execute `onSetBoardFilters` identically. `src/ui/boardReady.ts` MUST contain exactly **zero** `saveBoard(` call sites.

#### Scenario: Filter command patches stored board once under board key

- **WHEN** the service document holds a board with `filters: { search: 'bug' }` and card `a`, `onSetBoardFilters({ assigneeProjectId: 'p1' })` runs, and then `onSetBoardFilters({})` and `onSetBoardFilters({ assigneeProjectId: 'p1' })` run
- **THEN** the first call applies once with `filters: { search: 'bug', assigneeProjectId: 'p1' }` and card `a` intact, each idempotent repeat also applies once and advances the load token, no event log entries are written, `renderer.setEvents` is not called for filter-only applies, and guest does not `storage.set` board keys after migrate

#### Scenario: Concurrent surface patches compose cleanly

- **WHEN** the panel saves `{ search: 'alpha' }` via apply, and the page then calls `onSetBoardFilters({ showArchived: true })` after reload or service event
- **THEN** the service document holds `{ search: 'alpha', showArchived: true }` without losing prior card mutations

#### Scenario: Filter command failures do not write or stall queue

- **WHEN** `onSetBoardFilters` encounters an apply rejection, `{ assigneeProjectId: '   ' }` (`Project id is required`), service write rejection, and a valid `onSetBoardFilters` or `onCreateCard` is queued immediately after
- **THEN** load token stays unchanged on failure, no successful filter apply occurs on domain failures, and the queued follow-up command succeeds

#### Scenario: Queue sharing, stale load guard, and single save site

- **WHEN** `onCreateCard('todo', 'New')` and `onSetBoardFilters({ showArchived: true })` are queued concurrently, and an earlier document reload resolves after `onSetBoardFilters` finishes
- **THEN** `onSetBoardFilters` runs in surface queue order relative to other commands on that surface, both card and filter persist in the service document (`onCreateCard` appends `card.created`; filter apply writes board only), the earlier reload calls none of `setEvents`, `renderBoard`, `renderError`, or `clear`, and `src/ui/boardReady.ts` contains exactly zero `saveBoard(` calls