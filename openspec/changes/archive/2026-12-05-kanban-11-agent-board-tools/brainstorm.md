## Design Summary

Slice 11 (`kanban-11-agent-board-tools`) makes the host service the sole board writer, migrates both `kanban-flow.board` and `kanban-flow.events` out of guest `host.storage` into one JSON document under `OPENCHAMBER_SERVICE_DATA_DIR`, and exposes six OpenCode plugin tools an agent can call: create card, show card, comment, move, complete, and heartbeat.

It resolves every slice-11 obligation collected from `openspec/goals/hermes-kanban-board/{queue,design,proposal,brainstorm}.md` (working-tree `queue.md` entry 11), archived `apply.md` / `design.md` notes from slices 5–10, the current `src/` + `tests/support/` contracts, and the real `@openchamber/sdk` 2.8.2 service/plugin surfaces (`GUEST_SERVICES.md`, `API.md`, `DOCUMENTATION.md`, `service-host.d.ts`, `host.d.ts`, `parse.js` / `manifest.js`):

1. **Updated queue tool set (authoritative for this change)**: working-tree `queue.md` entry 11 lists create, show, comment, move, complete, heartbeat. **Block / unblock are not in this slice**; they belong to slice 14 (`kanban-14-block-unblock`). The leftover sentence in `queue.md` entry 11 that still mentions “Заблокировать…” and the “пять действий” count are **stale wording** superseded by that entry’s tool list and by entry 14. Older `kanban-09` apply/design notes that still list `block` among slice-11 tools are overridden the same way. This change does **not** edit `queue.md` (foreign dirty file); implementers follow this brainstorm’s tool list.
2. **Writer handoff**: slices 1–10 keep two-key guest `host.storage`. From this slice the **service** is the only writer. The guest stops calling `storage.set` / `saveBoard` for board and events. Plugin tools that cannot reach the service return an explicit error and leave the board unchanged.
3. **SDK constraint on migration**: `ServiceHost` has **no** `storage` API (`service-host.d.ts`). Goals text that says “the service reads `host.storage` once” cannot be implemented literally. **Agreed**: the guest is a one-shot migration courier — it `storage.get`s both keys, `POST`s them to the service, then never writes those keys again. The service persists the combined document under `OPENCHAMBER_SERVICE_DATA_DIR` and serves it thereafter.
4. **Comment author kind**: widen `CommentAuthorKind` from `'human'` to `'human' | 'agent'` (slice-5 obligation). Human `addComment` still stamps `authorKind: 'human'` from `board.userLabel`. Agent comment is distinct command `addAgentComment` whose input **requires** non-blank `author` (trim empty → named error, same style as blank comment text); domain stores that string with `authorKind: 'agent'` into the **same** `comments[]` journal. Service/plugin MUST NOT invent a default author. UI still does not render `authorKind`.
5. **Complete vs move**: `completeCard` moves to `done`, requires a non-blank summary, applies the same open-parent gate and child `todo↔ready` cascades as `moveCard(..., 'done')`, stores `completionSummary`, and emits `card.completed` then primary `card.moved` then any cascaded `card.moved` (`cascade: true`) in the same child order `moveCard` uses. Exact open-parent error reuses the living move wording with Done’s title: `Cannot move card to Done while direct parents are open: …` (same `formatCardRef` / `openParentsOf` order). Manual human `moveCard` to `done` remains available through the UI confirmation path without requiring `completionSummary`. **`kanban_move` rejects** target columns `done`, `blocked`, and `archived` with an explicit tool/service error naming `kanban_complete` for `done` and stating block/unblock wait for slice 14; `review` remains allowed for move in this slice only as a plain column move (slice-12 review handoff tools/UI are separate).
6. **Heartbeat**: `heartbeatCard` leaves `BoardState` fields (`tasks`/`columns`/`filters`/`userLabel`) byte-identical; only the event log gains one `card.heartbeat`; the combined service document is rewritten via the single write helper. Slice 18 will derive claim TTL from the latest `card.heartbeat` timestamp for that card — **no claim/lease card fields are introduced here**.
7. **Show**: read-only tool. Unknown `cardId` → tool error content, no write. Returns title, description, status (`columnId`), `comments` (`[]` when none), and parents as `{ id, title, columnId, completionSummary? }` where `completionSummary` is included **only when the parent’s key is set and the parent `columnId` is `done` or `archived`** (omit the key otherwise, including human-moved done cards without a summary).
8. **Single-write rule**: guest `boardReady.ts` contains **zero** `saveBoard(` call sites after the handoff. The service owns exactly one document-write helper used by every mutating HTTP command (including successful migrate create). Human UI commands go through the same service apply path the plugin uses. Source-purity guards from slices 8–10 stay: `surfaceRenderer.ts` / `cardDependencies.ts` / `cardEvents.ts` keep their banned-regex and `focus(` count contracts; every former “exactly one `saveBoard(` in boardReady” assertion flips to `0`.
9. **Manifest**: declare `contributes.service` (`entry: service/main.js`, `runtime: host`, `keepRunning: true`) and `contributes.opencodePlugin: "plugin"`. Ship `plugin/package.json` satisfying SDK folder-entry rules (`name`+`exports` or root `index`). Keep declared `capabilities: ['sessions', 'prompt']`. Do **not** invent `provides`, `sockets`, `exec`, `surface`, or `schedule`. `requestedGuestCapabilities` derives `service` and `opencodePlugin` from those contributes keys.
10. **Live refresh**: on each successful **mutating** write the service calls `createServiceHost({ env }).emit` with named topic `kanban-flow.board-changed`. Slice 11 guest subscribes via `host.onServiceEvent` and reloads board+events so agent tool results appear without a full frame reload. Slice 16 still owns session live-status polling and unread `done`/`blocked` badges (`setBadge`).
11. **Out of scope**: dispatcher / claim / concurrency caps / `scheduled_at` (18), review handoff UX (12), run history / structured handoff (13), block/unblock tools (14), multi-board (15), attachments (20), invented limits, debounce caps, implicit defaults, hardcodes, lint silencing. Slice 12/13 MUST NOT overload `completionSummary` for review/run handoff — they add their own fields later.

### Capabilities, Spec Amendments & Build

- **New capabilities**: `agent-board-tools`, `board-service`.
- **Modified capabilities** (full requirement restatements; keep every existing scenario name): `board-persistence`, `board-columns`, `card-creation`, `card-editing`, `card-move`, `card-comments`, `card-assignee`, `card-dependencies`, `board-filters`, `session-start`.
- **Manifest & build**: add `src/service/main.ts` → tracked `service/main.js` (esm/node), `src/plugin/index.ts` → tracked `plugin/index.js` (esm/node, self-contained for OpenCode bare `import()`), plus `plugin/package.json`; rebuild `panel/main.js` + `panel/page.js`; update `tests/manifest.test.ts`, source-purity, and allowed-controls tests.

### Contract sketch

**Domain**

- `CommentAuthorKind = 'human' | 'agent'`.
- `TaskCard` gains optional `completionSummary?: string` (omitted when unset). Set only by `completeCard`. Preserved by commands that do not leave `done`/`archived`. When `moveCard` (or any command) leaves `done`/`archived` for another column, `completionSummary` is cleared (key omitted). Re-complete replaces the summary. Show only surfaces it for parents in `done`/`archived`.
- New / extended `BoardCommand`s through `applyBoardCommand`:
  - `addAgentComment` → appends `{ author, authorKind: 'agent', text, createdAtIso }`, emits `card.commented` with `authorKind: 'agent'` on the event; human `card.commented` keeps `authorKind` optional/absent for byte-compat with slice-9 logs where applicable on new writes human path may omit or set `'human'` — design locks one rule: human events omit `authorKind` (backward compatible); agent events set `authorKind: 'agent'`.
  - `completeCard` → summary trim non-empty required (`Completion summary is required`); open-parent gate; set `done` + `completionSummary`; emit `card.completed`, primary `card.moved`, then cascades.
  - `heartbeatCard` → BoardState unchanged; emit `card.heartbeat`.
- Agent create/move reuse `createCard` / `moveCard` events. **Service apply path** generates `nowIso` and create `id` via injected deps before `applyBoardCommand`; plugin MUST NOT invent clocks or ids (create tool input has no `id` field).

**Service document**

- Reserved basename at data-dir root: `board-document.json` (must not live under a future attachments subtree; slice 15 may add sibling board files later without renaming this default-board file in slice 11).
- Schema: `{ board: <BoardState JSON>, events: <BoardEvent[]> }` using the same serializers/parsers as today’s store module (shared pure functions), **without** enforcing `GUEST_STORAGE_VALUE_BYTES` on live service writes. Oversize/IO failures surface as explicit service write errors (wording locked in design). Migration **reads** of old guest keys still use existing deserializers; size caps are not re-applied on migrate load.
- **Read routes** (`GET` board/events, show): return document, no persist, no emit.
- **Mutating routes** (apply command, successful migrate create): apply, persist via the single write helper, emit `kanban-flow.board-changed`.
- **Migrate**: Courier posts both keys as read from guest storage. Service validates board+events with existing parsers. Any invalid/partial pair → explicit migrate HTTP error, **no** document created. A missing key is treated as empty **only when the other key is also missing/empty**; one present+valid and one missing → error. Create is **atomic create-if-absent** (exclusive create / `O_EXCL` / `wx` equivalent): first successful writer wins; concurrent second caller gets no-overwrite success and must not replace bytes; both surfaces then load the winning document. If document already exists → no-op success without overwrite.
- **Rollback**: lossless rollback to guest `host.storage` after migrate is a **non-goal**. Storage bytes freeze at migrate time; removing service/plugin contributes would revive a stale snapshot. Live source of truth is only `board-document.json`.

**Guest**

- On each surface ready: if service reports no document, `POST` migrate **once** for that ready cycle; if document exists (or migrate no-op success), never POST migrate again in that cycle. Failed migrate → explicit error + Retry UI path; **no** silent `host.storage` fallback for live reads/writes after this slice.
- Load board+events from service; subscribe `onServiceEvent` topic `kanban-flow.board-changed` to refresh.
- `applyAndSave` becomes service-backed apply (still serialized on `tail`); **zero** `saveBoard(` in `boardReady.ts`. Session-start Phase 3 commits through the same service apply path (preserve `card.session_started` + `card.moved`, orphan-session error wrapping, coupled assignee invariants).
- `setUserLabel` remains on the service path (slice-5 obligation). Filters / assignee / dependency / session commands all use the service apply path. Agent tools and future dispatcher read `board.tasks` / `cardsInColumn`, never filter-visible helpers (slice-7).

**Plugin → service discovery (locked)**

- Tool ids locked here: `kanban_create` | `kanban_show` | `kanban_comment` | `kanban_move` | `kanban_complete` | `kanban_heartbeat`. Design must not rename without changing this decision.
- On listen, the service writes `listen.json` beside `board-document.json` under `OPENCHAMBER_SERVICE_DATA_DIR` with `{ "port": <OPENCHAMBER_SERVICE_PORT number>, "token": <OPENCHAMBER_SERVICE_TOKEN string> }` (no other keys). This is the named injection surface matching goals “service port OpenChamber injects” under the SDK constraint that only the service process receives those env vars natively: tests and any OpenChamber-managed plugin host that shares the service data dir expose `OPENCHAMBER_SERVICE_DATA_DIR` to the plugin process.
- Plugin reads `process.env.OPENCHAMBER_SERVICE_DATA_DIR` (required). Missing → tool error content naming that env var, no board change. Then reads `listen.json`; missing/invalid → tool error, no board change. Every plugin→service HTTP call sends `Authorization: Bearer <token>` per `GUEST_SERVICES.md`. Missing/invalid token → error content, no board change. **No** silent default URL, port, or token. Unauthenticated dial is out of scope (not the goals non-goal public REST API).

## Alternatives Considered

### Alternative A: Guest keeps writing `host.storage`; plugin somehow shares the iframe store
- **Approach**: Leave slices 1–10 persistence; bridge plugin to `host.storage`.
- **Pros**: Smaller diff; no service process.
- **Cons**: Plugin cannot call `HostClient`; `host.storage` is invisible to the plugin; contradicts sole-writer service rule.
- **Why not chosen**: Impossible under SDK and goals architecture.

### Alternative B: Service literally calls `host.storage` APIs
- **Approach**: Migration and writes via a storage method on `ServiceHost`.
- **Pros**: Matches casual “service reads host.storage once” wording.
- **Cons**: `ServiceHost` has no storage API.
- **Why not chosen**: SDK contract wins; guest-courier migration is the implementable equivalent.

### Alternative C: Plugin writes the JSON file directly (second writer)
- **Approach**: Plugin and service both read/write the data-dir JSON; skip HTTP for tools.
- **Pros**: No discovery/port problem.
- **Cons**: Two writers; breaks sole-writer serialize point.
- **Why not chosen**: Sole-writer service + authenticated HTTP command API.

### Alternative D: Include agent block/unblock tools in slice 11
- **Approach**: Ship block with the six tools as older kanban-09 notes described.
- **Pros**: Matches some archived notes.
- **Cons**: Working-tree queue entry 14 owns block/unblock; entry 11 tool list omits them; user scope drops block.
- **Why not chosen**: Follow updated queue tool list + slice 14.

### Alternative E: Defer guest `onServiceEvent` reload to slice 16
- **Approach**: Service emits only; guest ignores until slice 16.
- **Pros**: Smaller UI diff.
- **Cons**: Goals/design for slice 11 require an open panel to reload on service change; agent tools would look broken until 16.
- **Why not chosen**: Slice 11 owns emit + guest reload; slice 16 keeps badges + session status.

## Agreed Approach

Adopt **keep-running host service as sole writer** of `board-document.json` (board + events), **guest-courier atomic migrate**, **guest `serviceRequest` + plugin Bearer HTTP via `listen.json`**, **six agent tools without block**, **`kanban_move` gated off done/blocked/archived**, **`CommentAuthorKind` including `'agent'` with required author input**, **`completeCard` with required summary + move cascades**, **heartbeat as BoardState-identical event append**, **slice-11 guest live reload**, and **exactly one service document-write helper** (guest `saveBoard(` removed from the command path).

## Key Decisions

1. **Tool set**: create, show, comment, move, complete, heartbeat. Block/unblock → slice 14. Tool ids locked as `kanban_*` list above.
2. **Migration**: guest courier; atomic create-if-absent; validate both keys; partial/invalid → error + no file; existing file → no-op.
3. **Document**: `board-document.json` + `listen.json` at data-dir root; no 64 KiB cap on live service writes.
4. **Single write**: service-only write helper; `boardReady.ts` has zero `saveBoard(`; purity tests updated accordingly.
5. **Agent comments**: required `author` input; `authorKind: 'agent'`; no invented author.
6. **Complete**: domain command; summary required; cascades like `moveCard` to done; error string reuses Done open-parent move message.
7. **Move tool gate**: reject `done`|`blocked`|`archived`.
8. **Heartbeat**: BoardState unchanged; event appended; slice 18 reads last heartbeat timestamp; no lease fields here.
9. **Plugin discovery**: `OPENCHAMBER_SERVICE_DATA_DIR` + `listen.json` + Bearer token; fail loud if missing.
10. **`keepRunning: true`**: agents work with panel closed.
11. **Capabilities**: `['sessions','prompt']` declared; `service` + `opencodePlugin` via contributes.
12. **Live reload in 11**; badges/session status in 16.
13. **Lossy rollback** to frozen `host.storage` is an explicit non-goal.
14. **Ids/clocks**: service deps generate them; plugin does not.
15. **Recommendations only (not installed)**: search debounce / queue-depth over `serviceRequest`; event-log rotation now that 64 KiB no longer caps the live document.

## Open Questions

None remaining for implementation. Tracked non-blocking risk: working-tree `queue.md` entry 11 still contains the stale block sentence and “пять” count; this change must not stage `queue.md`, and implementers follow the tool list locked here until a separate goals edit lands.
