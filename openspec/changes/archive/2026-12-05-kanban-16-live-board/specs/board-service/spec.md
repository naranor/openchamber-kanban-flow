## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Guest service client, migrate courier, and live reload

`src/ui/boardReady.ts` MUST contain zero `saveBoard(` call sites. On each surface ready cycle it MUST resolve the selected slug per `multi-board` (preference key `kanban-flow.selected-board-slug`), `GET /v1/boards`, then `GET /v1/document?boardSlug=<selected>`; on HTTP 404 for missing **file** only it MAY `storage.get` `kanban-flow.board` and `kanban-flow.events` once as a migrate courier, `POST /v1/migrate` once with body `{ board: <board raw or omitted>, events: <events raw or omitted> }` where a missing `kanban-flow.events` storage key MUST be sent as `events: []` when the board key is present, then `GET /v1/boards` and `GET /v1/document?boardSlug=` again. Migrate failure MUST surface an explicit error and Retry (re-enter ready) with no silent live `host.storage` SoT fallback. After the catalog exists, the guest MUST NOT `storage.get` or `storage.set` board/events keys for SoT (preference keys `kanban-flow.selected-board-slug` and `kanban-flow.unread-cursors` MAY still be read/written).

`applyAndSave` MUST `POST /v1/apply` with top-level `boardSlug` equal to the selected slug for card commands (lifecycle commands use the locked shapes in `multi-board` / this spec). Wire commands MUST omit guest-injected `nowIso` and omit create-card `id`. Successful card apply responses MUST be `{ slug, name, description, archived: false, board, events }`. The guest MUST subscribe to `host.onServiceEvent` for topic `kanban-flow.board-changed` and reload boards + selected document with the existing load token/`current` guard, recovering selection to `default` when the prior selection is archived or missing (reload ownership remains prior slices). Slice 16 MUST NOT re-own that reload; it **adds** session live-status via `onSessions` push (plus one-shot `listSessions` when opening each subscription) and unread done/blocked badges only. After a successful guarded reload, the guest MUST resync session subscriptions and, when `surface === 'panel'`, recompute the unread badge per `live-board`.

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
