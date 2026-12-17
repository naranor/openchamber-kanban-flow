## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Dispatcher reuses domain start helpers and clears failure count

Manual and dispatcher starts MUST both use `validateCardReadyToStart` (including `openParentsOf.length === 0`) and `buildSessionStartPromptWithPin`. Successful `startCardSession` MUST omit `dispatchFailureCount`. Guest Start continues to use `src/host/sessions.ts` when unpinned; pinned manual Start and the service dispatcher use `src/service/**` `sessions.start` after the same guest `GUEST_ATTACH_*` preflight bounds on the WithPin prompt. SDK service start has no `worktree` flag; shared outcome is domain apply parity plus identical model mapping, not HostClient wire identity.

#### Scenario: Manual start clears dispatchFailureCount

- **WHEN** a ready card with `dispatchFailureCount: 1` is started successfully via guest Start
- **THEN** the persisted card omits `dispatchFailureCount`

#### Scenario: Dispatcher and pinned Start share WithPin

- **WHEN** a card with `skills: ['s1']` is started by the dispatcher or by pinned manual Start
- **THEN** both paths build the prompt via `buildSessionStartPromptWithPin` including the `Skills:` header

### Requirement: Domain session start rules and prompt formatting

The domain (`src/domain/board.ts`, re-exported through `src/domain/index.ts`) MUST export `ReadyToStartCard`, `StartCardSessionInput`, `validateCardReadyToStart`, `startCardSession`, `buildSessionStartPrompt`, and `buildSessionStartPromptWithPin`, with zero DOM, `Date`, `crypto`, or `@openchamber/sdk` imports. `TaskCard` MAY carry `readonly assigneeSessionId?: string` right after `assigneeProjectId` and before `parentIds`, and MAY carry optional runtime pin fields per `card-editing` / `board-persistence`. `createCard` MUST keep returning a card omitting `assigneeSessionId` unless create-wire sets pin fields, and `updateCard`, `moveCard`, `addComment`, `setCardAssignee`, `linkCardParent`, and `unlinkCardParent` MUST preserve `assigneeSessionId` and pin fields verbatim when present and omit those keys completely when absent. Domain commands MUST preserve `runAttempts` verbatim except `startCardSession` (writer), `completeCard`, leave-from-`running` via `moveCard` / `requestReview`, and `clearCardAssignee` per `run-history`.

`ReadyToStartCard` MUST equal `TaskCard & { readonly assigneeProjectId: string }`. `validateCardReadyToStart(board, cardId)` MUST verify in exact living order (missing card → not ready → open attempt → project → open parents).

`startCardSession(board, input)` MUST keep living validation and transition to `running` with open run attempt, preserving pin fields via spread.

`buildSessionStartPrompt(board, card)` MUST keep living deterministic formatting (title, card, priority, parents, parent-run handoff, description, comments).

`buildSessionStartPromptWithPin(board, card)` MUST prepend `Skills:\n` plus `- name` lines and a blank line when `card.skills` is non-empty, then the living prompt; when skills are absent it MUST equal `buildSessionStartPrompt`. All start bounds and session creates MUST measure WithPin text.

#### Scenario: validateCardReadyToStart and startCardSession check order and state transition

- **WHEN** `validateCardReadyToStart` and `startCardSession` run through living failure and success cases including a card that also has `skills` and `model`
- **THEN** living precedence holds and success preserves pin fields on the running card

#### Scenario: buildSessionStartPrompt formats deterministic task context

- **WHEN** `buildSessionStartPrompt` runs for a full card and a minimal card
- **THEN** living section formatting holds

#### Scenario: buildSessionStartPrompt includes parent run handoff

- **WHEN** a child card starts and a parent has a closed `completed` attempt with summary and handoff
- **THEN** the living prompt contains parent-run summary and pretty-printed handoff

#### Scenario: WithPin wraps living prompt

- **WHEN** `buildSessionStartPromptWithPin` runs for a card with `skills: ['a']`
- **THEN** the result starts with the Skills header and ends with the living prompt body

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
