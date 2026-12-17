## Context

Slices 1–10 ship a Kanban board whose sole writer is the open guest surface (`panel`/`page`) persisting two `host.storage` keys (`kanban-flow.board`, `kanban-flow.events`) through exactly one `saveBoard(` in `src/ui/boardReady.ts`. Domain commands flow through pure `applyBoardCommand` in `src/domain/events.ts`. `CommentAuthorKind` is closed on `'human'`. Session start (slice 10) already declares `sessions` + `prompt` and commits via that guest write path.

Slice 11 must make agents and a closed panel share one document. Constraints:
- Working-tree `queue.md` entry 11 tools: create, show, comment, move, complete, heartbeat (block → slice 14). Stale “Заблокировать” / “пять” wording is ignored; `queue.md` is not edited in this change.
- Goals `design.md`: service is sole writer; one JSON file under `OPENCHAMBER_SERVICE_DATA_DIR`; plugin cannot use `HostClient`; page uses `host.serviceRequest`.
- SDK `@openchamber/sdk@2.8.2`: `ServiceHost` has **no** storage; services get `OPENCHAMBER_SERVICE_PORT` / `TOKEN` / `DATA_DIR`; guests use `serviceRequest` / `onServiceEvent`; `opencodePlugin` is a folder whose entry imports no packages and answers `{ content }`; declaring `contributes.service` / `opencodePlugin` derives those capabilities (keep declared `capabilities: ['sessions','prompt']`). `GUEST_SERVICES.md`: every inbound request including ready/health must send `Authorization: Bearer <token>`.
- Archived obligations: widen `CommentAuthorKind` (05); migrate **both** storage keys (09); keep session events/invariants (10); filters/assignee/deps via service; agent/dispatcher read `board.tasks` not filter helpers (07); `setUserLabel` on service path (05); single-write rule moves to the service; `surfaceRenderer` purity / `focus(` counts stay.

## Goals / Non-Goals

**Goals:**
- Keep-running host service as sole writer of `board-document.json` (board + events).
- Guest-courier atomic migrate out of both `host.storage` keys; then zero guest `saveBoard(`.
- Six plugin tools with Bearer discovery via `listen.json`; fail loud; no board change on failure.
- Domain: `authorKind: 'agent'`, `addAgentComment`, `completeCard` (+ cascades + `completionSummary`), `heartbeatCard`.
- Guest live reload on `kanban-flow.board-changed`.
- Rebuild tracked `service/main.js`, `plugin/index.js`, `panel/*.js`; update manifest/source tests.

**Non-Goals:**
- Block/unblock tools (14); review handoff UX (12); run history / structured handoff (13); multi-board (15); attachments (20); dispatcher/claim/caps/`scheduled_at` (18).
- Overloading `completionSummary` for review/run fields (12/13 add their own).
- Lossless rollback to `host.storage` after migrate.
- Optimistic version tokens (kanban-05 note); inventing limits/debounce; unused service `provides`/`sockets`/`exec`/`surface`/`schedule`.
- Editing foreign dirty files (`queue.md`, `.agents/`, `.cursor/`, archive yaml, `dev/`).
- Blanket service rejection of human `moveCard` to `done`/`archived`/`blocked` (agent tool `kanban_move` is gated in the plugin only).
- **Named deviations**: after migrate, guest keys stay frozen unread-only and removing service/plugin is lossy (vs goals Migration Plan); slice 11 owns emit + guest board/events reload while slice 16 keeps session live-status + unread badges only (vs queue entry 16 wording).

## Decisions

### 1. Service document, auth, routes, serialize mutex

- Filenames at `$OPENCHAMBER_SERVICE_DATA_DIR/` root: `board-document.json`, `listen.json`.
- Document schema: `{ "board": <BoardState>, "events": <BoardEvent[]> }` via shared pure serialize/deserialize extracted from `src/store` (no `HostClient`). Live writes do **not** enforce `GUEST_STORAGE_VALUE_BYTES`.
- On listen: bind `127.0.0.1:$OPENCHAMBER_SERVICE_PORT`, write `listen.json` = `{ "port": <number>, "token": "<OPENCHAMBER_SERVICE_TOKEN>" }` only.
- **Auth**: every inbound HTTP request — including `GET /health` — requires `Authorization: Bearer <OPENCHAMBER_SERVICE_TOKEN>` (`GUEST_SERVICES.md`). Missing/invalid → 401 JSON error, no write.
- **In-process mutex**: all mutating handlers (`POST /v1/migrate` create path and `POST /v1/apply`) run on one async queue: only one read→apply→write→emit at a time.
- **Document creation**: `board-document.json` is created **only** by successful `POST /v1/migrate` exclusive create. `POST /v1/apply` when the file is missing → 404 JSON (`Board document is missing; open the board once to migrate`), no create, no emit. Plugin tools surface that error content and do not change the board.
- Routes:
  - `GET /health` → 200 + Bearer required.
  - `GET /v1/document` → missing file → **404** JSON (no board body); present → **200** `{ board, events }` (read; no emit). Guest treats **only HTTP 404** as “no document”.
  - `GET /v1/cards/:id` → 404 if missing; else 200 show JSON: `{ id, title, description, status: columnId, comments: CardComment[] | [] , parents: Array<{ id, title, columnId, completionSummary?: string }> }` where `completionSummary` is included only when the parent’s key is set **and** parent `columnId` is `done` or `archived` (omit otherwise). Read; no emit.
  - `POST /v1/migrate` body: `{ board?: unknown, events?: unknown }`.
    - **Absent** = property omitted. **Empty board side** = omitted. **Empty events side** = omitted OR JSON `null` OR `[]` after parse-as-empty-log. One side present (non-omitted non-empty-candidate) and the other omitted → 400, no file. Both omitted → empty board + empty events. Present but failing parser → 400, no file.
    - Exclusive create (`wx`/`O_EXCL`): first writer wins; on create success → single write helper + emit `kanban-flow.board-changed` `{ at: nowIso }`. If file exists → 200 no-op, no write, no emit.
  - `POST /v1/apply` body `{ command: ApplyCommandWire }`.
    - Wire `type` allowlist: `createCard`, `updateCard`, `moveCard`, `addComment`, `addAgentComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`, `startCardSession`, `linkCardParent`, `unlinkCardParent`, `setBoardFilters`, `completeCard`, `heartbeatCard`.
    - Wire **must omit** `nowIso` on all; create wire **must omit** `id`. If either is present → 400, no write, no emit. Service injects `nowIso` (deps) and create `id` (deps) before `applyBoardCommand`.
    - `startCardSession` wire includes `id`, `projectId`, `sessionId` only (service adds `nowIso`).
    - `moveCard` on this route keeps **full** domain rules (human UI may move to `done`/`archived`/`blocked`). Agent column gate is **not** applied here.
    - Domain/guard/parse failures → 400 (404 when card missing and domain throws `Card not found`), JSON error message = domain/`Error.message`; no write; no emit.
    - Success → single write helper + emit `kanban-flow.board-changed`.
- `keepRunning: true`. No `provides`. Exactly one module-local write helper writes `board-document.json`.

### 2. Domain extensions

- `CommentAuthorKind = 'human' | 'agent'`. `parseCardComment` accepts only those two.
- `TaskCard.completionSummary?: string` — canonical keys: `…, assigneeProjectId, assigneeSessionId, completionSummary, parentIds`. Omit when unset.
- `AddAgentCommentInput = { id, author, text, nowIso }`. Trim-empty `author` → `Comment author is required`; trim-empty `text` → `Comment text is required`. Appends `{ author, authorKind: 'agent', text, createdAtIso }` without changing `updatedAtIso`/`columnId`.
- `CompleteCardInput = { id, summary, nowIso }`. Trim-empty summary → `Completion summary is required`. Same open-parent gate and child `todo↔ready` cascades as `moveCard(..., 'done')`; exact error `Cannot move card to Done while direct parents are open: …`. Sets `completionSummary` to verbatim summary (trim only for emptiness). Emits `card.completed` `{ kind, cardId, summary, timestamp }`, primary `card.moved` (no `cascade`), then cascaded `card.moved` with `cascade: true` in `moveCard` child order.
- Clear/omit `completionSummary` only when destination column is **neither** `done` nor `archived`. Moves within `{done, archived}` preserve summary. Re-complete replaces summary.
- `HeartbeatCardInput = { id, nowIso }`. Card must exist. Returned `BoardState` is deep-equal / byte-identical in fields to input (reference identity not required). Events: `[{ kind:'card.heartbeat', cardId, timestamp }]`. Combined document still rewritten via the single write helper.
- Human `card.commented` omits `authorKind` on new writes; agent sets `authorKind: 'agent'`. Event parse: absent `authorKind` allowed; if present must be `human|agent`.
- `cardEvents.ts`: `Completed: <summary>`; `Heartbeat`. Purity bans unchanged.

### 3. Guest path (`boardReady.ts`)

- Service client via `host.serviceRequest` for document/apply/migrate/show.
- Per ready cycle: `GET /v1/document`; on **404** only → `storage.get` both keys once as migrate courier → `POST /v1/migrate` once → `GET /v1/document` again. Migrate failure → `renderError` + Retry (re-enter ready). After document exists (GET 200 or migrate create/no-op success), **zero** `storage.get`/`storage.set` for board/events SoT (including session preflight and open-session).
- `applyAndSave`: queued on `tail`; builds wire command (no id/nowIso except session fields); `POST /v1/apply`; updates renderer; expectedHost guard for session-start Phase 3. **Zero** `saveBoard(` in `boardReady.ts`.
- Phase 1 session preflight and `onOpenCardSession` load board via `GET /v1/document`, not storage. Phase 2 host session APIs unchanged. Phase 3 `POST /v1/apply` `startCardSession`.
- Subscribe `onServiceEvent` topic `kanban-flow.board-changed` → reload document with token/current guard.
- Remove unused `deps.newId` / `deps.nowIso` from apply path (delete from `BoardReadyDeps` if lint-clean).

### 4. Plugin tools

- `plugin/package.json` + self-contained `plugin/index.js` default export `{ id: 'kanban-flow', setup }`.
- Discovery: missing `OPENCHAMBER_SERVICE_DATA_DIR` → tool `{ content }` **must name that env var**, no board change. Missing/invalid `listen.json`, unreachable service, or Bearer failure → tool error content, no mutate. No default URL/port/token.
- Tools:
  - `kanban_create` `{ title, columnId }` — required non-blank title; `columnId` any of eight; no id/description/priority/assignee → `POST /v1/apply` createCard wire.
  - `kanban_show` `{ cardId }` → `GET /v1/cards/:id`; format content from locked show JSON.
  - `kanban_comment` `{ cardId, author, text }` → addAgentComment.
  - `kanban_move` `{ cardId, columnId }` — **plugin rejects** `done` with error content naming `kanban_complete`; rejects `blocked`|`archived` with error content stating block/unblock wait for slice 14; else `moveCard` apply. (Not enforced on raw `/v1/apply` so human UI keeps full move.)
  - `kanban_complete` `{ cardId, summary }` → completeCard.
  - `kanban_heartbeat` `{ cardId }` → heartbeatCard.
- Raw HTTP `moveCard` to `done` remains intentional parity with human UI; agent done must use `completeCard`.

### 5. Manifest & build

- `capabilities: ['sessions','prompt']`; `service: { entry:'service/main.js', runtime:'host', keepRunning:true }`; `opencodePlugin:'plugin'`.
- Tests: manifest + derived capabilities; `saveBoard(` count in `boardReady.ts` = 0; service single write-site + mutex coverage; purity/`focus(` unchanged; allowed-controls unchanged (no new detail buttons).

### 6. Alternatives rejected

Guest keeps storage / plugin second writer / ServiceHost storage / include block / defer live reload to 16 / blanket service move gate — rejected.

## Risks / Trade-offs

- [Plugin lacks `OPENCHAMBER_SERVICE_DATA_DIR`] → Fail loud naming the env; tests set it.
- [Frozen host.storage] → Lossy-rollback non-goal.
- [Dual migrate race] → Exclusive create; second no-op; emit only on create.
- [Plugin-only move gate] → Raw HTTP can still `moveCard` to `done` without summary — accepted as human parity; agents are steered to `kanban_complete` via tool schema + plugin errors.
- [Search → every keystroke serviceRequest] → Recommend debounce (not installed).
- [queue.md stale block text] → Follow this design; do not stage `queue.md`.
- [Slice 18 claim TTL] → Last `card.heartbeat` timestamp; no lease fields here.

## Migration Plan

1. Ship service + plugin + guest service client on branch `kanban-11-agent-board-tools`.
2. First open after upgrade: guest migrates both keys once into `board-document.json` (only create path).
3. Feature rollback by removing contributes is lossy (frozen storage). Not supported as data recovery.

## Open Questions

None.
