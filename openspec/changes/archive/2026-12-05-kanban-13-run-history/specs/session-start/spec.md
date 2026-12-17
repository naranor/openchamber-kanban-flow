# session-start Specification

## MODIFIED Requirements

### Requirement: Domain session start rules and prompt formatting

The domain (`src/domain/board.ts`, re-exported through `src/domain/index.ts`) MUST export `ReadyToStartCard`, `StartCardSessionInput`, `validateCardReadyToStart`, `startCardSession`, and `buildSessionStartPrompt`, with zero DOM, `Date`, `crypto`, or `@openchamber/sdk` imports. `TaskCard` MAY carry `readonly assigneeSessionId?: string` right after `assigneeProjectId` and before `parentIds`. `createCard` MUST keep returning a 6-key card omitting `assigneeSessionId`, and `updateCard`, `moveCard`, `addComment`, `setCardAssignee`, `linkCardParent`, and `unlinkCardParent` MUST preserve `assigneeSessionId` verbatim when present and omit the key completely when absent. Domain commands MUST preserve `runAttempts` verbatim except `startCardSession` (writer), `completeCard`, leave-from-`running` via `moveCard` / `requestReview`, and `clearCardAssignee` per `run-history`.

`ReadyToStartCard` MUST equal `TaskCard & { readonly assigneeProjectId: string }`. `validateCardReadyToStart(board, cardId)` MUST verify in exact order:
1. a task with `id === cardId` exists in `board.tasks` (else throw `Card not found: <cardId>`);
2. `card.columnId === 'ready'` (else throw `Card must be in ready to start: <card.columnId>`);
3. when `card.runAttempts` is defined, if any element of `card.runAttempts` lacks `endedAtIso` → throw `Card already has an open run attempt`; when `runAttempts` is absent or undefined, check 3 MUST pass;
4. `card.assigneeProjectId !== undefined` (else throw `Project is required to start`);
5. `openParentsOf(board, cardId).length === 0` (else throw ``Cannot start card while direct parents are open: ${open.map(formatCardRef).join(', ')}``, resolving dangling parent ids via `parentCardsOf` -> `Card not found: <pid>`).
When all checks pass, it MUST return that `ReadyToStartCard`.

`startCardSession(board, input)` MUST take `input = { id, projectId, sessionId, nowIso }` (`StartCardSessionInput`) and MUST validate in exact order:
1. `input.projectId.trim() === ''` -> throw `Project id is required`;
2. `input.sessionId.trim() === ''` -> throw `Session id is required`;
3. `validateCardReadyToStart(board, input.id)`;
4. `card.assigneeProjectId !== input.projectId` -> throw ``Assigned project changed during start: expected ${input.projectId}, got ${card.assigneeProjectId}``.

Otherwise `startCardSession` MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }` (preserving `board.userLabel` and `board.filters` when defined and omitting them when absent), keeping every unaffected task as the exact same object reference and replacing only the matching task at its existing index by appending an open run attempt `{ startedAtIso: input.nowIso, sessionId: input.sessionId }` to `runAttempts` (or creating `runAttempts: [{ startedAtIso, sessionId }]`) and setting `{ ...card, assigneeSessionId: input.sessionId, columnId: 'running', updatedAtIso: input.nowIso }` (storing `input.sessionId` verbatim without trimming). Neither `validateCardReadyToStart` nor `startCardSession` may mutate inputs (even on throw) or impose any domain length limit on `sessionId`.

`buildSessionStartPrompt(board, card)` MUST deterministically build pure prompt text without DOM/SDK imports:
- `headerLines`: `Title: ${card.title}`, `Card: ${card.id}`, optional `Priority: ${formatPriority(card.priority)}` (when `card.priority !== undefined`), and optional `Parents: ${parentCardsOf(board, card.id).map(formatCardRef).join(', ')}` (when `card.parentIds !== undefined && card.parentIds.length > 0`, throwing `Card not found: <pid>` on dangling parent ids);
- after `headerLines.join('\n')` and before optional `Description:` / `Comments:`, for each parent from `parentCardsOf(board, card.id)` in `parentIds` order, parent-run blocks per `run-history` (last `outcome === 'completed'` attempt's summary ± handoff via `JSON.stringify(handoff, null, 2)`, else `completionSummary` fallback only when parent `columnId` is `done` or `archived`; omit the block when neither applies);
- `sections`: header block, parent-run blocks when any apply, plus `Description:\n${card.description}` when `card.description.trim() !== ''`, plus `Comments:\n${card.comments.map((c) => `- ${c.author}: ${c.text.replace(/\r?\n/g, '\n  ')}`).join('\n')}` when `card.comments !== undefined && card.comments.length > 0`;
- returning `sections.join('\n\n')`.

#### Scenario: validateCardReadyToStart and startCardSession check order and state transition

- **WHEN** `validateCardReadyToStart` runs on missing card, non-`ready` card (`todo`, `running`), `ready` card with `assigneeSessionId` and no `runAttempts`, `ready` card with an open last `runAttempts` entry, `ready` card without `assigneeProjectId`, `ready` card with open direct parent `p1`, and `ready` card with closed parent `p1` and assigned `proj-1`, and `startCardSession` runs with valid `{ id, projectId: 'proj-1', sessionId: ' ses-1 ', nowIso }`
- **THEN** each failure throws in exact precedence without mutating `board`, `ready` with only `assigneeSessionId` passes check 3, open-attempt throws `Card already has an open run attempt` (never `Card already has session: …`), `startCardSession` validates blank `projectId`, blank `sessionId`, `validateCardReadyToStart`, and project mismatch before replacing only the target card at its index with `columnId: 'running'`, `assigneeSessionId: ' ses-1 '` verbatim, an open `runAttempts` row, and `updatedAtIso: nowIso`, preserving `userLabel`, `filters`, extra keys, and sibling references

#### Scenario: buildSessionStartPrompt formats deterministic task context

- **WHEN** `buildSessionStartPrompt` runs for a card with title, id, optional priority, closed parent cards, non-blank description, and multi-line comments, and for a minimal card with only title, id, and whitespace description
- **THEN** the full card emits `Title:`, `Card:`, `Priority:`, `Parents:`, optional parent-run sections, `Description:`, and `Comments:` (with multi-line comments indented by two spaces) separated by blank lines, and the minimal card omits `Priority`, `Parents`, parent-run blocks, `Description`, and `Comments`

#### Scenario: buildSessionStartPrompt includes parent run handoff

- **WHEN** a child card starts and a parent has a closed `completed` attempt with `summary: "Shipped"` and `handoff: { howVerified: "tests" }`
- **THEN** the prompt contains `Parent run (` with parent id/title, `Summary: Shipped`, and `Handoff:` followed by pretty-printed JSON

---

### Requirement: Host session adapter and SDK protocol validation

`src/host/sessions.ts` (re-exported through `src/host/index.ts`) MUST export `SESSION_PROVIDER_ID = 'kanban-flow'` (matching `package.json` `openchamber.id`), `HOST_IDENTITY_MAX = 1024` (local mirror of `@openchamber/sdk`'s internal 1024-char identity cap in `host.js` and `protocol.js`), `buildCardSessionUrl`, `StartSessionInput`, `StartedHostSession`, `validateStartSessionInput`, `startHostSession`, and `openHostSession`. `StartSessionInput` MUST be `{ readonly providerId: string; readonly id: string; readonly title: string; readonly url: string; readonly text: string; readonly projectId: string }`. `StartedHostSession` MUST be `{ readonly sessionId: string; readonly worktree?: GuestWorktree; readonly warning?: string }` (using `@openchamber/sdk`'s `GuestWorktree`). `buildCardSessionUrl(cardId)` MUST return ``${SESSION_PROVIDER_ID}://card/${encodeURIComponent(cardId.trim())}`` (yielding ``${SESSION_PROVIDER_ID}://card/`` for blank input, which `validateStartSessionInput` rejects at check 2 before checking `url`). `src/host/sessions.ts` MUST be the ONLY module in `src/` permitted to reference `startSession` or `openSession`, and `src/ui/boardReady.ts` MUST import session helpers directly from `../host/sessions.ts` (not `../host/index.ts`); `listProjects`, `listWorktrees`, and `listSessions` MUST remain absent from all `src/**/*.ts`.

`validateStartSessionInput(input): StartSessionRequest` MUST normalize `providerId = input.providerId.trim()`, `id = input.id.trim()`, `title = input.title.trim()`, `url = input.url.trim()`, and `text = input.text.trim()` (matching `@openchamber/sdk`'s `clampStartSessionRequest`, while checking raw `input.projectId` length against `HOST_IDENTITY_MAX` per `host.js` `requireIdentity`), using `@openchamber/sdk`'s exported `GUEST_ATTACH_ID_MAX`, `GUEST_ATTACH_TITLE_MAX`, `GUEST_ATTACH_URL_MAX`, and `GUEST_ATTACH_TEXT_MAX`, in exact order before calling `host.startSession`:
1. `providerId`: `!/^[a-z][a-z0-9-]*$/.test(providerId)` -> throw `Invalid session provider id`;
2. `id`: empty -> `Card id is required to start session`; length `> GUEST_ATTACH_ID_MAX` -> ``Card id exceeds OpenChamber limit (${id.length} / ${GUEST_ATTACH_ID_MAX} chars)``;
3. `title`: empty -> `Card title is required to start session`; length `> GUEST_ATTACH_TITLE_MAX` -> ``Card title exceeds OpenChamber limit (${title.length} / ${GUEST_ATTACH_TITLE_MAX} chars)``;
4. `url`: empty -> `Session url is required`; length `> GUEST_ATTACH_URL_MAX` -> ``Session url exceeds OpenChamber limit (${url.length} / ${GUEST_ATTACH_URL_MAX} chars)``;
5. `projectId`: `input.projectId.trim() === ''` -> `Project id is required`; `input.projectId.length > HOST_IDENTITY_MAX` -> ``Project id exceeds OpenChamber limit (${HOST_IDENTITY_MAX} chars)``;
6. `text`: empty -> `Prompt text is required`; length `> GUEST_ATTACH_TEXT_MAX` -> ``Prompt exceeds OpenChamber limit (${text.length} / ${GUEST_ATTACH_TEXT_MAX} chars)``.
And return `{ providerId, id, title, url, text, projectId: input.projectId, worktree: true, navigation: 'preserve' }` so `@openchamber/sdk` never performs silent truncation or field substitution.

`startHostSession(host, input)` MUST validate via `validateStartSessionInput(input)`, call `host.startSession(request)` ONCE with zero automatic retry, and handle every `StartSessionResult`:
- when `result.sessionId === null`: throw an `Error` reporting `Worktree bootstrap failed` (for `'bootstrap-failed'`) or `Session creation failed` (for `'session-create-failed'`), naming `result.worktree.directory` and (when `result.worktree.branch.trim() !== ''`) `(branch ${result.worktree.branch})`, instructing inspection before starting again;
- when `typeof result.sessionId !== 'string' || result.sessionId.trim() === ''`: throw `Host returned an empty session id`;
- when `result.sessionId` is non-blank: return `{ sessionId: result.sessionId, ...(result.worktree === undefined ? {} : { worktree: result.worktree }), ...(warning === undefined ? {} : { warning }) }`, where `warning` is `undefined` only when `result.sent === 'sent' && result.linked !== false`, and otherwise equals ``Session ${result.sessionId} created (${parts.join('; ')})`` listing `initial prompt ${result.sent}` (when `result.sent !== 'sent'`) and/or `card link failed` (when `result.linked === false`).

`openHostSession(host, sessionId)` MUST reject blank (`sessionId.trim() === ''` -> `Session id is required`) or oversized (`sessionId.length > HOST_IDENTITY_MAX` -> ``Session id exceeds OpenChamber limit (${HOST_IDENTITY_MAX} chars)``) ids, and call `await host.openSession(sessionId)` once with zero automatic retry.

#### Scenario: SDK bounds validation rejects empty and oversized fields without calling host and matches manifest id

- **WHEN** `validateStartSessionInput` / `startHostSession` receives invalid `providerId`, whitespace `id`, oversized `id` (> 128), whitespace `title`, oversized `title` (> 200), whitespace `url`, oversized `url` (> 2000), blank `projectId`, oversized `projectId` (> 1024), whitespace `text`, or oversized `text` (> 16000), and when padded valid strings (`'  c1  '`) are validated alongside checking `SESSION_PROVIDER_ID` against `package.json` `openchamber.id`
- **THEN** each invalid input rejects in exact check order with the matching limit/validation error and zero `host.startSession` calls, padded valid inputs trim to pass without truncation, and `SESSION_PROVIDER_ID` equals `package.json` `openchamber.id` (`'kanban-flow'`)

#### Scenario: Oversize session prompt including parent handoff fails before host.startSession

- **WHEN** `buildSessionStartPrompt` produces `text` longer than `GUEST_ATTACH_TEXT_MAX` (for example because a parent handoff serializes to a large JSON block), and `onStartCardSession` Phase 1 runs `validateStartSessionInput`
- **THEN** Phase 1 rejects with ``Prompt exceeds OpenChamber limit (${text.length} / ${GUEST_ATTACH_TEXT_MAX} chars)``, `host.startSession` is not called, and the card stays `ready` without a new open run attempt

#### Scenario: startHostSession handles sent, warnings, partial failure, and rejections without retry

- **WHEN** `host.startSession` resolves `{ sessionId: 'ses-1', sent: 'sent', linked: true }`, `{ sessionId: 'ses-2', sent: 'no-model', linked: false }`, `{ sessionId: null, sent: 'skipped', directory: '/wt/a', worktree: { directory: '/wt/a', name: 'a', branch: 'feat-a', status: 'ready' }, failure: 'bootstrap-failed' }`, `{ sessionId: null, sent: 'skipped', directory: '/wt/b', worktree: { directory: '/wt/b', name: 'b', branch: '', status: 'ready' }, failure: 'session-create-failed' }`, or rejects (`HostRequestError` or `'boom'`)
- **THEN** `'ses-1'` resolves `{ sessionId: 'ses-1' }` without warning, `'ses-2'` resolves `{ sessionId: 'ses-2', warning: 'Session ses-2 created (initial prompt no-model; card link failed)' }`, partial failures throw `'Worktree bootstrap failed; worktree retained at /wt/a (branch feat-a). Inspect before starting again.'` and `'Session creation failed; worktree retained at /wt/b. Inspect before starting again.'`, and rejections propagate with `host.startSession` called exactly once per invocation

#### Scenario: openHostSession validates sessionId and invokes host.openSession once

- **WHEN** `openHostSession` runs with `'   '`, `'x'.repeat(1025)`, and `'ses-1'` (including when `host.openSession` rejects)
- **THEN** invalid ids throw before calling `host.openSession`, `'ses-1'` calls `host.openSession('ses-1')` once with zero retries, and host errors propagate unchanged

---

### Requirement: Two-phase session start and open commands in boardReady

`BoardHandlers` MUST expose `StartCardSessionOutcome = { readonly board: BoardState; readonly warning?: string }`, `onStartCardSession(cardId: string): Promise<StartCardSessionOutcome>`, and `onOpenCardSession(cardId: string): Promise<void>`. In `src/ui/boardReady.ts`:
- `ready(host)` MUST reset `latestProjects = { status: 'loading', projects: [] }` after cancelling any prior project subscription, and retain `latestProjects` synced from active (`host === latestHost`) `subscribeHostProjects` emissions before forwarding to `renderer.setProjects`.
- `inFlightStarts` MUST track active start `cardId`s scoped per `HostClient` instance (`WeakMap<HostClient, Set<string>>`). Only the invocation that acquired the per-host lock MAY release `cardId` in `finally` across Phase 2 and Phase 3.

`onStartCardSession(cardId)` MUST run in three phases:
1. **Pre-flight on `tail`**: reject `'Host is not ready'` if `latestHost` is unset; reject ``Session start already in progress for card: ${cardId}`` if `inFlightStarts` already holds `(host, cardId)`; load board via `GET /v1/document` (not `host.storage`); verify `if (host !== latestHost) throw new Error('Host changed during operation')`; call `validateCardReadyToStart(board, cardId)`; verify `latestProjects.projects.some((p) => p.id === card.assigneeProjectId)` (else throw `'Projects are still loading'` when `'loading'`, `latestProjects.message` when `'error'`, or ``Assigned project is unavailable: ${card.assigneeProjectId}`` when `'ready'`); build `StartSessionInput` from `buildSessionStartPrompt` and pre-validate via `validateStartSessionInput`; acquire `(host, cardId)` in `inFlightStarts`.
2. **Host launch outside `tail`**: await `startHostSession(host, input)` without stalling `tail` for unrelated board mutations.
3. **Commit via `applyAndSave(..., host)`**: check `expectedHost === latestHost` before apply; `POST /v1/apply` with wire `{ type: 'startCardSession', input: { id: cardId, projectId, sessionId: started.sessionId } }` only (service injects `nowIso`; guest MUST NOT send `nowIso`). If Phase 3 throws after `started.sessionId` was created, `onStartCardSession` MUST compute `worktreePart` as before and throw ``Session ${started.sessionId}${worktreePart} was created on host, but saving the card failed: ${messageOf(reason)}``. On success, return `{ board, ...(started.warning === undefined ? {} : { warning: started.warning }) }`. Phase 3 MUST NOT call `saveBoard(`.

`onOpenCardSession(cardId)` MUST queue a read-only `GET /v1/document` behind `tail`, reject `'Host is not ready'` or `'Host changed during operation'` when applicable, require `card` and `card.assigneeSessionId !== undefined`, then invoke `openHostSession(host, sessionId)` **outside `tail`** with zero apply and zero guest storage writes.

#### Scenario: Start transitions ready to running, persists both keys, and keeps tail unblocked during Phase 2

- **WHEN** `ready` card `a` with project `'p1'` in `ProjectsState` starts while `host.startSession` is pending, an unrelated card `b` is commented/moved on the same surface, and `host.startSession` then resolves `{ sessionId: 'ses-1', sent: 'sent', linked: true }`
- **THEN** card `b` persists immediately via service apply without waiting for `host.startSession`, then Phase 3 apply saves `a` in `running` with `assigneeSessionId: 'ses-1'` preserving `b`'s update, appends `card.session_started`, then `card.run_started`, then `card.moved` (`ready -> running`) to the service event log, increments load token, updates `renderer.setEvents`, and returns `{ board }`

#### Scenario: Start failures, duplicate start guard, host switch, and Phase-3 orphan error reporting

- **WHEN** `onStartCardSession` encounters (1) missing/loading/error/unavailable project in `ProjectsState`, (2) open direct parents on `a`, (3) duplicate call on the same host while Phase 2 is pending, (4) `{ sessionId: null, failure }` or rejected `host.startSession`, (5) `ready(host2)` switching hosts during Phase 2, or (6) concurrent `Unassign`, `moveCard`, `linkCardParent`, reassign, or apply failure in Phase 3 after `ses-1` was created
- **THEN** (1)–(2) reject before calling `host.startSession`, (3) rejects the second call without breaking the first lock, (4) leaves `a` in `ready` without new open attempt, (5) reports orphan session save failure without writing to `host2` while allowing independent starts on `host2`, and (6) reports `Session ses-1 ... was created on host, but saving the card failed: ...` leaving `a` uncorrupted in the service document until a successful apply

#### Scenario: onOpenCardSession ignores project changes and unavailable ProjectsState

- **WHEN** card `a` has `assigneeSessionId: 'ses-1'`, `setCardAssignee` changed its project to `'p2'` (or `ProjectsState` is `'loading'` / `'error'`), and `onOpenCardSession('a')` runs; and in another run `clearCardAssignee` removed `assigneeSessionId` before `onOpenCardSession('a')` runs
- **THEN** the first case calls `host.openSession('ses-1')` once with zero apply or storage writes after loading board from `GET /v1/document`, and the second rejects `Card has no session: a` without calling `host.openSession`

### Requirement: Session section UI, repeat-press navigation, lifecycle, and styles

In view mode of `section.card-detail`, `SurfaceRenderer` MUST mount `section.card-session` immediately after `section.card-assignee` and before `div.card-detail-description` ONLY when `card.columnId === 'ready' || card.assigneeSessionId !== undefined || detail.sessionError !== undefined || detail.sessionWarning !== undefined` (edit mode omits it). `DetailState` MUST track `sessionBusy: 'start' | 'open' | null`, `sessionError: string | undefined`, and `sessionWarning: string | undefined`. `holdsDrafts` MUST include `detail.sessionBusy !== null` (`sessionError` and `sessionWarning` alone MUST NOT hold navigation or `Escape`).

`canStartFromProjectState(card, projects)` MUST equal `card.assigneeProjectId !== undefined && projects.projects.some((p) => p.id === card.assigneeProjectId)`. Children of `section.card-session` MUST render in exact order (via `textContent`):
- When `card.assigneeSessionId !== undefined`: (1) `div.card-session-row` containing `mountButton` `'Open session'` (`loading: detail.sessionBusy === 'open'`, `disabled: detail.sessionBusy !== null`) and `div.card-session-id` (`Session: ${card.assigneeSessionId}`), (2) `div.card-session-note` with exact English `Prior session is kept; Start opens a new run` when `card.columnId === 'ready'`, (3) `div.card-session-note` (`detail.sessionWarning`) when defined, (4) `div.card-session-error` (`detail.sessionError`) when defined.
- Else when `card.columnId === 'ready'`: (1) `div.card-session-row` containing `mountButton` `'Start'` (`loading: detail.sessionBusy === 'start'`, `disabled: detail.sessionBusy !== null || !canStartFromProjectState(card, this.projects)`), (2) optional project-status `div.card-session-note`: `card.assigneeProjectId === undefined` -> `'Project is required to start'`, else if `!canStartFromProjectState` -> `'Loading projects...'` / `this.projects.message` / ``Assigned project is unavailable: ${card.assigneeProjectId}``, (3) `div.card-session-note` (`detail.sessionWarning`) when defined, (4) `div.card-session-error` (`detail.sessionError`) when defined.
- Else (moved out of `ready` without session while warning/error exists): `detail.sessionWarning` (`div.card-session-note`) then `detail.sessionError` (`div.card-session-error`).

`this.sessionView` (`{ section, buttonHandle }`) MUST dispose `buttonHandle` once inside `removeBoardBody()` (never pushed into `this.handles`), and `setProjects(next)` MUST sync `section.card-session` in place (using `buttonHandle.update` + note replacement matching `paint()` `outerHTML`) when `card.columnId === 'ready' && card.assigneeSessionId === undefined` without rebuilding `section.card-comments`.

`submitSessionStart()` and `submitOpenSession()` MUST guard `detail !== null && handlers !== undefined && detail.mode === 'view' && detail.sessionBusy === null`. While `detail.sessionBusy === 'start'` for `cardId`, `SurfaceRenderer` MUST disable `Assignee`, `Unassign`, `Move to`, `section.card-move` `'Move'`, `Add parent`, `Remove` (via `ui.disabled` on `mountCardDependencies`), and `startDrag` (`preventDefault` on `dragstart` for that card), while keeping `Edit`, `Close`, comments, create form, and other cards interactive. `Edit -> Save` and `Edit -> Cancel` MUST keep `sessionBusy`, `sessionError`, and `sessionWarning`; `submitUnassign` resolve on matching `detailId` MUST clear `sessionError` and `sessionWarning` when unassign succeeds per assignee gates; `submitSessionStart` MUST clear both before starting and surface `outcome.warning` or `messageOf(reason)`; `submitOpenSession` MUST clear `sessionError` while preserving `sessionWarning`. Closing and reopening the card while Start is in flight creates a fresh non-busy `DetailState` (consistent with `card-comments`), while `boardReady`'s `inFlightStarts` rejects duplicate starts on that host until Phase 2+3 settle (and stale panel rejections after `Close` or load errors are dropped per the shared `detailId` contract). Re-pressing (click, `Enter`, or `Space`) an already open view-mode `div.board-card` (`open.cardId === cardId && open.mode === 'view' && !holdsDrafts`) MUST invoke `submitOpenSession()` when `card.assigneeSessionId !== undefined`.

`panel/style.css` MUST define (with zero `px` tokens, zero `--*:` definitions, and zero pre-selector comments): `.card-session` (`display: flex`, `flex-direction: column`, `gap: var(--board-gap)`, `min-width: 0`, `overflow-wrap: anywhere`), `.card-session-row` (`display: flex`, `flex-wrap: wrap`, `align-items: center`, `gap: var(--board-gap)`), `.card-session-id` & `.card-session-note` (`color: var(--oc-muted)`, `font-size: 0.8125rem`, `min-width: 0`, `overflow-wrap: anywhere`), `.card-session-error` (`color: var(--oc-error-text)`, `min-width: 0`, `overflow-wrap: anywhere`), and `.card-session-row .oc-sdk-btn` inside the existing first `@media (pointer: coarse)` `min-height: 2.75rem` block (`#root` keeps `padding: 12px`).

#### Scenario: Ready card Start states, live setProjects sync, and open-parent click error

- **WHEN** a `ready` card without session opens under (1) unassigned (even while `ProjectsState` is `loading`), (2) assigned `'p1'` under `loading []`, (3) `error []`, (4) `ready []`, and (5) `ready [p1]` (and transitions `loading [] -> ready [p1]` while typing a comment draft, then clicks `Start` while an open parent exists)
- **THEN** `(1)`–`(4)` disable `Start` with `'Project is required to start'`, `'Loading projects...'`, `'Failed to load projects'`, and `'Assigned project is unavailable: p1'`; `setProjects` enables `Start` in place preserving comment drafts and matching `paint()` `outerHTML`; and clicking `Start` with open parent `'P1'` prints `Cannot start card while direct parents are open: "P1" (p1)` in `.card-session-error` after Phase 1 rejects without calling `host.startSession`

#### Scenario: Ready card with prior session shows locked restart copy

- **WHEN** a `ready` card with `assigneeSessionId: 'ses-1'`, no `runAttempts` or closed-only `runAttempts`, opens in view mode
- **THEN** `div.card-session-note` includes exact text `Prior session is kept; Start opens a new run` and `Start` remains available when project state allows

#### Scenario: Running card repeat press, Open session button, mutation locks, and lifecycle preservation

- **WHEN** a card starts (`ready -> running`), shows `Session: ses-1`, warning, and `Open session`, is re-pressed via click / `Enter` / `Space` on `div.board-card` (when idle vs when holding a comment draft or during `sessionBusy === 'start'`), enters `Edit -> Cancel` / `Edit -> Save`, rejects `onOpenCardSession`, or runs `Unassign`
- **THEN** first press opens `section.card-detail`, repeat press and `Open session` invoke `onOpenCardSession` once when `!holdsDrafts`, drafts and `sessionBusy === 'start'` block repeat press and lock same-card `Assignee`/`Unassign`/`Move to`/`Add parent`/`Remove`/drag without locking `Edit`/`Close`/comments/other cards, `Edit` preserves session state, errors show in `.card-session-error`, and successful `Unassign` clears both session UI and `sessionError`/`sessionWarning` when no open attempt blocks unassign

#### Scenario: Both surfaces start and reopen sessions

- **WHEN** `panel` and `page` entry points each mount `createBoardReady` with `SurfaceRenderer` on shared storage, start a `ready` assigned card, and reopen the recorded session via `Open session` or repeat card press
- **THEN** both surfaces render identical `section.card-session` controls, warnings, and errors, transition `ready -> running` with `assigneeSessionId` persisted across reload, and invoke `host.openSession` on reopen

#### Scenario: Session styles stay free of pixels and custom properties

- **WHEN** `panel/style.css` is inspected
- **THEN** `.card-session`, `.card-session-row`, `.card-session-id`, `.card-session-note`, and `.card-session-error` match all required declarations with zero `px`, zero `--*:`, and zero pre-selector comments, and `@media (pointer: coarse)` covers `.card-session-row .oc-sdk-btn`