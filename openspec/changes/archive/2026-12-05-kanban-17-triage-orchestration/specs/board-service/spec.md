## MODIFIED Requirements

### Requirement: Keep-running service document and listen contract

The package MUST declare `contributes.service` with `{ entry: 'service/main.js', runtime: 'host', keepRunning: true }` and MUST NOT declare unused `provides`, `sockets`, `exec`, `surface`, or `schedule`. Package `openchamber.contributes.capabilities` MUST equal `['sessions', 'prompt', 'model']` in that order (`model` authorizes guest `host.generate` only). The built `service/main.js` MUST listen on `127.0.0.1` using `OPENCHAMBER_SERVICE_PORT`, require `Authorization: Bearer <OPENCHAMBER_SERVICE_TOKEN>` on **every** inbound route including `GET /health`, MUST NOT call a model, and on listen write `$OPENCHAMBER_SERVICE_DATA_DIR/listen.json` as `{ "port": <number>, "token": "<token>" }` only.

The sole live board source of truth MUST be `$OPENCHAMBER_SERVICE_DATA_DIR/board-document.json` with multi-board catalog schema `{ boards: BoardCatalogEntry[] }` where each entry is `{ slug, name, description, archived?, board: BoardState, events: BoardEvent[] }` (`archived` omitted when active, stored only as `true` when archived), using shared pure serialize/deserialize helpers extracted from the store module. Live service writes MUST NOT enforce `GUEST_STORAGE_VALUE_BYTES`. Exactly one module-local write helper MUST perform every write of `board-document.json`.

#### Scenario: Manifest declares service and plugin without unused roles

- **WHEN** `package.json` `openchamber.contributes` is parsed
- **THEN** `capabilities` equal `['sessions','prompt','model']`, `service.entry` is `service/main.js` with `runtime: 'host'` and `keepRunning: true`, `opencodePlugin` is `plugin`, and no `provides`/`sockets`/`exec`/`surface`/`schedule` are set

#### Scenario: Service bundle never imports generate

- **WHEN** `service/main.js` and its bundled `src/service/**` sources are inspected
- **THEN** no call site invokes a model or imports `src/host/generate.ts`

#### Scenario: Health and listen require Bearer and write listen.json

- **WHEN** the service starts with valid env and a client calls `GET /health` without a Bearer token
- **THEN** the response is 401, and after a successful listen `listen.json` exists beside `board-document.json` path root with only `port` and `token`

#### Scenario: Root SoT is catalog shaped

- **WHEN** a successful migrate or legacy upgrade completes
- **THEN** `board-document.json` at the data-dir root parses as a catalog with a `boards` array and is written only through the single write helper

---

### Requirement: Document routes, migrate, apply mutex, and emit

The service MUST expose:
- `GET /v1/boards`: missing file → **404** JSON with message `Board document is missing; open the board once to migrate`; present → **200** `{ boards: Array<{ slug, name, description, archived: boolean }> }` including archived entries (`archived` always boolean in the response). No emit beyond a possible legacy upgrade-on-read.
- `GET /v1/document?boardSlug=<slug>`: missing/blank `boardSlug` → **400** `boardSlug is required`; missing file → **404** with the migrate message above; unknown or archived slug → **404** `Board not found: <slug>`; success → **200** `{ slug, name, description, archived: false, board, events }` (no emit beyond possible upgrade).
- `GET /v1/cards/:id?boardSlug=<slug>`: same `boardSlug` and file/board rules; missing card → 404; else **200** show JSON with `{ id, title, description, status, comments, parents, runAttempts?, reviewSummary?, reviewReturnReason?, blockType?, blockReason?, blockRetryCount?, blockedFromReview?, triageDecomposedChildIds? }` where each parent includes `{ id, title, columnId, completionSummary?, lastCompletedRun? }` per `run-history` / `agent-board-tools`; optional keys omitted when unset; `triageDecomposedChildIds` MUST appear only when set as a non-empty string array; no emit beyond possible upgrade.
- `POST /v1/migrate`: creates the catalog **only** via exclusive create; body `{ board?: unknown, events?: unknown }` with the same empty-side rules as before, writing `{ boards: [{ slug: "default", name: "Default", description: "", board, events }] }` (empty sides → `createEmptyBoard()` + `[]`). Partial omitted-side payloads → 400, no file. Create success → single write helper + emit `kanban-flow.board-changed` `{ at: nowIso }`. Existing file → 200 no-op, no write, no emit.
- Legacy upgrade: any mutex-backed open of an existing file that is legacy `{ board, events }` (has those keys, no `boards` key) MUST rewrite once to a catalog with `default` / `Default` / `""` and emit `{ at: nowIso }` once, then continue. Invalid catalog (fails parse invariants) MUST error with no silent repair. Upgrade and all mutating handlers MUST run on one async mutex.
- `POST /v1/apply`: if document missing → 404 (`Board document is missing; open the board once to migrate`), no create, no emit. Body `{ boardSlug?: string, command: ApplyCommandWire }` where `ApplyCommandWire.type` MUST be one of exactly twenty-five values: the eighteen living card wire types (`createCard`, `updateCard`, `moveCard`, `addComment`, `addAgentComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`, `startCardSession`, `linkCardParent`, `unlinkCardParent`, `setBoardFilters`, `completeCard`, `heartbeatCard`, `requestReview`, `returnFromReview`, `blockCard`, `unblockCard`) plus `setBoardAutoDecompose`, `specifyTriageCard`, `decomposeTriageCard`, `createBoard`, `archiveBoard`, `restoreBoard`, `renameBoard`. Composite types `specifyTriageCard`, `decomposeTriageCard`, and `setBoardAutoDecompose` MUST expand to primitive `BoardCommand[]` and run through `applyBoardCommandChain` with one write helper and one emit on mutating success. Idempotent `decomposeTriageCard` with existing marker MUST return HTTP 200 with unchanged `board`/`events`, MUST NOT write or emit, and MUST include top-level `notice: 'triage_children_already_created'`.
  - Card commands: `boardSlug` REQUIRED (non-blank); missing → 400 `boardSlug is required`; unknown/archived → 404 `Board not found: <slug>`; success → 200 `{ slug, name, description, archived: false, board, events }` optionally plus `notice` when applicable for that board after writing the full catalog.
  - `createBoard`: omit top-level `boardSlug`; input exactly `{ slug, name, description }`; success → 200 identity+document of the new board with `archived: false`.
  - `archiveBoard` / `restoreBoard`: required `boardSlug`; input exactly `{}`; archive success → 200 with `archived: true`; restore success → 200 with `archived: false`.
  - `renameBoard`: required `boardSlug`; input only `name?`/`description?` (at least one); `slug` in input → 400 `Invalid apply wire`; success → 200 with `archived: false` and post-rename fields.
  - Wire MUST omit `nowIso` always and omit `id` on createCard; if either is present → 400, no write, no emit. Service injects `nowIso` and create-card `id` via deps. Living card wire shapes for complete/block/review/session remain as in prior slices. Malformed wire → 400 `Invalid apply wire`. Domain failures → 400/404 with `Error.message`. Every successful mutating apply (card or lifecycle) MUST use the single write helper and emit exactly once `kanban-flow.board-changed` with `{ at: nowIso }`. Rejected applies and idempotent decompose no-ops MUST NOT write and MUST NOT emit.

`APPLY_TYPES` MUST contain exactly the twenty-five values listed above.

#### Scenario: Missing document returns 404 and apply refuses to create

- **WHEN** `board-document.json` is absent and a client calls `GET /v1/boards`, `GET /v1/document?boardSlug=default`, or `POST /v1/apply` with `boardSlug: "default"` and a card command
- **THEN** each responds 404 with message `Board document is missing; open the board once to migrate`, apply does not create a file, and no emit occurs

#### Scenario: Show route returns triageDecomposedChildIds when set

- **WHEN** `GET /v1/cards/:id?boardSlug=default` runs for a card with `triageDecomposedChildIds: ['x','y']`
- **THEN** 200 JSON includes `triageDecomposedChildIds` equal to `['x','y']` and omits the key on cards without a marker

#### Scenario: Specify triage composite writes once with contiguous seq

- **WHEN** `POST /v1/apply` sends `specifyTriageCard` for a triage card with non-blank title
- **THEN** one catalog write occurs, appended events include `card.triage_specified` after underlying update/move with contiguous `seq`, and one `kanban-flow.board-changed` emit occurs

#### Scenario: Decompose idempotent returns notice without emit

- **WHEN** `POST /v1/apply` sends `decomposeTriageCard` kind decompose for a card that already has `triageDecomposedChildIds`
- **THEN** response is 200 with `notice: 'triage_children_already_created'`, board and events bytes are unchanged, and no `kanban-flow.board-changed` emit occurs

#### Scenario: setBoardAutoDecompose appends board event

- **WHEN** apply sends `{ type: 'setBoardAutoDecompose', input: { enabled: true } }` with valid `boardSlug`
- **THEN** board gains `autoDecompose: true`, events append `board.auto_decompose_set`, and one emit occurs

#### Scenario: Missing boardSlug checked before file existence on document

- **WHEN** `GET /v1/document` is called without `boardSlug` whether or not the file exists
- **THEN** the response is 400 `boardSlug is required` (file absence is not consulted first)

#### Scenario: Boards list includes archived flag

- **WHEN** the catalog has active `default` and archived `ops`
- **THEN** `GET /v1/boards` returns both with `archived` false and true respectively

#### Scenario: Document requires boardSlug

- **WHEN** `GET /v1/document` is called without `boardSlug` or with a blank value
- **THEN** the response is 400 `boardSlug is required`

#### Scenario: Legacy upgrade under mutex emits once

- **WHEN** two concurrent GET document requests open a legacy `{ board, events }` file
- **THEN** exactly one upgrade write and one `kanban-flow.board-changed` emit occur, and both requests then see the catalog `default` board

#### Scenario: Atomic migrate create-if-absent with empty keys

- **WHEN** two concurrent migrate POSTs send both keys omitted while the file is absent
- **THEN** exactly one exclusive create wins, the winner emits `kanban-flow.board-changed`, the loser is a no-overwrite success, and the document holds a catalog with empty `default` board and empty events

#### Scenario: Partial migrate payload is rejected

- **WHEN** migrate posts a valid parsed board and omits the `events` property entirely (or posts valid parsed events and omits `board` entirely)
- **THEN** the response is 400, no file is created, and no emit occurs

#### Scenario: Apply injects clocks and serializes writers

- **WHEN** two concurrent card apply commands run with `boardSlug: "default"` after a catalog exists
- **THEN** both complete without overlapping RMW, each successful apply emits once, and create/comment/block payloads without client `id`/`nowIso` still persist valid timestamps and ids

#### Scenario: Card apply against archived board is 404

- **WHEN** `POST /v1/apply` sends a card command with `boardSlug` of an archived board
- **THEN** the response is 404 `Board not found: <slug>` with no write and no emit

#### Scenario: CreateBoard omits top-level boardSlug

- **WHEN** apply sends `createBoard` with top-level `boardSlug` present or without `input.slug`
- **THEN** the response is 400 `Invalid apply wire` (or domain slug error when wire shape is otherwise valid but slug invalid), and no board is created when the wire is invalid

#### Scenario: Empty events candidates allow empty create

- **WHEN** migrate posts with `board` omitted and `events` equal to `null`, `[]`, or omitted entirely while the file is absent
- **THEN** the response creates the catalog with empty `default` board and empty events, emits once, and a subsequent `GET /v1/document?boardSlug=default` returns 200

#### Scenario: Complete wire accepts optional handoff object

- **WHEN** `POST /v1/apply` sends `{ boardSlug: "default", command: { type: 'completeCard', input: { id: 'a', summary: 'Done', handoff: { changedFiles: 'x' } } } }` without `nowIso`
- **THEN** apply succeeds, injects `nowIso`, persists the catalog, and emits `kanban-flow.board-changed`

#### Scenario: Complete wire rejects non-object handoff

- **WHEN** apply sends `handoff: []` or `handoff: "x"` on `completeCard` with a valid `boardSlug`
- **THEN** response is 400 `Invalid apply wire` with no write and no emit

#### Scenario: Show route returns runAttempts and parent lastCompletedRun

- **WHEN** `GET /v1/cards/:id?boardSlug=default` runs for a card with `runAttempts` and a parent with a last completed attempt
- **THEN** 200 JSON includes `runAttempts` when set and each parent's optional `lastCompletedRun` per locked rules with no top-level `handoff` on the card

#### Scenario: Block wire rejects extra keys

- **WHEN** apply sends `{ boardSlug: "default", command: { type: 'blockCard', input: { id: 'a', reason: 'x', nowIso: 't' } } }`
- **THEN** response is 400 `Invalid apply wire` with no write and no emit

#### Scenario: Show route returns optional block fields

- **WHEN** `GET /v1/cards/:id?boardSlug=default` runs for a card with `blockReason` and `blockRetryCount` set outside `blocked`
- **THEN** 200 JSON includes those keys and omits unset block keys

#### Scenario: Block domain blank reason returns exact error

- **WHEN** apply sends well-typed `blockCard` with `boardSlug: "default"` and `reason: '   '`
- **THEN** response is 400 with message `Block reason is required` and no write occurs