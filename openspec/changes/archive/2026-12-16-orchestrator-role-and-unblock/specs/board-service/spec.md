## MODIFIED Requirements

### Requirement: Keep-running service document and listen contract

The package MUST declare `contributes.service` with `{ entry: 'service/main.js', runtime: 'host', keepRunning: true }`, MUST declare `contributes.sessionControl: { content: true, answers: true }`, and MUST declare `contributes.sessionEvents: { events: ['turn-finished', 'turn-failed', 'permission-asked', 'question-asked'], content: true }`. It MUST NOT declare unused `provides`, `sockets`, `exec`, `surface`, or `schedule`. Package `openchamber.contributes.capabilities` MUST equal `['sessions', 'prompt', 'model']` in that order (`model` authorizes guest `host.generate` only; `sessionControl` and `sessionEvents` are separate contributes, not capabilities[] entries). The built `service/main.js` MUST listen on `127.0.0.1` using `OPENCHAMBER_SERVICE_PORT`, require `Authorization: Bearer <OPENCHAMBER_SERVICE_TOKEN>` on **every** inbound route including `GET /health`, `POST /v1/dispatcher/tick`, and `POST /session-events` (behavior of the last per `session-turn-review`), MUST NOT call a model, and on listen write `$OPENCHAMBER_SERVICE_DATA_DIR/listen.json` as `{ "port": <number>, "token": "<token>" }` only.

The sole live board source of truth MUST be `$OPENCHAMBER_SERVICE_DATA_DIR/board-document.json` with multi-board catalog schema `{ boards: BoardCatalogEntry[] }` where each entry is `{ slug, name, description, archived?, board: BoardState, events: BoardEvent[] }` (`archived` omitted when active, stored only as `true` when archived), using shared pure serialize/deserialize helpers extracted from the store module. Live service writes MUST NOT enforce `GUEST_STORAGE_VALUE_BYTES`. Exactly one module-local write helper MUST perform every write of `board-document.json`.

#### Scenario: Manifest declares service and plugin without unused roles

- **WHEN** `package.json` `openchamber.contributes` is parsed
- **THEN** `capabilities` equal `['sessions','prompt','model']`, `sessionControl` is `{ content: true, answers: true }`, `sessionEvents` is `{ events: ['turn-finished','turn-failed','permission-asked','question-asked'], content: true }`, `service.entry` is `service/main.js` with `runtime: 'host'` and `keepRunning: true`, `opencodePlugin` is `plugin`, and no `provides`/`sockets`/`exec`/`surface`/`schedule` are set

#### Scenario: Service bundle never imports generate

- **WHEN** `service/main.js` and its bundled `src/service/**` sources are inspected
- **THEN** no call site invokes a model or imports `src/host/generate.ts`

#### Scenario: Service bundle builds and verifies with the new route

- **WHEN** `bun run build` and then `bun run verify:manifest` run after the session-events route is added
- **THEN** both succeed, which includes `service/main.js` having no `from "@openchamber/sdk"` import

#### Scenario: Health and listen require Bearer and write listen.json

- **WHEN** the service starts with valid env and a client calls `GET /health` without a Bearer token
- **THEN** the response is 401, and after a successful listen `listen.json` exists beside `board-document.json` path root with only `port` and `token`

#### Scenario: Session events route requires Bearer

- **WHEN** a client calls `POST /session-events` without a valid Bearer token
- **THEN** the response is 401

#### Scenario: Root SoT is catalog shaped

- **WHEN** a successful migrate or legacy upgrade completes
- **THEN** `board-document.json` at the data-dir root parses as a catalog with a `boards` array and is written only through the single write helper
