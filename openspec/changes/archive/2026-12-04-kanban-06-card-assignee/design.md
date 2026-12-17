## Context

Slices 1–5 (`kanban-01-board-columns` through `kanban-05-card-comments`) are archived and define the living specs `board-columns`, `card-creation`, `card-ordering`, `card-markdown`, `card-editing`, `card-move`, and `card-comments`. Currently:
- `package.json` declares no `openchamber.contributes.capabilities`.
- `src/domain/board.ts` defines `TaskCard` (`id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, optional `priority`, optional non-empty `comments`), `BoardState` (`columns`, `tasks`, optional `userLabel`), `createCard`, `updateCard` (preserving extra card keys via `withoutPriority(old)`), `moveCard` (preserving extra card keys via `{ ...old, ... }`), `addComment` (preserving extra card keys via `{ ...old, ... }`), and `setUserLabel`.
- `src/store/boardRepository.ts` serializes/deserializes `kanban-flow.board` with `GUEST_STORAGE_VALUE_BYTES` enforcement on `saveBoard` and no writes or byte-size rejections on `loadBoard`.
- `src/host/` exports only `bootstrapHostSurface` (`src/host/bootstrap.ts`).
- `src/ui/boardReady.ts` owns the per-surface load token `current`, command queue `tail`, and single `saveBoard(` call inside `applyAndSave`.
- `src/ui/surfaceRenderer.ts` renders view mode of `section.card-detail` with `card-detail-title`, `card-detail-priority`, `card-detail-description`, optional `card-detail-error`, `card-detail-actions`, `card-detail-move`, and `card-comments`.

Per `@openchamber/sdk` (`host.d.ts`, `workspace.d.ts`, `workspace-schemas.js`, `API.md`, `README.md`, `DOCUMENTATION.md`), `HostClient.onProjects(listener)` and `HostClient.listProjects()` require the `sessions` capability and emit `GuestProjectsSnapshot` (`{ kind: 'projects', state: 'loading' | 'ready' | 'error', projects: GuestProject[] }` where each project has `{ id, name, directory }`).

## Goals / Non-Goals

**Goals:**
- Let a user select an OpenChamber project from the host's live project list (`onProjects`) as a card's assignee, and clear it via an explicit `Unassign` button, on both the rail panel and full-screen page.
- Store optional `assigneeProjectId?: string` on `TaskCard` in `kanban-flow.board`, preserving all other card keys (including future sibling `assigneeSessionId`), `columnId`, and `board.userLabel` while remaining backward-compatible with slice 4/5 documents.
- Declare only the needed `"sessions"` capability in `package.json` and manage host subscription lifecycle cleanly in `src/host/projects.ts`.
- Keep one queued write path (`applyAndSave`, single `saveBoard(` call), handle loading/empty/error/missing-project states explicitly with zero implicit defaults/fallbacks, and update `section.card-assignee` in place on `setProjects` without tearing down comment drafts or open forms.

**Non-Goals:**
- Starting sessions or creating worktrees, or adding `"prompt"` capability or `assigneeSessionId` schema/persistence (slice 10).
- Filtering board columns by assignee or showing assignee badges on `div.board-card` tiles (slice 7).
- Writing an event log key or logging assign/unassign events (slice 9).
- Live cross-surface board sync (slice 16) or host-service persistence (slice 11).
- Domain or UI limits on project list size or `projectId` length, automatic retries on `onProjects` refusal, deduplication/relabeling of host project entries, `searchable` filtering in `mountSelect`, or editing goal files (`openspec/goals/hermes-kanban-board/*`).

## Decisions

### Manifest (`package.json`)
- Set `openchamber.contributes.capabilities` to `["sessions"]` (omitting `"prompt"` until slice 10).
- **Deviation from `openspec/goals/hermes-kanban-board/{brainstorm,proposal,design,queue}.md`**: goal documents projected `sessions` + `prompt` together at slice 10 and queue 16 referred to "`sessions` of slice 10". Alternative "defer `sessions` to slice 10" is rejected: queue item 6 requires the host project list, `onProjects` is gated by `sessions`, and `AGENTS.md` + goal `brainstorm.md` require declaring each capability in the first slice that uses it. Goal documents stay unedited; slice 10 MUST take `['sessions']` as its baseline from the living `board-columns` spec and add only `"prompt"`, and queue 16 is already satisfied by slice 6. Note that `@openchamber/sdk` bundles `listProjects`/`onProjects` under `sessions` (which also covers starting sessions/worktrees), though slice 6 calls only `onProjects`.

### Domain (`src/domain/board.ts`, `src/domain/index.ts`)
- **Card shape**: `TaskCard` gains `readonly assigneeProjectId?: string`. Domain functions never store `undefined`, `""`, or whitespace-only values (`assigneeProjectId` is absent when unassigned). `createCard` continues producing the 6-key card with no `assigneeProjectId`.
- **`setCardAssignee(board, input)`** (`SetCardAssigneeInput = { readonly id: string; readonly projectId: string; readonly nowIso: string }`):
  - Validates in order: `input.projectId.trim() === ''` -> throws `Project id is required`; no task with `input.id` -> throws `Card not found: <id>`.
  - Replaces only the task at `index` with `{ ...old, assigneeProjectId: input.projectId, updatedAtIso: input.nowIso }` (storing `input.projectId` verbatim as an opaque host id).
  - Per `queue.md` item 6, spreading `old` preserves `columnId`, `createdAtIso`, `title`, `description`, `priority`, `comments` (same array reference), and every other key on `old` — so re-assigning a different project keeps any recorded `assigneeSessionId` added in slice 10 until explicit `clearCardAssignee`.
- **`clearCardAssignee(board, input)`** (`ClearCardAssigneeInput = { readonly id: string; readonly nowIso: string }`):
  - Validates: no task with `input.id` -> throws `Card not found: <id>`.
  - Uses helper `withoutAssignee(card)` (`const { assigneeProjectId: _omitted, ...rest } = card; return rest;`) and replaces only the task at `index` with `{ ...withoutAssignee(old), updatedAtIso: input.nowIso }`.
  - Omits the `assigneeProjectId` key completely. `assigneeSessionId` does not exist until slice 10; slice 10 adds `assigneeSessionId?: string` to `TaskCard`, extends `withoutAssignee` to strip both keys, and extends `boardRepository.ts`.
- **Idempotency & invariants**: Both commands accept any of the eight columns (`archived` included), keep `columnId` untouched, preserve `board.userLabel`, keep other task objects untouched and `tasks` length/order identical, never mutate inputs (including on throw), and impose no length limit. Both are intentionally idempotent when re-assigning the same `projectId` or clearing an already unassigned card (reachable from a stale second surface): they rewrite `updatedAtIso` and succeed rather than failing on stale state. Slice 9 narrows `queue.md` item 9 explicitly (without editing `queue.md`): it MUST log assign/unassign only when the stored `assigneeProjectId` of the card loaded before the command actually changed (same-id re-assign and clearing an already unassigned card write `updatedAtIso` and append no event).
- Existing `updateCard` (`withoutPriority(old)`), `moveCard` (`{ ...old, ... }`), and `addComment` (`{ ...old, ... }`) automatically keep `assigneeProjectId` when present and omit it when absent.

### Store (`src/store/boardRepository.ts`)
- **Serialization (`serializeBoardState`)**: Writes `assigneeProjectId` on a task object only when `task.assigneeProjectId !== undefined`, using canonical task key order: `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority` (when defined), `comments` (when defined and non-empty), `assigneeProjectId` (when defined). Slice 4 and slice 5 boards without `assigneeProjectId` produce byte-identical JSON.
- **Deserialization (`deserializeBoardState` / `parseTaskCard`)**: Inside `parseTaskCard(raw)`, after `priority` and `comments`, if `'assigneeProjectId' in raw`, it must be a string with `raw.assigneeProjectId.trim() !== ''`, returned verbatim without re-trimming; otherwise throws `Invalid task record: malformed fields` (`null`, `""`, `"   "`, numbers, booleans, arrays, objects). Absent `assigneeProjectId` leaves the key omitted on the returned `TaskCard`.
- **Validation order & size**: Payload shape (`Invalid board payload in storage`) -> every task in array order incl. `assigneeProjectId` (`Invalid task record: expected object` / `Invalid task record: malformed fields`) -> top-level `userLabel` (`Invalid board payload in storage`). `saveBoard` continues rejecting serialized boards over `GUEST_STORAGE_VALUE_BYTES` (`Board is too large for host storage: <bytes> bytes, limit <limit>`) without writing; `loadBoard` never writes and never rejects on size.

### Host Adapter (`src/host/projects.ts`, `src/host/index.ts`)
- Following `AGENTS.md` (`src/host/` owns `HostClient` adapters and project subscriptions), `src/host/projects.ts` defines and `src/host/index.ts` exports `PROJECTS_LOAD_ERROR_MESSAGE`, `ProjectsState`, and `subscribeHostProjects`. To avoid pulling `bootstrap.ts`/`connectHost` into renderer/unit tests, `src/ui/surfaceRenderer.ts` uses `import type { ProjectsState } from '../host/projects.ts'`, and `src/ui/boardReady.ts` imports `subscribeHostProjects` from `../host/projects.ts`.
- `PROJECTS_LOAD_ERROR_MESSAGE = 'Failed to load projects'` is a fixed UI string because `GuestProjectsSnapshot` carries no message on `state: 'error'`.
- `ProjectsState`:
  - `{ readonly status: 'loading'; readonly projects: readonly GuestProject[] }`
  - `{ readonly status: 'ready'; readonly projects: readonly GuestProject[] }`
  - `{ readonly status: 'error'; readonly projects: readonly GuestProject[]; readonly message: string }`
- `src/host/projects.ts` keeps a private `messageOf(reason: unknown)` helper (`reason instanceof Error ? reason.message : String(reason)`), matching `surfaceRenderer.ts`.
- `cloneProjects(projects)` copies `{ id: p.id, name: p.name, directory: p.directory }` into a new array so caller mutations cannot alias renderer state.
- `toProjectsState(snapshot)`:
  - `'loading'` -> `{ status: 'loading', projects: cloneProjects(snapshot.projects) }`
  - `'ready'` -> `{ status: 'ready', projects: cloneProjects(snapshot.projects) }`
  - `'error'` -> `{ status: 'error', projects: cloneProjects(snapshot.projects), message: PROJECTS_LOAD_ERROR_MESSAGE }`
- `subscribeHostProjects(host: HostClient, onState: (state: ProjectsState) => void): () => void`:
  - Tracks `active = true`, `received = false`, and `stop: (() => void) | undefined`.
  - Helper `fail(reason: unknown)`: if `!active`, returns; else sets `active = false` and emits `{ status: 'error', projects: [], message: messageOf(reason) }`.
  - Inside `try`:
    - Calls `host.onProjects(listener)` directly (no `typeof` guard).
    - Inside `listener(snapshot)`: if `!active`, returns; else sets `received = true` and calls `onState(toProjectsState(snapshot))`.
    - Right after issuing `host.onProjects(listener)` (when it did not throw synchronously), if `!received && active`, emits `{ status: 'loading', projects: [] }`.
    - Registration promise `.then((unsubscribe) => ..., fail)`: if `!active`, calls `unsubscribe()` immediately; else stores `stop = unsubscribe`. Rejection invokes `fail(reason)` (always emitting `error` with `projects: []` and setting `active = false`, even if a listener somehow fired first). No automatic retry (no unapproved retry limit); recovery happens on the next `ready(host)` call.
  - In `catch (reason)`: calls `fail(reason)` (skips emitting `loading` and marks `active = false`).
  - Returned cancel closure is idempotent: if `!active`, returns; else sets `active = false`, captures and clears `stop = undefined`, and invokes the captured `unsubscribe` once if already registered.

### Command Wiring (`src/ui/boardReady.ts`)
- `BoardHandlers` gains `onSetCardAssignee(cardId: string, projectId: string): Promise<BoardState>` and `onClearCardAssignee(cardId: string): Promise<BoardState>`.
- Both execute through the existing queued `applyAndSave` function (`tail` queue, `latestHost` check, `Host is not ready` guard, `loadBoard` -> domain -> single `saveBoard(` site, `current += 1` on resolve). Errors reject without writing or bumping `current` and never stall later commands. `src/ui/boardReady.ts` keeps exactly one `saveBoard(` occurrence and adds no `randomUUID` or `toISOString`.
- On each `ready(host)` call, `createBoardReady` keeps `let stopProjects: (() => void) | undefined`:
  - Before `loadBoard` starts (`const token = ++current`), calls `stopProjects?.()`, clears it, and sets `stopProjects = subscribeHostProjects(host, (projects) => renderer.setProjects(projects))`. A repeated `ready(host)` intentionally resets the renderer to `{ status: 'loading', projects: [] }` until the new subscription emits (unless the host emits synchronously during `onProjects`).
  - Does **not** await `onProjects` inside `ready(host)`; `ready(host)` resolves strictly with `loadBoard`, and a failing/stalled `onProjects` registration never blocks or prevents loading/painting the board.

### UI (`src/ui/surfaceRenderer.ts`, `panel/style.css`)
- **Why `mountSelect` over alternatives**: `mountSelect` (`@openchamber/sdk/ui`) uses `<div class="oc-sdk oc-sdk-select">` with `button.oc-sdk-trigger` and `div[role="listbox"]`, honoring the no-`<select>` and no-`[role="menu"]` rules while avoiding native button clutter in narrow rail panels. Alternative `listProjects()` was rejected because initial `'loading'` snapshots require live updates via `onProjects`. Nested `{ projectId, sessionId }` on `TaskCard` was rejected to avoid pulling slice-10 session schema into slice 6. `searchable` is omitted (`false`) in this slice, and no project-count limit or threshold is introduced.
- **Projects state & in-place `setProjects` sync**:
  - `SurfaceRenderer` starts with `private projects: ProjectsState = { status: 'loading', projects: [] }` (direct `new SurfaceRenderer(root)` callers without `setProjects` therefore render `'Loading projects...'` until `setProjects` is called). `clear()` and `renderError()` leave `this.projects` intact and drop `this.detail = null` (so `setProjects` after an error/clear never paints a board).
  - `paintDetailView` appends `section.card-assignee` after `div.card-detail-priority` and before `div.card-detail-description` (leaving `card-detail-actions` -> `card-detail-move` -> `card-comments` contiguous). It registers the `Unassign` `mountButton` handle (when shown) in `this.handles`, stores `AssigneeView = { section, row, selectHandle }`, and disposes `this.assigneeView?.selectHandle.dispose()` inside `removeRendered()` before resetting `this.assigneeView = null` (preventing global popup listener leaks).
  - `setProjects(next)`: skips work if `projectsEqual(this.projects, next)` (comparing `status`, optional `message`, and ordered `id`/`name`/`directory`). Otherwise stores a defensive copy (`projects: cloneProjects(next.projects)`) in `this.projects`; if `this.state !== undefined && this.detail !== null && this.detail.mode === 'view' && this.assigneeView !== null`, reads the current card from `this.state` and updates `this.assigneeView` **in place**:
    - Computes `options`, `value`, `placeholder`, and `disabled: options.length === 0 || this.detail.assigneeBusy !== null`.
    - If `disabled` is `true` and `view.section.querySelector('.oc-sdk-popup') !== null`, disposes `view.selectHandle`, mounts a fresh `mountSelect` in `view.row` (re-appending any existing `button.oc-sdk-btn` after it so `Unassign` stays second), and updates `view.selectHandle` (because SDK `SelectHandle.update` does not close an open popup on disable); otherwise calls `view.selectHandle.update({ options, value, placeholder, disabled })`, keeping any open non-empty popup.
    - Removes any `.card-assignee-current`, `.card-assignee-status`, `.card-assignee-host-error`, `.card-assignee-error` nodes inside `view.section`, then calls the same `paintAssigneeNotes(view.section, card, this.detail)` builder used by full `paint()`.
    - This never tears down `section.card-comments` inputs or drafts, and when no select popup has been opened produces the same element/class/text hierarchy and child order as a full `paint()` (aside from SDK auto-incremented `oc-sdk-select-<N>` ids).
- **Deterministic DOM inside `section.card-assignee`** (children in order, each omitted when its condition is false):
  1. `div.card-assignee-row`:
     - `mountSelect`: `label: 'Assignee'`, `options: projects.map((p) => ({ id: p.id, label: p.name, hint: p.directory }))` (verbatim `p.name`, no substitution if `''`, no deduplication of duplicate ids), `value: matched ? matched.id : null` (`projects.find((p) => p.id === card.assigneeProjectId)`), `disabled: options.length === 0 || detail.assigneeBusy !== null` (when `'loading'`/`'error'` retains non-empty `projects`, options remain selectable alongside the status/error text), `onChange: (projectId) => this.submitAssign(projectId)`, and exhaustive `placeholder: string` (satisfying `exactOptionalPropertyTypes` on both `mountSelect` and `selectHandle.update`):
       - `'Loading projects...'` when `status === 'loading'` and `options.length === 0`
       - `'Projects unavailable'` when `status === 'error'` and `options.length === 0`
       - `'No projects available'` when `status === 'ready'` and `options.length === 0`
       - `'Unassigned'` when `options.length > 0` and `card.assigneeProjectId === undefined`
       - `'Select project'` when `options.length > 0` and `card.assigneeProjectId !== undefined` (displayed when `matched === undefined`; ignored by `mountSelect` when `matched !== undefined` since `current.label ?? placeholder` uses `??`)
     - `mountButton` `'Unassign'` (`loading: detail.assigneeBusy === 'clear'`, `disabled: detail.assigneeBusy !== null`, `onClick: () => this.submitUnassign()`), mounted only when `card.assigneeProjectId !== undefined`.
  2. `div.card-assignee-current` (`textContent`: `Assigned project: ${card.assigneeProjectId}`): only when `card.assigneeProjectId !== undefined` and no project in `this.projects.projects` matches it.
  3. `div.card-assignee-status` (`textContent`: `'Loading projects...'`): only when `this.projects.status === 'loading'` and `options.length > 0`.
  4. `div.card-assignee-host-error` (`textContent`: `this.projects.message`): only when `this.projects.status === 'error'`.
  5. `div.card-assignee-error` (`textContent`: `detail.assigneeError`): only when `detail.assigneeError !== undefined`.
- **Detail state & command lifecycle**:
  - `DetailState` adds `assigneeBusy: 'assign' | 'clear' | null` (`null` initially) and `assigneeError: string | undefined` (`undefined` initially). `detail.busy` continues tracking edit-save only.
  - `holdsDrafts(state, detail)` includes `detail.assigneeBusy !== null` (`assigneeError` alone does not hold the panel).
  - Edit mode omits `section.card-assignee` while keeping `assigneeBusy` and `assigneeError` (`Edit` clears only `detail.error`); `Close`, card disappearance, and load errors drop them. While `assigneeBusy !== null`, the trigger stays disabled and keeps showing the previously stored assignee until `onSetCardAssignee`/`onClearCardAssignee` resolves and repaints. Reopening after `Close` while an assign/clear is in flight creates a new `detailId` with `assigneeBusy: null`, while `tail` serializes writes. Busy assign/clear never blocks `Edit`, `Close`, `Move to`, comments, drag-and-drop, or create form.
  - `submitAssign(projectId)` / `submitUnassign()` guard `detail !== null && handlers !== undefined && detail.assigneeBusy === null && detail.mode === 'view'`, set `assigneeBusy` (`'assign'`/`'clear'`), clear `assigneeError`, repaint, and call `onSetCardAssignee`/`onClearCardAssignee`. On resolve: reset `assigneeBusy`/`assigneeError` if same `detailId`, and always call `this.renderBoard(next, handlers)` (painting over load errors while preserving open create form and move prompt). On reject: if same `detailId`, reset `assigneeBusy = null`, set `assigneeError = messageOf(reason)`, and repaint (if user switched to `edit`, error surfaces on returning to view mode until `Close` or next assign/unassign); otherwise ignored.
- **Focus, scroll, and source rules**:
  - Renderer methods make no `focus(` or `scrollIntoView` calls. SDK `mountSelect` internally calls `focus()`/`scrollIntoView()` during popup open/highlight/pick and inside `selectHandle.update(...)` when `.oc-sdk-popup` is open with non-empty options. Tests check zero `focus`/`scrollIntoView` calls for painting, `setProjects` (while popup is closed or closing on disable), and `Unassign` clicks; for picking through the popup, tests assert only the SDK's own calls (`open()`/`highlightOption()`/`pick()`) and zero extra calls after `onChange` fires.
  - `src/ui/surfaceRenderer.ts` uses `Array.prototype.find`/`some`, never `.get(`/`.set(`/`.delete(` or `saveBoard`, and keeps zero matches for `/blocked|done|archived/`.
- **CSS (`panel/style.css`)**:
  - `.card-assignee`: `display: flex; flex-direction: column; gap: var(--board-gap); min-width: 0; overflow-wrap: anywhere;`
  - `.card-assignee-row`: `display: flex; flex-wrap: wrap; align-items: flex-end; gap: var(--board-gap);`
  - `.card-assignee-current`, `.card-assignee-status`, `.card-assignee-host-error`, `.card-assignee-error`: `min-width: 0; overflow-wrap: anywhere;`
  - No new `--` property definitions and no `px` values.

### Test Architecture
- `tests/support/dom.ts`: add `onSetCardAssignee` and `onClearCardAssignee` to `UNUSED_HANDLERS`.
- `tests/support/host.ts`: `fakeHost(store, projects = [])` adds `onProjects` (emitting `{ kind: 'projects', state: 'ready', projects }` synchronously by default, or delegating exclusively to a queued `nextOnProjects(step)` of type `(listener: (snapshot: GuestProjectsSnapshot) => void) => Promise<() => void>` when armed; default unsubscribe removes `listener` from `projectsListeners` and increments `unsubscribeCalls` per raw call), `listProjects`, `projectsListeners`, `emitProjects`, `unsubscribeCalls`, and `nextOnProjects(step)`; `rendererSpy` adds `setProjects` and `projectStates`; `seedCard` accepts optional `assigneeProjectId` spread conditionally to satisfy `exactOptionalPropertyTypes`.
- `tests/surface.test.ts`: `hostFor` adds `onProjects` returning an unsubscribe after emitting `{ kind: 'projects', state: 'ready', projects: [] }`.
- `tests/support/panel.ts`: `panelAllButtons` and `panelButton` exclude `section.card-assignee` (and `section.card-comments`); add `assigneeSection`, `assigneeTrigger`, `assigneeTriggerText` (`.oc-sdk-trigger-value` text), `openAssignee`, `assigneeOptionLabels` (reading `[role="option"] > .oc-sdk-option-label` `textContent`, not option `textContent` which concatenates `hint`), `pickAssignee(root, projectId)` (opening if closed and matching `[role="option"]` by JS string equality `el.id === "${uid}-${projectId}"` derived from `.oc-sdk-field-label`'s `${uid}-label` id rather than CSS `#id` selectors), `assigneeButton` (excluding `.oc-sdk-select` so a project named `'Unassign'` never shadows `Unassign`), and `assigneeButtons` (buttons in `section.card-assignee` with `closest('.oc-sdk-select') === null`, excluding both the select trigger and popup options, returning `['Unassign']` when assigned and `[]` otherwise).
- Update `tests/manifest.test.ts` (`['sessions']`), `tests/createCard.test.ts` (`mounts only the allowed controls` -> 23/24 buttons for unassigned `a` with popup closed, +assigned `Unassign` case 24/25, `assigneeSection` null in edit mode), `tests/commentPanel.test.ts` (detail child order with `'card-assignee'`), and `tests/moveButtons.test.ts` (`panelAllButtons` and `assigneeButtons` for unassigned/assigned cards plus edit mode).
- **New test files**:
  - `tests/cardAssigneeDomain.test.ts`: validation order, all columns incl. `archived`, key/reference preservation (incl. unknown future sibling key like `assigneeSessionId`), idempotent re-assign/unassign, immutability, `createCard`/`updateCard`/`moveCard`/`addComment` preservation.
  - `tests/cardAssigneeStore.test.ts`: round trip, byte-identical unassigned slice 4/5 compatibility, canonical key order, malformed `assigneeProjectId` checks, validation order vs `userLabel`, oversize load/save error.
  - `tests/hostProjects.test.ts`: `subscribeHostProjects` sync vs async delivery, loading -> ready/error transitions, sync throw, `NOT_GRANTED` / async rejection, stale token cancel & immediate unsubscribe on late resolve, idempotent cancel, defensive project cloning, `PROJECTS_LOAD_ERROR_MESSAGE`.
  - `tests/assigneeCommand.test.ts`: `onSetCardAssignee` & `onClearCardAssignee` via `applyAndSave`, queue ordering, token bump, single `saveBoard(` check, oversize failure, stale-card rejection, both surfaces writing `kanban-flow.board`.
  - `tests/assigneeStyles.test.ts`: assignee CSS rules and `src/` source guards (no `/blocked|done|archived/`, no `saveBoard`/`.get(`/`.set(`/`.delete(`, no `startSession`/`openSession`/`listProjects`/`listWorktrees`/`listSessions`).
  - `tests/assigneePanel.test.ts`: all 5 placeholders, missing stored project + `Unassign`, empty `name` & duplicate ids verbatim, empty board & tile minimalism, edit omission.
  - `tests/assigneePanelCommand.test.ts`: interactive pick/`Unassign`, busy states & rejections, `holdsDrafts`, edit/comment/move/create independence, close/reopen, gone card, `renderBoard` over load error, both panel & page surfaces.
  - `tests/assigneePanelSync.test.ts`: `setProjects` in-place sync preserving comment drafts/popups, closing open popup on disable, normalized `outerHTML` parity, single select disposal, defensive cloning, zero `MutationObserver` mutations on equal states, and `focus`/`scrollIntoView` invariants.

## Downstream Obligations

- **Goal documents**: `openspec/goals/hermes-kanban-board/*` stay unedited; deviations from `brainstorm.md`, `proposal.md`, `design.md`, and `queue.md` entries 9, 10, and 16 are recorded here and in `apply.md`.
- **Slice 7 (`kanban-07-board-filters`)**: Assignee filter reads `ProjectsState` and compares `card.assigneeProjectId`.
- **Slice 9 (`kanban-09-board-persistence`)**: Narrows `queue.md` item 9 explicitly — log assign/unassign only when `card.assigneeProjectId` actually changed relative to the pre-command stored board (no event for idempotent no-op re-assign or clearing an already unassigned card).
- **Slice 10 (`kanban-10-card-session-start`)**: Takes manifest baseline `['sessions']` from the living `board-columns` spec and adds only `"prompt"` (so manifest then expects `['sessions', 'prompt']`); adds `assigneeSessionId?: string` beside `assigneeProjectId` on `TaskCard`; extends `withoutAssignee` in `clearCardAssignee` and `boardRepository.ts` to clear/persist both; checks `card.assigneeProjectId` against the host project list on "Start"; preserves `assigneeSessionId` on `setCardAssignee` per `queue.md` item 6 and defines Start/open behavior when the stored session belongs to another project.
- **Slice 16 (`kanban-16-live-board`)**: `queue.md` entry 16's reference to "`sessions` of slice 10" is already satisfied by slice 6.
- **Slices 17, 19, 25**: Resolve project names to `GuestProject.id` via `ProjectsState` (slices 17/25) and reuse `setCardAssignee` (slices 19/25).

## Risks / Trade-offs

- [Declaring `"sessions"` in slice 6 instead of slice 10 asks the user for `sessions` approval earlier and also covers session/worktree APIs] → Only real SDK capability for `onProjects`; code never calls `startSession`/`openSession`; deviation is explicitly documented for slice 10 (`"prompt"` only) and slice 16.
- [A stored `assigneeProjectId` can become stale if the host deletes or disconnects a project, or while `onProjects` is loading/failing] → `div.card-assignee-current` preserves and displays the stored ID explicitly, `MountSelect` stays unpolluted with host options only, and `Unassign` remains available to clear it.
- [Board payloads near 64 KiB can exceed `GUEST_STORAGE_VALUE_BYTES` when `assigneeProjectId` is written] → `saveBoard` fails explicitly with the size error without writing or truncating, and `assigneeError` surfaces the message in the UI until slice 11 moves persistence to the host service.
- [Two open surfaces racing on assign/unassign use last-writer-wins until slice 11; stale surface clearing an already unassigned card rewrites `updatedAtIso`] → Both commands re-read before saving via `applyAndSave` and are intentionally idempotent; slice 9 skips logging no-op updates.

## Migration Plan

No storage migration is needed: slice 4 and slice 5 boards load cleanly with `assigneeProjectId` absent, and slice 5 serialization remains byte-identical when unassigned. Rebuild `panel/main.js` and `panel/page.js` with `bun run build`, update `package.json` `capabilities` to `["sessions"]`, and run `bun run check` (`format:check`, `lint`, `typecheck`, `test`, `build`, `verify:manifest`). Rollback to a slice-5 build does not reject slice-6 boards: `parseTaskCard` ignores unknown keys, so an older build loads slice-6 boards and its next `saveBoard` silently drops every `assigneeProjectId` (losing assignments; no migration or guard is added).

## Open Questions

None. All decisions (host API, `"sessions"` capability timing, `src/host/projects.ts` adapter, empty/loading/error/missing-project/duplicate-id rendering, idempotency, in-place `setProjects` sync, and slice 7/9/10/16/17/19/25 obligations) are fixed with no unapproved limits or implicit fallbacks.
