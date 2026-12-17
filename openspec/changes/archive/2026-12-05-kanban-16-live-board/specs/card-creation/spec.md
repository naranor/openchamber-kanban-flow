## MODIFIED Requirements

### Requirement: Create command

`createBoardReady(renderer, deps)` MUST require `deps: BoardReadyDeps` with `surface: 'panel' | 'page'` per `live-board` (panel and page MUST pass their surface; no phantom clock-deps object is required). `panel.ts` and `page.ts` MUST NOT inject board-mutation `id` or `nowIso` into `POST /v1/apply` create payloads (the service injects create `id` and `nowIso` via deps before `applyBoardCommand`). The function it returns MUST store its `host` argument on each call, MUST load board and events through the service document contract (`GET /v1/document` after migrate per `board-service`), and on success MUST call `renderer.setEvents(events)` and `renderer.renderBoard(state, handlers)` where `handlers.onCreateCard(columnId, title)` returns a promise of `BoardState`. `onCreateCard` MUST use the host stored by the latest call. It MUST run, in order behind the shared `applyAndSave` queue: build wire `{ type: 'createCard', input: { title, columnId } }` (no `id`, no `nowIso`); `POST /v1/apply`; update renderer from the service response. All board commands MUST share one `applyAndSave` function for service apply, bumping the load token, and updating renderer events, and `src/ui/boardReady.ts` MUST contain exactly **zero** `saveBoard(` call sites. A command MUST issue at most one apply per invocation and MUST NOT call apply when an earlier step threw. Every throw MUST reject with that same error and MUST NOT change the load token or update `renderer.setEvents`. After apply succeeds, when `host === latestHost` it MUST increase the load token by one and call `renderer.setEvents` with the returned events when present; in every case it MUST resolve `outcome.board`. A load that started before that increase and settles after it MUST NOT paint. A load that starts after it MUST paint normally. A load that settled before it is not affected.

#### Scenario: Surfaces pass required surface discriminant

- **WHEN** the sources of `src/panel.ts` and `src/page.ts` are read
- **THEN** panel calls `createBoardReady(renderer, { surface: 'panel' })` and page calls `createBoardReady(renderer, { surface: 'page' })`

#### Scenario: Surfaces inject the id and the clock

- **WHEN** the sources of `src/panel.ts`, `src/page.ts`, and `src/ui/boardReady.ts` are read
- **THEN** create apply wire payloads omit `id` and `nowIso`, the service apply path injects them, and `src/ui/boardReady.ts` contains neither guest-side `randomUUID` nor `toISOString` for board mutations

#### Scenario: Save is one write of the stored board plus the card

- **WHEN** the service document holds board `B` and `onCreateCard('todo', 'Write spec')` runs while the service injects `id-1` and `2026-12-04T00:00:00.000Z`
- **THEN** `POST /v1/apply` runs once, the service document gains appended `{ kind: 'card.created', cardId: 'id-1', columnId: 'todo', timestamp: '2026-12-04T00:00:00.000Z', seq: <contiguous> }` and board state with one card `{ id: 'id-1', title: 'Write spec', description: '', columnId: 'todo', createdAtIso: '2026-12-04T00:00:00.000Z', updatedAtIso: '2026-12-04T00:00:00.000Z' }` first in `tasks`, updates `renderer.setEvents`, and resolves that board

#### Scenario: Latest host is used

- **WHEN** the ready function is called with host `h1` and then with host `h2`, and the handlers painted by the first call are invoked
- **THEN** service requests use `h2` as the active guest host

#### Scenario: Read failure

- **WHEN** service document load rejects with an error `e`
- **THEN** `onCreateCard` rejects with `e`, no apply mutation occurs, and the load token is unchanged

#### Scenario: Domain failure

- **WHEN** the title is blank
- **THEN** `onCreateCard` rejects with `Card title is required`, no apply mutation occurs, and the load token is unchanged

#### Scenario: Write failure

- **WHEN** `POST /v1/apply` rejects with an error `e`
- **THEN** `onCreateCard` rejects with `e` and the load token is unchanged

#### Scenario: Oversize failure

- **WHEN** the service rejects apply because the document cannot be written
- **THEN** `onCreateCard` rejects with the service error message and no document mutation occurs

#### Scenario: Event log oversize

- **WHEN** `POST /v1/apply` rejects with a write failure while appending `card.created`
- **THEN** `onCreateCard` rejects with that service error, the document is unchanged, and the load token is unchanged

#### Scenario: Earlier load does not overwrite a created card

- **WHEN** a load starts, then `onCreateCard` succeeds, then the earlier load settles with the board without the card
- **THEN** the painted board still contains the created card

#### Scenario: Later load paints

- **WHEN** `onCreateCard` succeeds and then a new load starts and settles with a board that has another card
- **THEN** that board is painted

#### Scenario: Only the command writes

- **WHEN** the sources of `src/panel.ts`, `src/page.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/cardEvents.ts`, and `src/ui/formatTime.ts` are read
- **THEN** none contains `saveBoard`, `.get(`, `.set(`, or `.delete(`, and `src/ui/boardReady.ts` contains exactly zero `saveBoard(` call sites that all commands reach through service apply
