## Context

Slices 1–9 established the Kanban board domain (`src/domain/`), two-key `host.storage` persistence (`kanban-flow.board` + `kanban-flow.events` in `src/store/boardRepository.ts`), host project subscription (`src/host/projects.ts`), and view/edit detail workflows (`src/ui/boardReady.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/cardDependencies.ts`, `src/ui/cardEvents.ts`). Cards can be moved to `ready` and assigned an OpenChamber `assigneeProjectId`, while `@openchamber/sdk@2.8.2` provides `host.startSession(request)` (requiring `sessions` + `prompt`, resolving `{ sessionId: string, sent, ... }` or `{ sessionId: null, failure, directory, worktree }`, waiting up to 180s) and `host.openSession(sessionId)` (requiring `sessions`, opening chat and closing the full-screen `page`).

Key constraints shaping this design:
- `queue.md` header: slices 1–10 continue writing from the open surface to two-key `host.storage` (`kanban-flow.board` + `kanban-flow.events`), ahead of slice 11's host service migration.
- `queue.md` entry 6: reassigning a project preserves an existing `assigneeSessionId`, whereas explicit unassign clears both project and session while keeping `columnId` unchanged.
- `queue.md` entry 10 + `kanban-06` + `kanban-08` + `kanban-09`:
  - `openchamber.contributes.capabilities` advances from `['sessions']` to `['sessions', 'prompt']`.
  - `Start` is active on `ready` cards with a valid project, disabled with project-needed text without a project, leaves non-`ready` cards unstarted, preserves `ready` + displays error text on failure without automatic retry, transitions `ready -> running` + records `assigneeSessionId` on success, and supports opening the recorded session on repeat card press or explicit `Open session`.
  - Cross-slice obligations: validate `assigneeProjectId` against `ProjectsState` on Start, keep `Open session` working after project reassignment or when the project is absent from `ProjectsState`, decide the `openParentsOf` start gate explicitly, keep `src/ui/boardReady.ts` at **one `saveBoard(` call site**, keep `SurfaceRenderer`, `cardEvents.ts`, and `formatTime.ts` free of host session/list calls, and update impacted source/manifest/style checks (`tests/manifest.test.ts`, `tests/boardPersistenceSource.test.ts`, `tests/assigneeStyles.test.ts`, `tests/support/dom.ts`, `tests/support/panel.ts`).

## Goals / Non-Goals

**Goals:**
- Add `assigneeSessionId?: string` on `TaskCard` coupled with `assigneeProjectId` in storage validation/serialization while keeping slices 1–9 boards byte-identical when absent.
- Extend `clearCardAssignee` to remove both `assigneeProjectId` and `assigneeSessionId` while `setCardAssignee` keeps `assigneeSessionId`.
- Add pure domain helpers (`validateCardReadyToStart`, `startCardSession`, `buildSessionStartPrompt`) and two-key event support (`card.session_started`, optional `previousSessionId` on `card.unassigned`, and `cardEvents.ts` rendering).
- Isolate `host.startSession` / `host.openSession` in `src/host/sessions.ts` with complete pre-send SDK validation (both `.min(1)` and max bounds, zero silent truncation) and explicit handling of partial `{ sessionId: null, failure }` and `sent !== 'sent'` / `linked === false`.
- Orchestrate non-blocking two-phase Start and tail-synchronized Open in `src/ui/boardReady.ts`, plus conditional `section.card-session` and repeat-press card handling in `src/ui/surfaceRenderer.ts` (`cardDependencies.ts` disabled flag support).
- Update `package.json`, `panel/style.css`, test harnesses/guards, and rebuild `panel/main.js` and `panel/page.js`.

**Non-Goals:**
- Multi-attempt run history or restarting an already started `ready` card without explicit `Unassign` (deferred to slice 13).
- Background host service persistence (`service/main.js`, deferred to slice 11) or automated dispatcher polling (slice 18).
- Chat chip `host.onItem` handling or `openUrl` support for `kanban-flow://` links.
- Modifying `dev/harness.ts` (concurrent user-edited dev harness).

## Decisions

### 1. Domain & Store Schema (`src/domain/board.ts`, `src/domain/events.ts`, `src/store/boardRepository.ts`)
- **`TaskCard` & canonical storage key order**:
  - `TaskCard` adds `readonly assigneeSessionId?: string` immediately after `assigneeProjectId` and before `parentIds`.
  - Canonical serialized task key order: `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `parentIds`.
  - Both `parseTaskCard` and `serializeBoardState` validate `assigneeSessionId`, when present/defined, as a non-blank string (`trim() !== ''`, preserved verbatim) **and** require `assigneeProjectId` to also be present and non-blank (`trim() !== ''`). Orphaned `assigneeSessionId` without `assigneeProjectId` or blank `assigneeProjectId` rejects with `'Invalid task record: malformed fields'` on `deserializeBoardState` and `'Invalid board payload in storage'` on `serializeBoardState` (eliminating unreachable `Unassign` UI states and keeping `card.unassigned`'s required `previousProjectId` invariant intact).
- **Assignee commands**:
  - `withoutAssignee(card)` strips both `assigneeProjectId` and `assigneeSessionId` (`const { assigneeProjectId: _p, assigneeSessionId: _s, ...rest } = card; return rest;`).
  - `setCardAssignee` spreads `old`, preserving `assigneeSessionId` unchanged.
- **Session start domain validation & command**:
  - `StartCardSessionInput = { readonly id: string; readonly projectId: string; readonly sessionId: string; readonly nowIso: string }` and `ReadyToStartCard = TaskCard & { readonly assigneeProjectId: string }`.
  - `validateCardReadyToStart(board, cardId): ReadyToStartCard` checks in exact order:
    1. card exists (`Card not found: ${cardId}`)
    2. `card.columnId === 'ready'` (`Card must be in ready to start: ${card.columnId}`)
    3. `card.assigneeSessionId === undefined` (`Card already has session: ${card.assigneeSessionId}`)
    4. `card.assigneeProjectId !== undefined` (`Project is required to start`)
    5. `openParentsOf(board, cardId).length === 0` (`Cannot start card while direct parents are open: ${open.map(formatCardRef).join(', ')}`)
    Returning the validated `ReadyToStartCard`.
  - `startCardSession(board, input)` validates in exact order:
    1. `input.projectId.trim() === ''` -> `'Project id is required'`
    2. `input.sessionId.trim() === ''` -> `'Session id is required'`
    3. `validateCardReadyToStart(board, input.id)`
    4. `card.assigneeProjectId !== input.projectId` -> ``Assigned project changed during start: expected ${input.projectId}, got ${card.assigneeProjectId}``
    Then replaces only the matching card at its existing `tasks` index with `{ ...card, assigneeSessionId: input.sessionId, columnId: 'running', updatedAtIso: input.nowIso }` without mutating inputs.
  - **Open-parent gate decision (`kanban-08` obligation)**: Deliberately gate `validateCardReadyToStart` / `startCardSession` on `openParentsOf(board, id).length === 0`, while keeping manual `moveCard(..., 'running')` ungated per `card-move` D3a. In the UI, `Start` remains enabled when `ready` + project match (matching `Move to Done`, never duplicating graph checks in UI), displaying the exact open-parent rejection in `.card-session-error` on click before any host call.
- **Prompt builder (`buildSessionStartPrompt(board, card)`)**:
  - Pure deterministic text in `src/domain/board.ts` (re-exported via `src/domain/index.ts`, with zero DOM/SDK imports):
    - `headerLines`: always `Title: ${card.title}`, `Card: ${card.id}`; if `card.priority !== undefined`, push `Priority: ${formatPriority(card.priority)}`; if `card.parentIds !== undefined && card.parentIds.length > 0`, push `Parents: ${parentCardsOf(board, card.id).map(formatCardRef).join(', ')}` (resolved strictly from `board.tasks`, throwing `Card not found: <pid>` if dangling).
    - `sections`: starts with `[headerLines.join('\n')]`; if `card.description.trim() !== ''`, push `Description:\n${card.description}`; if `card.comments !== undefined && card.comments.length > 0`, push `Comments:\n${card.comments.map((c) => `- ${c.author}: ${c.text.replace(/\r?\n/g, '\n  ')}`).join('\n')}`.
    - Returns `sections.join('\n\n')`.
- **Event journal (`src/domain/events.ts`, `src/store/boardRepository.ts`, `src/ui/cardEvents.ts`)**:
  - Add `{ readonly kind: 'card.session_started'; readonly cardId: string; readonly sessionId: string; readonly projectId: string; readonly timestamp: string }` with canonical key order `['kind', 'cardId', 'sessionId', 'projectId', 'timestamp']`.
  - Extend `card.unassigned` with optional `readonly previousSessionId?: string` while keeping `previousProjectId: string` required (key order `['kind', 'cardId', 'previousProjectId', 'previousSessionId'?, 'timestamp']`).
  - `applyBoardCommand` for `startCardSession`: runs `startCardSession(board, command.input)` then `requireTimestamp(command.input.nowIso)` (`'Timestamp is required'`), emitting `[{ kind: 'card.session_started', cardId: input.id, sessionId: input.sessionId, projectId: input.projectId, timestamp: input.nowIso }, { kind: 'card.moved', cardId: input.id, fromColumnId: 'ready', toColumnId: 'running', timestamp: input.nowIso }]`.
  - `applyBoardCommand` for `clearCardAssignee`: includes `previousSessionId: before.assigneeSessionId` on `card.unassigned` when defined.
  - `cardEvents.ts`: renders ``Started session ${event.sessionId} on ${event.projectId}`` for `card.session_started`, and ``Unassigned from ${event.previousProjectId}`` (appending `` (session ${event.previousSessionId})`` when `previousSessionId !== undefined`) for `card.unassigned`.

### 2. Host Session Adapter & SDK Protocol Validation (`src/host/sessions.ts`)
- Export `SESSION_PROVIDER_ID = 'kanban-flow'` (matching manifest `openchamber.id`), local constant `HOST_IDENTITY_MAX = 1024` (mirroring `@openchamber/sdk`'s internal 1024-char identity cap in `host.js:447` `requireIdentity` and `protocol.js:523`), `buildCardSessionUrl(cardId)` (``${SESSION_PROVIDER_ID}://card/${encodeURIComponent(cardId.trim())}``), `StartSessionInput` (`{ readonly providerId: string; readonly id: string; readonly title: string; readonly url: string; readonly text: string; readonly projectId: string }`), `StartedHostSession` (`{ readonly sessionId: string; readonly worktree?: GuestWorktree; readonly warning?: string }` using `GuestWorktree` from `@openchamber/sdk`, while `StartSessionRequest.worktree` uses `GuestSessionWorktree` via `worktree: true`), `validateStartSessionInput(input): StartSessionRequest`, `startHostSession(host, input)`, and `openHostSession`. Note: `src/ui/boardReady.ts` MUST import session helpers directly from `../host/sessions.ts` (never from `../host/index.ts`, matching `tests/assigneeCommand.test.ts`'s direct-import guard).
- **Complete pre-send SDK validation (zero silent clamping or 180s host hang)**:
  - `validateStartSessionInput` normalizes `providerId = input.providerId.trim()`, `id = input.id.trim()`, `title = input.title.trim()`, `url = input.url.trim()`, and `text = input.text.trim()` (matching `@openchamber/sdk`'s `clampStartSessionRequest`, while checking raw `input.projectId` length per `host.js:447` `requireIdentity`), and verifies in exact order before calling `host.startSession`:
    1. `providerId`: matches `/^[a-z][a-z0-9-]*$/` -> else throw `'Invalid session provider id'`
    2. `id`: empty -> `'Card id is required to start session'`; `> GUEST_ATTACH_ID_MAX` (`128`) -> ``Card id exceeds OpenChamber limit (${id.length} / ${GUEST_ATTACH_ID_MAX} chars)``
    3. `title`: empty -> `'Card title is required to start session'`; `> GUEST_ATTACH_TITLE_MAX` (`200`) -> ``Card title exceeds OpenChamber limit (${title.length} / ${GUEST_ATTACH_TITLE_MAX} chars)``
    4. `url`: empty -> `'Session url is required'`; `> GUEST_ATTACH_URL_MAX` (`2000`) -> ``Session url exceeds OpenChamber limit (${url.length} / ${GUEST_ATTACH_URL_MAX} chars)``
    5. `projectId`: `input.projectId.trim() === ''` -> `'Project id is required'`; `input.projectId.length > HOST_IDENTITY_MAX` -> ``Project id exceeds OpenChamber limit (${HOST_IDENTITY_MAX} chars)``
    6. `text`: empty -> `'Prompt text is required'`; `> GUEST_ATTACH_TEXT_MAX` (`16000`) -> ``Prompt exceeds OpenChamber limit (${text.length} / ${GUEST_ATTACH_TEXT_MAX} chars)``
  - `validateStartSessionInput` returns `{ providerId, id, title, url, text, projectId: input.projectId, worktree: true, navigation: 'preserve' }`, and `startHostSession(host, input)` calls `validateStartSessionInput(input)` and forwards that request directly so `clampStartSessionRequest` neither substitutes `title || id` nor chops padded/oversized fields, and prevents `protocol.js` from dropping a blank-`id`/blank-`url` frame for 180 seconds.
- **Exact `StartSessionResult` and `openHostSession` handling**:
  - `result.sessionId === null`: throws `Error`:
    - `reason = result.failure === 'bootstrap-failed' ? 'Worktree bootstrap failed' : 'Session creation failed'`
    - `branchPart = result.worktree.branch.trim() === '' ? '' : \` (branch ${result.worktree.branch})\``
    - message: ``${reason}; worktree retained at ${result.worktree.directory}${branchPart}. Inspect before starting again.``
  - `result.sessionId.trim() === ''`: throws `'Host returned an empty session id'`.
  - Non-blank `result.sessionId`: computes `parts: string[] = []`; if `result.sent !== 'sent'`, push ``initial prompt ${result.sent}``; if `result.linked === false`, push `'card link failed'`; `warning = parts.length === 0 ? undefined : \`Session ${result.sessionId} created (${parts.join('; ')})\``; returns `{ sessionId: result.sessionId, ...(result.worktree === undefined ? {} : { worktree: result.worktree }), ...(warning === undefined ? {} : { warning }) }`.
  - `openHostSession(host, sessionId)`: rejects `sessionId.trim() === ''` (`'Session id is required'`) and `sessionId.length > HOST_IDENTITY_MAX` (`Session id exceeds OpenChamber limit (1024 chars)`), then awaits `host.openSession(sessionId)` with zero automatic retry.
- **Source purity**: `src/host/sessions.ts` is the only module in `src/` permitted to reference `startSession` / `openSession`; `listProjects`, `listWorktrees`, and `listSessions` remain forbidden across all `src/**/*.ts`, and `surfaceRenderer.ts`, `cardEvents.ts`, and `formatTime.ts` stay completely decoupled. (`tests/assigneeStyles.test.ts` narrows the `startSession|openSession` check to forbid them in all `src/**/*.ts` except `src/host/sessions.ts` while still banning `listProjects|listWorktrees|listSessions` across all `src/**/*.ts`.)

### 3. Two-Phase Non-Blocking Orchestration (`src/ui/boardReady.ts`)
- Maintain `latestProjects: ProjectsState = { status: 'loading', projects: [] }`. Inside `ready(host)`: assign `latestHost = host`, cancel `stopProjects?.()`, reset `stopProjects = undefined`, reset `latestProjects = { status: 'loading', projects: [] }`, and call `subscribeHostProjects(host, (projects) => { if (host !== latestHost) return; latestProjects = projects; renderer.setProjects(projects); })` (so `subscribeHostProjects` handles initial `loading` / sync `ready` / sync `error` emissions without breaking tests expecting sync errors to emit only `'error'`). Also track `const inFlightStarts = new WeakMap<HostClient, Set<string>>()` (per-host-instance lock so a slow call on `host1` never locks `host2` after `ready(host2)`).
- Extend private `applyAndSave(toCommand, expectedHost?)` keeping **exactly one `saveBoard(` call site** in `src/ui/boardReady.ts`:
  - Inside `tail.then(...)`, **before** calling `repository.loadBoard(BOARD_STORAGE_KEY)`: verify `host !== undefined` (`'Host is not ready'`) and `if (expectedHost !== undefined && host !== expectedHost) throw new Error('Host changed during session start')`.
- **`onStartCardSession(cardId: string): Promise<StartCardSessionOutcome>`**:
  1. **Phase 1 (queued on `tail` with error-absorbing re-assignment `tail = preflight.then(() => undefined, () => undefined)`)**:
     - Capture `host = latestHost`; reject `'Host is not ready'` if unset.
     - Obtain `hostSet = inFlightStarts.get(host) ?? new Set()` (registering if absent); if `hostSet.has(cardId)`, throw ``Session start already in progress for card: ${cardId}`` without setting `acquired`.
     - Read `loadBoard(BOARD_STORAGE_KEY)`.
     - Verify `if (host !== latestHost) throw new Error('Host changed during operation')` after `loadBoard` (so a `ready(host2)` switch during `loadBoard` never pairs `host2`'s `latestProjects` with `host1`'s `startSession`).
     - Call `validateCardReadyToStart(board, cardId)`.
     - Verify `latestProjects.projects.some((p) => p.id === card.assigneeProjectId)`: if absent, throw `'Projects are still loading'` (`status === 'loading'`), `latestProjects.message` (`status === 'error'`), or ``Assigned project is unavailable: ${card.assigneeProjectId}`` (`status === 'ready'`).
     - Construct `input: StartSessionInput = { providerId: SESSION_PROVIDER_ID, id: card.id, title: card.title, url: buildCardSessionUrl(card.id), text: buildSessionStartPrompt(board, card), projectId: card.assigneeProjectId }` and validate early via `validateStartSessionInput(input)` before acquiring the lock.
     - `hostSet.add(cardId); acquired = true;` and return `{ host, projectId: card.assigneeProjectId, input }`.
  2. **Phase 2 & Phase 3 wrapped in `try { ... } finally { if (acquired) hostSet.delete(cardId); }`**:
     - Phase 2 (outside `tail`): `const started = await startHostSession(host, input)`.
     - Phase 3 (inside `applyAndSave(..., host)`):
       - Wrap `try { board = await applyAndSave(() => ({ type: 'startCardSession', input: { id: cardId, projectId, sessionId: started.sessionId, nowIso: deps.nowIso() } }), host); } catch (reason) { ... }`
       - On catch, enrich error preserving visibility of the already-created session/worktree:
         `const wtPart = started.worktree === undefined ? '' : \` at ${started.worktree.directory}${started.worktree.branch.trim() === '' ? '' : \` (branch ${started.worktree.branch})\`}\`;`
         `throw new Error(\`Session ${started.sessionId}${wtPart} was created on host, but saving the card failed: ${messageOf(reason)}\`);`
     - Return `{ board, ...(started.warning === undefined ? {} : { warning: started.warning }) }`.
- **`onOpenCardSession(cardId: string): Promise<void>`**:
  - Phase 1 (queued on `tail` with `tail = read.then(() => undefined, () => undefined)`): capture `const host = latestHost;` (`'Host is not ready'` if unset), read `loadBoard(BOARD_STORAGE_KEY)`, check `if (host !== latestHost) throw new Error('Host changed during operation')`, find `card` (`Card not found: ${cardId}`), verify `card.assigneeSessionId !== undefined` (`Card has no session: ${cardId}`), return `{ host, sessionId: card.assigneeSessionId }`.
  - Phase 2 (outside `tail`, zero `saveBoard` or load-token bump): `await openHostSession(host, sessionId)` **without** checking `ProjectsState` or `card.assigneeProjectId` (`kanban-06` obligation).

### 4. View UI, Lifecycle, Repeat-Press & CSS (`src/ui/surfaceRenderer.ts`, `src/ui/cardDependencies.ts`, `panel/style.css`)
- **`BoardHandlers`**:
  - `export interface StartCardSessionOutcome { readonly board: BoardState; readonly warning?: string }`
  - `onStartCardSession(cardId: string): Promise<StartCardSessionOutcome>`
  - `onOpenCardSession(cardId: string): Promise<void>`
- **`DetailState`**:
  - Adds `sessionBusy: 'start' | 'open' | null`, `sessionError: string | undefined`, `sessionWarning: string | undefined`.
  - `holdsDrafts`: includes `detail.sessionBusy !== null` (prevents card switching and `Escape` dismissal while Start or Open is in flight; `sessionError` and `sessionWarning` never hold navigation).
  - Lifecycle:
    - `Edit -> Save` and `Edit -> Cancel`: keep `detailId` and preserve `sessionBusy`, `sessionError`, and `sessionWarning`.
    - `Close`, missing card on repaint, `clear()`, and `renderError()`: drop `detail`. Late `onOpenCardSession` resolve/reject with mismatched `detailId` is ignored; late `onStartCardSession` resolve still calls `this.renderBoard(outcome.board, handlers)` (matching `runAssigneeCommand`), and late `onStartCardSession` reject with mismatched `detailId` is ignored. Reopening the card while Start is still in flight creates a fresh non-busy `DetailState` (matching `card-comments`'s `"Reopened panel is not busy"`), while `boardReady`'s `inFlightStarts` still rejects duplicate starts on that host until Phase 2+3 settle.
    - `submitSessionStart` / `submitOpenSession` guard: `detail !== null && handlers !== undefined && detail.mode === 'view' && detail.sessionBusy === null`.
    - Starting (`submitSessionStart`): clears `sessionError` and `sessionWarning`, sets `sessionBusy = 'start'`; on resolve resets `sessionBusy = null`, `sessionError = undefined`, sets `sessionWarning = outcome.warning`, and calls `this.renderBoard(outcome.board, handlers)`; on reject resets `sessionBusy = null`, sets `sessionError = messageOf(reason)`, repaints.
    - Opening (`submitOpenSession`): clears `sessionError` while **preserving `sessionWarning`**, sets `sessionBusy = 'open'`; on resolve (when `detailId` still matches) resets `sessionBusy = null`, `sessionError = undefined`, repaints; on reject (when `detailId` still matches) resets `sessionBusy = null`, sets `sessionError = messageOf(reason)`, repaints.
    - Unassigning (`submitUnassign` resolve when `detailId` matches): resets `sessionError = undefined` and `sessionWarning = undefined`.
- **`section.card-session` placement, controls & `setProjects` sync**:
  - Mounted in view mode immediately after `section.card-assignee` and before `div.card-detail-description` **only when** `card.columnId === 'ready' || card.assigneeSessionId !== undefined || detail.sessionError !== undefined || detail.sessionWarning !== undefined` (preserving slice 3–9 child lists and button counts on unstarted non-ready cards, while still displaying Phase-3 errors if a concurrent move/parent-link moved the card out of `ready`). Omitted in edit mode.
  - `canStartFromProjectState(card, projects)`: `card.assigneeProjectId !== undefined && projects.projects.some((p) => p.id === card.assigneeProjectId)`.
  - Children inside `section.card-session`:
    - When `card.assigneeSessionId !== undefined`:
      1. `div.card-session-row`: button `'Open session'` (`loading: detail.sessionBusy === 'open'`, `disabled: detail.sessionBusy !== null`) + `div.card-session-id` (`Session: ${card.assigneeSessionId}`)
      2. if `card.columnId === 'ready'`: `div.card-session-note` (`'Unassign to clear session before starting again'`)
      3. if `detail.sessionWarning !== undefined`: `div.card-session-note` (`detail.sessionWarning`)
      4. if `detail.sessionError !== undefined`: `div.card-session-error` (`detail.sessionError`)
    - Else when `card.columnId === 'ready'`:
      1. `div.card-session-row`: button `'Start'` (`loading: detail.sessionBusy === 'start'`, `disabled: detail.sessionBusy !== null || !canStartFromProjectState(card, this.projects)`)
      2. optional project-status `div.card-session-note`:
         - `card.assigneeProjectId === undefined` -> `'Project is required to start'`
         - else if `!canStartFromProjectState(card, this.projects)`:
           - `status === 'loading'` -> `'Loading projects...'`
           - `status === 'error'` -> `this.projects.message`
           - `status === 'ready'` -> ``Assigned project is unavailable: ${card.assigneeProjectId}``
      3. if `detail.sessionWarning !== undefined`: `div.card-session-note` (`detail.sessionWarning`)
      4. if `detail.sessionError !== undefined`: `div.card-session-error` (`detail.sessionError`)
    - Else (fallback when moved out of `ready` without session while `sessionError` or `sessionWarning` exists):
      1. if `detail.sessionWarning !== undefined`: `div.card-session-note` (`detail.sessionWarning`)
      2. if `detail.sessionError !== undefined`: `div.card-session-error` (`detail.sessionError`)
  - `this.sessionView: { readonly section: HTMLElement; readonly buttonHandle: ButtonHandle | null } | null`: NOT pushed to `this.handles`, reset to `null` and `buttonHandle?.dispose()` inside `removeBoardBody()`. Inside `setProjects(next)`, AFTER early-equality return and AFTER updating `this.projects`/`refreshCardMeta`/`syncFiltersInPlace`/`syncAssigneeView`: when `card.columnId === 'ready' && card.assigneeSessionId === undefined && this.sessionView !== null`, update `buttonHandle.update({ disabled: detail.sessionBusy !== null || !canStartFromProjectState(card, this.projects), loading: detail.sessionBusy === 'start' })` and replace `.card-session-note`/`.card-session-error` in deterministic order (`outerHTML` identical to full `paint()`). When `card.assigneeSessionId !== undefined`, `setProjects` does not touch `section.card-session`.
- **Same-card mutation locks while `detail.sessionBusy === 'start'`**:
  - Helper `isStartBusyFor(cardId)`: `this.detail?.cardId === cardId && this.detail.sessionBusy === 'start'`.
  - Disables `Assignee` trigger, `Unassign`, `Move to` select trigger (`disabled: this.move?.busy === true || detail.sessionBusy === 'start'`), `section.card-move` `'Move'` button (`disabled: move.busy || this.isStartBusyFor(move.cardId)`), and `mountCardDependencies` controls (`ui.disabled: detail.sessionBusy === 'start'`, added explicitly to `mountCardDependencies` in `src/ui/cardDependencies.ts` without overloading `DependencyBusy`).
  - Guards `runAssigneeCommand`, `runDependencyCommand`, `requestMove`, `submitMove`, and `startDrag` (in `startDrag`, if `this.isStartBusyFor(cardId)` call `event.preventDefault()` and return without adding `DRAGGING_CLASS` or setting `dragCardId`; `draggable="true"` stays set on `div.board-card`). Other cards `b`, `Edit`, `Close`, comments, and create form stay responsive.
- **Repeat card press (`openDetail`)**:
  - Click/`Enter`/`Space` on `div.board-card` opens `section.card-detail` on first press.
  - When `open !== null && open.cardId === cardId && open.mode === 'view' && !this.holdsDrafts(state, open)`: if `state.tasks.find((t) => t.id === cardId)?.assigneeSessionId !== undefined`, call `this.submitOpenSession()`; otherwise ignore (preserving `cardDetail.test.ts`).
- **Styles (`panel/style.css`)**:
  - `panel/style.css` MUST define (with zero `px` tokens, zero `--*:` definitions, and zero pre-selector comments): `.card-session` (`display: flex; flex-direction: column; gap: var(--board-gap); min-width: 0; overflow-wrap: anywhere;`), `.card-session-row` (`display: flex; flex-wrap: wrap; align-items: center; gap: var(--board-gap);`), `.card-session-id` (`color: var(--oc-muted); font-size: 0.8125rem; min-width: 0; overflow-wrap: anywhere;`), `.card-session-note` (`color: var(--oc-muted); font-size: 0.8125rem; min-width: 0; overflow-wrap: anywhere;`), `.card-session-error` (`color: var(--oc-error-text); min-width: 0; overflow-wrap: anywhere;`), and add `.card-session-row .oc-sdk-btn` inside the existing first `@media (pointer: coarse)` `min-height: 2.75rem` rule (`#root { padding: 12px }` intact).
  - Source invariants preserved: `surfaceRenderer.ts` keeps exact count `2` of `focus(`, zero `/blocked|done|archived/`, zero `.get`/`.set`/`.delete`/`saveBoard`/`scrollIntoView`; `panelAllButtons` and `panelButton` in `tests/support/panel.ts` exclude `section.card-session` alongside `card-comments`/`card-assignee`/`card-dependencies`.

## Risks / Trade-offs

- **[Concurrent Start across two open iframes (`panel` + `page`)]** → `inFlightStarts` isolates duplicates per iframe; if a second iframe starts concurrently, Phase 3 `startCardSession` rejects `Card already has session: ...` and wraps the second created `sessionId` into `.card-session-error` rather than overwriting the first session.
- **[`Close` clicked while `Start` is in flight followed by Phase-3 failure]** → Keeping `Close` enabled prevents trapping the user during an up-to-180s host request; if closed mid-flight, stale reject is dropped per existing `detailId` contract, whereas `holdsDrafts` blocks accidental card switching and `Escape`.
- **[`sent !== 'sent'` / `linked === false` notice stored only in `DetailState`]** → Surfacing `sessionWarning` right after Start avoids hiding an unprompted session while avoiding unrequested schema changes; `Close` drops transient warnings while `card.session_started` remains permanently in `kanban-flow.events`.
- **[`openParentsOf` start gate extends `queue.md` entry 10]** → Deliberately aligned with `queue.md` entries 8, 13, 18 and `kanban-08` while keeping manual `moveCard` D3a ungated and rejecting cleanly before `host.startSession`.

## Migration Plan

No storage migration is required: `assigneeSessionId`, `card.session_started`, and `previousSessionId` are strictly additive, and slice 1–9 boards and event logs load and serialize byte-identically. Downstream slices (`kanban-11` service persistence, `kanban-13` multi-attempt history & handoff context, `kanban-16` live session state, `kanban-18` dispatcher) consume `assigneeSessionId`, `validateCardReadyToStart`, `startCardSession`, and `buildSessionStartPrompt` directly.
