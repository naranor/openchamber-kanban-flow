## MODIFIED Requirements

### Requirement: Dependency link and unlink commands

`BoardHandlers` MUST define `onLinkCardParent(childId: string, parentId: string): Promise<BoardState>` and `onUnlinkCardParent(childId: string, parentId: string): Promise<BoardState>`. In `src/ui/boardReady.ts`, both MUST execute via the single shared `applyAndSave` queue alongside create, edit, move, comment, user-label, assignee, and filter commands (preserving **one `saveBoard(` call site** in `src/ui/boardReady.ts`):
1. Wait behind the surface `tail` queue, then read `host = latestHost` (rejecting with `Host is not ready` if unset).
2. Read `loadBoard(BOARD_STORAGE_KEY)` via `createHostBoardRepository(host.storage)`.
3. Apply `applyBoardCommand(board, { type: 'linkCardParent' | 'unlinkCardParent', input: { childId, parentId, nowIso: deps.nowIso() } })` (emitting `[card.linked | card.unlinked]` plus `card.moved` with `cascade: true` whenever the child transitions `ready -> todo` or `todo -> ready`).
4. Persist via the single `saveBoard(BOARD_STORAGE_KEY, outcome.board, outcome.events.length === 0 ? undefined : { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: outcome.events })` call site.
5. After `saveBoard` resolves, when `host === latestHost`, increment `current += 1` and call `renderer.setEvents(nextEvents)` (when `nextEvents !== undefined`); in every case resolve `outcome.board`.

Errors (missing card, self-dependency, duplicate link, cycle, missing link, read error, oversize board or event log `GUEST_STORAGE_VALUE_BYTES`, or write/rollback failure) MUST reject without incrementing `current` or calling `renderer.setEvents`, MUST NOT call `storage.set` on read/domain/oversize errors (and roll back `kanban-flow.events` if the `kanban-flow.board` write fails), and MUST NOT stall subsequent queued commands.

#### Scenario: Queued link and unlink commands persist once and bump load token

- **WHEN** `onLinkCardParent(c, p)` and `onUnlinkCardParent(c, p)` execute alongside queued commands and stale in-flight loads (including transitions `ready -> todo` on link and `todo -> ready` on unlink)
- **THEN** each successful command persists `kanban-flow.events` (`card.linked`/`card.unlinked` followed by cascaded `card.moved` with `cascade: true` when status transitions) and `kanban-flow.board` once via `saveBoard`, calls `renderer.setEvents`, bumps the load token, and prevents older in-flight loads settling later from painting over the saved board

#### Scenario: Failed dependency commands never write on domain or oversize errors and keep queue running

- **WHEN** `onLinkCardParent` or `onUnlinkCardParent` fails with a domain error, read error, oversize board or event log `GUEST_STORAGE_VALUE_BYTES` error, or write error (on `kanban-flow.events` or `kanban-flow.board` with rollback) and another command is queued immediately after it
- **THEN** read/domain/oversize rejections never call `storage.set`, write errors roll back `kanban-flow.events` when needed, the load token does not advance and `renderer.setEvents` is not called, and the subsequent queued command still executes and succeeds

#### Scenario: Cross-surface stale cycle and already-removed unlink fail loudly on reload

- **WHEN** surface 1 links `x` (titled `'X'`) as parent of `y` (titled `'Y'`) in shared storage while surface 2 still holds pre-link state and invokes `onLinkCardParent('x', 'y')`, and when surface 1 unlinks `x` from `y` while stale surface 2 invokes `onUnlinkCardParent('y', 'x')`
- **THEN** surface 2 reloads fresh storage before applying the domain mutation, rejects the cyclic link with `Dependency cycle detected: "X" (x) -> "Y" (y) -> "X" (x)` and the already-removed unlink with `Parent link not found: x`, never calls `storage.set` on either failure, and does not read or write `kanban-flow.events`
