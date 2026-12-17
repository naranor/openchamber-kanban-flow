## ADDED Requirements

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

## MODIFIED Requirements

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
