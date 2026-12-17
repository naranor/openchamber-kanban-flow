## MODIFIED Requirements

### Requirement: Create command

`createBoardReady(renderer, deps)` MUST require `deps = { newId, nowIso }`, two functions that each take no argument and return a string. It MUST have no default for either. `panel.ts` and `page.ts` MUST pass `() => crypto.randomUUID()` and `() => new Date().toISOString()`. The function it returns MUST store its `host` argument on each call, MUST load both `BOARD_STORAGE_KEY` and `EVENT_LOG_STORAGE_KEY`, and on success MUST call `renderer.setEvents(events)` and `renderer.renderBoard(state, handlers)` where `handlers.onCreateCard(columnId, title)` returns a promise of `BoardState`. `onCreateCard` MUST use the host stored by the latest call. It MUST run, in order: `createHostBoardRepository(host.storage).loadBoard(BOARD_STORAGE_KEY)`; `applyBoardCommand(board, { type: 'createCard', input: { id: deps.newId(), title, columnId, nowIso: deps.nowIso() } })` (which enforces `createCard` domain rules, blank id, and blank timestamp); the shared persist step that calls `saveBoard(BOARD_STORAGE_KEY, outcome.board, outcome.events.length === 0 ? undefined : { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: outcome.events })` (reading `EVENT_LOG_STORAGE_KEY` and writing `EVENT_LOG_STORAGE_KEY` first then `BOARD_STORAGE_KEY` with conditional compare-before-restore rollback on failure). All ten board commands MUST share one function for reading, applying, saving, bumping the load token, and updating renderer events, and `src/ui/boardReady.ts` MUST contain exactly one `saveBoard(` call. A command MUST call `saveBoard` at most once per invocation and MUST NOT call it when an earlier step threw. Every throw MUST reject with that same error (or the composite rollback error defined in `board-persistence` if rollback itself fails) and MUST NOT change the load token or update `renderer.setEvents`. After `saveBoard` resolves, when `host === latestHost` it MUST increase the load token by one and call `renderer.setEvents(nextEvents)` (when `nextEvents !== undefined`); in every case it MUST resolve `outcome.board`. A load that started before that increase and settles after it MUST NOT paint. A load that starts after it MUST paint normally. A load that settled before it is not affected.

#### Scenario: Surfaces inject the id and the clock

- **WHEN** the sources of `src/panel.ts` and `src/page.ts` are read
- **THEN** each contains `crypto.randomUUID()` and `new Date().toISOString()`, and `src/ui/boardReady.ts` contains neither `randomUUID` nor `toISOString`

#### Scenario: Save is one write of the stored board plus the card

- **WHEN** storage holds board `B` and `onCreateCard('todo', 'Write spec')` runs with `newId` returning `id-1` and `nowIso` returning `2026-12-04T00:00:00.000Z`
- **THEN** `saveBoard` runs once, writing `kanban-flow.events` with appended `{ kind: 'card.created', cardId: 'id-1', columnId: 'todo', timestamp: '2026-12-04T00:00:00.000Z' }` and `kanban-flow.board` with the serialized `B` plus one card `{ id: 'id-1', title: 'Write spec', description: '', columnId: 'todo', createdAtIso: '2026-12-04T00:00:00.000Z', updatedAtIso: '2026-12-04T00:00:00.000Z' }` first in `tasks`, updates `renderer.setEvents`, and resolves that board

#### Scenario: Latest host is used

- **WHEN** the ready function is called with host `h1` and then with host `h2`, and the handlers painted by the first call are invoked
- **THEN** the reads and the writes go to `h2.storage`

#### Scenario: Read failure

- **WHEN** `loadBoard` rejects with an error `e`
- **THEN** `onCreateCard` rejects with `e`, `storage.set` is not called, and the load token is unchanged

#### Scenario: Domain failure

- **WHEN** the title is blank
- **THEN** `onCreateCard` rejects with `Card title is required`, `storage.set` is not called, and the load token is unchanged

#### Scenario: Write failure

- **WHEN** `storage.set` rejects with an error `e` on `kanban-flow.events` (first write) or on `kanban-flow.board` (second write, rolling back `kanban-flow.events`)
- **THEN** `onCreateCard` rejects with `e`, `kanban-flow.events` stays unchanged after rollback, and the load token is unchanged

#### Scenario: Oversize failure

- **WHEN** the board plus the new card serializes to more than 65536 UTF-8 bytes
- **THEN** `onCreateCard` rejects with `Board is too large for host storage: <bytes> bytes, limit 65536` and `storage.set` is not called

#### Scenario: Event log oversize

- **WHEN** `kanban-flow.events` plus the appended `card.created` event exceeds 65536 UTF-8 bytes
- **THEN** `onCreateCard` rejects with `Event log is too large for host storage: <bytes> bytes, limit 65536`, `storage.set` is not called on either key, and the load token is unchanged

#### Scenario: Earlier load does not overwrite a created card

- **WHEN** a load starts, then `onCreateCard` succeeds, then the earlier load settles with the board without the card
- **THEN** the painted board still contains the created card

#### Scenario: Later load paints

- **WHEN** `onCreateCard` succeeds and then a new load starts and settles with a board that has another card
- **THEN** that board is painted

#### Scenario: Only the command writes

- **WHEN** the sources of `src/panel.ts`, `src/page.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/cardEvents.ts`, and `src/ui/formatTime.ts` are read
- **THEN** none contains `saveBoard`, `.get(`, `.set(`, or `.delete(`, and `src/ui/boardReady.ts` contains exactly one `saveBoard(` call that all commands reach
