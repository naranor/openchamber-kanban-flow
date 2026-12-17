## MODIFIED Requirements

### Requirement: Two-phase session start and open commands in boardReady

`BoardHandlers` MUST expose `StartCardSessionOutcome = { readonly board: BoardState; readonly warning?: string }`, `onStartCardSession(cardId: string): Promise<StartCardSessionOutcome>`, and `onOpenCardSession(cardId: string): Promise<void>`. In `src/ui/boardReady.ts`:
- `ready(host)` MUST reset `latestProjects = { status: 'loading', projects: [] }` after cancelling any prior project subscription, and retain `latestProjects` synced from active (`host === latestHost`) `subscribeHostProjects` emissions before forwarding to `renderer.setProjects`.
- `inFlightStarts` MUST track active start `cardId`s scoped per `HostClient` instance (`WeakMap<HostClient, Set<string>>`). Only the invocation that acquired the per-host lock MAY release `cardId` in `finally` across Phase 2 and Phase 3.

`onStartCardSession(cardId)` MUST run in three phases:
1. **Pre-flight on `tail`**: reject `'Host is not ready'` if `latestHost` is unset; reject ``Session start already in progress for card: ${cardId}`` if `inFlightStarts` already holds `(host, cardId)`; load board via `GET /v1/document` (not `host.storage`); verify `if (host !== latestHost) throw new Error('Host changed during operation')`; call `validateCardReadyToStart(board, cardId)`; verify `latestProjects.projects.some((p) => p.id === card.assigneeProjectId)` (else throw `'Projects are still loading'` when `'loading'`, `latestProjects.message` when `'error'`, or ``Assigned project is unavailable: ${card.assigneeProjectId}`` when `'ready'`); build `StartSessionInput` and pre-validate via `validateStartSessionInput`; acquire `(host, cardId)` in `inFlightStarts`.
2. **Host launch outside `tail`**: await `startHostSession(host, input)` without stalling `tail` for unrelated board mutations.
3. **Commit via `applyAndSave(..., host)`**: check `expectedHost === latestHost` before apply; `POST /v1/apply` with wire `{ type: 'startCardSession', input: { id: cardId, projectId, sessionId: started.sessionId } }` only (service injects `nowIso`; guest MUST NOT send `nowIso`). If Phase 3 throws after `started.sessionId` was created, `onStartCardSession` MUST compute `worktreePart` as before and throw ``Session ${started.sessionId}${worktreePart} was created on host, but saving the card failed: ${messageOf(reason)}``. On success, return `{ board, ...(started.warning === undefined ? {} : { warning: started.warning }) }`. Phase 3 MUST NOT call `saveBoard(`.

`onOpenCardSession(cardId)` MUST queue a read-only `GET /v1/document` behind `tail`, reject `'Host is not ready'` or `'Host changed during operation'` when applicable, require `card` and `card.assigneeSessionId !== undefined`, then invoke `openHostSession(host, sessionId)` **outside `tail`** with zero apply and zero guest storage writes.

#### Scenario: Start transitions ready to running, persists both keys, and keeps tail unblocked during Phase 2

- **WHEN** `ready` card `a` with project `'p1'` in `ProjectsState` starts while `host.startSession` is pending, an unrelated card `b` is commented/moved on the same surface, and `host.startSession` then resolves `{ sessionId: 'ses-1', sent: 'sent', linked: true }`
- **THEN** card `b` persists immediately via service apply without waiting for `host.startSession`, then Phase 3 apply saves `a` in `running` with `assigneeSessionId: 'ses-1'` preserving `b`'s update, appends `card.session_started` and `card.moved` (`ready -> running`) to the service event log, increments load token, updates `renderer.setEvents`, and returns `{ board }`

#### Scenario: Start failures, duplicate start guard, host switch, and Phase-3 orphan error reporting

- **WHEN** `onStartCardSession` encounters (1) missing/loading/error/unavailable project in `ProjectsState`, (2) open direct parents on `a`, (3) duplicate call on the same host while Phase 2 is pending, (4) `{ sessionId: null, failure }` or rejected `host.startSession`, (5) `ready(host2)` switching hosts during Phase 2, or (6) concurrent `Unassign`, `moveCard`, `linkCardParent`, reassign, or apply failure in Phase 3 after `ses-1` was created
- **THEN** (1)–(2) reject before calling `host.startSession`, (3) rejects the second call without breaking the first lock, (4) leaves `a` in `ready` without `assigneeSessionId`, (5) reports orphan session save failure without writing to `host2` while allowing independent starts on `host2`, and (6) reports `Session ses-1 ... was created on host, but saving the card failed: ...` leaving `a` uncorrupted in the service document until a successful apply

#### Scenario: onOpenCardSession ignores project changes and unavailable ProjectsState

- **WHEN** card `a` has `assigneeSessionId: 'ses-1'`, `setCardAssignee` changed its project to `'p2'` (or `ProjectsState` is `'loading'` / `'error'`), and `onOpenCardSession('a')` runs; and in another run `clearCardAssignee` removed `assigneeSessionId` before `onOpenCardSession('a')` runs
- **THEN** the first case calls `host.openSession('ses-1')` once with zero apply or storage writes after loading board from `GET /v1/document`, and the second rejects `Card has no session: a` without calling `host.openSession`