## MODIFIED Requirements

### Requirement: Dependency storage persistence and graph integrity

In `src/store/boardRepository.ts` (`BOARD_STORAGE_KEY = 'kanban-flow.board'`):
- `parseTaskCard`: when `'parentIds' in raw`, it MUST be a non-empty array of strings where every entry has `trim() !== ''` (stored verbatim without trimming), contains no duplicates, and contains no entry equal to `task.id`; otherwise `deserializeBoardState` MUST throw `Invalid task record: malformed fields`. Absent `parentIds` MUST omit the key on `TaskCard`. When `'completionSummary' in raw`, it MUST be a string with non-empty `trim()` returned verbatim; absent `completionSummary` MUST omit the key. Canonical task key order MUST place `completionSummary` after `assigneeSessionId` and before `parentIds` (`id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `completionSummary`, `parentIds`).
- `validateDependencyGraph(tasks)` (invoked by both `deserializeBoardState` after every task passes `parseTaskCard`, and by `serializeBoardState`): MUST check in this exact order—(1) duplicate `task.id`, (2) any `pid` in `task.parentIds` absent from `tasks` (dangling parent), and (3) `findDependencyCycle(tasks) !== null`—throwing `Invalid board payload in storage` for every failure. `validateDependencyGraph` MUST NOT let `Duplicate card id` or `Card not found` from `findDependencyCycle` escape.
- `deserializeBoardState` MUST run all per-task `parseTaskCard` checks before `validateDependencyGraph`, `userLabel`, and `filters`.
- `serializeBoardState` MUST omit `parentIds` when `undefined` or an empty array (`[]`), MUST omit `completionSummary` when unset, MUST reject non-array `parentIds` or invalid `parentIds` entries (non-string, blank `trim() === ''`, duplicate, or self-id) and run `validateDependencyGraph(state.tasks)` before guest `saveBoard`'s `GUEST_STORAGE_VALUE_BYTES` check (service live writes do not enforce that cap per `board-service`), throwing `Invalid board payload in storage`, and MUST serialize `completionSummary` and `parentIds` in canonical order. Slice 1–10 documents without `completionSummary` and without duplicate task ids MUST remain byte-identical across deserialize -> serialize when `completionSummary` is absent.

#### Scenario: Dependency persistence round trip and canonical key order

- **WHEN** a board containing tasks with and without `parentIds` and with/without `completionSummary` on `done` cards is serialized and deserialized, and a valid slice-7 payload without `parentIds` is round-tripped
- **THEN** `parentIds` and `completionSummary` round-trip verbatim in canonical order, cards without those keys omit them, `serializeBoardState` omits `parentIds: []`, and the slice-7 JSON output equals `JSON.stringify(raw)` when `completionSummary` is absent

#### Scenario: Malformed parentIds on deserialize fail loudly before board checks

- **WHEN** `deserializeBoardState` receives per-task malformed `parentIds` (`null`, `[]`, `{}`, `['']`, `['   ']`, `[12]`, `['a', 'a']`, `[selfId]`), malformed `completionSummary` (`""`, `null`, `12`), or a payload with both malformed per-task fields and malformed `userLabel`, or a payload with board-level graph errors (duplicate `task.id`, dangling `parentId`, 2-node or 3-node cycle)
- **THEN** per-task malformed fields throw `Invalid task record: malformed fields` before any board-level check (`validateDependencyGraph`, `userLabel`, `filters`), and board-level graph errors throw `Invalid board payload in storage`

#### Scenario: Serialize and saveBoard omit empty parentIds and reject malformed or corrupted graphs

- **WHEN** `serializeBoardState` receives an in-memory card with `parentIds: []` or `parentIds: undefined`, or `serializeBoardState` / guest `saveBoard` receives non-array `parentIds`, `[12]`, `['']`, `['   ']`, `['a', 'a']`, `[selfId]`, duplicate `task.id`, dangling `parentId`, or a cycle (including on a board larger than `GUEST_STORAGE_VALUE_BYTES`)
- **THEN** `parentIds: []` and `parentIds: undefined` omit the `parentIds` key cleanly, every invalid or corrupted in-memory graph throws `Invalid board payload in storage` (before the byte-size check in guest `saveBoard`), and guest `storage.set` is never called on rejection

---

### Requirement: Dependency link and unlink commands

`BoardHandlers` MUST define `onLinkCardParent(childId: string, parentId: string): Promise<BoardState>` and `onUnlinkCardParent(childId: string, parentId: string): Promise<BoardState>`. In `src/ui/boardReady.ts`, both MUST execute via the single shared `applyAndSave` queue alongside create, edit, move, comment, user-label, assignee, filter, and session-start commands (preserving **zero `saveBoard(` call sites** in `src/ui/boardReady.ts`):
1. Wait behind the surface `tail` queue, then reject with `Host is not ready` if `latestHost` is unset.
2. `POST /v1/apply` with wire `{ type: 'linkCardParent' | 'unlinkCardParent', input: { childId, parentId } }` (no guest `nowIso`; service injects `nowIso`), applying `applyBoardCommand` (emitting `[card.linked | card.unlinked]` plus `card.moved` with `cascade: true` whenever the child transitions `ready -> todo` or `todo -> ready`).
3. After apply resolves, when `host === latestHost`, increment `current += 1` and call `renderer.setEvents(nextEvents)` when present; in every case resolve `outcome.board`.

Errors (missing card, self-dependency, duplicate link, cycle, missing link, apply failure) MUST reject without incrementing `current` or calling `renderer.setEvents` on failure, MUST NOT stall subsequent queued commands, and MUST NOT use guest `storage.set` after migrate. `completeCard` child cascades MUST match `moveCard` to `done` per `board-persistence`.

#### Scenario: Queued link and unlink commands persist once and bump load token

- **WHEN** `onLinkCardParent(c, p)` and `onUnlinkCardParent(c, p)` execute alongside queued commands and stale in-flight loads (including transitions `ready -> todo` on link and `todo -> ready` on unlink)
- **THEN** each successful command persists service events (`card.linked`/`card.unlinked` followed by cascaded `card.moved` with `cascade: true` when status transitions) and board state once via apply, calls `renderer.setEvents`, bumps the load token, and prevents older in-flight loads settling later from painting over the saved board

#### Scenario: Failed dependency commands never write on domain or oversize errors and keep queue running

- **WHEN** `onLinkCardParent` or `onUnlinkCardParent` fails with a domain error, apply error, or oversize rejection and another command is queued immediately after it
- **THEN** rejections never succeed at apply, the load token does not advance and `renderer.setEvents` is not called on failure, and the subsequent queued command still executes and succeeds

#### Scenario: Cross-surface stale cycle and already-removed unlink fail loudly on reload

- **WHEN** surface 1 links `x` (titled `'X'`) as parent of `y` (titled `'Y'`) in the service document while surface 2 still holds pre-link state and invokes `onLinkCardParent('x', 'y')`, and when surface 1 unlinks `x` from `y` while stale surface 2 invokes `onUnlinkCardParent('y', 'x')`
- **THEN** surface 2 applies against the fresh service document, rejects the cyclic link with `Dependency cycle detected: "X" (x) -> "Y" (y) -> "X" (x)` and the already-removed unlink with `Parent link not found: x`, never succeeds at apply on either failure, and does not use guest storage for live SoT