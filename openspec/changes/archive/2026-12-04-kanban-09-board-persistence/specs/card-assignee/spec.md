## MODIFIED Requirements

### Requirement: Domain card assignee functions

The domain MUST export `SetCardAssigneeInput`, `ClearCardAssigneeInput`, `setCardAssignee`, and `clearCardAssignee` from `src/domain/index.ts`. `TaskCard` MAY carry `readonly assigneeProjectId?: string`; domain functions MUST never create or store `assigneeProjectId` with `undefined`, `""`, or a whitespace-only string (an unassigned card MUST omit the `assigneeProjectId` key completely). `createCard` MUST keep returning a 6-key card with no `assigneeProjectId` key.

`setCardAssignee(board, input)` MUST take `input = { id, projectId, nowIso }` (`SetCardAssigneeInput`) and MUST check, in this order:
1. if `input.projectId.trim()` is empty, throw `Project id is required`;
2. if no task in `board.tasks` has `input.id`, throw `Card not found: <id>`.

Otherwise `setCardAssignee` MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }` (preserving `board.userLabel` and `board.filters` when defined and omitting them when absent), where `tasks` keeps the length and order of `board.tasks`, every other task is the exact same object reference, and only the matching task is replaced at the same index by `{ ...old, assigneeProjectId: input.projectId, updatedAtIso: input.nowIso }` (storing `input.projectId` verbatim without trimming). Spreading `old` MUST preserve `columnId`, `createdAtIso`, `title`, `description`, `priority`, `comments` (exact same array reference), and every other key on `old`.

`clearCardAssignee(board, input)` MUST take `input = { id, nowIso }` (`ClearCardAssigneeInput`). If no task in `board.tasks` has `input.id`, it MUST throw `Card not found: <id>`. Otherwise it MUST remove `assigneeProjectId` via `withoutAssignee(old)` (`const { assigneeProjectId: _omitted, ...rest } = card; return rest;`) and return `{ ...board, columns: BOARD_COLUMNS, tasks }` (preserving `board.userLabel` and `board.filters` when defined and omitting them when absent), replacing only the matching task at the same index by `{ ...withoutAssignee(old), updatedAtIso: input.nowIso }`. These pure functions emit no events and write no `assigneeSessionId`; event logging runs through `applyBoardCommand` per `board-persistence`, and `clearCardAssignee` removes only `assigneeProjectId`.

Key preservation is domain-level only: store deserialization and serialization keep whitelisting known task keys, so unknown extra keys are not persisted across `saveBoard`. Both `setCardAssignee` and `clearCardAssignee` MUST accept cards in any of the eight columns (`archived` included), MUST leave `columnId` unchanged, MUST impose no domain limit on `projectId` length (while `saveBoard` still rejects serialized boards exceeding `GUEST_STORAGE_VALUE_BYTES`), and MUST NOT mutate the input board or input object (including when throwing). Both functions MUST be idempotent for a card already assigned to the same `projectId` or already unassigned: both MUST succeed and update `updatedAtIso` without throwing. Existing `updateCard`, `moveCard`, and `addComment` functions MUST keep `assigneeProjectId` when defined and omit it when absent.

#### Scenario: Set assignee stores project id verbatim and updates timestamp

- **WHEN** `setCardAssignee` runs on a board with cards `a`, `b`, `c` (`b` in `todo` with `priority: 2`, `comments`, and an unknown extra key `futureKey: 'x'`), `input = { id: 'b', projectId: ' proj-1 ', nowIso: '2026-12-04T05:00:00.000Z' }`, `userLabel: 'Ann'`, and `filters: { search: 'x' }`
- **THEN** `tasks` keeps length 3 with `a` and `c` as the exact same object references, `b` at index 1 has `assigneeProjectId: ' proj-1 '` verbatim, `updatedAtIso: '2026-12-04T05:00:00.000Z'`, unchanged `columnId`, `createdAtIso`, `title`, `description`, `priority`, the exact same `comments` array reference, `futureKey: 'x'`, `columns` equals `BOARD_COLUMNS`, `board.userLabel` stays `'Ann'`, and `board.filters` stays `{ search: 'x' }`

#### Scenario: Clear assignee removes only assigneeProjectId key

- **WHEN** `clearCardAssignee` runs on card `b` with `assigneeProjectId: 'proj-1'`, `priority: 2`, `comments`, and an unknown extra key `futureKey: 'x'`, on a board with `filters: { showArchived: true }`
- **THEN** the updated card has `'assigneeProjectId' in card === false`, `updatedAtIso` equals `nowIso`, `columnId`, `priority`, the `comments` array reference, and `futureKey: 'x'` are preserved, other tasks keep object identity, and `board.userLabel` and `board.filters` are preserved when set or omitted when absent

#### Scenario: Validation errors and check order

- **WHEN** `setCardAssignee` runs with `(1)` blank `projectId` (`""`, `"   "`, `"\t\n"`) and missing card `id`, and `(2)` non-blank `projectId` `'p1'` and missing card `id`
- **THEN** `(1)` throws `Project id is required` and `(2)` throws `Card not found: <id>`
- **WHEN** `clearCardAssignee` runs with missing card `id`
- **THEN** it throws `Card not found: <id>`

#### Scenario: Works on all eight columns including archived and idempotent repeats

- **WHEN** `setCardAssignee` runs on a card in each of the eight columns (`archived` included), runs again with the same `projectId` and a newer `nowIso`, and `clearCardAssignee` runs on an assigned card and then again on the already unassigned card with a newer `nowIso`
- **THEN** every call succeeds without throwing, `columnId` stays untouched in all eight columns, and `updatedAtIso` updates to the latest `nowIso`

#### Scenario: Inputs stay immutable and no domain length limit applies

- **WHEN** `setCardAssignee` and `clearCardAssignee` succeed and throw, and when `setCardAssignee` runs with a 100000-character `projectId` (domain level only, without `saveBoard`)
- **THEN** input boards and input objects equal deep clones captured before each call, and the long `projectId` succeeds without truncation

#### Scenario: Existing card commands preserve or omit assigneeProjectId

- **WHEN** `createCard` creates a card, and `updateCard`, `moveCard`, and `addComment` run on a card with `assigneeProjectId: 'proj-1'` and on a card without `assigneeProjectId`
- **THEN** `createCard` returns exactly the six base keys with `'assigneeProjectId' in card === false`, and `updateCard`, `moveCard`, and `addComment` keep `assigneeProjectId: 'proj-1'` on the assigned card and omit the key on the unassigned card

#### Scenario: Barrels export the assignee API

- **WHEN** `src/domain/index.ts` and `src/host/index.ts` are imported
- **THEN** `src/domain/index.ts` exports `setCardAssignee` and `clearCardAssignee` (with `SetCardAssigneeInput` and `ClearCardAssigneeInput` type exports), and `src/host/index.ts` exports `PROJECTS_LOAD_ERROR_MESSAGE === 'Failed to load projects'` and `subscribeHostProjects` (with `ProjectsState` type export)

### Requirement: Card assignee commands

`BoardHandlers` MUST include `onSetCardAssignee(cardId: string, projectId: string): Promise<BoardState>` and `onClearCardAssignee(cardId: string): Promise<BoardState>`. In `src/ui/boardReady.ts`, both commands MUST run through the shared private `applyAndSave` helper alongside create, edit, move, comment, user-label, dependency, and filter commands: wait behind the surface queue `tail`, call `loadBoard(BOARD_STORAGE_KEY)` on `latestHost` (rejecting with `Host is not ready` if no ready call set the host — a guard unreachable through the public API because handlers reach the renderer only after a ready call; no scenario), apply `applyBoardCommand(board, { type: 'setCardAssignee', input: { id: cardId, projectId, nowIso: deps.nowIso() } })` (emitting `card.assigned`, with `previousProjectId` when changing from a previous id, **only when `after.assigneeProjectId !== before.assigneeProjectId`**, and `[]` on an idempotent repeat) or `applyBoardCommand(board, { type: 'clearCardAssignee', input: { id: cardId, nowIso: deps.nowIso() } })` (emitting `card.unassigned` with `previousProjectId` **only when `before.assigneeProjectId !== undefined`**, and `[]` when already unassigned), persist through the single `saveBoard(BOARD_STORAGE_KEY, outcome.board, outcome.events.length === 0 ? undefined : { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: outcome.events })` call site in `src/ui/boardReady.ts`, and after `saveBoard` resolves, when `host === latestHost` increment the load token by one and call `renderer.setEvents(nextEvents)` (when `nextEvents !== undefined`); in every case `applyAndSave` MUST resolve `outcome.board`.

Both commands MUST re-read `kanban-flow.board` before saving, MUST persist `card.assigned`/`card.unassigned` to `kanban-flow.events` only when `card.assigneeProjectId` actually changes (keeping idempotent repeats single-key writes to `kanban-flow.board` with zero `kanban-flow.events` reads/writes and zero `renderer.setEvents` calls), MUST create no key other than `kanban-flow.board` and `kanban-flow.events`, MUST reject with any read/domain/oversize/write/rollback error without advancing the load token or calling `renderer.setEvents` (and without calling `storage.set` on read, domain, or oversize errors), MUST NOT stall subsequent queued commands, and MUST operate identically on both panel and page without cross-surface refresh.

#### Scenario: Assign and unassign commands persist once under board key

- **WHEN** storage holds card `a` (unassigned), `onSetCardAssignee('a', 'proj-1')` runs with clock `'2026-12-04T05:00:00.000Z'`, then `onSetCardAssignee('a', 'proj-2')` runs, and then `onClearCardAssignee('a')` runs
- **THEN** each call persists `kanban-flow.events` (`card.assigned` without `previousProjectId`, `card.assigned` with `previousProjectId: 'proj-1'`, `card.unassigned` with `previousProjectId: 'proj-2'`) and `kanban-flow.board` once via `saveBoard`, updates `renderer.setEvents`, returns the updated `BoardState`, and never uses another storage key or `storage.delete`

#### Scenario: Idempotent repeats still write once with updated timestamp

- **WHEN** `onSetCardAssignee('a', 'p1')` runs on card `a` already assigned `p1`, and `onClearCardAssignee('a')` runs on unassigned card `a`
- **THEN** each call resolves, writes ONLY `kanban-flow.board` once via `storage.set` with `updatedAtIso` equal to `deps.nowIso()`, neither reads nor writes `kanban-flow.events`, and does not call `renderer.setEvents`

#### Scenario: Command failures do not write or stall queue

- **WHEN** a read rejects with `e` -> rejects with `e` (`storage.set` 0 calls); `projectId` is `'   '` -> rejects with `Project id is required` (`storage.set` 0 calls); card `'a'` is missing -> rejects with `Card not found: a` (`storage.set` 0 calls); serialized board or event log exceeds `GUEST_STORAGE_VALUE_BYTES` -> rejects with `Board is too large for host storage: <bytes> bytes, limit 65536` or `Event log is too large for host storage: <bytes> bytes, limit 65536` (`storage.set` 0 calls); or `storage.set` rejects with `e` on `kanban-flow.events` or on `kanban-flow.board` (rolling back `kanban-flow.events`) -> rejects with `e`, and in each run a valid command is queued immediately after
- **THEN** the load token stays unchanged on failure and the subsequently queued command still executes and persists

#### Scenario: Assignee commands share the surface queue

- **WHEN** `onCreateCard('todo', 'c')` and then `onSetCardAssignee('a', 'p1')` are called before the first write settles
- **THEN** the second reads only after the first has saved, and the stored board and event log hold both card `c` (`card.created`) and `a.assigneeProjectId === 'p1'` (`card.assigned`)

#### Scenario: Earlier load does not overwrite and overlapping cross-surface writes follow last save

- **WHEN** a load starts, `onSetCardAssignee` or `onClearCardAssignee` succeeds, and the earlier load settles
- **THEN** the earlier load calls none of `setEvents`, `renderBoard`, `renderError`, or `clear`
- **WHEN** the panel and page both read the same initial board before either writes, and the panel sets `p1` while the page's `BOARD_STORAGE_KEY` write completes last with `p2`
- **THEN** `kanban-flow.board` holds `assigneeProjectId: 'p2'` and the panel is not repainted

#### Scenario: Single save site, direct projects import, and injected clock

- **WHEN** `src/ui/boardReady.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/cardEvents.ts`, and `src/ui/formatTime.ts` are read
- **THEN** `src/ui/boardReady.ts` contains exactly one `saveBoard(`, zero occurrences of `randomUUID` or `toISOString`, and imports `subscribeHostProjects` from `../host/projects.ts` (not `../host/index.ts`), `src/ui/surfaceRenderer.ts` imports `ProjectsState` only via `import type` from `../host/projects.ts` (not `../host/index.ts`), and neither `cardEvents.ts` nor `formatTime.ts` touches storage or imports `../host/index.ts`
