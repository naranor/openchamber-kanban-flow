# board-service Specification

## Purpose

Keep-running host service is the sole writer of `board-document.json`. `POST /v1/session/start` reloads the card, builds WithPin prompt, maps model, starts outside the mutex; show JSON includes pin when present. Guests reload on `kanban-flow.board-changed` after a one-shot storage migrate courier.

## Requirements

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

### Requirement: Document routes, migrate, apply mutex, and emit

The service MUST expose:
- `GET /v1/boards`: missing file → **404** JSON with message `Board document is missing; open the board once to migrate`; present → **200** `{ boards: Array<{ slug, name, description, archived: boolean }> }` including archived entries (`archived` always boolean in the response). No emit beyond a possible legacy upgrade-on-read.
- `GET /v1/document?boardSlug=<slug>`: missing/blank `boardSlug` → **400** `boardSlug is required`; missing file → **404** with the migrate message above; unknown or archived slug → **404** `Board not found: <slug>`; success → **200** `{ slug, name, description, archived: false, board, events }` (no emit beyond possible upgrade).
- `GET /v1/cards/:id?boardSlug=<slug>`: same `boardSlug` and file/board rules; missing card → 404; else **200** show JSON with `{ id, title, description, status, comments, parents, runAttempts?, reviewSummary?, workReport?, blockType?, blockReason?, blockRetryCount?, blockedFromReview?, triageDecomposedChildIds? }` where each parent includes `{ id, title, columnId, completionSummary?, lastCompletedRun? }` per `run-history` / `agent-board-tools`; optional keys omitted when unset; `triageDecomposedChildIds` MUST appear only when set as a non-empty string array; no emit beyond possible upgrade.
- `POST /v1/migrate`: creates the catalog **only** via exclusive create; body `{ board?: unknown, events?: unknown }` with the same empty-side rules as before, writing `{ boards: [{ slug: "default", name: "Default", description: "", board, events }] }` (empty sides → `createEmptyBoard()` + `[]`). Partial omitted-side payloads → 400, no file. Create success → single write helper + emit `kanban-flow.board-changed` `{ at: nowIso }`. Existing file → 200 no-op, no write, no emit.
- Legacy upgrade: any mutex-backed open of an existing file that is legacy `{ board, events }` (has those keys, no `boards` key) MUST rewrite once to a catalog with `default` / `Default` / `""` and emit `{ at: nowIso }` once, then continue. Invalid catalog (fails parse invariants) MUST error with no silent repair. Upgrade and all mutating handlers MUST run on one async mutex.
- `POST /v1/apply`: if document missing → 404 (`Board document is missing; open the board once to migrate`), no create, no emit. Body `{ boardSlug?: string, command: ApplyCommandWire }` where `ApplyCommandWire.type` MUST be one of exactly twenty-six values: the nineteen living card wire types (`createCard`, `updateCard`, `moveCard`, `addComment`, `addAgentComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`, `startCardSession`, `linkCardParent`, `unlinkCardParent`, `setBoardFilters`, `completeCard`, `heartbeatCard`, `requestReview`, `approveReview`, `rejectReview`, `blockCard`, `unblockCard`) plus `setBoardAutoDecompose`, `specifyTriageCard`, `decomposeTriageCard`, `createBoard`, `archiveBoard`, `restoreBoard`, `renameBoard`. Composite types `specifyTriageCard`, `decomposeTriageCard`, and `setBoardAutoDecompose` MUST expand to primitive `BoardCommand[]` and run through `applyBoardCommandChain` with one write helper and one emit on mutating success. Idempotent `decomposeTriageCard` with existing marker MUST return HTTP 200 with unchanged `board`/`events`, MUST NOT write or emit, and MUST include top-level `notice: 'triage_children_already_created'`.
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
- **THEN** one catalog write occurs, the card stays in `triage`, appended events include `card.triage_specified` after the update with contiguous `seq`, and one `kanban-flow.board-changed` emit occurs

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

### Requirement: Guest service client, migrate courier, and live reload

`src/ui/boardReady.ts` MUST contain zero `saveBoard(` call sites. On each surface ready cycle it MUST resolve the selected slug per `multi-board` (preference key `kanban-flow.selected-board-slug`), `GET /v1/boards`, then `GET /v1/document?boardSlug=<selected>`; on HTTP 404 for missing **file** only it MAY `storage.get` `kanban-flow.board` and `kanban-flow.events` once as a migrate courier, `POST /v1/migrate` once with body `{ board: <board raw or omitted>, events: <events raw or omitted> }` where a missing `kanban-flow.events` storage key MUST be sent as `events: []` when the board key is present, then `GET /v1/boards` and `GET /v1/document?boardSlug=` again. Migrate failure MUST surface an explicit error and Retry (re-enter ready) with no silent live `host.storage` SoT fallback. After the catalog exists, the guest MUST NOT `storage.get` or `storage.set` board/events keys for SoT (preference keys `kanban-flow.selected-board-slug` and `kanban-flow.unread-cursors` MAY still be read/written).

`applyAndSave` MUST `POST /v1/apply` with top-level `boardSlug` equal to the selected slug for card commands (lifecycle commands use the locked shapes in `multi-board` / this spec). Wire commands MUST omit guest-injected `nowIso` and omit create-card `id`. Successful card apply responses MUST be `{ slug, name, description, archived: false, board, events }` and, when `command.type === 'createCard'`, MUST additionally include top-level `cardId`. The guest MUST subscribe to `host.onServiceEvent` for topic `kanban-flow.board-changed` and reload boards + selected document with the existing load token/`current` guard, recovering selection to `default` when the prior selection is archived or missing (reload ownership remains prior slices). Slice 16 MUST NOT re-own that reload; it **adds** session live-status via `onSessions` push (plus one-shot `listSessions` when opening each subscription) and unread done/blocked badges only. After a successful guarded reload, the guest MUST resync session subscriptions and, when `surface === 'panel'`, recompute the unread badge per `live-board`.

#### Scenario: boardReady has zero saveBoard call sites

- **WHEN** `src/ui/boardReady.ts` source is scanned
- **THEN** it contains exactly zero occurrences of `saveBoard(`

#### Scenario: First ready migrates storage then loads from service

- **WHEN** a surface becomes ready, the service document is absent, and both storage keys hold a prior board and events
- **THEN** the guest posts migrate once with those payloads, loads boards and the `default` document from the service, and subsequent commands never call `storage.set` for board/events keys

#### Scenario: First ready migrates storage then loads scoped document

- **WHEN** a surface becomes ready after migrate and selects a non-default board that exists
- **THEN** document loads use `GET /v1/document?boardSlug=<selected>` and board/events keys are not used as SoT

#### Scenario: Migrate courier sends empty events when events key is missing

- **WHEN** a surface becomes ready, the service document is absent, `kanban-flow.board` holds a valid board payload, and `kanban-flow.events` is missing from storage
- **THEN** the guest `POST /v1/migrate` body includes that board and `events: []`, migrate create succeeds, and the loaded `default` document holds the board and an empty events array

#### Scenario: Service event reloads open guest boards

- **WHEN** an open guest has loaded a document and the service emits `kanban-flow.board-changed` after a plugin apply
- **THEN** the guest reloads boards and the selected board document and repaints without a full frame reload

#### Scenario: Service event triggers session resync and panel badge recompute

- **WHEN** an open panel guest receives `kanban-flow.board-changed` and the selected document reload succeeds
- **THEN** session subscriptions are resynced from the new board and the panel recomputes `setBadge` without re-owning the document reload path

#### Scenario: Session start Phase 1 and open read the service document

- **WHEN** `onStartCardSession` Phase 1 or `onOpenCardSession` runs after migrate
- **THEN** board reads use `GET /v1/document?boardSlug=<selected>` (not `host.storage` for SoT), and Phase 3 commits via `POST /v1/apply` with `boardSlug` and `startCardSession`

#### Scenario: Apply sends boardSlug

- **WHEN** `onAddComment` runs on selected board `ops`
- **THEN** `POST /v1/apply` includes `boardSlug: "ops"` and the card command wire without guest `nowIso`

#### Scenario: Create apply response includes cardId

- **WHEN** `onCreateCard` succeeds
- **THEN** the apply response includes top-level `cardId` and the guest resolves the returned board as today

### Requirement: Seq upgrade inside openCatalog

On every successful `openCatalog()` deserialize of the root file (the same mutex-backed entry used by boards, document, apply, and cards paths), if any board’s `events` fail the contiguous `seq === index + 1` predicate, the service MUST rewrite every failing board’s events to contiguous `seq = index + 1` through the sole write helper, emit `kanban-flow.board-changed` once with `{ at: <nowIso> }`, and continue the request against the upgraded catalog. When every board already satisfies the predicate, the service MUST NOT rewrite for seq. Handler responses that return events MUST return upgraded events. Guest badge cursors and unread math are NOT board SoT.

#### Scenario: Legacy events without seq upgrade once

- **WHEN** the root catalog has a board whose events omit `seq` and `GET /v1/document` runs
- **THEN** the service writes contiguous `seq` values once, emits `kanban-flow.board-changed` once, and the document response events all have valid `seq`

#### Scenario: Already contiguous seq is idempotent

- **WHEN** every board’s events already satisfy `seq === index + 1` and catalog open runs
- **THEN** no write whose sole purpose is seq renumbering occurs

#### Scenario: Migrate courier then document returns upgraded seq

- **WHEN** migrate succeeds with legacy events that omit `seq` and the guest then `GET /v1/document`
- **THEN** the document response events all have contiguous `seq` and guest deserialize succeeds

---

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

### Requirement: APPLY_TYPES includes deleteCard

`APPLY_TYPES` MUST contain exactly twenty-eight values: the prior twenty-seven plus `deleteCard`. The service MUST accept `POST /v1/apply` with `command.type === 'deleteCard'` when authorized.

#### Scenario: Apply types length is twenty-eight

- **WHEN** `APPLY_TYPES` is inspected
- **THEN** it contains exactly twenty-eight values including `deleteCard`

---

### Requirement: deleteCard guest wire rejects nowIso

Guest apply wire for `deleteCard` MUST be `{ boardSlug, command: { type: 'deleteCard', input: { id } } }` only. The service MUST reject guest-supplied `nowIso` on `deleteCard` input using the same rejection style as other guest timestamp rejects.

#### Scenario: Guest deleteCard omits nowIso

- **WHEN** a guest sends `deleteCard` with only `{ id }` in `input`
- **THEN** the service applies using server `nowIso` and persists successfully when the card exists

#### Scenario: Guest deleteCard with nowIso rejected

- **WHEN** a guest sends `deleteCard` input that includes `nowIso`
- **THEN** the service rejects the apply with the living invalid-apply-wire style and does not mutate the board

---

### Requirement: deleteCard replaces events on persist

On `deleteCard` and `deleteCards`, the service MUST call the matching domain delete with `priorEvents` and MUST set persisted `events` to `outcome.events` (REPLACE). For every other apply type the service MUST set `nextEvents = [...target.events, ...outcome.events]` (APPEND).

#### Scenario: Non-delete commands still append

- **WHEN** apply runs `moveCard` on a board with prior events length `n`
- **THEN** persisted events length is `n` plus the move delta count

#### Scenario: deleteCard replaces entire journal

- **WHEN** apply runs `deleteCard` that prunes the journal to length `m`
- **THEN** persisted `events` length equals `m` and is not concatenated with the pre-delete array

#### Scenario: deleteCards replaces entire journal

- **WHEN** apply runs `deleteCards` that prunes the journal to length `m`
- **THEN** persisted `events.length` is `m`

---

### Requirement: deleteCard response returns full events

Successful `deleteCard` HTTP responses MUST include `events` equal to the full persisted journal after replace. Guests MUST use that array for unread cursor and live merge (not a stale pre-prune snapshot).

#### Scenario: Response events match replaced journal

- **WHEN** `deleteCard` succeeds and the pruned journal has max `seq` equal to `k`
- **THEN** the response `events` array is the full journal with contiguous `seq` through `k`

### Requirement: APPLY_TYPES includes attachment commands

`APPLY_TYPES` MUST contain exactly thirty values: the prior twenty-eight (including `deleteCard`) plus `setMaxAttachmentBytes` and `removeCardAttachment`. The primary apply allowlist MUST name both new types. Domain-only helpers MUST NOT be listed unless they are living apply types.

#### Scenario: Apply types length is thirty

- **WHEN** `APPLY_TYPES` is inspected
- **THEN** it contains exactly thirty values including `setMaxAttachmentBytes` and `removeCardAttachment`

---

### Requirement: Attachment HTTP routes beside root SoT

The service MUST keep sole SoT at `$OPENCHAMBER_SERVICE_DATA_DIR/board-document.json` and MUST serve `POST /v1/attachments` and `GET /v1/attachments/:attachmentId` as specified by `card-attachments`, requiring Bearer on each. Attachment file writes and GC MUST run inside the existing `enqueue` mutex with catalog RMW. Successful mutating attachment POST MUST emit `kanban-flow.board-changed` like apply.

#### Scenario: Root SoT filename unchanged

- **WHEN** an attachment is stored
- **THEN** `board-document.json` still exists at the data-dir root and bytes are under `attachments/`

#### Scenario: Attachment POST emits board-changed

- **WHEN** POST `/v1/attachments` succeeds
- **THEN** a `kanban-flow.board-changed` service event is emitted after the catalog write

---

### Requirement: Card show JSON includes attachment absolute paths

`GET /v1/cards/:id?boardSlug=` MUST include `attachments` as an array of `{ id, name, relativePath, byteLength, absolutePath }` in card order when the card has attachments, and MUST omit the key when absent or empty. Absolute paths MUST be computed with the containment rule from `card-attachments`.

#### Scenario: Show JSON lists attachments with absolutePath

- **WHEN** a card has one attachment and GET cards is called
- **THEN** the JSON includes that attachment’s `absolutePath` and omits content bytes

---

### Requirement: setMaxAttachmentBytes and removeCardAttachment wire

Guest `setMaxAttachmentBytes` wire MUST be `{ boardSlug, command: { type: 'setMaxAttachmentBytes', input: { maxAttachmentBytes: number | null } } }` with no guest `nowIso`. Guest `removeCardAttachment` wire MUST be `{ boardSlug, command: { type: 'removeCardAttachment', input: { id, attachmentId } } }` only. Invalid wire MUST return 400 `Invalid apply wire`.

#### Scenario: removeCardAttachment rejects extra keys

- **WHEN** apply sends `removeCardAttachment` with an extra input key
- **THEN** the response is 400 `Invalid apply wire` and the board is unchanged

---

### Requirement: deleteCard triggers attachment GC

After a successful `deleteCard` catalog replace write, the service MUST run the shared attachment GC helper from `card-attachments` for the deleted card’s pre-mutate attachment ids. Optional `gcWarning` MUST NOT change the success status of the delete response.

#### Scenario: Delete card GCs orphaned files

- **WHEN** `deleteCard` removes a card whose sole-ref attachments exist on disk
- **THEN** those files are unlinked after the catalog write and the delete response remains successful

### Requirement: createCard idempotent replay early return

For `command.type === 'createCard'`, after living catalog open and boardSlug resolution (empty slug → `400` `boardSlug is required`; missing document → living 404; unknown/archived slug → `404` `Board not found: <slug>`), the service MUST reject guest-supplied `id` or `nowIso` with `400` `Invalid apply wire`. It MUST normalize `idempotencyKey`: missing, `null`, or string empty after `trim()` → absent; any other non-string → `400` `Invalid apply wire`. It MUST then enforce living blank-title and unknown-column errors before key lookup; those failures MUST leave the board and map unchanged and MUST NOT return HTTP 200.

When a present trimmed key maps to an id that exists in that board’s `tasks`, the handler MUST return HTTP 200 using `boardDocumentResponse` of the loaded entry plus top-level `cardId` equal to that mapped id, MUST NOT call `options.newId()` or `options.nowIso()`, MUST NOT call `createCard`, MUST NOT `writeDocument`, MUST NOT emit `kanban-flow.board-changed`, MUST NOT wake the dispatcher, and MUST NOT include `notice`. HTTP `events` MUST be the full catalog journal for that board, not an empty domain delta. Historical `card.created` in that journal MUST NOT re-trigger guest auto-decompose.

When the key is absent, unmapped, or maps to an id missing from `tasks` (stale), the service MUST inject `id`/`nowIso`, pass optional trimmed key into domain create, persist one catalog write on success (card and updated map in the same `BoardState`; stale entry for that key replaced by the new id; other map entries preserved), emit once, and include top-level `cardId` equal to the created id (never the stale id). Create failure (including writeDocument failure after a stale miss attempt) MUST leave the loaded map unchanged (including a stale entry). Internal `decomposeTriageCard` child creates MUST omit `idempotencyKey`. `APPLY_TYPES` length MUST remain thirty.

#### Scenario: Replay hit skips write and emit

- **WHEN** a keyed create replays against an existing mapped card
- **THEN** the response is 200 with `cardId` of that card, the document bytes are unchanged, no `kanban-flow.board-changed` is emitted, and `newId` was not called

#### Scenario: Non-string key is invalid wire

- **WHEN** create input sets `idempotencyKey` to a number
- **THEN** the response is 400 `Invalid apply wire` with no write and no emit

#### Scenario: Every create success includes cardId

- **WHEN** an unkeyed create succeeds
- **THEN** the 200 body includes top-level `cardId` equal to the new card id

#### Scenario: Stale map miss creates new id and preserves other keys

- **WHEN** the map lists `k1 → gone` and `k2 → c2`, `gone` is absent from `tasks`, and create runs with key `k1` and valid title/column
- **THEN** a new card is created, `cardId` is the new id (not `gone`), the map stores `k1 →` that new id, and `k2 → c2` remains

#### Scenario: Failed create after stale miss leaves map unchanged

- **WHEN** the map lists `k1 → gone` and `k2 → c2`, and create with key `k1` fails before a successful catalog write
- **THEN** the loaded map still has `k1 → gone` and `k2 → c2` and no new card file entry exists

---

### Requirement: Tenant fields on apply and show JSON

Service apply MUST accept optional `tenant` and `parentIds` on `createCard` input and optional `tenant` on `updateCard` and `setBoardFilters` input for the selected `boardSlug`. On non-replay create/update, a present `tenant` value that is neither `null` nor a `string` MUST return `400` with message `Invalid apply wire` before domain. A present non-array `parentIds` on non-replay create MUST likewise return `Invalid apply wire`. Keyed create replay MUST NOT validate those fields.

`GET /v1/cards/:id` show JSON MUST include `tenant` only when the card has the key and MUST omit it when absent. Entries in `parents` MUST NOT include `tenant`. Sole writer and `boardSlug` rules are unchanged.

#### Scenario: Show includes tenant when present

- **WHEN** card `c1` has `tenant: 'acme'` and `GET /v1/cards/c1` runs
- **THEN** the JSON body includes `tenant: 'acme'` and each `parents[]` object has no `tenant` key

#### Scenario: Non-string tenant on create is invalid wire

- **WHEN** non-replay createCard sends `tenant: 1`
- **THEN** the response is 400 with message `Invalid apply wire` and the board is unchanged

#### Scenario: Non-string tenant on setBoardFilters is invalid wire

- **WHEN** `setBoardFilters` sends `tenant: 1`
- **THEN** the response is 400 with message `Invalid apply wire` and the board is unchanged

Living card show JSON field lists are extended: optional `tenant` on the card object when present; `parents[]` entries stay without `tenant`.

### Requirement: Runtime pin on apply and show JSON

`createCard` / `updateCard` apply wire MUST accept optional `skills`, `model`, and `modelProvider` with the same type gates as tenant (`Invalid apply wire` for wrong types on non-replay paths). Show JSON for `GET /v1/cards/:id` MUST include each pin field only when present on the card and MUST omit them when absent. `ServiceSessionStartInput` / `createHostSessionStarter` MUST accept optional `model` and pass it to `host.sessions.start` only when set.

#### Scenario: Show JSON includes pin when present

- **WHEN** a card has `skills: ['a']`, `model: 'm'`, `modelProvider: 'p'` and `GET /v1/cards/:id` runs
- **THEN** the JSON includes those three fields and omits none of them

#### Scenario: Invalid update pin type

- **WHEN** apply `updateCard` sends `model: 1`
- **THEN** the response is `Invalid apply wire` and the board is unchanged

### Requirement: POST session start for pinned manual Start

The service MUST expose authenticated `POST /v1/session/start` with the same Bearer rules as other `/v1/*` routes. Body MUST be only `{ boardSlug, cardId }`. Missing `boardSlug` MUST return 400 `boardSlug is required`. Unknown board MUST return 404 `Board not found: …`. Under the catalog mutex the handler MUST reload the card, run `validateCardReadyToStart`, build prompt via `buildSessionStartPromptWithPin`, resolve model mapping, re-check guest title/prompt bounds and SDK model trim/max 256, then call `sessions.start` **outside** the mutex. Success MUST return `{ sessionId, directory }` (`directory` may be null). Failure / no `sessionId` MUST error to the caller without applying `startCardSession` and without opening a run attempt. Guest callers MUST NOT send prompt or model in the body. `sessions.start` MUST remain only in `src/service/**`.

#### Scenario: Session start route rebuilds from document

- **WHEN** `POST /v1/session/start` receives `{ boardSlug: 'default', cardId: 'c1' }` for a ready pinned card
- **THEN** the service rebuilds WithPin prompt and model from the stored card and calls `sessions.start` with those values

#### Scenario: Session start rejects missing boardSlug

- **WHEN** `POST /v1/session/start` omits `boardSlug`
- **THEN** the response is 400 with `boardSlug is required`

#### Scenario: Session start failure does not apply

- **WHEN** `sessions.start` fails for a pinned card via this route
- **THEN** the card remains `ready` with no new open attempt and no `startCardSession` apply

#### Scenario: Session start reloads latest pin

- **WHEN** guest Phase 1 saw `model: 'old'` and before `POST /v1/session/start` the card is updated to `model: 'new'`
- **THEN** `sessions.start` receives model derived from `new`, not `old`

#### Scenario: Session start unknown card

- **WHEN** `POST /v1/session/start` names a `cardId` absent from the board
- **THEN** the service errors with `Card not found: <cardId>` and does not call `sessions.start`

### Requirement: Goal apply types and last-reply route

`APPLY_TYPES` MUST grow from 30 to 34 by adding exactly `applyGoalJudge`, `recordGoalJudgePending`, `retryGoalContinue`, and `clearGoalJudgePending`. Continue-failure persistence MUST be service-internal and MUST NOT be an `APPLY_TYPES` entry. Service MUST implement `POST /v1/session/last-reply` with `{ boardSlug, cardId }` → `{ reply: string | null }` under the same auth as other `/v1/*` routes. `sessions.lastReply` and `sessions.send` MUST be called only from `src/service/**`. Show JSON / card payloads MUST include goal fields only when present. Service MUST NEVER call a model. `wakeModeAfterApply` MUST return `claim+stale` only for `applyGoalJudge` outcomes that block; `recordGoalJudgePending`, `clearGoalJudgePending`, `retryGoalContinue`, match, and under-budget continue MUST return no wake.

#### Scenario: Last-reply requires running session

- **WHEN** `POST /v1/session/last-reply` targets a non-running card
- **THEN** the service returns an error and does not call `sessions.lastReply`

### Requirement: APPLY_TYPES includes applySwarmTemplate

`APPLY_TYPES` MUST grow from 34 to 35 by adding exactly `applySwarmTemplate`. The service MUST accept authorized `POST /v1/apply` with `command.type === 'applySwarmTemplate'`. Structural invalid input MUST return HTTP 400 with `Invalid apply wire` and MUST NOT write. Semantic expand failures MUST return HTTP 400 with the expand error message and MUST NOT write. On mutating success the service MUST expand via `expandApplySwarmTemplate` (or the locked swarm expand helper), inject `nowIso`/`newId` for every created id and timestamp, run `applyBoardCommandChain`, perform one document write, and emit `kanban-flow.board-changed` once. `applySwarmTemplate` MUST be handled in the same composite expand branch as triage composites and MUST NOT be wired through `wireCommand`.

#### Scenario: Apply types length is thirty-five

- **WHEN** `APPLY_TYPES` is inspected
- **THEN** it contains exactly thirty-five values including `applySwarmTemplate`

#### Scenario: Structural invalid wire rejected

- **WHEN** `applySwarmTemplate` is posted with `workers` as a non-array
- **THEN** the response is HTTP 400 with `Invalid apply wire` and board bytes are unchanged

#### Scenario: Blank assignee rejects without write

- **WHEN** `applySwarmTemplate` is posted with a blank verifier `assigneeProjectId`
- **THEN** the response is HTTP 400 with `Project id is required`, board and events bytes match the pre-request snapshot, and no emit occurs

#### Scenario: Blank root title rejects without write

- **WHEN** `applySwarmTemplate` is posted with blank trimmed `rootTitle`
- **THEN** the response is HTTP 400 with `Card title is required` and no write occurs

#### Scenario: Empty workers rejects without write

- **WHEN** `applySwarmTemplate` is posted with `workers: []`
- **THEN** the response is HTTP 400 with `Swarm workers are required` and no write occurs

#### Scenario: Successful swarm one write one emit

- **WHEN** a valid `applySwarmTemplate` apply succeeds
- **THEN** exactly one document write and one `kanban-flow.board-changed` emit occur for that apply

---

### Requirement: Swarm expand command order

`expandApplySwarmTemplate` MUST produce primitives strictly in this order: (1) root `createCard` in `done` with trimmed title and no `parentIds`; (2) root `updateCard` with trimmed title, `description` = `rootDescription`, `priorityText: ''`; (3) for each worker in wire order: `createCard` in `ready` with `parentIds: [rootId]` then `setCardAssignee`; (4) verifier `createCard` in `todo` with `parentIds` = worker ids then `setCardAssignee`; (5) assembler `createCard` in `todo` with `parentIds: [verifierId]` then `setCardAssignee`; (6) `recordSwarmTemplateApplied` with those ids. Root `updateCard` MUST precede every worker `createCard`. The chain MUST NOT include `linkCardParent`.

#### Scenario: Expand ends with swarm journal command

- **WHEN** a valid swarm wire is expanded
- **THEN** the last command is `recordSwarmTemplateApplied` and earlier commands follow the locked order above

#### Scenario: Successful apply records swarm event on root

- **WHEN** a valid `applySwarmTemplate` apply succeeds
- **THEN** events include exactly one `card.swarm_template_applied` whose `cardId` is the created root id and whose `workerIds` match create order

### Requirement: Required PR checks port on service options

`createServiceApp` options MUST require `prCompletionChecks: PrCompletionChecksPort`. The service MUST NOT invent an in-app fallback port. Production entry MUST pass the unavailable adapter. The service MUST NOT declare `sourceControl` or call forge outbound.

#### Scenario: Options require the port

- **WHEN** service app options are typed for construction
- **THEN** `prCompletionChecks` is a required field

---

### Requirement: PR completion gate on done applies

When `command.type` is `completeCard`, or `moveCard` with `columnId: 'done'`, and the target card has `prCompletionContract` and/or `prBoundUrl`, the service MUST await `prCompletionChecks.readRequiredChecks` after domain eligibility prechecks and before the done-mutating write. Cards with neither field MUST skip the port. On green, the service MUST perform one document write that applies the done transition and sets `prBoundUrl` only when previously unset. On rejected or inaccessible, the service MUST write the rejection journal, emit `kanban-flow.board-changed` once, and return HTTP 400 with `{ error: reason }`.

#### Scenario: Local work skips port

- **WHEN** `completeCard` runs for a card with no PR fields
- **THEN** the checks port is not called and completion proceeds under existing rules

#### Scenario: Green complete writes once

- **WHEN** the port returns green for a contracted card
- **THEN** exactly one document write and one emit occur and the card is in `done`

#### Scenario: Inaccessible returns 400 after journal write

- **WHEN** the port returns inaccessible
- **THEN** events include `card.pr_completion_rejected`, the card column is unchanged, and the HTTP status is 400 with the inaccessible reason

---

### Requirement: PR-reject carve-out from no-write-on-400

This requirement supersedes the living clause «Rejected applies and idempotent decompose no-ops MUST NOT write and MUST NOT emit» in `Document routes, migrate, apply mutex, and emit` for one path only: when the PR completion gate records `card.pr_completion_rejected`, the service MUST write, MUST emit once, then MUST return HTTP 400. All other rejected applies and idempotent decompose no-ops MUST still MUST NOT write and MUST NOT emit.

#### Scenario: Ordinary domain reject still no write

- **WHEN** `completeCard` fails because the summary is blank
- **THEN** the document is unchanged and no emit occurs

#### Scenario: PR reject writes journal then 400

- **WHEN** the checks port rejects a contracted complete
- **THEN** a rejection event is persisted, emit occurs once, and the response status is 400

---

### Requirement: Show JSON includes PR fields when set

`GET /v1/cards/:id` show JSON MUST include `prCompletionContract` and `prBoundUrl` only when present on the card and MUST omit them when absent. Parent entries MUST NOT include PR fields.

#### Scenario: Show JSON includes contract

- **WHEN** a card has `prCompletionContract: 'acme/app'` and `GET /v1/cards/:id` runs
- **THEN** 200 JSON includes that `prCompletionContract` and omits `prBoundUrl` when unset

---

### Requirement: updateCard wire spreads PR contract

Authorized `updateCard` apply wire MUST accept optional `prCompletionContract` as `string | null` and MUST spread it into domain input. Presence of `prBoundUrl` on `updateCard` or of either PR key on `createCard` MUST return HTTP 400 `Invalid apply wire` with no write.

#### Scenario: updateCard accepts null contract

- **WHEN** `updateCard` is posted with `prCompletionContract: null`
- **THEN** the apply is structurally valid for that field and clears contract and bind when the card had them

#### Scenario: updateCard rejects prBoundUrl key

- **WHEN** `updateCard` includes `prBoundUrl`
- **THEN** the response is HTTP 400 with `Invalid apply wire`

### Requirement: APPLY_TYPES includes ensureHotspotFileCard

`APPLY_TYPES` MUST grow from 35 to 36 by adding exactly `ensureHotspotFileCard`. The service MUST accept authorized `POST /v1/apply` with `command.type === 'ensureHotspotFileCard'`.

#### Scenario: APPLY_TYPES length is 36

- **WHEN** `APPLY_TYPES` is inspected
- **THEN** it contains exactly 36 entries including `ensureHotspotFileCard`

---

### Requirement: APPLY_TYPES includes deleteCards

`APPLY_TYPES` MUST grow from 38 to 39 by adding exactly `deleteCards`. The service MUST accept authorized `POST /v1/apply` with `command.type === 'deleteCards'`.

#### Scenario: APPLY_TYPES length is 39

- **WHEN** `APPLY_TYPES` is inspected
- **THEN** it contains exactly thirty-nine values including `deleteCards`

### Requirement: APPLY_TYPES includes leaveTriageToTodo

`APPLY_TYPES` MUST include `leaveTriageToTodo` so the guest can finish specify and leave `triage`. `specifyTriageCard` alone MUST NOT leave triage. Authorized `POST /v1/apply` with `command.type === 'leaveTriageToTodo'` and input `{ id }` MUST inject `nowIso` and run the domain leave. After a successful leave the card MUST be in `ready` when every direct child is Done or Archived and `resourceWait` is absent, and MUST be in `todo` otherwise. A card not in triage MUST reject with the living domain error and MUST NOT write. Missing `triageSpecified` MUST NOT reject the leave. Missing project MUST NOT by itself place the card in `todo`.

#### Scenario: Guest leave after specify lands in todo

- **WHEN** `specifyTriageCard` succeeds then `leaveTriageToTodo` applies for the same card id, and that card has no unfinished direct children and no `resourceWait`
- **THEN** the card `columnId` is `ready` and `triageSpecified` remains true

#### Scenario: Leave without the marker succeeds

- **WHEN** `leaveTriageToTodo` applies for a card in `triage` without `triageSpecified`, and that card has no unfinished direct children and no `resourceWait`
- **THEN** the card `columnId` is `ready`

#### Scenario: Leave with an open child lands in To Do

- **WHEN** `leaveTriageToTodo` applies for a card in `triage` that has a direct child outside Done and Archived
- **THEN** the card `columnId` is `todo`

### Requirement: deleteCards guest wire

Guest apply wire for `deleteCards` MUST be `{ boardSlug, command: { type: 'deleteCards', input: { ids } } }` where `ids` is a non-empty array of strings. The service MUST reject guest-supplied `nowIso`, empty `ids`, non-array `ids`, and non-string elements with the same invalid-wire style as other apply rejects. Duplicate ids MUST be collapsed preserving first-seen order before domain apply.

#### Scenario: Guest deleteCards omits nowIso

- **WHEN** a guest sends `deleteCards` with only `{ ids: ['a', 'b'] }`
- **THEN** the service injects `nowIso` and applies the batch

#### Scenario: Empty ids rejected

- **WHEN** a guest sends `deleteCards` with `ids: []`
- **THEN** the response is 400 invalid apply wire and nothing is written

### Requirement: deleteCards atomic batch persist

On `deleteCards`, the service MUST apply one domain batch delete with `priorEvents`, set persisted `events` to `outcome.events` (REPLACE, same as `deleteCard`), write once, emit once, run attachment GC over the union of pre-mutate attachments of all removed cards, then best-effort stop sessions (see stop requirement). If any id is missing from the board before mutation, the service MUST return `Card not found: <id>` with no write (same not-found status family as single `deleteCard`).

#### Scenario: Missing id fails the whole batch

- **WHEN** `ids` includes a missing card id
- **THEN** nothing is written and the error names that id

#### Scenario: Successful batch one write one emit

- **WHEN** `deleteCards` removes two existing cards
- **THEN** exactly one catalog write and one `kanban-flow.board-changed` emit occur

### Requirement: Service stops sessions after delete

After a successful persist of `deleteCard` or `deleteCards`, the service MUST best-effort call `sessions.stop` for each distinct pre-mutate `assigneeSessionId` of the removed card(s). Stop MUST run after the catalog write. Stop failure or absent stop port MUST be logged without session content and MUST NOT change the HTTP success of the delete. Domain delete MUST NOT perform the stop.

#### Scenario: Single delete stops the card session

- **WHEN** `deleteCard` removes a card with `assigneeSessionId: 'ses-1'`
- **THEN** after persist the service calls `sessions.stop('ses-1')`

#### Scenario: Batch delete stops each session once

- **WHEN** `deleteCards` removes two cards with sessions `ses-1` and `ses-2`
- **THEN** the service calls `sessions.stop` for `ses-1` and `ses-2` once each

#### Scenario: Stop failure does not fail delete

- **WHEN** `sessions.stop` rejects after a successful delete write
- **THEN** the delete HTTP response remains success and the error is logged without session content

---

### Requirement: ensureHotspotFileCard composite wiring

Structural invalid input for `ensureHotspotFileCard` MUST return HTTP 400 with `Invalid apply wire` and MUST NOT write. The type MUST expand in the same composite branch as `applySwarmTemplate` and triage composites and MUST NOT use `wireCommand`. Idempotent title+description match MUST return HTTP 200 with `cardId` without write or emit. Mutating success MUST perform one write and one emit and include `cardId`.

#### Scenario: Idempotent hotspot file card no write

- **WHEN** `ensureHotspotFileCard` runs and a task already matches title and description to `path`
- **THEN** HTTP 200 includes `cardId`, document bytes are unchanged, and no `kanban-flow.board-changed` emit occurs

#### Scenario: Mutating success one write one emit

- **WHEN** `ensureHotspotFileCard` creates a new file card
- **THEN** exactly one document write and one emit occur and the response includes `cardId`

---

### Requirement: Card show JSON lists direct children without report bodies

`GET /v1/cards/:id?boardSlug=<slug>` MUST include `children` as an array of `{ id, title, columnId }` for every direct child from `childCardsOf` in that order when the card has at least one direct child, and MUST omit the `children` key when there are none. Each entry MUST NOT include `workReport`, `completionSummary`, `reviewSummary`, `comments`, `runAttempts`, or handoff fields. Fetching a child card by its own id MUST continue to return that child's `workReport`, `completionSummary`, `comments`, and other living show fields when set. Parent entries rules are unchanged.

#### Scenario: Parent show returns lightweight children index

- **WHEN** card `p` has direct children `c1` and `c2` and `GET /v1/cards/p?boardSlug=ops` runs
- **THEN** the body has `children` with two objects `{ id, title, columnId }` for `c1` and `c2` in `childCardsOf` order and neither object has a `workReport` or `completionSummary` key

#### Scenario: Leaf card omits children key

- **WHEN** `GET /v1/cards/:id` runs for a card with no direct children
- **THEN** the JSON body has no `children` key

### Requirement: Emit failure after durable write does not fail apply

After a successful atomic catalog write, if `emit` of `kanban-flow.board-changed` throws, the service MUST log the error, MUST still return apply success for the durable write, and MUST still schedule a claim wake when the apply type requires it.

#### Scenario: Emit throw still returns apply success after durable write

- **WHEN** the catalog write succeeds and `emit` throws
- **THEN** the apply response is still success for the durable write, the error is logged, and a claim wake is still scheduled when the apply type requires it

### Requirement: Host waits do not hold global enqueue for the full RTT

Host-facing waits used by session start, session stop, last-reply, nudge send, and session status for the waiting-input/liveness poller MUST NOT hold the global board `enqueue` mutex for the duration of the network call. Board document mutations remain serialized under enqueue/mutex.

#### Scenario: Host start wait does not block other board enqueues for the whole RTT

- **WHEN** a dispatcher claim is awaiting `sessions.start`
- **THEN** another board’s apply can proceed without waiting for that start to finish

### Requirement: Optional hostCallTimeoutMs on host waits

When `hostCallTimeoutMs` is set to a positive integer, those host waits MUST fail with an explicit timeout error after that many milliseconds. When unset, they wait without a timeout.

#### Scenario: hostCallTimeoutMs aborts a hung host call

- **WHEN** `hostCallTimeoutMs` is `50` and the host status port never resolves
- **THEN** the wait rejects with an explicit timeout error and the poller continues

### Requirement: HTTP handle and JSON parse errors return 400/500

The HTTP server entry MUST wrap `JSON.parse` of the request body and `app.handle` in try/catch so throws become an HTTP error response instead of an unhandled rejection. Invalid JSON MUST return 400 with an explicit parse error message. Unexpected handler throws MUST return 500 without leaking stack traces to the client body beyond a short safe message.

#### Scenario: Invalid JSON body returns 400

- **WHEN** a client posts a non-JSON body to an apply route
- **THEN** the response is HTTP 400 and the process does not surface an unhandled rejection

#### Scenario: Handler throw returns 500

- **WHEN** `handle` throws after headers are writable
- **THEN** the response is HTTP 500 and the request completes

### Requirement: Board setting hostCallTimeoutMs and nudgeMaxAttempts wire

Settings apply MUST accept `hostCallTimeoutMs` and `nudgeMaxAttempts` as positive integers or null clear/default per `board-dispatcher` / `board-persistence`. Show/settings JSON MUST round-trip them.

#### Scenario: Patch hostCallTimeoutMs

- **WHEN** settings apply sets `hostCallTimeoutMs: 1000`
- **THEN** the stored board has `hostCallTimeoutMs: 1000`

### Requirement: Card list route

`GET /v1/boards/:slug/cards` MUST require bearer auth, resolve the slug with the same active-board rule as `GET /v1/document` (blank is not used on this path; unknown or archived slug → `404` `Board not found: <slug>`), and return `200` `{ slug, name, columns: [{ id, title }], cards }`. `columns` MUST be `BOARD_COLUMNS`. `cards` MUST include every task in board order with `id`, `title`, and `columnId`, plus `priority` and `assigneeProjectId` only when set. The handler MUST NOT drop a card because of `assigneeSessionId`.

#### Scenario: List returns every task

- **WHEN** GET `/v1/boards/alpha/cards` runs for a board with two tasks, one of them running under a session
- **THEN** the response is `200` and `cards` has both ids

#### Scenario: Missing board is 404

- **WHEN** GET `/v1/boards/missing/cards` runs
- **THEN** the response is `404` `Board not found: missing`

### Requirement: createCard agent fields on the wire

For `createCard`, the service MUST accept optional `description` (string), `priority` (number, string, or null), and `assigneeProjectId` (string or null), and optional `agentPlacement: true`. A non-string `description`, a `priority` that is not a number, string, or null, or an `assigneeProjectId` that is not a string or null MUST be `400` `Invalid apply wire` with no write. A string `priority` MUST be parsed with `parsePriority` before the domain call; a number MUST be passed through. `agentPlacement` any value other than `true` MUST be `400` `Invalid apply wire`. The domain result, including agent rejection messages, MUST be the HTTP `400` `error` and MUST NOT write.

#### Scenario: Agent ready without project does not write

- **WHEN** apply `createCard` sends `agentPlacement: true`, `columnId` `ready`, and no project
- **THEN** the response is `400` `Project is required to create a ready card` and the document is unchanged

#### Scenario: String priority is parsed

- **WHEN** apply `createCard` sends `priority` `" 4 "` and `columnId` `todo`
- **THEN** the stored card `priority` is `4`

### Requirement: Project catalog HTTP routes

`POST /v1/project-catalog` and `GET /v1/projects` MUST use the same bearer auth as `/v1/apply`. Their bodies and status codes MUST follow `agent-project-catalog`. They MUST NOT take the apply mutex in a way that persists the board. They MUST NOT emit `kanban-flow.board-changed`.

#### Scenario: Catalog post does not emit a board change

- **WHEN** POST `/v1/project-catalog` publishes one project
- **THEN** the response is success, GET `/v1/projects` returns that project, and `kanban-flow.board-changed` is not emitted

### Requirement: Show JSON includes priority and project

`GET /v1/cards/:id` JSON MUST include `priority` when the card has that key and `assigneeProjectId` when the card has that key, and MUST omit each when absent. It MUST NOT add either key as `null`.

#### Scenario: Card JSON omits unset priority

- **WHEN** GET card runs for a card with no `priority` and no `assigneeProjectId`
- **THEN** the JSON has neither key

#### Scenario: Card JSON includes both when set

- **WHEN** GET card runs for a card with `priority` `1` and `assigneeProjectId` `p1`
- **THEN** the JSON has `priority` `1` and `assigneeProjectId` `p1`

### Requirement: Triage agent session is not a model call

The service and plugin MUST NOT call a model and MUST NOT import `src/host/generate.ts` for triage dispatch. Triage work MUST start only through the dispatcher `sessions.start` path. Manual guest Specify and Decompose MAY still call `host.generate` from `src/ui` and `src/host/generate.ts`.

#### Scenario: Service bundle does not generate for triage

- **WHEN** the built `service/main.js` and `plugin/index.js` are scanned
- **THEN** neither file imports `src/host/generate.ts` or calls a model API

### Requirement: Triage column session events retry instead of review

Terminal session events MUST match only the still-attached Triage claim. They MUST NOT request review. Clear the active session and pending flag. An ordinary `turn-failed` MUST retain its failure reason and follow the unified dispatcher policy. A `turn-finished` without a committed decision MUST report `Triage agent ended without a decision` without incrementing the failure counter or automatically replaying the unchanged claim. It MUST NOT be mistaken for a successful split. Only fresh eligible work may start on a later wake. Question and permission events on Triage remain outside the Running awaiting-input flow.

#### Scenario: Late host event

- **WHEN** the old Triage session reports termination after a successful repair or another attachment
- **THEN** the committed outcome and any newer claim remain unchanged

#### Scenario: Turn finished on a triage card stores the error

- **WHEN** a Triage session ends without a terminal decision
- **THEN** the error is visible, no worker or review is started and another tick does not launch the same claim again

#### Scenario: Turn finished does not request review

- **WHEN** a Triage session finishes unexpectedly
- **THEN** the service emits no `requestReview` command

#### Scenario: Triage turn-failed at the limit blocks

- **WHEN** an ordinary failed Triage turn exhausts the configured failure limit
- **THEN** the card parks in Blocked with no attached Triage session

### Requirement: Successful triage composite clears the agent session

Mutating `kind: 'decompose'`, terminal `kind: 'repair'` and a terminal Triage block MUST clear the pending flag, error and assignment, commit before best-effort stop, and preserve the result if stop fails. Only stop the previous attached session. Preliminary `specifyTriageCard` and `kind: 'specify'` MUST keep the session and Triage placement. A replay or `triage_children_already_created` notice MUST NOT write or stop any session.

#### Scenario: Decompose clears the triage session

- **WHEN** an attached Triage agent commits a fresh graph
- **THEN** the attachment clears and the service stops that session after commit

#### Scenario: Specify does not stop the triage session

- **WHEN** the agent corrects a brief provisionally and then finalizes the existing links
- **THEN** the preliminary write retains the session and the committed terminal write clears it without requiring a child

#### Scenario: Replay does not create children or stop a session

- **WHEN** a delivered command is replayed while a later session is attached
- **THEN** neither the graph nor the new session is affected

### Requirement: Service start sweeps gone sessions

`listen` MUST pass the host `sessions.status` port into the service. On service start, before startup claim passes, the service MUST call that port for every `running` card with `assigneeSessionId` on each non-archived board, including `goal === true`. HTTP 404 MUST reclaim that card per `board-dispatcher`. Any other result or rejection MUST leave the card in place. The sweep MUST run even when `waitingInputPollSeconds` is unset. A service handle constructed without the port MUST NOT call status and MUST NOT mark a session gone. The service MUST NOT declare `contributes.schedule`.

#### Scenario: Startup 404 returns the card to ready before claim

- **WHEN** the service starts with a `running` card whose status port rejects with `ServiceHostError.status === 404`, `dispatchFailureLimit` unset, and `maxConcurrentRunning` set
- **THEN** a claim pass starts that card and it ends `running` with a new session id

#### Scenario: Unset poll interval still sweeps on start

- **WHEN** `waitingInputPollSeconds` is unset and a `running` card's status is HTTP 404 at service start
- **THEN** the card is reclaimed without arming a timer

### Requirement: Poller tick is the only periodic claim wake

`src/service/main.ts` MUST wire the waiting-input poller so each tick enqueues one dispatcher claim pass for that slug. The poller module MUST remain the only timer. `src/service/app.ts` MUST NOT contain `setTimeout` or `setInterval`.

#### Scenario: One tick enqueues one claim pass

- **WHEN** `waitingInputPollSeconds` is set and the poller fires once for a board
- **THEN** one claim pass is enqueued for that slug and no second timer is created

### Requirement: Origin turns are sent once per event

Scan after catalog changes and on load. For a subscribed root, `card.completed` and its corresponding move to Done MUST produce one send; a direct move to Done without completion also produces one. Child completion MUST NOT send. A new `card.blocked` or `card.awaiting_input` on the root or a transitive descendant MUST produce one send to its origin. A Triage restatement of the same unresolved occurrence MUST be recorded without starting another origin turn. A fresh occurrence MUST remain deliverable even with identical wording. A dispatcher park MUST NOT generate an extra turn.

Preserve `Kanban root <cardId> is done.` with optional completion summary and attachment paths, and `Kanban card <cardId> is blocked.` with `Reason: <reason>` or `Reason: awaiting input (<kind>)`. When the `card.awaiting_input` event carries `questionText`, the prompt MUST append a third line `Question: <questionText>` with that string unchanged. When `questionText` is absent, the prompt MUST stay the two-line awaiting-input text. Prompts beyond the SDK's `GUEST_ATTACH_TEXT_MAX` MUST NOT be sent or claimed. Persist `originDeliveredSeqs` before sending, including paired move events, and retain claims after send errors. Recovery occurrence identity MUST remain stable across restarts and event renumbering.

#### Scenario: Blocked sends one turn with the reason

- **WHEN** a new unresolved cause first blocks an origin-linked card
- **THEN** the origin receives a single turn with that cause

#### Scenario: Exhausted park is one blocked turn

- **WHEN** an exhausted park produces both block and exhaustion events
- **THEN** only one Blocked turn is sent for the obstacle

#### Scenario: Restart does not repeat a claimed seq

- **WHEN** Triage confirms the same unresolved occurrence and the service reloads the catalog
- **THEN** the original block and its explanation remain visible with no further `sessions.send` for the occurrence

#### Scenario: A different attempt hits the same problem

- **WHEN** a new worker attempt reports the same text as a previously delivered block
- **THEN** that new occurrence is notified once rather than suppressed by text matching

#### Scenario: Root done sends one turn

- **WHEN** the root has a completion, a corresponding move and attachments
- **THEN** one prompt includes the summary and paths and reloading does not repeat it

#### Scenario: Question text is included in the origin turn

- **WHEN** an origin-linked card gets `card.awaiting_input` with `awaitingInput` `question` and `questionText` `Need a port map`
- **THEN** the origin prompt is `Kanban card <cardId> is blocked.\nReason: awaiting input (question)\nQuestion: Need a port map`

#### Scenario: Awaiting input without question text keeps the old prompt

- **WHEN** an origin-linked card gets `card.awaiting_input` with `awaitingInput` `question` and no `questionText`
- **THEN** the origin prompt is `Kanban card <cardId> is blocked.\nReason: awaiting input (question)`

### Requirement: APPLY_TYPES includes applyAutonomyProfile

`APPLY_TYPES` MUST include `applyAutonomyProfile`. Authorized `POST /v1/apply` with `command.type === 'applyAutonomyProfile'` and input `{ nowIso: string }` MUST persist the autonomy profile fields on the target board and MUST NOT require or accept `defaultProjectId` on that command. Invalid or missing `nowIso` MUST reject with the living apply wire error.

#### Scenario: Apply autonomy profile through the service

- **WHEN** apply sends `applyAutonomyProfile` with a valid `nowIso` on a board that omits the profile fields and omits `defaultProjectId`
- **THEN** the board stores the four `AUTONOMY_MODE_PROFILE` values, still omits `defaultProjectId`, and the apply succeeds once

### Requirement: Atomic and replayable Triage repair

The service MUST validate board, caller, active claim, observed card and affected graph under the catalog queue. Compare the expected state of each affected card and incident link set, not unrelated board activity. Stage edits and placements in memory and publish a single validated catalog update with contiguous events. Only after commit may the service emit and wake dispatch. Stale or unauthorized edits MUST fail without partial writes. Host calls MUST remain outside the mutex.

#### Scenario: Concurrent worker changes the graph

- **WHEN** a producer or one of its observed links changes between inspection and apply
- **THEN** the stale repair is refused, the concurrent change survives, and the agent must reread before editing

### Requirement: Stable repair identity

Scope a repair identity to the board, card, claim and operation. An authorized identical replay MUST return the original result including any created IDs without extra writes, emits, stops or wakes. Reuse with different inputs MUST fail. A journal position alone MUST NOT identify a recovery.

#### Scenario: Lost acknowledgement

- **WHEN** the client repeats an already committed repair after restart
- **THEN** the original receipt is returned without recreating work, even though the claim has ended

### Requirement: Resource acquisition is a serialized worker operation

Authenticated `POST /v1/locks/acquire` MUST accept the board slug, caller session, resource and parent ID. Derive the worker from its live claim. Under the catalog queue, check ownership and persist grant or contention with the affected attempt. A contending worker MUST receive a wait result rather than apparent permission. The endpoint MUST NOT expose the full board or require a model call.

#### Scenario: Conflicting acquisition

- **WHEN** concurrent requests target a free key in the same resource namespace
- **THEN** one owner is committed and the competing worker is parked without a window for a second grant

### Requirement: Manual triage run route starts a session without a model call

The service MUST expose authenticated `POST /v1/triage/run` with the same Bearer rules as other `/v1/*` routes. Body MUST be only `{ boardSlug, cardId, mode }`. `mode` MUST be exactly `specify` or `decompose`. Missing `boardSlug` MUST return 400 `boardSlug is required`. Unknown or archived board MUST return 404 `Board not found: <slug>`. Any other body shape MUST return 400 `Invalid apply wire`. The target MUST exist and MUST have `columnId === 'triage'`; otherwise the service MUST reject with `Card is not in triage: <id>` or `Card not found: <id>` and MUST NOT start a session. If the card already has `triageAgentPending === true` or `assigneeSessionId`, the service MUST reject with `Triage is already running: <id>` and MUST NOT start a second session. The service MUST resolve project as the living triage claim does and MUST fail with `Project is required to start` when neither assignment nor `defaultProjectId` exists. Unset `maxConcurrentRunning` MUST NOT by itself reject this manual route. Under the catalog mutex the handler MUST set `triageAgentPending`, clear `triageAgentError`, keep `columnId` `triage`, then call `sessions.start` outside the mutex. `mode` `decompose` MUST use `buildTriageAgentPrompt`. `mode` `specify` MUST use that prompt plus an instruction that this run MUST NOT create children and MUST finish by clarifying the same card. The service MUST NEVER call a model. Success MUST return the board document after pending or attach. Start failure MUST follow living triage start-failure rules and MUST surface the diagnostic to the caller. Guest callers MUST NOT send prompt or model.

#### Scenario: Specify run sets pending and starts a session

- **WHEN** `POST /v1/triage/run` sends `{ boardSlug: 'default', cardId: 't', mode: 'specify' }` for a triage card with project `p1`
- **THEN** the card stays in `triage`, a session is started, and the service does not call a model

#### Scenario: Unset cap still allows a manual run

- **WHEN** `maxConcurrentRunning` is unset and the same valid specify body is posted
- **THEN** the manual run still starts and automatic claim remains off

#### Scenario: Second run while pending is rejected

- **WHEN** card `t` already has `triageAgentPending` true and `/v1/triage/run` is posted again
- **THEN** the response is 400 `Triage is already running: t` and no second session starts

#### Scenario: Non-triage card is rejected

- **WHEN** `/v1/triage/run` names a `todo` card
- **THEN** the response is 400 `Card is not in triage: <id>` and no session starts
