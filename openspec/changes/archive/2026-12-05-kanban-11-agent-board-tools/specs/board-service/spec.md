## ADDED Requirements

### Requirement: Keep-running service document and listen contract

The package MUST declare `contributes.service` with `{ entry: 'service/main.js', runtime: 'host', keepRunning: true }` and MUST NOT declare unused `provides`, `sockets`, `exec`, `surface`, or `schedule`. Declared `capabilities` MUST remain `['sessions', 'prompt']`. The built `service/main.js` MUST listen on `127.0.0.1` using `OPENCHAMBER_SERVICE_PORT`, require `Authorization: Bearer <OPENCHAMBER_SERVICE_TOKEN>` on **every** inbound route including `GET /health`, and on listen write `$OPENCHAMBER_SERVICE_DATA_DIR/listen.json` as `{ "port": <number>, "token": "<token>" }` only.

The sole live board source of truth MUST be `$OPENCHAMBER_SERVICE_DATA_DIR/board-document.json` with schema `{ board: BoardState, events: BoardEvent[] }` using shared pure serialize/deserialize helpers extracted from the store module. Live service writes MUST NOT enforce `GUEST_STORAGE_VALUE_BYTES`. Exactly one module-local write helper MUST perform every write of `board-document.json`.

#### Scenario: Manifest declares service and plugin without unused roles

- **WHEN** `package.json` `openchamber.contributes` is parsed
- **THEN** `capabilities` equal `['sessions','prompt']`, `service.entry` is `service/main.js` with `runtime: 'host'` and `keepRunning: true`, `opencodePlugin` is `plugin`, and no `provides`/`sockets`/`exec`/`surface`/`schedule` are set

#### Scenario: Health and listen require Bearer and write listen.json

- **WHEN** the service starts with valid env and a client calls `GET /health` without a Bearer token
- **THEN** the response is 401, and after a successful listen `listen.json` exists beside `board-document.json` path root with only `port` and `token`

---

### Requirement: Document routes, migrate, apply mutex, and emit

The service MUST expose:
- `GET /v1/document`: missing file → **404** JSON (no board body); present → **200** `{ board, events }` (no emit).
- `GET /v1/cards/:id`: missing card → 404; else 200 show JSON per agent-board-tools show shape (no emit).
- `POST /v1/migrate`: creates the document **only** via exclusive create; body `{ board?: unknown, events?: unknown }` where **absent** means the property is omitted. **Empty board side** = omitted. **Empty events side** = omitted OR JSON `null` OR `[]` (treated as empty log after parse). Both sides empty (board omitted and events omitted, `null`, or `[]`) → empty board + empty events, create success. One side present as a non-empty candidate (valid parsed board, or events payload that is not an empty-log candidate) while the other side is **omitted** (not while the other is `null`/`[]` alone) → 400, no file. Board omitted with events `null` or `[]` → empty create success. Present but failing parser → 400, no file. Create success → single write helper + emit `kanban-flow.board-changed` `{ at: nowIso }`. Existing file → 200 no-op, no write, no emit.
- `POST /v1/apply`: if document missing → 404 (`Board document is missing; open the board once to migrate`), no create, no emit. Body `{ command: ApplyCommandWire }` where `ApplyCommandWire.type` MUST be one of exactly fourteen values: `createCard`, `updateCard`, `moveCard`, `addComment`, `addAgentComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`, `startCardSession`, `linkCardParent`, `unlinkCardParent`, `setBoardFilters`, `completeCard`, `heartbeatCard`. Wire MUST omit `nowIso` always and omit `id` on create; if either is present → 400, no write, no emit. Service injects `nowIso` and create `id` via deps before `applyBoardCommand`. `startCardSession` wire includes `id`/`projectId`/`sessionId` only. Domain/guard failures → 400/404 with `Error.message`, no write, no emit. Success → single write helper + emit.

Note: slice 11 owns `kanban-flow.board-changed` emit and guest reload of board plus events via `GET /v1/document`; slice 16 MUST NOT re-own full board reload (slice 16 keeps session live-status and unread done/blocked badges only).

All mutating handlers (`migrate` create and `apply`) MUST run on one in-process async mutex so only one read→apply→write→emit runs at a time. Human `moveCard` via apply MUST retain full domain column rules (including `done`/`archived`/`blocked`).

#### Scenario: Missing document returns 404 and apply refuses to create

- **WHEN** `board-document.json` is absent and a client calls `GET /v1/document` or `POST /v1/apply`
- **THEN** both respond 404, apply does not create a file, and no emit occurs

#### Scenario: Atomic migrate create-if-absent with empty keys

- **WHEN** two concurrent migrate POSTs send both keys omitted while the file is absent
- **THEN** exactly one exclusive create wins, the winner emits `kanban-flow.board-changed`, the loser is a no-overwrite success, and the document holds an empty board and empty events

#### Scenario: Partial migrate payload is rejected

- **WHEN** migrate posts a valid parsed board and omits the `events` property entirely (or posts valid parsed events and omits `board` entirely)
- **THEN** the response is 400, no file is created, and no emit occurs

#### Scenario: Empty events candidates allow empty create

- **WHEN** migrate posts with `board` omitted and `events` equal to `null`, `[]`, or omitted entirely while the file is absent
- **THEN** the response creates the document with an empty board and empty events, emits once, and a subsequent `GET /v1/document` returns 200

#### Scenario: Apply injects clocks and serializes writers

- **WHEN** two concurrent apply commands run after a document exists
- **THEN** both complete without overlapping RMW, each successful apply emits once, and create/comment/complete payloads without client `id`/`nowIso` still persist valid timestamps and ids

---

### Requirement: Guest service client, migrate courier, and live reload

`src/ui/boardReady.ts` MUST contain zero `saveBoard(` call sites. On each surface ready cycle it MUST `GET /v1/document`; on HTTP 404 only it MAY `storage.get` `kanban-flow.board` and `kanban-flow.events` once as a migrate courier, `POST /v1/migrate` once with body `{ board: <board raw or omitted>, events: <events raw or omitted> }` where a missing `kanban-flow.events` storage key MUST be sent as `events: []` (not omitted when the board key is present), then `GET /v1/document` again. Migrate failure MUST surface an explicit error and Retry (re-enter ready) with no silent live `host.storage` SoT fallback. After the document exists (GET 200 or migrate create/no-op success), the guest MUST NOT `storage.get` or `storage.set` board/events keys for SoT, including session-start Phase 1 and `onOpenCardSession`.

`applyAndSave` MUST `POST /v1/apply` with wire commands that omit guest-injected `nowIso` always and omit create `id` (service injects those). `startCardSession` wire MUST include `{ id, projectId, sessionId }` from Phase 2 (no `nowIso`). Successful apply responses MUST be `{ board, events }`. Commands remain serialized on the surface `tail` and keep the expectedHost guard for session-start Phase 3. The guest MUST subscribe to `host.onServiceEvent` for topic `kanban-flow.board-changed` and reload board+events with the existing load token/`current` guard. `setUserLabel` and all prior human commands MUST use the service apply path. Slice 16 MUST NOT re-specify board/events reload on that topic; it owns session live-status polling and unread done/blocked badges only.

#### Scenario: boardReady has zero saveBoard call sites

- **WHEN** `src/ui/boardReady.ts` source is scanned
- **THEN** it contains exactly zero occurrences of `saveBoard(`

#### Scenario: First ready migrates storage then loads from service

- **WHEN** a surface becomes ready, the service document is absent, and both storage keys hold a prior board and events
- **THEN** the guest posts migrate once with those payloads, loads the resulting document from the service, and subsequent commands never call `storage.set` for those keys

#### Scenario: Migrate courier sends empty events when events key is missing

- **WHEN** a surface becomes ready, the service document is absent, `kanban-flow.board` holds a valid board payload, and `kanban-flow.events` is missing from storage
- **THEN** the guest `POST /v1/migrate` body includes that board and `events: []`, migrate create succeeds, and the loaded document holds the board and an empty events array

#### Scenario: Service event reloads open guest boards

- **WHEN** an open guest has loaded a document and the service emits `kanban-flow.board-changed` after a plugin apply
- **THEN** the guest reloads board and events and repaints without a full frame reload

#### Scenario: Session start Phase 1 and open read the service document

- **WHEN** `onStartCardSession` Phase 1 or `onOpenCardSession` runs after migrate
- **THEN** board reads use `GET /v1/document` (not `host.storage`), and Phase 3 commits via `POST /v1/apply` `startCardSession`
