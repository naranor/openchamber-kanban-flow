## Why

Slices 1–10 leave the open panel/page as the only board writer in two-key `host.storage`, so an agent session cannot mutate the same Kanban document. Slice 11 is the agreed handoff: a keep-running host service becomes the sole writer, both storage keys migrate into one data-dir JSON document, and six OpenCode plugin tools (create, show, comment, move, complete, heartbeat — not block) let agents mutate the board with the panel closed; open guest surfaces reload on `kanban-flow.board-changed`.

## What Changes

**Host service sole writer and migration (`service/`, guest store path)**
- From: Guest `applyAndSave` persists via exactly one `saveBoard(` into `kanban-flow.board` + `kanban-flow.events` under `host.storage` (64 KiB per value).
- To: Keep-running `contributes.service` owns `board-document.json` under `OPENCHAMBER_SERVICE_DATA_DIR` (board + events, no live 64 KiB cap). Guest posts one migrate `POST` per ready cycle when the service reports no document; the service performs atomic create-if-absent (both keys absent/empty → empty board+events; one present+valid and one missing/invalid → migrate error, no document; existing document → no-op success, no overwrite; dual-surface race: first writer wins, second no-overwrite success, both load winner). Failed migrate → explicit error + Retry UI; no silent `host.storage` fallback for live reads/writes. After migrate, guest keys are retained unread-only (frozen). Live SoT is only `board-document.json`. Guest uses `host.serviceRequest` only; `boardReady.ts` has zero `saveBoard(`. Service emits `kanban-flow.board-changed`; open guests reload on `onServiceEvent`.
- Reason: Plugin cannot see `host.storage`; `ServiceHost` has no storage API, so the guest is the migration courier.
- Impact: New `src/service/main.ts` → `service/main.js`. **Deviation from goals/design.md Migration Plan**: removing service/plugin contributes after migrate is lossy (stale frozen snapshot), not a supported rollback. **Deviation from queue.md entry 16 wording**: slice 11 owns emit + guest board/events reload; slice 16 still owns session live-status polling and unread done/blocked badges only. Optimistic/versioned apply checks noted in kanban-05 remain out of scope; sole-writer serialize in the service replaces guest last-writer-wins.

**OpenCode plugin agent tools (`plugin/`)**
- From: No `opencodePlugin`; agents cannot create/show/comment/move/complete/heartbeat on the board.
- To: `contributes.opencodePlugin: "plugin"` with tools `kanban_create`, `kanban_show`, `kanban_comment`, `kanban_move`, `kanban_complete`, `kanban_heartbeat`. Plugin requires `OPENCHAMBER_SERVICE_DATA_DIR` + `listen.json` and calls with `Authorization: Bearer <token>`. Missing that env (error names it), missing/invalid `listen.json`, unreachable service, or missing/invalid Bearer token → tool error content, no board change; no default URL/port/token. `kanban_create` inputs: required non-blank `title` + `columnId` (any of the eight `ColumnId`s, matching human column `+`); no `id`; description/priority/assignee omitted (domain defaults). `kanban_move` allows every `ColumnId` except `done`|`blocked`|`archived` (on `done` → error naming `kanban_complete`; on `blocked`|`archived` → error stating block/unblock wait for slice 14); `review`/`running` use `moveCard` rules including the open-parent gate for `review`. Show is read-only: unknown `cardId` → tool error, no write; returns title, description, status (`columnId`), comments (`[]` if none), parents as `{ id, title, columnId, completionSummary? }` where `completionSummary` is included only when the parent key is set and parent `columnId` is `done`|`archived`. Block/unblock tools wait for slice 14.
- Reason: Working-tree `queue.md` entry 11 tool list (stale block/“пять” wording ignored; `queue.md` not edited here).
- Impact: New `src/plugin/index.ts` → `plugin/index.js` + `plugin/package.json`; derived `opencodePlugin` capability.

**Domain agent commands and author kind**
- From: `CommentAuthorKind = 'human'` only; no complete/heartbeat/agent-comment; no `completionSummary`.
- To: `CommentAuthorKind = 'human' | 'agent'`; `addAgentComment` (required non-blank `author`, no invented default); `completeCard` (required non-blank summary; same open-parent gate and child `todo↔ready` cascades as `moveCard(..., 'done')`; stores `completionSummary`; emits `card.completed` then primary `card.moved` then cascaded `card.moved` in `moveCard` child order; open-parent error exactly `Cannot move card to Done while direct parents are open: …`; `completionSummary` cleared/omitted when any command leaves `done`|`archived`, replaced on re-complete); `heartbeatCard` (BoardState byte-identical, `card.heartbeat` event). Human `card.commented` omits `authorKind` on new writes; agent `card.commented` sets `authorKind: 'agent'`. Store parse/serialize `completionSummary` in canonical task key order after `assigneeSessionId` and before `parentIds`; omit when unset. Service apply path is the only place that injects create `id` and `nowIso` (service deps) before `applyBoardCommand` for every mutate, including human UI `serviceRequest` and plugin tools; guest MUST NOT send `id`/`nowIso` in apply payloads (`createBoardReady` deps unused for clocks/ids). `startCardSession` still receives `sessionId`/`projectId` from the guest Phase-2 host result. Human UI `moveCard` to `done` without `completionSummary` remains. Slice 12/13 must not overload `completionSummary` (own fields later).
- Reason: Locked brainstorm decisions for agent author, heartbeat, complete+cascades, show shape, and service clocks.
- Impact: Extends domain/events/store/`cardEvents.ts`; living scenarios that assert guest-injected clocks/`saveBoard` are fully restated.

**Manifest**
- From: `capabilities: ['sessions', 'prompt']` only; no service/plugin contributes.
- To: Keep `['sessions', 'prompt']`; add `service` (`entry: service/main.js`, `runtime: host`, `keepRunning: true`) and `opencodePlugin: "plugin"` (no unused `provides`/`sockets`/`exec`/`surface`/`schedule`).
- Reason: Declare only what the code uses; SDK derives `service`/`opencodePlugin` from contributes.
- Impact: `package.json`, manifest tests, rebuilt panel bundles.

## Capabilities

### New Capabilities
- `agent-board-tools`: OpenCode plugin tools create/show/comment/move/complete/heartbeat, discovery/auth failure matrix, create/move input gates, show payload shape, and agent author/summary rules.
- `board-service`: Keep-running service document, atomic guest-courier migrate (including empty-board and dual-surface races), single write helper, read vs mutate routes, Bearer listen contract, board-changed emit, guest serviceRequest apply path (including session-start commit and fail-loud migrate), and zero guest `saveBoard(`.

### Modified Capabilities
- `board-persistence`: Live SoT moves off two-key `host.storage`/`saveBoard` size caps to the service document; add `card.completed` / `card.heartbeat` / agent `card.commented`; human `card.commented` omits `authorKind`; delta specs fully restate (keep scenario names) every living requirement that asserts guest `saveBoard`, two-key storage, or live `GUEST_STORAGE` writes; extend `cardEvents` labels for new kinds; flip guest `saveBoard(` source assertions from 1→0.
- `board-columns`: Ready/load/error paths use service; zero guest `saveBoard(`; live reload on `kanban-flow.board-changed`.
- `card-creation`: Create via shared service-backed apply (human UI and `kanban_create`); service injects `id`/`nowIso`.
- `card-editing`: Detail/load/save paths read and persist through the service apply/reload contract.
- `card-move`: Human move to `done` without summary remains; agent `kanban_move` rejects `done`|`blocked`|`archived` with locked errors; `completeCard` owns agent done + cascades.
- `card-comments`: `parseCardComment` accepts `human`|`agent`; `addAgentComment` + human `addComment`/`setUserLabel` persist through the service apply path; `setUserLabel` stays first-class on the service path (guest UI only, no agent tool); UI still does not render `authorKind`.
- `card-assignee`: Assign/unassign persist through the service apply path; coupled session invariants unchanged.
- `card-dependencies`: Dependency commands and cascades persist through the service; complete reuses move cascades.
- `board-filters`: Filter commands persist through the service; agent/dispatcher still read unfiltered `board.tasks`.
- `session-start`: Phase-3 commit uses the service apply path instead of guest `saveBoard`, preserving orphan-session reporting and `card.session_started` + `card.moved`; guest still supplies `sessionId`/`projectId` from Phase 2.

## Impact

- **Manifest & bundles**: `package.json`, `panel/main.js`, `panel/page.js`, `service/main.js`, `plugin/index.js`, `plugin/package.json`
- **Domain**: `src/domain/board.ts`, `src/domain/events.ts`, `src/domain/index.ts`
- **Store / service**: shared parse/serialize, service document IO (`board-document.json`, `listen.json`)
- **Host / UI**: `src/ui/boardReady.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/cardEvents.ts`
- **Plugin / service**: `src/plugin/index.ts`, `src/service/main.ts`
- **Tests**: `tests/manifest.test.ts`, source-purity / allowed-controls / support helpers, new service/plugin/domain tests
- **Non-goals**: slice 12/13 must not overload `completionSummary`; block/unblock tools remain slice 14; lossless storage rollback after migrate unsupported
