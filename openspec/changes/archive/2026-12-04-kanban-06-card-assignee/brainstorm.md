## Design Summary

> Note — Superseded in part by `design.md`: host project subscription lives in `src/host/projects.ts` (`subscribeHostProjects` / `PROJECTS_LOAD_ERROR_MESSAGE`, replacing the exploratory `projectsToken` / `toProjectsState` placement inside `boardReady.ts`), `ProjectsState` is exported from `src/host/projects.ts` / `src/host/index.ts` (type-imported into `src/ui/surfaceRenderer.ts`), `AssigneeView` is `{ section, row, selectHandle }`, and the test helper is named `assigneeButton`.

The sixth slice adds card assignee selection backed by the OpenChamber host's project list. In the view mode of the card detail panel on both the rail panel and the full-screen page, a person selects a registered OpenChamber project as the card's assignee or clears an existing assignee with an explicit `Unassign` button. Before slice 10 starts a session, only the selected project id (`assigneeProjectId`) is stored on `TaskCard`. Assigning or unassigning never changes `columnId` or any status, and never invents a fallback project when the host returns none.

Inspecting `@openchamber/sdk` (`host.d.ts`, `workspace.d.ts`, `workspace-schemas.js`, `API.md`, `README.md`, `DOCUMENTATION.md`) establishes that `HostClient.listProjects()` and `HostClient.onProjects(listener)` both require the `sessions` capability in `package.json` (`openchamber.contributes.capabilities: ['sessions']`), otherwise the host rejects with `HostRequestError('NOT_GRANTED', ...)`. Because OpenChamber enforces declared capabilities at runtime and `AGENTS.md` requires declaring only capabilities actually used by the code, this slice declares `"sessions"` now (keeping `"prompt"` for slice 10).

### Contract

**Manifest and build (`package.json`, `panel/`):**
- `openchamber.contributes.capabilities` is set to `["sessions"]` (only `"sessions"`, not `"prompt"`). Users approving or updating the extension grant `sessions` at install/update time.
- `panel/main.js` and `panel/page.js` are rebuilt via `bun run build` and committed alongside source changes. Both entry points (`src/panel.ts`, `src/page.ts`) use `createBoardReady` + `SurfaceRenderer` and support the full assignee flow identically.

**Domain (`src/domain/board.ts`, exported from `src/domain/index.ts`):**
- `TaskCard` gains `readonly assigneeProjectId?: string`. A card without the key is unassigned; the domain never stores `undefined`, `""`, or whitespace-only strings in `assigneeProjectId`. `createCard` still creates a 6-key card with no `assigneeProjectId`.
- `SetCardAssigneeInput = { readonly id: string; readonly projectId: string; readonly nowIso: string }`.
- `setCardAssignee(board, input)` validates in order:
  1. `input.projectId.trim() === ''` -> throws `Project id is required`.
  2. No task has `input.id` -> throws `Card not found: <id>`.
  Otherwise returns `{ ...board, columns: BOARD_COLUMNS, tasks }` replacing only the matching task at the same index with `{ ...old, assigneeProjectId: input.projectId, updatedAtIso: input.nowIso }` (`input.projectId` stored verbatim without trimming, as it is an opaque host id). Re-assigning the already stored `projectId` succeeds idempotently (updating `updatedAtIso`, matching `updateCard` and `setUserLabel`).
  Spreading `old` preserves `columnId`, `createdAtIso`, `title`, `description`, `priority`, `comments` (same array reference), and every other key on `old` — specifically preserving any sibling keys added by later slices (such as slice 10's `assigneeSessionId`) when changing the project.
- `ClearCardAssigneeInput = { readonly id: string; readonly nowIso: string }`.
- `clearCardAssignee(board, input)` validates: no task has `input.id` -> throws `Card not found: <id>`. Otherwise returns `{ ...board, columns: BOARD_COLUMNS, tasks }` replacing only the matching task at the same index with `{ ...withoutAssignee(old), updatedAtIso: input.nowIso }`, where `withoutAssignee(card)` omits `assigneeProjectId` via object rest so the key is absent on the returned card. Clearing an already unassigned card succeeds idempotently (updating `updatedAtIso` without adding `assigneeProjectId`, so a stale second surface does not fail when unassigning a card already cleared elsewhere).
- Both `setCardAssignee` and `clearCardAssignee` accept cards in any of the eight columns (`archived` included), preserve `board.userLabel`, keep other task objects untouched and `tasks` length/order unchanged, never mutate `board` or `input` (including on throw), and impose no domain limit on `projectId` length.
- Existing `updateCard` (using `withoutPriority(old)` object rest), `moveCard` (spreading `old`), and `addComment` (spreading `old`) preserve `assigneeProjectId` when present and omit it when absent.
- `assigneeSessionId` itself is owned by slice 10 (see Key Decisions D3 and Downstream Obligations).

**Store (`src/store/boardRepository.ts`, key `kanban-flow.board` unchanged):**
- `serializeBoardState` writes `assigneeProjectId` on a task only when `task.assigneeProjectId !== undefined`, preserving canonical task key order: `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`. Slice 4 and slice 5 boards without `assigneeProjectId` serialize byte-identically.
- `deserializeBoardState` / `parseTaskCard`: after `priority` and `comments`, if `'assigneeProjectId' in raw`, it must be a string with `raw.assigneeProjectId.trim() !== ''`, stored verbatim without re-trimming; otherwise throws `Invalid task record: malformed fields` (`null`, `""`, `"   "`, numbers, booleans, arrays, objects). Absent `assigneeProjectId` leaves the key omitted on the returned `TaskCard`.
- Validation order remains: payload object & `tasks` array (`Invalid board payload in storage`) -> each task in array order incl. `assigneeProjectId` (`Invalid task record: expected object` / `Invalid task record: malformed fields`) -> top-level `userLabel` (`Invalid board payload in storage`).
- `saveBoard` enforces `GUEST_STORAGE_VALUE_BYTES` (`Board is too large for host storage: <bytes> bytes, limit <limit>`), and `loadBoard` never writes and never rejects on size.

**Command & Host Project Subscription (`src/ui/boardReady.ts`, `src/ui/surfaceRenderer.ts`):**
- `BoardHandlers` gains `onSetCardAssignee(cardId: string, projectId: string): Promise<BoardState>` and `onClearCardAssignee(cardId: string): Promise<BoardState>`.
- Both run in `createBoardReady` through the existing `applyAndSave` function and per-surface `tail` queue: wait behind `tail`, read `BOARD_STORAGE_KEY` from `latestHost` (`Host is not ready` if none), apply `setCardAssignee` / `clearCardAssignee` with `deps.nowIso()`, call the single `saveBoard(` call site, bump `current` load token on resolve, and return `next`. Errors reject without writing or bumping `current` and do not stall later queued commands. `src/ui/boardReady.ts` keeps exactly one `saveBoard(` call and adds no `randomUUID` or `toISOString`. Neither command writes an event log (deferred to slice 9).
- `PROJECTS_LOAD_ERROR_MESSAGE = 'Failed to load projects'` is exported as a named constant (used when `GuestProjectsSnapshot.state === 'error'`, since the SDK snapshot carries no error string).
- `createBoardReady` subscribes to the host project list via `host.onProjects(listener)` on each `ready(host)` call (calling `host.onProjects` directly with no `typeof` guard):
  - `ready(host)` starts the `onProjects` registration **before** calling `loadBoard`, does **not** await it, and attaches `.then(onRegistered, onRegisterFailed)` so no rejection is unhandled. The promise returned by `ready(host)` settles strictly with `loadBoard` (never hanging if `onProjects` is slow or unresolved).
  - A separate counter `projectsToken` (independent of load token `current`, untouched by `applyAndSave`) tracks active subscriptions: `const subToken = ++projectsToken;` is captured per `ready(host)` call. Before registering, any stored `unsubscribeProjects` from an earlier registration is called and cleared.
  - Before calling `host.onProjects`, set `let received = false;`. Inside `listener(snapshot)`: if `subToken !== projectsToken`, return immediately without calling `setProjects`; otherwise set `received = true` and call `renderer.setProjects(toProjectsState(snapshot))`.
  - Immediately after issuing the `host.onProjects(...)` call (synchronously, before the registration promise settles), if `!received && subToken === projectsToken`, call `renderer.setProjects({ status: 'loading', projects: [] })` (never overwriting a snapshot already delivered to `listener`).
  - When the registration promise resolves with `stop`: if `subToken !== projectsToken`, immediately call `stop()` and return; otherwise store `unsubscribeProjects = stop`.
  - When the registration promise rejects (e.g. `HostRequestError('NOT_GRANTED', ...)`, `HOST_TIMEOUT`): if `subToken === projectsToken`, call `renderer.setProjects({ status: 'error', projects: [], message: messageOf(reason) })`. Registration rejection is final for that `ready(host)` call with no automatic retry (no unapproved retry limits); the user recovers via a new surface load / `ready(host)`.
  - `toProjectsState(snapshot)` maps `GuestProjectsSnapshot`:
    - `'loading'` -> `{ status: 'loading', projects: snapshot.projects }`
    - `'ready'` -> `{ status: 'ready', projects: snapshot.projects }`
    - `'error'` -> `{ status: 'error', projects: snapshot.projects, message: PROJECTS_LOAD_ERROR_MESSAGE }`

**UI (`src/ui/surfaceRenderer.ts`, `panel/style.css`):**
- `ProjectsState` is exported from `src/ui/surfaceRenderer.ts` (`loading` | `ready` | `error` with `readonly projects: readonly GuestProject[]`, plus `message: string` on `error`). `SurfaceRenderer` initializes `private projects: ProjectsState = { status: 'loading', projects: [] }`. `clear()` and `renderError()` stay unchanged (`clear()` resets `this.detail = null`, `this.form = null`, `this.move = null`, `this.dragCardId = null`) and preserve `this.projects`.
- `setProjects(next: ProjectsState): void`:
  - If `next` equals `this.projects` (`status`, optional `message`, and ordered `{ id, name, directory }` items), returns immediately as a no-op.
  - Otherwise updates `this.projects = next`.
  - Updates the UI **only** when `this.state !== undefined && this.detail !== null && this.detail.mode === 'view'` (never painting over a load error or cleared surface where `this.detail === null`, and never interrupting edit mode).
  - Instead of calling full `this.paint()` (which would tear down `section.card-comments` inputs/draft focus or close an open select popup), `paintAssigneeSection` stores a lightweight `AssigneeView` handle for the active `section.card-assignee` DOM (`selectHandle`, `section`, `currentNode`, `statusNode`, `hostErrorNode`) and `setProjects` calls `syncAssigneeView(view, card, detail)` in place (`selectHandle.update(...)` plus in-place updates of `currentNode`/`statusNode`/`hostErrorNode`). `removeRendered()` resets `this.assigneeView = null`.
- `DetailState` gains `assigneeBusy: 'assign' | 'clear' | null` (initially `null`) and `assigneeError: string | undefined` (initially `undefined`). `detail.busy` stays reserved for edit-save in flight.
- `holdsDrafts(state, detail)` includes `detail.assigneeBusy !== null` (while `assigneeError` alone does not hold the panel on card press).
- In view mode only of `section.card-detail` (edit mode paints no `section.card-assignee` while keeping `assigneeBusy` and `assigneeError`), children appear in order:
  1. `div.card-detail-title`
  2. `div.card-detail-priority`
  3. `section.card-assignee`
  4. `div.card-detail-description`
  5. `div.card-detail-error` (when `detail.error` is defined)
  6. `div.card-detail-actions` (`Edit`, `Close`)
  7. `div.card-detail-move` (`Move to <Column title>` buttons)
  8. `section.card-comments`
- Inside `section.card-assignee`:
  - `div.card-assignee-row`:
    - `mountSelect` (`@openchamber/sdk/ui`) with `label: 'Assignee'`, `options` built verbatim from `this.projects.projects` (`{ id: p.id, label: p.name, hint: p.directory }` — no fallback substitution if `p.name` is empty, and no deduplication/filtering of duplicate host ids), `value` set to `card.assigneeProjectId` only when that id exists in `this.projects.projects` (otherwise `null`), `disabled: options.length === 0 || detail.assigneeBusy !== null` (with `status: 'loading'` or `'error'` and non-empty retained `projects`, options stay selectable with the status/error message displayed below), `onChange: (projectId) => this.submitAssign(projectId)`, and explicit `placeholder`:
      - `status === 'loading'` and `options.length === 0` -> `'Loading projects...'`
      - `status === 'error'` and `options.length === 0` -> `'Projects unavailable'`
      - `status === 'ready'` and `options.length === 0` -> `'No projects available'`
      - `options.length > 0` and `card.assigneeProjectId === undefined` -> `'Unassigned'`
      - `options.length > 0` and `card.assigneeProjectId !== undefined` (stored id absent from host list) -> `'Select project'`
    - `mountButton` `'Unassign'` (`loading: detail.assigneeBusy === 'clear'`, `disabled: detail.assigneeBusy !== null`, `onClick: () => this.submitUnassign()`), mounted only when `card.assigneeProjectId !== undefined`.
  - When `card.assigneeProjectId !== undefined` and no host project matches `card.assigneeProjectId`: `div.card-assignee-current` with `textContent` `Assigned project: ${card.assigneeProjectId}` (plain text; picking any listed project when `options.length > 0` works normally because `value` is `null`, replacing the stored id via `onSetCardAssignee`, while `Unassign` clears it).
  - When `this.projects.status === 'loading'` and `options.length > 0`: `div.card-assignee-status` with `textContent` `'Loading projects...'`.
  - When `this.projects.status === 'error'`: `div.card-assignee-host-error` with `textContent` `this.projects.message`.
  - When `detail.assigneeError !== undefined`: `div.card-assignee-error` with `textContent` `detail.assigneeError`.
- Async lifecycle of `submitAssign` / `submitUnassign`:
  - Requires `detail !== null && handlers !== undefined && detail.assigneeBusy === null && detail.mode === 'view'`.
  - Sets `assigneeBusy` (`'assign'` or `'clear'`), clears `assigneeError`, repaints, calls `onSetCardAssignee(cardId, projectId)` or `onClearCardAssignee(cardId)`.
  - On resolve: if `this.detail?.detailId === detailId`, clears `assigneeBusy = null` and `assigneeError = undefined` (preserving mode and other drafts); in every case calls `this.renderBoard(next, handlers)` (painting over any load-error screen while preserving open create form and move prompt).
  - On reject: if `this.detail?.detailId === detailId`, sets `assigneeBusy = null`, `assigneeError = messageOf(reason)`, and repaints (if currently in edit mode, `assigneeError` displays when returning to view mode and clears on `Close` or next assign/unassign); otherwise ignored.
  - `Edit` clears only `detail.error` (preserving `assigneeBusy` and `assigneeError`); `Close`, card removal on load, and load errors drop `assigneeBusy` and `assigneeError`. Reopening the same card after `Close` while a command is still in flight starts a new `detailId` with `assigneeBusy === null`, while surface writes remain serialized by `tail`. Busy assign/unassign does not block `Edit`, `Close`, `Move to`, `Send`, `Save name`, drag-and-drop, or create form.
- Focus, `scrollIntoView`, and source safety:
  - Renderer methods (`paintDetailView`, `paintAssignee`, `syncAssigneeView`, `setProjects`, `submitAssign`, `submitUnassign`) make no `focus(` or `scrollIntoView` call. Note: interactive `mountSelect` DOM behavior in `@openchamber/sdk/ui` (`open()`, `highlightOption()`, `pick()`) calls `focus()` and `scrollIntoView({ block: 'nearest' })` on popup open/highlight/pick; therefore tests assert zero `focus`/`scrollIntoView` calls on painting, `setProjects`, `Unassign` clicks, and the post-`onChange` `submitAssign` -> repaint path (installing spies after popup selection when testing pick).
  - `src/ui/surfaceRenderer.ts` uses `Array.prototype.find`/`some` for project lookups, never `Map`/`Set` `.get(`/`.set(`/`.delete(`, never calls `saveBoard`, and keeps zero matches for case-sensitive `/blocked|done|archived/` across code, strings, and comments.
- CSS (`panel/style.css`):
  - `.card-assignee`: `display: flex; flex-direction: column; gap: var(--board-gap); min-width: 0; overflow-wrap: anywhere;`
  - `.card-assignee-row`: `display: flex; flex-wrap: wrap; align-items: flex-end; gap: var(--board-gap);`
  - `.card-assignee-current`, `.card-assignee-status`, `.card-assignee-host-error`, `.card-assignee-error`: `min-width: 0; overflow-wrap: anywhere;`
  - No new `--` property definitions and no `px` values.

**Test support and existing test updates (`tests/`):**
- `tests/support/dom.ts`: `UNUSED_HANDLERS` adds `onSetCardAssignee` and `onClearCardAssignee` rejecting with `new Error('unused')`.
- `tests/support/host.ts`: `fakeHost(store, initialProjects = [])` adds `onProjects(listener): Promise<() => void>` (emitting a `'ready'` snapshot with `initialProjects` by default so unrelated tests pass), `listProjects()`, `emitProjects(snapshot)`, `projectsListeners`, `unsubscribeCalls`, and `nextOnProjects(step)` (to defer/reject registration or control synchronous vs delayed delivery). `rendererSpy` adds `setProjects` and a `projectStates: ProjectsState[]` log. `seedCard` accepts optional `assigneeProjectId` (or `seedCard` helper / explicit fixture). Production code uses no `typeof` guard for `onProjects`.
- `tests/surface.test.ts`: `hostFor` adds `onProjects` returning an unsubscribe after emitting `{ kind: 'projects', state: 'ready', projects: [] }`.
- `tests/support/panel.ts`: `panelAllButtons` and `panelButton` exclude `section.card-assignee` alongside `section.card-comments`. New helpers: `assigneeSection(root)`, `assigneeTrigger(root)`, `assigneeTriggerText(root)`, `openAssignee(root)`, `assigneeOptionLabels(root)`, `pickAssignee(root, projectId)`, `assigneeClearButton(root)` (or `unassignButton(root)`), and `assigneeButtons(root)`.
- Updated existing tests:
  - `tests/manifest.test.ts`: replace `not.toHaveProperty('capabilities')` with `expect(result.manifest.contributes.capabilities).toEqual(['sessions'])`.
  - `tests/createCard.test.ts` (`mounts only the allowed controls`): assert `assigneeSection(root)` present in view mode (`inside('section.card-assignee')` equals `['No projects available']`), update total button counts `22 -> 23` (unset `userLabel`) and `23 -> 24` (labeled `userLabel`) for unassigned card `a` (plus test assigned card with `Unassign`), and assert `assigneeSection(root)` is `null` in edit mode.
  - `tests/commentPanel.test.ts`: update `section.card-detail` view-mode `children` expectation to `['card-detail-title', 'card-detail-priority', 'card-assignee', 'card-detail-description', 'card-detail-actions', 'card-detail-move', 'card-comments']`.

## Spec Impact

- **NEW `card-assignee`**: `TaskCard.assigneeProjectId`, `setCardAssignee`, `clearCardAssignee`, storage round trip/validation for `assigneeProjectId`, `onSetCardAssignee`/`onClearCardAssignee` commands via `applyAndSave`, `host.onProjects` subscription & `"sessions"` capability, `section.card-assignee` UI (empty/loading/error/missing-project/assigned states, `Unassign`, `setProjects` in-place updates without disrupting drafts), busy hold/edit/close lifecycle, and assignee CSS rules.
- **MODIFIED `board-columns`**: `Empty board document` (`TaskCard.assigneeProjectId`), `Board storage load` (`parseTaskCard` + canonical serialization key order + single `saveBoard(` caller list including set/clear assignee), `All columns stay on one row` (allowed controls in `section.card-assignee`, button counts 23/24, `mountSelect` distinct from a status `<select>`/`[role="menu"]`, manifest capability `['sessions']` in `All columns stay on one row` and `Style rules stay`).
- **MODIFIED `card-editing`**: `Detail panel` (`section.card-assignee` in view mode after priority, `holdsDrafts` includes `assigneeBusy !== null`, `Edit` keeps `assigneeBusy`/`assigneeError`, `Close` drops them), `Panel follows loads` (preserves `assigneeBusy`/`assigneeError` except resolve of that panel's own assign/unassign).
- **MODIFIED `card-move`**: `Move buttons` (`section.card-detail` view mode also excludes `section.card-assignee` from the 9 core action/move buttons), `Move follows renders and loads` (assign/unassign results also paint via `renderBoard` even over a load error, preserving open create form and move prompt).
- **MODIFIED `card-comments`**: `Comment feed and composer UI` (`section.card-detail` view-mode children order includes `section.card-assignee` after `div.card-detail-priority`).

## Alternatives Considered

### Alternative A: `assigneeProjectId` on `TaskCard` + `@openchamber/sdk/ui` `mountSelect` fed by `HostClient.onProjects` (chosen)

- **Approach**: Store optional `assigneeProjectId?: string` directly on `TaskCard` in `kanban-flow.board`; subscribe to `host.onProjects` in `createBoardReady` (declaring `"sessions"` capability in `package.json`); render `section.card-assignee` in detail view mode using SDK `mountSelect` and `Unassign` button via `applyAndSave`, updating `section.card-assignee` in place on `setProjects`.
- **Pros**:
  - Uses real `@openchamber/sdk` subscription (`onProjects`) so async `'loading' -> 'ready'` transitions and host project changes update automatically without polling or destroying concurrent comment drafts.
  - Uses `@openchamber/sdk/ui` `mountSelect` (no native `<select>`, no `[role="menu"]`, keeps `select`/`role="menu"` assertions green).
  - Flat `assigneeProjectId?: string` pairs cleanly with slice 7 filtering and slice 10's `assigneeSessionId?: string`, and `{ ...old, ... }` preserves slice 10's session id when changing project.
- **Cons**:
  - Declares `"sessions"` in `package.json` earlier than `openspec/goals/hermes-kanban-board/{proposal,design,queue}.md` projected (slice 6 instead of slice 10).
  - Adds `mountSelect` trigger (and optional `Unassign`) inside `section.card-detail`, requiring `panelAllButtons`/`panelButton` exclusions and `board-columns` / `manifest.test.ts` updates.
- **Why chosen**: Only real SDK API with live updates and explicit states, clean forward compatibility for slices 7 and 10, zero implicit defaults.

### Alternative B: One-shot `HostClient.listProjects()` on `ready(host)` or panel open

- **Approach**: Call `await host.listProjects()` once during `ready(host)` or when opening a card detail panel instead of subscribing with `onProjects`.
- **Cons**: Per `node_modules/@openchamber/sdk/API.md`, snapshots carry `state: 'loading' | 'ready' | 'error'` because workspace hydration may still be loading when the frame mounts; a single `listProjects()` returning `'loading'` would stay stuck showing `'Loading projects...'` forever and miss newly registered projects unless polled.
- **Why not chosen**: `onProjects` handles initial snapshot plus `'loading' -> 'ready'` transitions and live changes natively.

### Alternative C: Native `<select>` / project button list, or nested `assignee: { projectId, sessionId }`

- **Approach**: Render native `<select>` (or one button per project) and store `assignee?: { projectId: string; sessionId?: string }`.
- **Cons**: Native `<select>` violates the `querySelector('select') === null` rule and diverges from `@openchamber/sdk/ui`; project buttons crowd a narrow rail panel; nesting `{ projectId, sessionId }` prematurely pulls slice-10 session schema/validation into slice 6.
- **Why not chosen**: `mountSelect` matches SDK UI conventions and flat `assigneeProjectId` keeps slice boundaries clean.

## Agreed Approach

Alternative A with the Contract and Spec Impact above: optional `TaskCard.assigneeProjectId`, idempotent `setCardAssignee` (preserving all other card keys) and `clearCardAssignee`, persistence in `kanban-flow.board`, queued commands via `applyAndSave`, live `host.onProjects` subscription in `createBoardReady` backed by `"sessions"` capability in `package.json`, and `section.card-assignee` (`mountSelect` + conditional `Unassign` + explicit empty/loading/error/missing-project states + in-place `setProjects` sync) in `section.card-detail` view mode on both panel and page.

## Key Decisions

- **D1 (`sessions` capability in slice 6)**: Declare `"capabilities": ["sessions"]` in `package.json` now because `@openchamber/sdk` requires `sessions` for `onProjects`/`listProjects`; omit `"prompt"` until slice 10. Goal documents (`openspec/goals/hermes-kanban-board/*`) are not edited by this change; this deviation is recorded here and in Downstream Obligations.
- **D2 (`onProjects` over `listProjects`)**: `createBoardReady` starts `host.onProjects` before `loadBoard` without blocking `ready(host)`, using `projectsToken` and `received` tracking so `'loading'` snapshots transition cleanly to `'ready'`/`'error'` without clobbering `renderError` or open drafts.
- **D3 (`assigneeProjectId` naming & `assigneeSessionId` boundary)**: Store `assigneeProjectId?: string` on `TaskCard`. `setCardAssignee` uses `{ ...old, assigneeProjectId, updatedAtIso }` so any future sibling keys (slice 10's `assigneeSessionId`) survive project changes. `assigneeSessionId` itself is owned by slice 10.
- **D4 (`updatedAtIso`, `columnId`, and idempotency)**: Assigning or unassigning updates `card.updatedAtIso` to `input.nowIso` (like `updateCard` and `moveCard`) and leaves `columnId` untouched across all eight columns (`archived` included). Re-assigning the same `projectId` and unassigning an already unassigned card are intentionally idempotent (rewriting `updatedAtIso` once, avoiding spurious errors on stale second surfaces; covered by domain and store-write tests).
- **D5 (Empty, loading, error, duplicate, and unknown stored project display)**: Never invent fallback projects or substitute `id` for empty `p.name`. When `status === 'ready'` and `projects` is empty, `mountSelect` has `options: []`, `disabled: true`, and `placeholder: 'No projects available'`. With `status === 'loading'` or `'error'` and non-empty retained `projects`, options stay selectable with `card-assignee-status` / `card-assignee-host-error` shown alongside. When `card.assigneeProjectId` is set and absent from `projectsState.projects`, `div.card-assignee-current` shows `Assigned project: <id>`, `placeholder` is `'Select project'` when options exist, picking any listed project replaces it, and `Unassign` remains available.
- **D6 (Detail panel ordering & scoping)**: Place `section.card-assignee` after `div.card-detail-priority` and before `div.card-detail-description`, keeping `div.card-detail-actions` -> `div.card-detail-move` -> `section.card-comments` contiguous. Scope `panelAllButtons` and `panelButton` in `tests/support/panel.ts` outside both `section.card-comments` and `section.card-assignee`.
- **D7 (Unassign button visibility & busy state)**: Render `Unassign` only when `card.assigneeProjectId !== undefined`. `assigneeBusy` (`'assign' | 'clear' | null`) holds the panel against card presses (`holdsDrafts`) without blocking `Edit`, `Close`, `Move to`, comments, drag-and-drop, or create form.
- **D8 (Zero new limits)**: Impose no domain or UI length/count limits and no automatic `onProjects` retry; rely solely on `GUEST_STORAGE_VALUE_BYTES` in `saveBoard`.

## Downstream Obligations

- **Goal documents**: `openspec/goals/hermes-kanban-board/*` are untouched by this change; deviations from `proposal.md`, `design.md`, and `queue.md` entries 10 and 16 are tracked here and in `apply.md`.
- **Slice 7 (`kanban-07-board-filters`)**: Assignee filter reads the same host `ProjectsState` list and compares `card.assigneeProjectId`.
- **Slice 9 (`kanban-09-board-persistence`)**: Log assign and unassign commands in the event log; do not emit an unassign event if `clearCardAssignee` ran idempotently on a card that had no `assigneeProjectId` (or amend `queue.md` explicitly).
- **Slice 10 (`kanban-10-card-session-start`)**: Add only `"prompt"` to `package.json` `capabilities` (manifest then expects `['sessions', 'prompt']`); add `assigneeSessionId?: string` beside `assigneeProjectId` on `TaskCard`; extend `withoutAssignee` in `clearCardAssignee` and `boardRepository.ts` to clear/persist `assigneeSessionId`; require `card.assigneeProjectId` to exist in the host project list on "Start"; explicitly specify the semantics of changing `assigneeProjectId` while an `assigneeSessionId` is already recorded (since `queue.md` 6 forbids clearing `assigneeSessionId` until explicit unassign).
- **Slice 16 (`kanban-16-live-board`)**: `queue.md` entry 16's reference to "`sessions` of slice 10" is already satisfied by slice 6's declaration.
- **Slices 19 & 25**: Bulk "change project" and swarm template project validation reuse `setCardAssignee` and the host `ProjectsState` project list.

## Open Questions

None. All design choices (host API, manifest capability, domain shape, empty/loading/error/missing-project/duplicate-id states, idempotency, in-place `setProjects` sync, panel placement, and slice-10 boundaries) are decided above with no unapproved limits or implicit fallbacks.
