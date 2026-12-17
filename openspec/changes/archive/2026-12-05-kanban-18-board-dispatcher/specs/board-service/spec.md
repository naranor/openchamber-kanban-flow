## MODIFIED Requirements

### Requirement: Keep-running service document and listen contract

The package MUST declare `contributes.service` with `{ entry: 'service/main.js', runtime: 'host', keepRunning: true }` and MUST declare `contributes.sessionControl: {}` (no `content`, no `answers`). It MUST NOT declare unused `provides`, `sockets`, `exec`, `surface`, or `schedule`. Package `openchamber.contributes.capabilities` MUST equal `['sessions', 'prompt', 'model']` in that order (`model` authorizes guest `host.generate` only; `sessionControl` is a separate contribute, not a capabilities[] entry). The built `service/main.js` MUST listen on `127.0.0.1` using `OPENCHAMBER_SERVICE_PORT`, require `Authorization: Bearer <OPENCHAMBER_SERVICE_TOKEN>` on **every** inbound route including `GET /health` and `POST /v1/dispatcher/tick`, MUST NOT call a model, and on listen write `$OPENCHAMBER_SERVICE_DATA_DIR/listen.json` as `{ "port": <number>, "token": "<token>" }` only.

The sole live board source of truth MUST be `$OPENCHAMBER_SERVICE_DATA_DIR/board-document.json` with multi-board catalog schema `{ boards: BoardCatalogEntry[] }` where each entry is `{ slug, name, description, archived?, board: BoardState, events: BoardEvent[] }` (`archived` omitted when active, stored only as `true` when archived), using shared pure serialize/deserialize helpers extracted from the store module. Live service writes MUST NOT enforce `GUEST_STORAGE_VALUE_BYTES`. Exactly one module-local write helper MUST perform every write of `board-document.json`.

#### Scenario: Manifest declares service and plugin without unused roles

- **WHEN** `package.json` `openchamber.contributes` is parsed
- **THEN** `capabilities` equal `['sessions','prompt','model']`, `sessionControl` is `{}`, `service.entry` is `service/main.js` with `runtime: 'host'` and `keepRunning: true`, `opencodePlugin` is `plugin`, and no `provides`/`sockets`/`exec`/`surface`/`schedule` are set

#### Scenario: Service bundle never imports generate

- **WHEN** `service/main.js` and its bundled `src/service/**` sources are inspected
- **THEN** no call site invokes a model or imports `src/host/generate.ts`

#### Scenario: Health and listen require Bearer and write listen.json

- **WHEN** the service starts with valid env and a client calls `GET /health` without a Bearer token
- **THEN** the response is 401, and after a successful listen `listen.json` exists beside `board-document.json` path root with only `port` and `token`

#### Scenario: Root SoT is catalog shaped

- **WHEN** a successful migrate or legacy upgrade completes
- **THEN** `board-document.json` at the data-dir root parses as a catalog with a `boards` array and is written only through the single write helper

## ADDED Requirements

### Requirement: Dispatcher apply types tick show fields and wakes

`APPLY_TYPES` MUST contain exactly twenty-seven values: the prior twenty-five plus `setBoardDispatcherSettings` and `setCardSchedule`. Domain-only `releaseStaleDispatchClaim` MUST NOT be in `APPLY_TYPES`. Show JSON MUST include `scheduledAtIso` and `dispatchFailureCount` when set. `POST /v1/dispatcher/tick` MUST require Bearer, accept `{ boardSlug? }`, run claim+stale for one non-archived board or every non-archived entry, reuse document 404/400 rules, return `{ ok: true }`, and emit only when a pass mutates. Successful mutating applies in the `board-dispatcher` wake matrix MUST enqueue the matching pass after write/emit.

#### Scenario: Apply types length is twenty-seven

- **WHEN** `APPLY_TYPES` is inspected
- **THEN** it contains exactly twenty-seven values including `setBoardDispatcherSettings` and `setCardSchedule`

#### Scenario: Show route returns schedule and failure count when set

- **WHEN** `GET /v1/cards/:id?boardSlug=default` runs for a card with `scheduledAtIso` and `dispatchFailureCount: 2`
- **THEN** 200 JSON includes those keys and omits them when unset

#### Scenario: Tick requires Bearer and walks active boards

- **WHEN** `POST /v1/dispatcher/tick` is called without Bearer, and when called with Bearer and `{}`
- **THEN** the first is 401 and the second runs claim+stale only on non-archived boards

#### Scenario: setBoardDispatcherSettings persists omit-when-unset caps

- **WHEN** apply sends `setBoardDispatcherSettings` with `maxConcurrentRunning: 2` and later clears it with null
- **THEN** the board first stores the positive integer and later omits the key, each with one emit

---

### Requirement: Service host session adapter for dispatcher

The service MUST call OpenChamber sessions only through a single adapter under `src/service/` that wraps `ServiceHost.sessions.start`. Guest `HostClient.startSession` purity rules remain for `src/host/sessions.ts`. Dispatcher starts MUST pass `prompt`, `projectId`, and `title` after guest text-bound preflight.

#### Scenario: Dispatcher start goes through service adapter

- **WHEN** a claim pass starts a card
- **THEN** `sessions.start` is invoked from `src/service/**` only and not from `src/host/sessions.ts`
