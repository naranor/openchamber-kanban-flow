# session-start Specification

## Purpose

A person starts a ready card; unpinned starts keep guest worktree; pinned (skills and/or model) use `POST /v1/session/start` with WithPin prompt and optional mapped model; empty pin omits overrides.

## Requirements

### Requirement: Domain session start rules and prompt formatting

The domain (`src/domain/board.ts`, re-exported through `src/domain/index.ts`) MUST export `ReadyToStartCard`, `StartCardSessionInput`, `validateCardReadyToStart`, `startCardSession`, `buildSessionStartPrompt`, and `buildSessionStartPromptWithPin`, with zero DOM, `Date`, `crypto`, or `@openchamber/sdk` imports. Living validation and `startCardSession` transition rules remain. `buildSessionStartPrompt(board, card, boardSlug)` MUST format, in order:

1. A static protocol block naming terminal tools `kanban_complete`, `kanban_request_review`, and `kanban_block`, and stating that `kanban_heartbeat` with optional note is optional progress signaling for long steps.
2. `boardSlug` and `cardId` for the card’s board context.
3. Living deterministic task sections (title, card identity, priority, parents, parent-run handoff, description, comments).
4. When present: review return / `reviewSummary` text, last `blockReason` / `blockType`, and previous `runAttempts` (oldest→newest: outcome, times, summary) with **no** truncation or retention cap in this change.

`buildSessionStartPromptWithPin` MUST prepend skills as today then the enriched prompt. All start bounds MUST measure WithPin text; oversized prompts fail start bounds explicitly (MUST NOT silently truncate history).

#### Scenario: validateCardReadyToStart and startCardSession check order and state transition

- **WHEN** `validateCardReadyToStart` and `startCardSession` run through living failure and success cases including a card that also has `skills` and `model`
- **THEN** living precedence holds and success preserves pin fields on the running card

#### Scenario: buildSessionStartPrompt formats deterministic task context

- **WHEN** `buildSessionStartPrompt` runs for a full card and a minimal card
- **THEN** living section formatting holds and the prompt includes board slug and card id

#### Scenario: buildSessionStartPrompt includes parent run handoff

- **WHEN** a child card starts and a parent has a closed `completed` attempt with summary and handoff
- **THEN** the living prompt contains parent-run summary and pretty-printed handoff

#### Scenario: WithPin wraps living prompt

- **WHEN** `buildSessionStartPromptWithPin` runs for a card with `skills: ['a']`
- **THEN** the result starts with the Skills header and ends with the living prompt body

#### Scenario: Prompt always includes boardSlug and cardId

- **WHEN** `buildSessionStartPrompt` runs for any ready card
- **THEN** the prompt text includes the board slug and the card id

#### Scenario: Prompt includes protocol terminal tools

- **WHEN** `buildSessionStartPrompt` runs
- **THEN** the prompt names `kanban_complete`, `kanban_request_review`, and `kanban_block`

#### Scenario: Prompt includes prior block and attempts without truncation

- **WHEN** a card has `blockReason`, `reviewSummary`, and three closed run attempts
- **THEN** the prompt includes those texts and all three attempts in order

#### Scenario: WithPin wraps enriched prompt

- **WHEN** `buildSessionStartPromptWithPin` runs for a card with `skills: ['a']`
- **THEN** the result starts with the Skills header and ends with the enriched prompt body

### Requirement: Host session adapter and SDK protocol validation

`src/host/sessions.ts` (re-exported through `src/host/index.ts`) MUST export `SESSION_PROVIDER_ID = 'kanban-flow'` (matching `package.json` `openchamber.id`), `HOST_IDENTITY_MAX = 1024` (local mirror of `@openchamber/sdk`'s internal 1024-char identity cap in `host.js` and `protocol.js`), `buildCardSessionUrl`, `StartSessionInput`, `StartedHostSession`, `validateStartSessionInput`, `startHostSession`, `openHostSession`, and a live-session subscribe helper used by `live-board` that performs one-shot `host.listSessions(projectId)` then `host.onSessions(projectId, listener)` and returns an unsubscribe. `StartSessionInput` MUST be `{ readonly providerId: string; readonly id: string; readonly title: string; readonly url: string; readonly text: string; readonly projectId: string }`. `StartedHostSession` MUST be `{ readonly sessionId: string; readonly worktree?: GuestWorktree; readonly warning?: string }` (using `@openchamber/sdk`'s `GuestWorktree`). `buildCardSessionUrl(cardId)` MUST return ``${SESSION_PROVIDER_ID}://card/${encodeURIComponent(cardId.trim())}`` (yielding ``${SESSION_PROVIDER_ID}://card/`` for blank input, which `validateStartSessionInput` rejects at check 2 before checking `url`). `src/host/sessions.ts` MUST be the ONLY module in `src/` permitted to reference `startSession`, `openSession`, `listSessions`, or `onSessions`, and `src/ui/boardReady.ts` MUST import session helpers directly from `../host/sessions.ts` (not `../host/index.ts`); `listProjects` and `listWorktrees` MUST remain absent from all `src/**/*.ts`.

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

#### Scenario: Live subscribe helper lists once then pushes

- **WHEN** the sessions subscribe helper opens for project `p1`
- **THEN** it calls `host.listSessions('p1')` once, then `host.onSessions('p1', listener)`, and the returned unsubscribe stops the push subscription

### Requirement: Two-phase session start and open commands in boardReady

`BoardHandlers` MUST expose `StartCardSessionOutcome = { readonly board: BoardState; readonly warning?: string }`, `onStartCardSession(cardId: string): Promise<StartCardSessionOutcome>`, and `onOpenCardSession(cardId: string): Promise<void>`. In `src/ui/boardReady.ts`:
- `ready(host)` MUST reset `latestProjects` after cancelling any prior project subscription and retain sync as living.
- `inFlightStarts` MUST track active start `cardId`s per `HostClient` as living; only the acquirer MAY release in `finally` across Phase 2 and Phase 3.

`onStartCardSession(cardId)` MUST run in three phases:
1. **Pre-flight on `tail`**: living host/ready/project/`inFlightStarts` gates; load board via `GET /v1/document`; `validateCardReadyToStart`; build prompt via `buildSessionStartPromptWithPin`; for **unpinned** cards (`skills` and `model` both absent) build `StartSessionInput` and `validateStartSessionInput`; for **pinned** cards run the same title/prompt size checks without requiring guest `startSession` fields beyond bounds; acquire `(host, cardId)` in `inFlightStarts`.
2. **Host launch outside `tail`**: **unpinned** → `startHostSession(host, input)` as living; **pinned** → `POST /v1/session/start` with only `{ boardSlug, cardId }` (no prompt/model in body; no `host.startSession`).
3. **Commit via `applyAndSave(..., host)`**: living `startCardSession` apply. Unpinned success MAY return living `warning` from `sent`/`linked`. Pinned success MUST omit that warning. Phase 3 failure after create MUST throw living orphan wording (`sessionId` and worktree/`directory` when present). Phase 2 failure leaves card `ready` with no open attempt.

`onOpenCardSession` MUST keep living read-only open behavior.

#### Scenario: Start transitions ready to running, persists both keys, and keeps tail unblocked during Phase 2

- **WHEN** unpinned `ready` card `a` with project `'p1'` in `ProjectsState` starts while `host.startSession` is pending, an unrelated card `b` is commented/moved on the same surface, and `host.startSession` then resolves `{ sessionId: 'ses-1', sent: 'sent', linked: true }`
- **THEN** card `b` persists immediately via service apply without waiting for `host.startSession`, then Phase 3 apply saves `a` in `running` with `assigneeSessionId: 'ses-1'` preserving `b`'s update, appends `card.session_started`, then `card.run_started`, then `card.moved` (`ready -> running`) to the service event log, increments load token, updates `renderer.setEvents`, and returns `{ board }`

#### Scenario: Start failures, duplicate start guard, host switch, and Phase-3 orphan error reporting

- **WHEN** `onStartCardSession` encounters (1) missing/loading/error/unavailable project in `ProjectsState`, (2) open direct parents on `a`, (3) duplicate call on the same host while Phase 2 is pending, (4) `{ sessionId: null, failure }` or rejected `host.startSession`, (5) `ready(host2)` switching hosts during Phase 2, or (6) concurrent `Unassign`, `moveCard`, `linkCardParent`, reassign, or apply failure in Phase 3 after `ses-1` was created — and when pinned Phase 2/`POST /v1/session/start` fails or Phase 3 fails after create
- **THEN** (1)–(2) reject before calling `host.startSession` (or before the service route for pinned), (3) rejects the second call without breaking the first lock, (4) leaves `a` in `ready` without new open attempt, (5) reports orphan session save failure without writing to `host2` while allowing independent starts on `host2`, and (6) reports `Session ses-1 ... was created on host, but saving the card failed: ...` (naming `directory` when present for pinned) leaving `a` uncorrupted in the service document until a successful apply

#### Scenario: onOpenCardSession ignores project changes and unavailable ProjectsState

- **WHEN** card `a` has `assigneeSessionId: 'ses-1'`, `setCardAssignee` changed its project to `'p2'` (or `ProjectsState` is `'loading'` / `'error'`), and `onOpenCardSession('a')` runs; and in another run `clearCardAssignee` removed `assigneeSessionId` before `onOpenCardSession('a')` runs
- **THEN** the first case calls `host.openSession('ses-1')` once with zero apply or storage writes after loading board from `GET /v1/document`, and the second rejects `Card has no session: a` without calling `host.openSession`

#### Scenario: Pinned Start uses service route without guest startSession

- **WHEN** a pinned ready card starts
- **THEN** Phase 2 POSTs `/v1/session/start` with `{ boardSlug, cardId }` only and does not call `host.startSession`

### Requirement: Session section UI, repeat-press navigation, lifecycle, and styles

In view mode of `section.card-detail`, `SurfaceRenderer` MUST mount `section.card-session` immediately after `section.card-assignee` (and after `div.card-detail-description`, which precedes assignee) ONLY when `card.columnId === 'ready' || card.assigneeSessionId !== undefined || detail.sessionError !== undefined || detail.sessionWarning !== undefined` (edit mode omits it). `DetailState` MUST track `sessionBusy: 'start' | 'open' | null`, `sessionError: string | undefined`, and `sessionWarning: string | undefined`. `holdsDrafts` MUST include `detail.sessionBusy !== null` (`sessionError` and `sessionWarning` alone MUST NOT hold navigation or `Escape`).

`canStartFromProjectState(card, projects)` MUST equal `card.assigneeProjectId !== undefined && projects.projects.some((p) => p.id === card.assigneeProjectId)`. Children of `section.card-session` MUST render in exact order (via `textContent`):
- When `card.assigneeSessionId !== undefined`: (1) `div.card-session-row` containing `mountButton` `'Open session'` (`loading: detail.sessionBusy === 'open'`, `disabled: detail.sessionBusy !== null`) and `div.card-session-id` (`Session: ${card.assigneeSessionId}`), (2) `div.card-session-note` with exact English `Prior session is kept; Start opens a new run` when `card.columnId === 'ready'`, (3) `div.card-session-note` (`detail.sessionWarning`) when defined, (4) `div.card-session-error` (`detail.sessionError`) when defined.
- Else when `card.columnId === 'ready'`: (1) `div.card-session-row` containing `mountButton` `'Start'` (`loading: detail.sessionBusy === 'start'`, `disabled: detail.sessionBusy !== null || !canStartFromProjectState(card, this.projects)`), (2) optional project-status `div.card-session-note`: `card.assigneeProjectId === undefined` -> `'Project is required to start'`, else if `!canStartFromProjectState` -> `'Loading projects...'` / `this.projects.message` / ``Assigned project is unavailable: ${card.assigneeProjectId}``, (3) `div.card-session-note` (`detail.sessionWarning`) when defined, (4) `div.card-session-error` (`detail.sessionError`) when defined.
- Else (moved out of `ready` without session while warning/error exists): `detail.sessionWarning` (`div.card-session-note`) then `detail.sessionError` (`div.card-session-error`).

`this.sessionView` (`{ section, buttonHandle }`) MUST dispose `buttonHandle` once inside `removeBoardBody()` (never pushed into `this.handles`), and `setProjects(next)` MUST sync `section.card-session` in place (using `buttonHandle.update` + note replacement matching `paint()` `outerHTML`) when `card.columnId === 'ready' && card.assigneeSessionId === undefined` without rebuilding `section.card-comments`.

`submitSessionStart()` and `submitOpenSession()` MUST guard `detail !== null && handlers !== undefined && detail.mode === 'view' && detail.sessionBusy === null`. While `detail.sessionBusy === 'start'` for `cardId`, `SurfaceRenderer` MUST disable `Assignee`, `Unassign`, `Move to`, `section.card-move` `'Move'`, `Add parent`, `Remove` (via `ui.disabled` on `mountCardDependencies`), and `startDrag` (`preventDefault` on `dragstart` for that card), while keeping `Edit`, `Close`, comments, create form, and other cards interactive. `Edit -> Save` and `Edit -> Cancel` MUST keep `sessionBusy`, `sessionError`, and `sessionWarning`; `submitUnassign` resolve on matching `detailId` MUST clear `sessionError` and `sessionWarning` when unassign succeeds per assignee gates; `submitSessionStart` MUST clear both before starting and surface `outcome.warning` or `messageOf(reason)`; `submitOpenSession` MUST clear `sessionError` while preserving `sessionWarning`. Closing and reopening the card while Start is in flight creates a fresh non-busy `DetailState` (consistent with `card-comments`), while `boardReady`'s `inFlightStarts` rejects duplicate starts on that host until Phase 2+3 settle (and stale panel rejections after `Close` or load errors are dropped per the shared `detailId` contract). Re-pressing (click, `Enter`, or `Space`) an already open view-mode `div.board-card` (`open.cardId === cardId && open.mode === 'view' && !holdsDrafts`) MUST invoke `submitOpenSession()` when `card.assigneeSessionId !== undefined`.

`panel/style.css` MUST define (with zero `px` tokens, zero `--*:` definitions, and zero pre-selector comments): `.card-session` (`display: flex`, `flex-direction: column`, `gap: var(--board-gap)`, `min-width: 0`, `overflow-wrap: anywhere`), `.card-session-row` (`display: flex`, `flex-wrap: wrap`, `align-items: center`, `gap: var(--board-gap)`), `.card-session-id` & `.card-session-note` (`color: var(--oc-muted)`, `font-size: 0.8125rem`, `min-width: 0`, `overflow-wrap: anywhere`), `.card-session-error` (`color: var(--oc-error-text)`, `min-width: 0`, `overflow-wrap: anywhere`), and `.card-session-row .oc-sdk-btn` inside the existing first `@media (pointer: coarse)` `min-height: 2.75rem` block (`#root` keeps `padding: 12px`).

#### Scenario: Ready card Start states and live setProjects sync

- **WHEN** a `ready` card without session opens under (1) unassigned (even while `ProjectsState` is `loading`), (2) assigned `'p1'` under `loading []`, (3) `error []`, (4) `ready []`, and (5) `ready [p1]` (and transitions `loading [] -> ready [p1]` while typing a comment draft)
- **THEN** `(1)`–`(4)` disable `Start` with `'Project is required to start'`, `'Loading projects...'`, `'Failed to load projects'`, and `'Assigned project is unavailable: p1'`; `setProjects` enables `Start` in place preserving comment drafts and matching `paint()` `outerHTML`; a card with an open parent and a project MAY start when other gates pass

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

### Requirement: Session start and open use boardSlug

Session Phase 1 document load and Phase 3 `startCardSession` apply MUST use required `boardSlug` for the selected board (`GET /v1/document?boardSlug=` and apply top-level `boardSlug`). Opening a session MUST read the selected board’s card only.

#### Scenario: Start session scoped to selected board

- **WHEN** the user starts a ready card on selected board `ops`
- **THEN** Phase 1 loads `ops` and Phase 3 apply includes `boardSlug: "ops"`

### Requirement: Running detail shows live session projection

When `section.card-session` is open for a card with `columnId === 'running'`, it MUST show the same live session projection as the column tile (`activity`, optional `outcome`, loading, unavailable) from the `live-board` registry. The guest session projection MUST NOT complete, block, or otherwise mutate the card from a terminal `outcome`; the service may move the card on terminal turn events per `session-turn-review`, and the detail then follows the reloaded board. Non-`running` cards with `assigneeSessionId` MUST keep the existing static prior-session presentation.

#### Scenario: Running detail follows host outcome without board mutate

- **WHEN** detail is open on a `running` card and the host reports `outcome: 'completed'`
- **THEN** the session section shows that outcome and the guest applies no command that changes the card column

#### Scenario: Detail follows a service move after reload

- **WHEN** detail is open on a `running` card and the service moves it to `review` and emits `board-changed`
- **THEN** after the reload the detail shows the card in Review with the static prior-session presentation

### Requirement: Dispatcher reuses domain start helpers and clears failure count

Manual and dispatcher starts MUST both use `validateCardReadyToStart` (including the unfinished-direct-children gate, not parent openness) and `buildSessionStartPromptWithPin`. Successful `startCardSession` MUST omit `dispatchFailureCount`. Guest Start continues to use `src/host/sessions.ts` when unpinned; pinned manual Start and the service dispatcher use `src/service/**` `sessions.start` after the same guest `GUEST_ATTACH_*` preflight bounds on the WithPin prompt. SDK service start has no `worktree` flag; shared outcome is domain apply parity plus identical model mapping, not HostClient wire identity.

#### Scenario: Manual start clears dispatchFailureCount

- **WHEN** a ready card with `dispatchFailureCount: 1` is started successfully via guest Start
- **THEN** the persisted card omits `dispatchFailureCount`

#### Scenario: Dispatcher and pinned Start share WithPin

- **WHEN** a card with `skills: ['s1']` is started by the dispatcher or by pinned manual Start
- **THEN** both paths build the prompt via `buildSessionStartPromptWithPin` including the `Skills:` header

### Requirement: Session start prompt with runtime pin

The domain MUST export `buildSessionStartPromptWithPin(board, card)`. When `card.skills` is defined and non-empty, the function MUST return `Skills:\n` plus one `- ${name}` line per entry in array order, then `\n\n`, then `buildSessionStartPrompt(board, card)`. When `skills` is absent, the result MUST equal `buildSessionStartPrompt(board, card)`. Manual Start (both paths), dispatcher prepare, service `POST /v1/session/start`, and all start-time length bounds MUST use `buildSessionStartPromptWithPin` (not `buildSessionStartPrompt` alone). Oversize after the skills header MUST fail before session create; the card MUST stay `ready` with no new open attempt.

#### Scenario: Skills header prepended

- **WHEN** a card has `skills: ['alpha', 'beta']` and living prompt body `Title: T\nCard: c1`
- **THEN** `buildSessionStartPromptWithPin` starts with `Skills:\n- alpha\n- beta\n\n` followed by the living body

#### Scenario: Unpinned equals living prompt

- **WHEN** a card has no `skills` key
- **THEN** `buildSessionStartPromptWithPin` equals `buildSessionStartPrompt` for that card

#### Scenario: Oversize with skills header stays ready

- **WHEN** WithPin text exceeds `GUEST_ATTACH_TEXT_MAX` and Start Phase 1 or service start bounds run
- **THEN** the start fails without creating a session and the card stays `ready` without a new open run attempt

### Requirement: Dual-path manual Start for runtime pin

A card is **unpinned** for Start iff `skills` and `model` are both absent (`modelProvider` exists only with `model`). **Unpinned** manual Start MUST keep living guest `startHostSession` with `worktree: true` and living `sent`/`linked` warnings, using WithPin for prompt/bounds.

**Pinned** manual Start (`skills` and/or `model` present) MUST:
1. Phase 1 on `tail`: living ready/project gates; WithPin prompt; living title/prompt size checks; acquire `inFlightStarts`.
2. Phase 2 outside `tail`: `POST /v1/session/start` with only `{ boardSlug, cardId }` (guest MUST NOT send prompt/model and MUST NOT call `sessions.start` / `startHostSession`).
3. Phase 3: living `startCardSession` apply. Success MUST omit `warning` from `sent`/`linked`. Failure after create MUST use living orphan wording with `sessionId` and `directory` when present. Phase 2 failure / no `sessionId` MUST leave the card `ready` with no open attempt. Lock release in `finally` after Phase 2+3.

Resolved model for service start: omit when unset; model only → pass as-is; provider+model → `` `${provider}/${model}` ``; never invent a default; never set `variant`/`agent` in this slice. Blank/oversize model after SDK trim/max 256 MUST fail start with card `ready`.

Queue unknown-skill “at start” MUST mean create returned no `sessionId`; post-create chat skill errors MUST NOT revert the column.

#### Scenario: Unpinned Start still uses guest worktree

- **WHEN** a ready assigned card has no `skills` and no `model` and Start runs
- **THEN** Phase 2 calls `host.startSession` with `worktree: true` and does not call `POST /v1/session/start`

#### Scenario: Pinned Start uses service route

- **WHEN** a ready assigned card has `model: 'm1'` (or non-empty `skills`) and Start runs
- **THEN** Phase 2 POSTs `/v1/session/start` with `{ boardSlug, cardId }` only, does not call `host.startSession`, and on success apply moves the card to `running` without a `sent`/`linked` warning

#### Scenario: Pinned Start failure stays ready

- **WHEN** `POST /v1/session/start` fails or returns no `sessionId`
- **THEN** the card stays `ready` with no new open run attempt and Phase 3 apply is not run

#### Scenario: Model mapping with provider

- **WHEN** the card has `model: 'm1'` and `modelProvider: 'openai'` and a service-path start runs
- **THEN** `sessions.start` receives `model: 'openai/m1'` and omits `variant` and `agent`

#### Scenario: Absent model omits override

- **WHEN** the card has only `skills: ['x']` and a service-path start runs
- **THEN** `sessions.start` is called without a `model` property

#### Scenario: Skills-only uses service path without guest worktree

- **WHEN** a ready assigned card has `skills: ['s1']` and no `model` and Start runs
- **THEN** Phase 2 uses `POST /v1/session/start` and does not call `host.startSession`

#### Scenario: Create without sessionId stays ready (unknown-skill mapping)

- **WHEN** a pinned Start’s Phase 2 create returns no `sessionId`
- **THEN** the card stays `ready`, no open attempt is written, and Phase 3 does not run

#### Scenario: Post-create skill chat error does not revert

- **WHEN** a pinned Start succeeds to `running` and later the host chat reports an unknown skill
- **THEN** the card remains `running` and is not moved back to `ready` by that chat error alone

#### Scenario: Pinned Phase 3 orphan names directory

- **WHEN** pinned Phase 2 returns `sessionId: 'ses-1'` and `directory: '/wt/a'` and Phase 3 apply fails
- **THEN** the thrown message names `ses-1` and `/wt/a` and the board card is not left half-applied

#### Scenario: Oversize model string fails start

- **WHEN** resolved start `model` exceeds 256 characters after trim and a service-path start runs
- **THEN** the start fails, the card stays `ready`, and no open attempt is written

#### Scenario: Pinned success clears dispatchFailureCount

- **WHEN** a ready pinned card with `dispatchFailureCount: 1` starts successfully via `POST /v1/session/start` and apply
- **THEN** the persisted card omits `dispatchFailureCount`

### Requirement: New session start resets goal runtime

`startCardSession` MUST preserve `goal` and `goalMoveLimit` and MUST omit leftover `goalMoveCount`, `goalJudgeStatus`, and goal hash fields from a prior attempt when opening the new attempt.

#### Scenario: Start preserves goal flag

- **WHEN** a `ready` card with `goal: true` and `goalMoveLimit: 2` starts successfully
- **THEN** the `running` card still has those two fields and omits prior judge runtime hashes/count/status

### Requirement: Repeat card press closes detail instead of opening the session

A repeat click, Enter, or Space on the already open view-mode card MUST close detail per `card-editing` and MUST NOT call `submitOpenSession` or `onOpenCardSession`. The `Open session` button MUST remain the control that calls `submitOpenSession` when `assigneeSessionId` is set. `holdsDrafts` and `sessionBusy` MUST still block that repeat press. This requirement MUST replace the living Session section UI repeat-press clause.

#### Scenario: Repeat press does not open the session

- **WHEN** a running card shows `Open session` and the user presses the same card again while detail is open and idle
- **THEN** detail closes and `host.openSession` is not called

#### Scenario: Open session button still opens the host session

- **WHEN** the user activates `Open session`
- **THEN** `onOpenCardSession` runs and `host.openSession` is called once

### Requirement: Live session strip updates without destroying drafts

While card detail is open, updates to live session status for that card MUST rewrite only the session status presentation inside `section.card-session` (and card tile meta as required by live-board). Those updates MUST NOT dispose or remount comment, schedule, assignee, or other draft-bearing controls in the open detail.

#### Scenario: Open session button survives projection update

- **WHEN** detail shows Open session and a live projection refreshes activity text
- **THEN** Open session remains mounted and usable without a full detail remount

### Requirement: Start does not require triageSpecified

`validateCardReadyToStart` and `startCardSession` MUST NOT require `triageSpecified`. A card in `ready` without the marker MUST pass the triage check and continue with living gates (unfinished direct children, open attempt, project) in living order after the ready-column check.

#### Scenario: Unmarked ready card may start when other gates pass

- **WHEN** `validateCardReadyToStart` runs for a `ready` card without `triageSpecified`, with `assigneeProjectId` set, no open attempt, no unfinished direct children, and an open direct parent
- **THEN** it returns the card and does not throw `Card requires triage`

#### Scenario: startCardSession succeeds for unmarked ready card

- **WHEN** `startCardSession` runs for that same unmarked ready assigned card with matching `projectId` and a non-blank `sessionId`
- **THEN** the card moves to `running` with an open attempt

#### Scenario: Create in Ready then Start without marker

- **WHEN** a card is created in `ready` without `triageSpecified`, assigned a project, and `validateCardReadyToStart` runs
- **THEN** it does not throw `Card requires triage`

#### Scenario: Start still requires ready column

- **WHEN** `validateCardReadyToStart` runs for a `todo` card without `triageSpecified`
- **THEN** it throws `Card must be in ready to start: todo`

### Requirement: Orchestrator protocol constant and worker intake lines

The domain MUST export `ORCHESTRATOR_PROTOCOL` as the prefix of the `kanban_list` description, never installed via `instructions.set` or injected into worker prompts. It MUST define producer children, consumers waiting in To Do and independent siblings. An open parent MUST NOT delay a child. Distinguish resource contention, machine failure and human input. Never split to relieve contention. The protocol MUST tell the orchestrator to decide at card creation whether a separate worktree is needed and to pass that request as an explicit create parameter.

#### Scenario: List tool description starts with the exported protocol

- **WHEN** the orchestrator reads `kanban_list`
- **THEN** the exact protocol prefix describes discovery without a slug, explicit slug selection, `kanban_projects`, `kanban_show`, `kanban_edit`, `kanban_link`, `kanban_unlink` and `kanban_create_graph` with node identity, description, priority, project, existing or temporary parents, an explicit worktree request when a separate copy is needed, idempotency keys and no creation in Running, Done or Review

#### Scenario: Protocol names the default project and diagnostics

- **WHEN** an unassigned Ready card cannot start
- **THEN** the protocol explains `kanban_diagnostics`, the board default project and refusal without a configured project

#### Scenario: Worker prompt gains the three lines and not the orchestrator text

- **WHEN** `buildSessionStartPrompt` prepares a worker
- **THEN** it retains `Before other board actions, call kanban_show for this card.`, `Do not call a terminal tool while the work described on this card is unfinished.` and `Follow-up work is a new card via kanban_create or kanban_create_graph.` with follow-ups limited to distinct work
- **AND** it lists worker terminal tools and `Do not call kanban_unblock. Do not kanban_move a card other than this one.`

#### Scenario: Heartbeat sentence remains

- **WHEN** a worker reads its prompt
- **THEN** it includes `kanban_heartbeat with an optional note is optional progress signaling for long steps.`

#### Scenario: Acknowledgement is unambiguous

- **WHEN** the orchestrator reads the list description for a blocked notification
- **THEN** it distinguishes `kanban_comment` from deliberate `kanban_resolve_blocked`, explains the non-worker unblock restriction and does not delay children behind open parents

#### Scenario: Worker receives role-specific instructions

- **WHEN** a ready worker is started
- **THEN** the prompt requires `kanban_acquire_lock` before explicitly conflicting work and explains that a wait ends the attempt without permission to proceed, without including `Orchestrator protocol:`

### Requirement: Waiting QA and release children finish by complete

`SESSION_START_PROTOCOL` inside `buildSessionStartPrompt` MUST include this sentence verbatim: `When a direct child is not done or archived and its title starts with "QA:" or "Release:", call kanban_complete. Do not kanban_block for review-required and do not kanban_request_review while such a child is waiting.` The protocol MUST still name `kanban_complete`, `kanban_request_review`, and `kanban_block`. No card field is added for the child role.

#### Scenario: Start prompt names waiting QA and release children

- **WHEN** `buildSessionStartPrompt` runs for a ready card
- **THEN** the prompt contains `QA:` and `Release:` and tells the agent to call `kanban_complete` and not to `kanban_request_review` while such a child is waiting

### Requirement: Resume the original work with verified context

After repair, manual and automatic starts MUST supply the original ID, corrected brief, block and decision history, attempts, results and live child IDs. Workers MUST be told to read child results with `kanban_show` and resume verified work. Historical markers MUST NOT override live links. Preserve pins, project checks, review gates and the deliverable. Verify any required directory under `root-worktree` before accepting the start.

#### Scenario: Continue after producer completion

- **WHEN** the final producer closes and the corrected consumer starts
- **THEN** the worker sees the earlier failure, the correction and current producers' IDs on the same card, not a fresh duplicate assignment

#### Scenario: Manual start during contention

- **WHEN** a worker attempts to start manually while its resource wait is unresolved
- **THEN** no host session starts and the wait remains visible

### Requirement: Name the first-parent working copy in the worker prompt

When parents resolve to different worktrees, the worker prompt MUST name the first parent's directory as the working copy and list the other worktree paths.

#### Scenario: Prompt lists the other parent copies

- **WHEN** a started card's parents resolve to different confirmed worktrees
- **THEN** the prompt names the first parent's directory as the working copy and lists the other worktree paths
