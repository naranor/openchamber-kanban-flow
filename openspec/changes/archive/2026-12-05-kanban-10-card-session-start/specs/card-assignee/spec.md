## MODIFIED Requirements

### Requirement: Domain card assignee functions

The domain MUST export `SetCardAssigneeInput`, `ClearCardAssigneeInput`, `setCardAssignee`, and `clearCardAssignee` from `src/domain/index.ts`. `TaskCard` MAY carry `readonly assigneeProjectId?: string` and `readonly assigneeSessionId?: string`; domain functions MUST never create or store `assigneeProjectId` or `assigneeSessionId` with `undefined`, `""`, or a whitespace-only string (an unassigned card MUST omit both `assigneeProjectId` and `assigneeSessionId` completely). `createCard` MUST keep returning a 6-key card with no `assigneeProjectId` or `assigneeSessionId` key.

`setCardAssignee(board, input)` MUST take `input = { id, projectId, nowIso }` (`SetCardAssigneeInput`) and MUST check, in this order:
1. if `input.projectId.trim()` is empty, throw `Project id is required`;
2. if no task in `board.tasks` has `input.id`, throw `Card not found: <id>`.

Otherwise `setCardAssignee` MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }` (preserving `board.userLabel` and `board.filters` when defined and omitting them when absent), where `tasks` keeps the length and order of `board.tasks`, every other task is the exact same object reference, and only the matching task is replaced at the same index by `{ ...old, assigneeProjectId: input.projectId, updatedAtIso: input.nowIso }` (storing `input.projectId` verbatim without trimming). Spreading `old` MUST preserve `columnId`, `createdAtIso`, `title`, `description`, `priority`, `comments` (exact same array reference), `assigneeSessionId` (when set), and every other key on `old`.

`clearCardAssignee(board, input)` MUST take `input = { id, nowIso }` (`ClearCardAssigneeInput`). If no task in `board.tasks` has `input.id`, it MUST throw `Card not found: <id>`. Otherwise it MUST remove both `assigneeProjectId` and `assigneeSessionId` via `withoutAssignee(old)` (`const { assigneeProjectId: _omittedProject, assigneeSessionId: _omittedSession, ...rest } = card; return rest;`) and return `{ ...board, columns: BOARD_COLUMNS, tasks }` (preserving `board.userLabel` and `board.filters` when defined and omitting them when absent), replacing only the matching task at the same index by `{ ...withoutAssignee(old), updatedAtIso: input.nowIso }`. These pure functions emit no events and leave `columnId` untouched (even if the card is already in `running` or `ready`); event logging runs through `applyBoardCommand` per `board-persistence`.

Key preservation is domain-level only: store deserialization and serialization keep whitelisting known task keys, so unknown extra keys are not persisted across `saveBoard`. Both `setCardAssignee` and `clearCardAssignee` MUST accept cards in any of the eight columns (`archived` included), MUST leave `columnId` unchanged, MUST impose no domain limit on `projectId` length (while `saveBoard` still rejects serialized boards exceeding `GUEST_STORAGE_VALUE_BYTES`), and MUST NOT mutate the input board or input object (including when throwing). Both functions MUST be idempotent for a card already assigned to the same `projectId` or already unassigned: both MUST succeed and update `updatedAtIso` without throwing. Existing `updateCard`, `moveCard`, and `addComment` functions MUST keep `assigneeProjectId` and `assigneeSessionId` when defined and omit them when absent.

#### Scenario: Set assignee stores project id verbatim and updates timestamp

- **WHEN** `setCardAssignee` runs on a board with cards `a`, `b`, `c` (`b` in `todo` with `priority: 2`, `comments`, `assigneeProjectId: 'proj-0'`, `assigneeSessionId: 'ses-1'`, and an unknown extra key `futureKey: 'x'`), `input = { id: 'b', projectId: ' proj-1 ', nowIso: '2026-12-04T05:00:00.000Z' }`, `userLabel: 'Ann'`, and `filters: { search: 'x' }`
- **THEN** `tasks` keeps length 3 with `a` and `c` as the exact same object references, `b` at index 1 has `assigneeProjectId: ' proj-1 '` verbatim, preserved `assigneeSessionId: 'ses-1'`, `updatedAtIso: '2026-12-04T05:00:00.000Z'`, unchanged `columnId`, `createdAtIso`, `title`, `description`, `priority`, the exact same `comments` array reference, `futureKey: 'x'`, `columns` equals `BOARD_COLUMNS`, `board.userLabel` stays `'Ann'`, and `board.filters` stays `{ search: 'x' }`

#### Scenario: Clear assignee removes only assigneeProjectId key

- **WHEN** `clearCardAssignee` runs on card `b` with `assigneeProjectId: 'proj-1'`, `priority: 2`, `comments`, and an unknown extra key `futureKey: 'x'`, on a board with `filters: { showArchived: true }`
- **THEN** the updated card has `'assigneeProjectId' in card === false`, `updatedAtIso` equals `nowIso`, `columnId`, `priority`, the `comments` array reference, and `futureKey: 'x'` are preserved, other tasks keep object identity, and `board.userLabel` and `board.filters` are preserved when set or omitted when absent

#### Scenario: Clear assignee also removes assigneeSessionId

- **WHEN** `clearCardAssignee` runs on card `b` with `assigneeProjectId: 'proj-1'`, `assigneeSessionId: 'ses-1'`, `priority: 2`, `comments`, and `futureKey: 'x'` in `running`
- **THEN** the updated card has `'assigneeProjectId' in card === false` and `'assigneeSessionId' in card === false`, `columnId` stays `'running'`, `updatedAtIso` equals `nowIso`, and `priority`, `comments`, and `futureKey: 'x'` stay preserved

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

- **WHEN** `createCard` creates a card, and `updateCard`, `moveCard`, and `addComment` run on a card with `assigneeProjectId: 'proj-1'` and `assigneeSessionId: 'ses-1'` and on a card without either
- **THEN** `createCard` returns exactly the six base keys with `'assigneeProjectId' in card === false` and `'assigneeSessionId' in card === false`, and `updateCard`, `moveCard`, and `addComment` keep both `assigneeProjectId: 'proj-1'` and `assigneeSessionId: 'ses-1'` on the assigned card and omit both keys on the unassigned card

#### Scenario: Barrels export the assignee API

- **WHEN** `src/domain/index.ts` and `src/host/index.ts` are imported
- **THEN** `src/domain/index.ts` exports `setCardAssignee` and `clearCardAssignee` (with `SetCardAssigneeInput` and `ClearCardAssigneeInput` type exports), and `src/host/index.ts` exports `PROJECTS_LOAD_ERROR_MESSAGE === 'Failed to load projects'` and `subscribeHostProjects` (with `ProjectsState` type export)

---

### Requirement: Card assignee commands

`BoardHandlers` MUST include `onSetCardAssignee(cardId: string, projectId: string): Promise<BoardState>` and `onClearCardAssignee(cardId: string): Promise<BoardState>`. In `src/ui/boardReady.ts`, both commands MUST run through the shared private `applyAndSave` helper alongside create, edit, move, comment, user-label, dependency, filter, and session-start commands: wait behind the surface queue `tail`, call `loadBoard(BOARD_STORAGE_KEY)` on `latestHost` (rejecting with `Host is not ready` if no ready call set the host — a guard unreachable through the public API because handlers reach the renderer only after a ready call; no scenario), apply `applyBoardCommand(board, { type: 'setCardAssignee', input: { id: cardId, projectId, nowIso: deps.nowIso() } })` (emitting `card.assigned`, with `previousProjectId` when changing from a previous id, **only when `after.assigneeProjectId !== before.assigneeProjectId`**, and `[]` on an idempotent repeat) or `applyBoardCommand(board, { type: 'clearCardAssignee', input: { id: cardId, nowIso: deps.nowIso() } })` (emitting `card.unassigned` with `previousProjectId` and optional `previousSessionId: before.assigneeSessionId` **only when `before.assigneeProjectId !== undefined`**, and `[]` when already unassigned), persist through the single `saveBoard(BOARD_STORAGE_KEY, outcome.board, outcome.events.length === 0 ? undefined : { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: outcome.events })` call site in `src/ui/boardReady.ts`, and after `saveBoard` resolves, when `host === latestHost` increment the load token by one and call `renderer.setEvents(nextEvents)` (when `nextEvents !== undefined`); in every case `applyAndSave` MUST resolve `outcome.board`.

Both commands MUST re-read `kanban-flow.board` before saving, MUST persist `card.assigned`/`card.unassigned` to `kanban-flow.events` only when `card.assigneeProjectId` actually changes (keeping idempotent repeats single-key writes to `kanban-flow.board` with zero `kanban-flow.events` reads/writes and zero `renderer.setEvents` calls), MUST create no key other than `kanban-flow.board` and `kanban-flow.events`, MUST reject with any read/domain/oversize/write/rollback error without advancing the load token or calling `renderer.setEvents` (and without calling `storage.set` on read, domain, or oversize errors), MUST NOT stall subsequent queued commands, and MUST operate identically on both panel and page without cross-surface refresh.

#### Scenario: Assign and unassign commands persist once under board key

- **WHEN** storage holds card `a` (unassigned), `onSetCardAssignee('a', 'proj-1')` runs with clock `'2026-12-04T05:00:00.000Z'`, then `onSetCardAssignee('a', 'proj-2')` runs, and then `onClearCardAssignee('a')` runs (and in another run `clearCardAssignee` clears a card that also had `assigneeSessionId: 'ses-1'`)
- **THEN** each call persists `kanban-flow.events` (`card.assigned` without `previousProjectId`, `card.assigned` with `previousProjectId: 'proj-1'`, `card.unassigned` with `previousProjectId: 'proj-2'` — and `previousSessionId: 'ses-1'` when a session existed) and `kanban-flow.board` once via `saveBoard`, updates `renderer.setEvents`, returns the updated `BoardState`, and never uses another storage key or `storage.delete`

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

---

### Requirement: Assignee selector and unassign UI

`SurfaceRenderer` MUST hold `private projects: ProjectsState = { status: 'loading', projects: [] }`, expose `setProjects(projects: ProjectsState): void`, and preserve `this.projects` across `clear()` and `renderError()` (which set `this.detail = null` and `this.filterView = null` so `setProjects` never paints when no board is painted). `AssigneeView` MUST be `{ section: HTMLElement; row: HTMLElement; selectHandle: SelectHandle }`, set by view-mode paint and reset to `null` when the board body is repainted; `selectHandle` MUST NOT be pushed to `this.handles` (so body teardown disposes `this.assigneeView?.selectHandle.dispose()` once and avoids double disposal).

`setProjects(next)` MUST perform no DOM mutation and no `update` call when `next` equals `this.projects` (`status`, optional `message`, and ordered `id`/`name`/`directory`). Otherwise `setProjects` MUST store a defensive clone (`id`, `name`, `directory`) of `next`, MUST call `this.refreshCardMeta()` (recomputing `div.board-card-meta` facts including `.board-card-children` `N/M` from `this.state`) and update `section.board-filters` in place via `syncBoardFilters` whenever `this.state !== undefined && this.filterView !== null` BEFORE checking `this.detail`, and when `this.state !== undefined && this.detail !== null && this.detail.mode === 'view' && this.assigneeView !== null` it MUST read the current card via `this.state.tasks.find((task) => task.id === this.detail.cardId)` and update `section.card-assignee` **in place** without rebuilding `section.card-dependencies` or `section.card-comments` (keeping unsent comment/name drafts and inputs intact), and ALSO sync `section.card-session` in place when applicable per `session-start`:
- call `selectHandle.update({ options, value, placeholder, disabled })` where `disabled` preserves `options.length === 0 || detail.assigneeBusy !== null || detail.sessionBusy === 'start'` (so an in-place `setProjects` update NEVER re-enables `Assignee` while `Start` is in flight), EXCEPT when `disabled` is `true` and `.oc-sdk-popup` is currently open inside `section.card-assignee`, in which case it MUST dispose `selectHandle`, mount a fresh `mountSelect` in `div.card-assignee-row`, and re-append any existing `button.oc-sdk-btn` after it so `section.card-assignee` contains no `.oc-sdk-popup` while preserving button order;
- replace only `.card-assignee-current`, `.card-assignee-status`, `.card-assignee-host-error`, and `.card-assignee-error` children inside `section.card-assignee` in deterministic order.
SDK selectors `.oc-sdk-select`, `.oc-sdk-trigger`, `.oc-sdk-trigger-value`, `.oc-sdk-popup`, `.oc-sdk-option-label`, and `button.oc-sdk-btn` refer to the `@openchamber/sdk` version pinned in `package.json`. Test and helper queries for `section.card-assignee` MUST scope select selectors to `section.card-assignee` so `Filter by assignee` inside `section.board-filters` and `Add parent` inside `section.card-dependencies` are never matched instead.

In view mode only of `section.card-detail`, the renderer MUST paint `section.card-assignee` after `div.card-detail-priority` and before conditional `section.card-session` / `div.card-detail-description` (leaving `card-dependencies`, `card-detail-actions`, `card-detail-move`, `card-comments`, and `card-events` in their view-mode order). Edit mode MUST paint no `section.card-assignee`. Direct children of `section.card-assignee` MUST appear in this order, each omitted when its condition is false:
1. `div.card-assignee-row`:
   - `@openchamber/sdk/ui` `mountSelect` with `label: 'Assignee'`, `searchable` omitted (`false`), `options` mapped verbatim from `this.projects.projects` (`{ id: p.id, label: p.name, hint: p.directory }`, no substitution for empty `name`, no deduplication of duplicate ids, no size limit), `value` set to `matched.id` when `projects.find((p) => p.id === card.assigneeProjectId)` exists and `null` otherwise, `disabled: options.length === 0 || detail.assigneeBusy !== null || detail.sessionBusy === 'start'`, `onChange: (projectId) => submitAssign(projectId)`, and `placeholder`:
     - `'Loading projects...'` when `status === 'loading'` and `options.length === 0`
     - `'Projects unavailable'` when `status === 'error'` and `options.length === 0`
     - `'No projects available'` when `status === 'ready'` and `options.length === 0`
     - `'Unassigned'` when `options.length > 0` and `card.assigneeProjectId === undefined`
     - `'Select project'` when `options.length > 0` and `card.assigneeProjectId !== undefined`
   - `mountButton` labeled `'Unassign'` (`loading: detail.assigneeBusy === 'clear'`, `disabled: detail.assigneeBusy !== null || detail.sessionBusy === 'start'`), mounted ONLY when `card.assigneeProjectId !== undefined`.
2. `div.card-assignee-current` (`textContent`: `Assigned project: <id>`): mounted only when `card.assigneeProjectId !== undefined` and no item in `this.projects.projects` has `id === card.assigneeProjectId`.
3. `div.card-assignee-status` (`textContent`: `'Loading projects...'`): mounted only when `this.projects.status === 'loading'` and `options.length > 0`.
4. `div.card-assignee-host-error` (`textContent`: `this.projects.message`): mounted only when `this.projects.status === 'error'`.
5. `div.card-assignee-error` (`textContent`: `detail.assigneeError`): mounted only when `detail.assigneeError !== undefined`.

`DetailState` MUST track `assigneeBusy: 'assign' | 'clear' | null` (initially `null`) and `assigneeError: string | undefined` (initially `undefined`). `holdsDrafts` MUST include `detail.assigneeBusy !== null`, `detail.dependencyBusy !== null`, and `detail.sessionBusy !== null` (`assigneeError` alone MUST NOT hold the panel on card press). `Edit` MUST keep `assigneeBusy` and `assigneeError` (clearing only `detail.error`); `Close`, card removal, and load errors MUST drop them. Busy assign or unassign MUST NOT block `Edit`, `Close`, `Move to`, `Add parent`, `Remove`, `Start`, `Open session`, comments, drag-and-drop, or the create form; conversely while `detail.sessionBusy === 'start'`, both the `Assignee` select and `Unassign` button MUST be disabled and assignee commands MUST be blocked. `submitAssign(projectId)` / `submitUnassign()` MUST guard `detail !== null && handlers !== undefined && detail.assigneeBusy === null && detail.sessionBusy !== 'start' && detail.mode === 'view'`, set `assigneeBusy` (`'assign'` or `'clear'`), clear `assigneeError`, repaint, and call `handlers.onSetCardAssignee` or `handlers.onClearCardAssignee`. On resolve, if `this.detail?.detailId === detailId`: reset `assigneeBusy = null` and `assigneeError = undefined`, and on `submitUnassign` resolve additionally reset `sessionError = undefined` and `sessionWarning = undefined`; in every case (including closed panel or load error) it MUST call `this.renderBoard(next, handlers)`, keeping any open create form or move prompt that survived prior paint or error transitions. On reject, if `this.detail?.detailId === detailId` it MUST reset `assigneeBusy = null`, set `assigneeError = messageOf(reason)`, and repaint; otherwise it MUST ignore the rejection. Note that `@openchamber/sdk`'s `mountSelect` omits `onChange` when a user clicks an option whose `id` equals the current `value`.

`div.board-card` tiles MUST stay free of inline filter controls (rendering card title and optional `div.board-card-meta` footer per `board-columns`). `src/ui/surfaceRenderer.ts` MUST NOT call `scrollIntoView`, MUST NOT use `.get(`, `.set(`, `.delete(`, or `saveBoard`, MUST have no match for `/blocked|done|archived/`, and MUST make zero runtime `focus()` or `scrollIntoView()` calls from its filter or assignee-sync paths (preserving only form/edit/close focus calls from the board polish baseline).

#### Scenario: Section placement and all five explicit select placeholders

- **WHEN** an unassigned card opens in view mode under `(1)` `loading` with `[]`, `(2)` `error` with `[]`, `(3)` `ready` with `[]`, `(4)` `ready` with `[p1]`, and `(5)` an assigned card `'missing-id'` opens under `ready` with `[p1]`
- **THEN** `section.card-assignee` appears immediately after `div.card-detail-priority` before conditional `section.card-session` / `div.card-detail-description`, the trigger label reads `'Loading projects...'`, `'Projects unavailable'`, `'No projects available'`, `'Unassigned'`, and `'Select project'` respectively, the trigger is disabled when `options.length === 0` and enabled when `options.length > 0`, and `'Unassign'` exists only in case `(5)` along with `div.card-assignee-current` reading `'Assigned project: missing-id'`

#### Scenario: Retained projects, loading-to-ready assigned transition, empty-option unassign, and verbatim host options

- **WHEN** `setProjects` emits `'loading'` with `[p1]` and then `'error'` with `[p1]` and `'Failed to load projects'`
- **THEN** `div.card-assignee-status` shows `'Loading projects...'` in `'loading'`, `div.card-assignee-host-error` shows `'Failed to load projects'` in `'error'`, and the selector stays enabled with `p1`
- **WHEN** an assigned card (`p1`) opens under `loading` with `[]` and `setProjects` then emits `ready` with `[p1]`
- **THEN** `div.card-assignee-current` disappears, the trigger shows `'App'`, and `'Unassign'` remains
- **WHEN** an assigned card opens under `error` with `[]`
- **THEN** the trigger is disabled with `'Projects unavailable'`, `'Unassign'` remains enabled, and clicking `'Unassign'` clears the assignment
- **WHEN** host projects hold `[{ id: 'empty', name: '', directory: '/d' }, { id: 'dup', name: 'First', directory: '/a' }, { id: 'dup', name: 'Second', directory: '/b' }, { id: '  ', name: 'Blank', directory: '/b' }]`
- **THEN** options render verbatim with empty label for `'empty'` and both `'dup'` entries preserved, and picking `'  '` calls `onSetCardAssignee('a', '  ')`, rejects, shows `'Project id is required'` in `div.card-assignee-error`, and keeps the card unassigned

#### Scenario: Picking a project and unassigning manage busy state and handle errors

- **WHEN** card `a` has a parent link and another candidate card on the board while no dependency command is busy, project `'p1'` is picked from the selector, and `onSetCardAssignee` has not settled
- **THEN** `onSetCardAssignee('a', 'p1')` runs once, the trigger (still showing the previously stored value) and `'Unassign'` (if shown) stay disabled, clicking card `'b'` does not close `'a'`, `Send`, `Save name` or `Change name`, `Edit`, `Close`, the `Move to` select trigger (`'Choose column'`), `Add parent`, `Remove`, and `+` remain enabled, a drop on another column calls `onMoveCard`, and resolving updates the trigger to `'App'` and shows `'Unassign'`
- **WHEN** `'Unassign'` is clicked and `onClearCardAssignee` has not settled
- **THEN** `onClearCardAssignee('a')` runs once, `'Unassign'` has `data-loading="true"` and trigger is disabled (still showing the previously stored value), and resolving returns to `'Unassigned'` and removes `'Unassign'`
- **WHEN** `Start` is in flight (`detail.sessionBusy === 'start'`) on assigned `ready` card `a` (including when `setProjects` updates to `[p1, p2]` mid-Start)
- **THEN** both `Assignee` trigger and `'Unassign'` stay disabled (`'Unassign'` without a `loading` spinner), neither `onSetCardAssignee` nor `onClearCardAssignee` fires, and `Start` keeps its `loading` spinner
- **WHEN** `onSetCardAssignee` or `onClearCardAssignee` rejects with `Error('boom')`, non-`Error` `7`, or oversize storage error
- **THEN** `div.card-assignee-error` shows `'boom'`, `'7'`, or `Board is too large for host storage: <bytes> bytes, limit 65536`, controls re-enable, and clicking another card switches away once `assigneeBusy` is `null`
- **WHEN** card `a` is already assigned `'p1'` and the user clicks option `'p1'` in the popup
- **THEN** the popup closes without firing `onSetCardAssignee` (per SDK `mountSelect` behavior)

#### Scenario: In-place setProjects sync matches full paint, preserves drafts, skips equal states, and closes popup on disable

- **WHEN** a user has typed `'draft'` into `Comment` (or opened the select popup while `[p1]` is ready) and `setProjects` updates to `ready` with `[p1, p2]`
- **THEN** `section.card-assignee` and `section.board-filters` update in place with `[p1, p2]`, `div.board-card-meta` preserves `.board-card-children` `N/M`, `section.card-comments` keeps the exact same input element and `'draft'`, and the open popup remains open with the updated options
- **WHEN** the same card and `ProjectsState` are rendered via a full `paint()` and via an in-place `setProjects` update (popup closed)
- **THEN** `section.card-assignee`'s `outerHTML` is identical after normalizing `oc-sdk-select-<N>` ids
- **WHEN** the select popup is open and `setProjects` updates to `ready` with `[]`
- **THEN** `section.card-assignee` contains no `.oc-sdk-popup`, trigger is disabled with `'No projects available'`, and `'Unassign'` (if shown) remains in `div.card-assignee-row` after the select container
- **WHEN** `setProjects` receives an equal `ProjectsState`, or runs before the first paint or after `renderError`/`clear`
- **THEN** equal updates produce zero `MutationObserver` DOM mutations, and pre-paint/post-error calls mount nothing

#### Scenario: Edit mode, close/reopen, gone card, load error, and both surfaces

- **WHEN** assign is pending and `Edit` is pressed, and the command rejects with `Error('boom')`
- **THEN** edit mode omits `section.card-assignee`, and after `Cancel` returns to view mode `div.card-assignee-error` shows `'boom'` and `assigneeBusy` is `null`
- **WHEN** assign is pending while `Edit` is open with edit draft `'D'`, and the command resolves
- **THEN** edit draft `'D'` stays intact, and after `Cancel` the trigger shows the newly assigned project with no busy state
- **WHEN** assign is pending and a load paints a board without card `a`
- **THEN** `section.card-detail` closes
- **WHEN** `Close` is pressed while assign is pending, card `a` is reopened before resolve, and the pending command then resolves
- **THEN** reopening shows a non-busy assignee section, and on resolve the reopened panel stays non-busy, shows the assigned project name with `'Unassign'`, and shows no `div.card-assignee-error`
- **WHEN** a load error (`Error` or non-`Error` value) occurs while assign is pending and the command then resolves
- **THEN** the saved board replaces the error screen with no `section.card-detail` and no `section.card-move`
- **WHEN** an open create form and move prompt exist (with no intervening load error) while assign is pending and the command resolves
- **THEN** the saved board repaints while keeping the open create form and move prompt
- **WHEN** panel and page surfaces mount on a shared store and host projects
- **THEN** both render `section.card-assignee` with the same child sequence and text content, and assign/unassign persists under `kanban-flow.board`

#### Scenario: Renderer source rules, no renderer focus or scroll calls, and tile minimalism

- **WHEN** `src/ui/surfaceRenderer.ts` is inspected and when painting, `setProjects` (popup closed or closing on disable), `Unassign`, and post-`onChange` `submitAssign` run with spies on `focus` and `scrollIntoView`
- **THEN** `src/ui/surfaceRenderer.ts` contains no `.get(`, `.set(`, `.delete(`, `saveBoard`, `scrollIntoView`, or `/blocked|done|archived/`, `div.board-card` contains no filter controls, and those non-open-popup paths make zero `focus` and `scrollIntoView` calls (while `setProjects` with an open non-empty popup may trigger SDK `mountSelect`'s internal `scrollIntoView`)

---

### Requirement: Assignee styles

`panel/style.css` MUST define:
- `display: flex`, `flex-direction: column`, `gap: var(--board-gap)`, `min-width: 0`, and `overflow-wrap: anywhere` for `.card-assignee`;
- `display: flex`, `flex-wrap: wrap`, `align-items: flex-end`, and `gap: var(--board-gap)` for `.card-assignee-row`;
- `min-width: 0` and `overflow-wrap: anywhere` for `.card-assignee-current`, `.card-assignee-status`, `.card-assignee-host-error`, and `.card-assignee-error`.

Each listed selector MUST appear as a selector of a rule block (grouped selectors allowed) containing the required declarations. Those rule blocks MUST contain no declaration whose property name starts with `--` (no `--name:` definition) and no `px` token (`var(--board-gap)` is allowed).

#### Scenario: Assignee styles

- **WHEN** `panel/style.css` is read
- **THEN** `.card-assignee`, `.card-assignee-row`, `.card-assignee-current`, `.card-assignee-status`, `.card-assignee-host-error`, and `.card-assignee-error` each match rule declarations containing all required properties and none of those rule blocks contains a `--name:` property definition or `px`
