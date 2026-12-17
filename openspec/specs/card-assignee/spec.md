# card-assignee Specification

## Purpose

A person assigns an OpenChamber project from the host project list to any card or clears the assignment in the detail panel through the shared queued write path.

## Requirements

### Requirement: Domain card assignee functions

The domain MUST export `SetCardAssigneeInput`, `ClearCardAssigneeInput`, `setCardAssignee`, and `clearCardAssignee` from `src/domain/index.ts`. `TaskCard` MAY carry `readonly assigneeProjectId?: string` and `readonly assigneeSessionId?: string`; domain functions MUST never create or store `assigneeProjectId` or `assigneeSessionId` with `undefined`, `""`, or a whitespace-only string (an unassigned card MUST omit both `assigneeProjectId` and `assigneeSessionId` completely). `createCard` MUST keep returning a 6-key card with no `assigneeProjectId` or `assigneeSessionId` key.

`setCardAssignee(board, input)` MUST take `input = { id, projectId, nowIso }` (`SetCardAssigneeInput`) and MUST check, in this order:
1. if `input.projectId.trim()` is empty, throw `Project id is required`;
2. if no task in `board.tasks` has `input.id`, throw `Card not found: <id>`.

Otherwise `setCardAssignee` MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }` (preserving `board.userLabel` and `board.filters` when defined and omitting them when absent), where `tasks` keeps the length and order of `board.tasks`, every other task is the exact same object reference, and only the matching task is replaced at the same index by `{ ...old, assigneeProjectId: input.projectId, updatedAtIso: input.nowIso }` (storing `input.projectId` verbatim without trimming). Spreading `old` MUST preserve `columnId`, `createdAtIso`, `title`, `description`, `priority`, `comments` (exact same array reference), `assigneeSessionId` (when set), `runAttempts` (when set), and every other key on `old`.

`clearCardAssignee(board, input)` MUST take `input = { id, nowIso }` (`ClearCardAssigneeInput`). If no task in `board.tasks` has `input.id`, it MUST throw `Card not found: <id>`. If the card has any `runAttempts` element lacking `endedAtIso`, it MUST throw `Card has an open run attempt; leave running first` before mutating. Otherwise it MUST remove both `assigneeProjectId` and `assigneeSessionId` via `withoutAssignee(old)` (`const { assigneeProjectId: _omittedProject, assigneeSessionId: _omittedSession, ...rest } = card; return rest;`) and return `{ ...board, columns: BOARD_COLUMNS, tasks }` (preserving `board.userLabel` and `board.filters` when defined and omitting them when absent), replacing only the matching task at the same index by `{ ...withoutAssignee(old), updatedAtIso: input.nowIso }` while preserving `runAttempts` verbatim. These pure functions emit no events and leave `columnId` untouched (even if the card is already in `running` or `ready`); event logging runs through `applyBoardCommand` per `board-persistence`.

Key preservation is domain-level only: store deserialization and serialization keep whitelisting known task keys, so unknown extra keys are not persisted across `saveBoard`. Both `setCardAssignee` and `clearCardAssignee` MUST accept cards in any of the eight columns (`archived` included), MUST leave `columnId` unchanged, MUST impose no domain limit on `projectId` length (while `saveBoard` still rejects serialized boards exceeding `GUEST_STORAGE_VALUE_BYTES`), and MUST NOT mutate the input board or input object (including when throwing). Both functions MUST be idempotent for a card already assigned to the same `projectId` or already unassigned: both MUST succeed and update `updatedAtIso` without throwing. Existing `updateCard`, `moveCard`, and `addComment` functions MUST keep `assigneeProjectId` and `assigneeSessionId` when defined and omit them when absent, and preserve `runAttempts` verbatim when defined.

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
#### Scenario: Clear assignee rejects open run attempt

- **WHEN** `clearCardAssignee` runs on a card in `running` whose last `runAttempts` entry has no `endedAtIso`
- **THEN** it throws `Card has an open run attempt; leave running first` without modifying the board

#### Scenario: Clear assignee preserves closed runAttempts

- **WHEN** `clearCardAssignee` runs on a card with closed `runAttempts` and assignee keys set
- **THEN** assignee keys are removed, `runAttempts` is unchanged verbatim, and `columnId` is untouched

#### Scenario: Set assignee stores project id verbatim and preserves runAttempts

- **WHEN** `setCardAssignee` runs on a card with closed `runAttempts` and `assigneeSessionId: 'ses-1'`
- **THEN** `assigneeProjectId` updates, `runAttempts` and `assigneeSessionId` stay preserved

### Requirement: Host project subscription adapter

`src/host/projects.ts` MUST define and `src/host/index.ts` MUST export `PROJECTS_LOAD_ERROR_MESSAGE`, `ProjectsState`, and `subscribeHostProjects`. `src/ui/surfaceRenderer.ts` and `src/ui/boardFilters.ts` MUST import `ProjectsState` only as a type from `../host/projects.ts`, and `src/ui/boardReady.ts` MUST import `subscribeHostProjects` from `../host/projects.ts`, never from `../host/index.ts` (so importing UI modules never drags in host bootstrap runtime). `PROJECTS_LOAD_ERROR_MESSAGE` MUST equal `'Failed to load projects'`. `ProjectsState` MUST be the discriminated union:
- `{ readonly status: 'loading'; readonly projects: readonly GuestProject[] }`
- `{ readonly status: 'ready'; readonly projects: readonly GuestProject[] }`
- `{ readonly status: 'error'; readonly projects: readonly GuestProject[]; readonly message: string }`.

`subscribeHostProjects(host: HostClient, onState: (state: ProjectsState) => void): () => void` MUST call `host.onProjects(listener)` directly (with no `typeof` capability guard). For every emitted `GuestProjectsSnapshot` while active:
- it MUST defensively copy each element as `{ id: project.id, name: project.name, directory: project.directory }` into a new `projects` array so external mutations cannot alias renderer state;
- snapshot `state: 'loading'` MUST map to `{ status: 'loading', projects }`;
- snapshot `state: 'ready'` MUST map to `{ status: 'ready', projects }`;
- snapshot `state: 'error'` MUST map to `{ status: 'error', projects, message: PROJECTS_LOAD_ERROR_MESSAGE }`.

If `host.onProjects(listener)` returns a promise without throwing synchronously and no snapshot arrived synchronously during that call while still active, `subscribeHostProjects` MUST emit `{ status: 'loading', projects: [] }`. If a snapshot arrived synchronously before `host.onProjects` returned, it MUST NOT overwrite that snapshot with `{ status: 'loading', projects: [] }`. If `host.onProjects` throws synchronously, it MUST mark the subscription inactive and emit `{ status: 'error', projects: [], message }` (`reason instanceof Error ? reason.message : String(reason)`) with no prior `'loading'` emission. If the registration promise rejects while still active, it MUST mark the subscription inactive and emit `{ status: 'error', projects: [], message }` without retrying automatically (discarding any previously retained projects).

The returned cancel function MUST be idempotent: calling it marks the subscription inactive so later snapshots and late registration rejections are ignored, clears the stored unsubscribe handle, and calls the host unsubscribe at most once. If cancel is called before `host.onProjects`'s returned promise fulfills, the fulfillment handler MUST immediately invoke the resolved host unsubscribe once and store nothing.

#### Scenario: Sync ready snapshot skips synthetic loading state

- **WHEN** `host.onProjects(listener)` synchronously invokes `listener({ kind: 'projects', state: 'ready', projects: [{ id: 'p1', name: 'App', directory: '/app' }] })` before returning
- **THEN** `onState` receives only `[{ status: 'ready', projects: [{ id: 'p1', name: 'App', directory: '/app' }] }]` and no trailing `'loading'` state

#### Scenario: Async registration emits loading then maps snapshots and clones entries

- **WHEN** `host.onProjects` defers registration, the listener receives `{ kind: 'projects', state: 'loading', projects: [] }`, then `state: 'ready'` with project `p1`, and then `{ kind: 'projects', state: 'error', projects: [p1] }`, and the caller mutates the input project object after emission
- **THEN** `onState` receives initial `{ status: 'loading', projects: [] }`, snapshot `'loading'`, `'ready'` with a cloned `p1` untouched by caller mutation, and `{ status: 'error', projects: [clonedP1], message: 'Failed to load projects' }`

#### Scenario: Sync throw and async rejection report error without retry

- **WHEN** `host.onProjects` throws `new Error('NOT_GRANTED')`, and in another run rejects with `'denied'`
- **THEN** the sync throw emits only `{ status: 'error', projects: [], message: 'NOT_GRANTED' }` (no `'loading'`), the async rejection emits `'loading'` then `{ status: 'error', projects: [], message: 'denied' }`, and `host.onProjects` is called once per run with no retry

#### Scenario: Registration rejects after snapshot clears retained projects

- **WHEN** a `ready` snapshot with `[p1]` is delivered and the `host.onProjects` promise then rejects with `Error('x')`
- **THEN** `onState` receives `ready` `[p1]` and then `{ status: 'error', projects: [], message: 'x' }`, a subsequent listener snapshot is ignored, and `cancel()` calls no host unsubscribe

#### Scenario: Cancel before, after, and on late rejection

- **WHEN** `cancel()` is called before `host.onProjects`'s promise resolves, that promise then resolves with `unsubscribe`, and a snapshot arrives afterward
- **THEN** `unsubscribe` is called once immediately upon resolve, the late snapshot does not reach `onState`, and a second `cancel()` call does not call `unsubscribe` again
- **WHEN** `cancel()` is called before `host.onProjects`'s promise rejects
- **THEN** `onState` receives no error emission after `cancel()`
- **WHEN** `cancel()` is called twice after `host.onProjects` already resolved
- **THEN** `unsubscribe` is called once in total and later snapshots are ignored

---

### Requirement: Card assignee commands

`BoardHandlers` MUST include `onSetCardAssignee(cardId: string, projectId: string): Promise<BoardState>` and `onClearCardAssignee(cardId: string): Promise<BoardState>`. In `src/ui/boardReady.ts`, both commands MUST run through the shared private `applyAndSave` helper alongside create, edit, move, comment, user-label, dependency, filter, and session-start commands: wait behind the surface queue `tail`, reject with `Host is not ready` if `latestHost` is unset, `POST /v1/apply` with `{ type: 'setCardAssignee', input: { id: cardId, projectId } }` or `{ type: 'clearCardAssignee', input: { id: cardId } }` (no guest `nowIso`; service injects `nowIso`), applying `applyBoardCommand` emission rules for `card.assigned` and `card.unassigned`, and after apply resolves, when `host === latestHost` increment the load token by one and call `renderer.setEvents(nextEvents)` when present; in every case `applyAndSave` MUST resolve `outcome.board`.

Both commands MUST apply against the current service document, MUST persist `card.assigned`/`card.unassigned` to the service event log only when `card.assigneeProjectId` actually changes (keeping idempotent repeats as board-only updates with `[]` events), MUST reject with any read/domain/apply failure without advancing the load token or calling `renderer.setEvents`, MUST NOT stall subsequent queued commands, and MUST operate identically on both panel and page. Open guests MUST reload on `kanban-flow.board-changed`. `src/ui/boardReady.ts` MUST contain exactly **zero** `saveBoard(` call sites.

#### Scenario: Assign and unassign commands persist once under board key

- **WHEN** the service document holds card `a` (unassigned), `onSetCardAssignee('a', 'proj-1')` runs with service clock `'2026-12-04T05:00:00.000Z'`, then `onSetCardAssignee('a', 'proj-2')` runs, and then `onClearCardAssignee('a')` runs (and in another run `clearCardAssignee` clears a card that also had `assigneeSessionId: 'ses-1'`)
- **THEN** each mutating call persists service events (`card.assigned` without `previousProjectId`, `card.assigned` with `previousProjectId: 'proj-1'`, `card.unassigned` with `previousProjectId: 'proj-2'` — and `previousSessionId: 'ses-1'` when a session existed) and board state once via apply, updates `renderer.setEvents` when events append, returns the updated `BoardState`, and never uses guest `storage.set` after migrate

#### Scenario: Idempotent repeats still write once with updated timestamp

- **WHEN** `onSetCardAssignee('a', 'p1')` runs on card `a` already assigned `p1`, and `onClearCardAssignee('a')` runs on unassigned card `a`
- **THEN** each call resolves, apply updates board state once with `updatedAtIso` equal to service-injected `nowIso`, emits `[]` events for idempotent assign/unassign, and does not call `renderer.setEvents`

#### Scenario: Command failures do not write or stall queue

- **WHEN** a command fails with a read rejection, `projectId` is `'   '` -> `Project id is required`, card `'a'` is missing, service apply rejection, or oversize rejection, and a valid command is queued immediately after
- **THEN** the load token stays unchanged on failure and the subsequently queued command still executes and applies successfully

#### Scenario: Assignee commands share the surface queue

- **WHEN** `onCreateCard('todo', 'c')` and then `onSetCardAssignee('a', 'p1')` are called before the first apply settles
- **THEN** applies run in queue order on this surface, and the service document holds both card `c` (`card.created`) and `a.assigneeProjectId === 'p1'` (`card.assigned`)

#### Scenario: Earlier load does not overwrite and overlapping cross-surface writes follow last save

- **WHEN** a load starts, `onSetCardAssignee` or `onClearCardAssignee` succeeds, and the earlier load settles
- **THEN** the earlier load calls none of `setEvents`, `renderBoard`, `renderError`, or `clear`
- **WHEN** the panel and page both apply assignee changes through the service
- **THEN** the service document reflects serialized applies without guest storage last-writer-wins

#### Scenario: Single save site, direct projects import, and injected clock

- **WHEN** `src/ui/boardReady.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/cardEvents.ts`, and `src/ui/formatTime.ts` are read
- **THEN** `src/ui/boardReady.ts` contains exactly zero `saveBoard(`, board mutation apply wires omit guest `nowIso`, imports `subscribeHostProjects` from `../host/projects.ts` (not `../host/index.ts`), `src/ui/surfaceRenderer.ts` imports `ProjectsState` only via `import type` from `../host/projects.ts`, and neither `cardEvents.ts` nor `formatTime.ts` touches storage or imports `../host/index.ts`

### Requirement: Assignee selector and unassign UI

`SurfaceRenderer` MUST hold `private projects: ProjectsState = { status: 'loading', projects: [] }`, expose `setProjects(projects: ProjectsState): void`, and preserve `this.projects` across `clear()` and `renderError()` (which set `this.detail = null` and `this.filterView = null` so `setProjects` never paints when no board is painted). `AssigneeView` MUST be `{ section: HTMLElement; row: HTMLElement; selectHandle: SelectHandle }`, set by view-mode paint and reset to `null` when the board body is repainted; `selectHandle` MUST NOT be pushed to `this.handles` (so body teardown disposes `this.assigneeView?.selectHandle.dispose()` once and avoids double disposal).

`setProjects(next)` MUST perform no DOM mutation and no `update` call when `next` equals `this.projects` (`status`, optional `message`, and ordered `id`/`name`/`directory`). Otherwise `setProjects` MUST store a defensive clone (`id`, `name`, `directory`) of `next`, MUST call `this.refreshCardMeta()` (recomputing `div.board-card-meta` facts including `.board-card-children` `N/M` from `this.state`) and update `section.board-filters` in place via `syncBoardFilters` whenever `this.state !== undefined && this.filterView !== null` BEFORE checking `this.detail`, and when `this.state !== undefined && this.detail !== null && this.detail.mode === 'view' && this.assigneeView !== null` it MUST read the current card via `this.state.tasks.find((task) => task.id === this.detail.cardId)` and update `section.card-assignee` **in place** without rebuilding `section.card-dependencies` or `section.card-comments` (keeping unsent comment/name drafts and inputs intact), and ALSO sync `section.card-session` in place when applicable per `session-start`:
- call `selectHandle.update({ options, value, placeholder, disabled })` where `disabled` preserves `options.length === 0 || detail.assigneeBusy !== null || detail.sessionBusy === 'start'` (so an in-place `setProjects` update NEVER re-enables `Assignee` while `Start` is in flight), EXCEPT when `disabled` is `true` and `.oc-sdk-popup` is currently open inside `section.card-assignee`, in which case it MUST dispose `selectHandle`, mount a fresh `mountSelect` in `div.card-assignee-row`, and re-append any existing `button.oc-sdk-btn` after it so `section.card-assignee` contains no `.oc-sdk-popup` while preserving button order;
- replace only `.card-assignee-current`, `.card-assignee-status`, `.card-assignee-host-error`, and `.card-assignee-error` children inside `section.card-assignee` in deterministic order.
SDK selectors `.oc-sdk-select`, `.oc-sdk-trigger`, `.oc-sdk-trigger-value`, `.oc-sdk-popup`, `.oc-sdk-option-label`, and `button.oc-sdk-btn` refer to the `@openchamber/sdk` version pinned in `package.json`. Test and helper queries for `section.card-assignee` MUST scope select selectors to `section.card-assignee` so `Filter by project` inside `section.board-filters` and `Add parent` inside `section.card-dependencies` are never matched instead.

In view mode only of `section.card-detail`, the renderer MUST paint `section.card-assignee` after `div.card-detail-priority` and before conditional `section.card-session` / `div.card-detail-description` (leaving `card-dependencies`, `card-detail-actions`, `card-detail-move`, `card-comments`, and `card-events` in their view-mode order). Edit mode MUST paint no `section.card-assignee`. Direct children of `section.card-assignee` MUST appear in this order, each omitted when its condition is false:
1. `div.card-assignee-row`:
   - `@openchamber/sdk/ui` `mountSelect` with `label: 'Assignee'`, `searchable` omitted (`false`), `options` mapped verbatim from `this.projects.projects` (`{ id: p.id, label: p.name, hint: p.directory }`, no substitution for empty `name`, no deduplication of duplicate ids, no size limit), `value` set to `matched.id` when `projects.find((p) => p.id === card.assigneeProjectId)` exists and `null` otherwise, `disabled: options.length === 0 || detail.assigneeBusy !== null || detail.sessionBusy === 'start'`, `onChange: (projectId) => submitAssign(projectId)`, and `placeholder`:
     - `'Loading projects...'` when `status === 'loading'` and `options.length === 0`
     - `'Projects unavailable'` when `status === 'error'` and `options.length === 0`
     - `'No projects available'` when `status === 'ready'` and `options.length === 0`
     - `'Unassigned'` when `options.length > 0` and `card.assigneeProjectId === undefined`
     - `'Select project'` when `options.length > 0` and `card.assigneeProjectId !== undefined`
   - `mountButton` labeled `'Unassign'` (`loading: detail.assigneeBusy === 'clear'`, `disabled: detail.assigneeBusy !== null || detail.sessionBusy === 'start' || cardHasOpenRunAttempt(card)`), mounted ONLY when `card.assigneeProjectId !== undefined`.
2. `div.card-assignee-current` (`textContent`: `Assigned project: <id>`): mounted only when `card.assigneeProjectId !== undefined` and no item in `this.projects.projects` has `id === card.assigneeProjectId`.
3. `div.card-assignee-status` (`textContent`: `'Loading projects...'`): mounted only when `this.projects.status === 'loading'` and `options.length > 0`.
4. `div.card-assignee-host-error` (`textContent`: `this.projects.message`): mounted only when `this.projects.status === 'error'`.
5. `div.card-assignee-error` (`textContent`: `detail.assigneeError`): mounted only when `detail.assigneeError !== undefined`.

`DetailState` MUST track `assigneeBusy: 'assign' | 'clear' | null` (initially `null`) and `assigneeError: string | undefined` (initially `undefined`). `holdsDrafts` MUST include `detail.assigneeBusy !== null`, `detail.dependencyBusy !== null`, and `detail.sessionBusy !== null` (`assigneeError` alone MUST NOT hold the panel on card press). `Edit` MUST keep `assigneeBusy` and `assigneeError` (clearing only `detail.error`); `Close`, card removal, and load errors MUST drop them. Busy assign or unassign MUST NOT block `Edit`, `Close`, `Move to`, `Add parent`, `Remove`, `Start`, `Open session`, comments, drag-and-drop, or the create form; conversely while `detail.sessionBusy === 'start'`, both the `Assignee` select and `Unassign` button MUST be disabled and assignee commands MUST be blocked. `cardHasOpenRunAttempt(card)` MUST be true iff `card.runAttempts` is defined and some element lacks `endedAtIso`. The open-attempt gate MUST NOT set `assigneeBusy` or show `loading` on `'Unassign'` solely for that gate. `clearCardAssignee` domain rejection `Card has an open run attempt; leave running first` MUST surface in `detail.assigneeError`. `submitUnassign` MUST NOT call the handler when `cardHasOpenRunAttempt(card)`. `submitAssign(projectId)` / `submitUnassign()` MUST guard `detail !== null && handlers !== undefined && detail.assigneeBusy === null && detail.sessionBusy !== 'start' && detail.mode === 'view'`, set `assigneeBusy` (`'assign'` or `'clear'`), clear `assigneeError`, repaint, and call `handlers.onSetCardAssignee` or `handlers.onClearCardAssignee`. On resolve, if `this.detail?.detailId === detailId`: reset `assigneeBusy = null` and `assigneeError = undefined`, and on `submitUnassign` resolve additionally reset `sessionError = undefined` and `sessionWarning = undefined`; in every case (including closed panel or load error) it MUST call `this.renderBoard(next, handlers)`, keeping any open create form or move prompt that survived prior paint or error transitions. On reject, if `this.detail?.detailId === detailId` it MUST reset `assigneeBusy = null`, set `assigneeError = messageOf(reason)`, and repaint; otherwise it MUST ignore the rejection. Note that `@openchamber/sdk`'s `mountSelect` omits `onChange` when a user clicks an option whose `id` equals the current `value`.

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
#### Scenario: Unassign disabled while open attempt on running card

- **WHEN** a running card detail is open with an open last run attempt and assignee is set
- **THEN** `'Unassign'` is disabled and `section.card-assignee` shows no successful clear until the attempt is closed by leave or complete

#### Scenario: Unassign shows exact error when gate bypassed

- **WHEN** apply runs `clearCardAssignee` on a card that gained an open attempt concurrently
- **THEN** `div.card-assignee-error` shows `Card has an open run attempt; leave running first` and assignee keys remain set

### Requirement: Assignee styles

`panel/style.css` MUST define:
- `display: flex`, `flex-direction: column`, `gap: var(--board-gap)`, `min-width: 0`, and `overflow-wrap: anywhere` for `.card-assignee`;
- `display: flex`, `flex-wrap: wrap`, `align-items: flex-end`, and `gap: var(--board-gap)` for `.card-assignee-row`;
- `min-width: 0` and `overflow-wrap: anywhere` for `.card-assignee-current`, `.card-assignee-status`, `.card-assignee-host-error`, and `.card-assignee-error`.

Each listed selector MUST appear as a selector of a rule block (grouped selectors allowed) containing the required declarations. Those rule blocks MUST contain no declaration whose property name starts with `--` (no `--name:` definition) and no `px` token (`var(--board-gap)` is allowed).

#### Scenario: Assignee styles

- **WHEN** `panel/style.css` is read
- **THEN** `.card-assignee`, `.card-assignee-row`, `.card-assignee-current`, `.card-assignee-status`, `.card-assignee-host-error`, and `.card-assignee-error` each match rule declarations containing all required properties and none of those rule blocks contains a `--name:` property definition or `px`

### Requirement: Assignee commands use boardSlug

`setCardAssignee` and `clearCardAssignee` MUST `POST /v1/apply` with required top-level `boardSlug` for the selected board.

#### Scenario: Assign sends boardSlug

- **WHEN** the user assigns a project on selected board `ops`
- **THEN** apply includes `boardSlug: "ops"` and only that board’s card gains the assignee

### Requirement: Triage decompose may set child assignee inside composite chain

When `decomposeTriageCard` `kind: 'decompose'` expands, for each new child the service MUST append `setCardAssignee` for that child’s new id immediately after that child’s create (and optional description `updateCard`) and before any `linkCardParent` steps when either (1) the child wire includes a non-blank `assigneeProjectId`, or (2) the child wire has no non-blank `assigneeProjectId` and the triage parent card has a non-blank `assigneeProjectId`. In case (1) the project id MUST be the child’s wire value; in case (2) the project id MUST be the parent’s `assigneeProjectId`. When both the child lacks a non-blank assignee and the parent lacks one, the expand MUST NOT emit `setCardAssignee` for that child. `setCardAssignee` MUST copy only the project id and MUST NOT set `assigneeSessionId`. `specifyTriageCard` and decompose `kind: 'specify'` MUST NOT call `setCardAssignee`. Guest decompose after model parse MUST supply `assigneeProjectId` only from exact `project.name` resolution when the model names a project; agent `kanban_decompose` MUST use `assigneeProjectId` on wire children only for explicit overrides. Parent inheritance MUST apply equally to guest and agent expand paths.

#### Scenario: Decompose with assignee emits card.assigned in chain

- **WHEN** decompose creates child `c1` with `assigneeProjectId: 'p1'`
- **THEN** persisted child has `assigneeProjectId: 'p1'` and events include `card.assigned` for `c1` before link events

#### Scenario: Child without assignee inherits parent project

- **WHEN** the triage parent has `assigneeProjectId: 'p-parent'` and decompose creates child `c1` without a non-blank `assigneeProjectId`
- **THEN** persisted `c1` has `assigneeProjectId: 'p-parent'` and events include `card.assigned` for `c1` before link events

#### Scenario: Explicit child assignee overrides parent

- **WHEN** the triage parent has `assigneeProjectId: 'p-parent'` and decompose creates child `c1` with `assigneeProjectId: 'p-child'`
- **THEN** persisted `c1` has `assigneeProjectId: 'p-child'`

#### Scenario: Specify does not assign projects

- **WHEN** `specifyTriageCard` succeeds
- **THEN** no `card.assigned` event is appended for the target card

### Requirement: Stale release omits session while preserving project

`releaseStaleDispatchClaim` MUST preserve `assigneeProjectId` and MUST omit `assigneeSessionId`. Clear/set assignee commands MUST preserve `scheduledAtIso` and `dispatchFailureCount` when present. Setting or clearing assignee on a `ready` card MUST enqueue a claim+stale dispatcher wake.

#### Scenario: Stale keeps project clears session

- **WHEN** stale release runs on a running card with project `p1` and session `s1`
- **THEN** the ready card still has `assigneeProjectId: 'p1'` and omits `assigneeSessionId`

### Requirement: Bulk set assignee via setCardAssignee

Bulk change project MUST collect one project from `ProjectsState` options and apply sequential `setCardAssignee` with that project id among frozen visible targets in `board.tasks` order. Each step MUST use the living assignee command path and partial-success rules (one failure does not roll back prior successes in the batch).

#### Scenario: Sequential assignee in tasks order

- **WHEN** frozen targets appear as `a` then `b` in `tasks` and the user picks project `P`
- **THEN** `setCardAssignee` runs for `a` then `b` with project `P`

---

### Requirement: Bulk clear assignee skip and continue

Bulk clear assignee MUST walk frozen targets in `tasks` order. For a card with no assignee it MUST append a failure with exact message `Already unassigned` without apply. For assigned cards it MUST apply `clearCardAssignee`. Open-attempt clear rejections MUST use the living domain message and continue remaining targets.

#### Scenario: Already unassigned skipped

- **WHEN** bulk clear runs on a card with no `assigneeProjectId`
- **THEN** the failure list includes that card id with `Already unassigned` and no command apply runs for it

### Requirement: Assignee commands preserve runtime pin

`setCardAssignee` and `clearCardAssignee` MUST preserve `skills`, `model`, and `modelProvider` when present.

#### Scenario: Clear assignee keeps pin

- **WHEN** a card with `skills: ['a']` and an assignee is cleared
- **THEN** the card still has `skills: ['a']` and omits assignee fields per living clear rules

### Requirement: Assignee changes preserve goal fields

Set/clear assignee MUST preserve goal, tenant, and pin fields (clearing assignee still clears session id per living rules and does not clear `goal`).

#### Scenario: Clear assignee keeps goal flag

- **WHEN** assignee is cleared on a card with `goal: true`
- **THEN** `goal: true` remains and assignee fields are cleared per living rules

### Requirement: Swarm expand assigns worker verifier assembler

After each worker, verifier, and assembler `createCard` in the swarm chain, expand MUST issue `setCardAssignee` with that role’s non-blank `assigneeProjectId`. Blank assignee ids MUST be rejected before the chain runs.

#### Scenario: Verifier receives assignee

- **WHEN** a valid swarm apply includes verifier `assigneeProjectId: "proj-v"`
- **THEN** the verifier card’s `assigneeProjectId` is `proj-v`

#### Scenario: Worker and assembler receive assignees

- **WHEN** a valid swarm apply includes worker `assigneeProjectId: "proj-w"` and assembler `assigneeProjectId: "proj-a"`
- **THEN** that worker’s `assigneeProjectId` is `proj-w` and the assembler’s is `proj-a`

#### Scenario: Blank worker assignee rejects before chain

- **WHEN** `applySwarmTemplate` is posted with a blank worker `assigneeProjectId`
- **THEN** the response is HTTP 400 with `Project id is required` and no write occurs

### Requirement: Unassign is a quieter action

Unassign MUST use a ghost or secondary variant, not the same primary weight as Start session or Edit. It MUST remain readable under surface-form-chrome token rules.

#### Scenario: Unassign is not primary

- **WHEN** an assigned card detail shows Unassign
- **THEN** Unassign does not use the primary/default solid treatment reserved for the main action
