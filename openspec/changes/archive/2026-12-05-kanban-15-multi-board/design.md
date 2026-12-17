## Context

Slices 1–14 deliver one Kanban document written solely by the keep-running host service into `$OPENCHAMBER_SERVICE_DATA_DIR/board-document.json` as `{ board, events }`. Guests migrate once from `host.storage` keys, then call `GET /v1/document` and `POST /v1/apply` with no `boardSlug`. Plugin tools assume that single document. `userLabel` and `filters` already live on `BoardState`.

Queue entry 15 requires multiple boards: header switcher, create, archive, restore; identity `slug` / `name` / `description`; immutable slug; permanent non-archivable `default`; no cross-board card links; per-client selection. Archived slice 11 obligates slices 15 and 20 to keep the filename `board-document.json` at the data-dir **root**. Repo rules forbid implicit defaults, silent fallbacks, and unapproved limits.

Living `board-service` / `board-persistence` still mandate eighteen apply types and the single-board envelope; this change’s deltas MUST replace those normative counts and schemas (22 apply types; catalog SoT; board.* events).

## Goals / Non-Goals

**Goals:**
- Upgrade the root SoT to a multi-board catalog inside `board-document.json` without renaming or relocating that file.
- Expose board lifecycle (create / archive / restore / rename name+description) on the service apply path with locked wires, responses, and events.
- Scope every card document/show/apply and every plugin card tool by required `boardSlug`.
- Ship header UI on panel and page with concrete switcher/create/archive/restore controls; persist per-client selection; recover to `default` when the selection is missing/archived.
- Keep guest zero `saveBoard(` in `boardReady.ts`; keep sole writer + single write helper + mutex (including legacy upgrade).
- Delta living specs so single-board unscoped contracts are replaced.

**Non-Goals:**
- Board delete; renaming slug; agent board-admin tools; splitting SoT across multiple JSON files; inventing a global “active board” in the catalog.
- Live session badges (16), triage LLM (17), dispatcher (18), bulk actions (19), attachments (20).
- Foreign dirty files; lint silencing; new manifest capabilities.

## Decisions

### 1. Catalog envelope in the root file (Alternative C)

Root schema becomes `{ boards: BoardCatalogEntry[] }` with each entry `{ slug, name, description, archived?, board, events }`. `archived` is omitted when active and stored only as `true`. Alternatives A/B (per-board files or root-as-index-only) were rejected: they split the SoT or move card state off the root file that 15/20 must keep.

Catalog parse invariants (any violation → explicit error, **no** write, **no** emit, **no** silent repair):
- Root must be a plain object with `boards` a non-empty array (after successful migrate/upgrade).
- Every entry: non-blank `slug`, trimmed non-blank `name` (store trimmed), `description` string may be `""` stored verbatim (no trim), optional `archived` only as `true` (reject `false` / other types), `board` and `events` parse with living board/event parsers.
- Slugs unique within the catalog.
- Exactly one entry with `slug === "default"`, and that entry MUST NOT have `archived: true`.
- Presence of a `boards` key that fails these rules is **not** treated as legacy and is **not** auto-repaired into a fresh `default`.

Exactly one module-local write helper still writes `board-document.json`. The whole catalog is rewritten on each successful mutate.

### 2. Legacy upgrade-on-read (single trigger, under mutex)

Any handler that opens an existing root file (GET `/v1/boards`, GET `/v1/document`, GET `/v1/cards/:id`, POST `/v1/apply`, and the post-migrate re-read path) runs the open+parse+possible-upgrade path on the **same async mutex** as migrate/apply. After taking the mutex, re-read: if the file is legacy `{ board, events }` (has `board` + `events` keys and **no** `boards` key), upgrade in place via the write helper to `{ boards: [{ slug: "default", name: "Default", description: "", board, events }] }`, emit `kanban-flow.board-changed` with body `{ at: <nowIso> }` **once**, then continue. If already a valid catalog, do not rewrite. Concurrent waiters see the catalog after the first upgrade (exactly one write/emit). Corrupt / invalid catalog → error response with parse message; no inventing `default` on bad bytes.

`POST /v1/migrate` when absent creates the catalog exclusively:
- Both board and events sides empty (same living empty-side rules: board omitted; events omitted / `null` / `[]`) → `default` + `createEmptyBoard()` + `[]`.
- Both sides present and valid → `default` with those parsed values.
- One side non-empty-candidate while the other property is omitted → 400, no file.
- Present but failing parser → 400, no file.
- Success → write helper + emit `{ at: nowIso }`.
When the file already exists → 200 no-op (no write, no emit), legacy or catalog; next mutex-backed read upgrades legacy if needed.

Semantic preservation after upgrade: `default`’s `BoardState` and `BoardEvent[]` deserialize-equal to the legacy document (not whole-file byte identity).

Missing root file on GET boards/document/cards or POST apply → **404** JSON error with message `Board document is missing; open the board once to migrate` (same living apply message; boards/document/cards use that same text). Apply never creates the file.

### 3. HTTP and apply wire

- `GET /v1/boards` → 200 `{ boards: Array<{ slug, name, description, archived: boolean }> }` (`archived` always boolean in the response; includes archived entries). No emit beyond a possible upgrade-on-read.
- `GET /v1/document?boardSlug=` / `GET /v1/cards/:id?boardSlug=` — missing/blank `boardSlug` → **400** `boardSlug is required`; unknown/archived → **404** `Board not found: <slug>`; document success → 200 `{ slug, name, description, archived: false, board, events }`.
- Card apply body `{ boardSlug, command }` for the eighteen living card types; missing/blank slug → 400 `boardSlug is required`; unknown/archived → 404 `Board not found: <slug>`; success → 200 `{ slug, name, description, archived: false, board, events }` (full catalog written).
- Lifecycle APPLY_TYPES **18→22**:
  - `createBoard`: omit top-level `boardSlug`; `{ command: { type: "createBoard", input: { slug, name, description } } }` only those input keys. Success → 200 `{ slug, name, description, archived: false, board, events }` of the **new** board.
  - `archiveBoard`: `{ boardSlug, command: { type: "archiveBoard", input: {} } }`. Success → 200 `{ slug, name, description, archived: true, board, events }` of that board.
  - `restoreBoard`: `{ boardSlug, command: { type: "restoreBoard", input: {} } }` (board may be archived). Success → 200 `{ slug, name, description, archived: false, board, events }`.
  - `renameBoard`: `{ boardSlug, command: { type: "renameBoard", input: { name?: string, description?: string } } }` — at least one of name/description; **only** those keys; `slug` in input → 400 `Invalid apply wire`. Target must be non-archived. Success → 200 `{ slug, name, description, archived: false, board, events }` with post-rename name/description.
- Errors: archive `default` → 400 `Cannot archive the default board`; duplicate slug → 400 `Board slug already exists: <slug>`; invalid slug → 400 `Invalid board slug`; blank name → 400 `Board name is required`; already archived / not archived → 400 `Board is already archived` / `Board is not archived`. Extra keys / wrong types → 400 `Invalid apply wire`. Rejected commands: no write, no emit.

### 4. Domain / store / events

Pure helpers validate slug (`^[a-z0-9][a-z0-9_-]{0,63}$`), mutate catalog entries, and append on the affected board’s `events`:
- `board.created` `{ kind: "board.created", slug, name, description, timestamp }` — first event on the new board.
- `board.archived` `{ kind: "board.archived", slug, timestamp }`
- `board.restored` `{ kind: "board.restored", slug, timestamp }`
- `board.renamed` `{ kind: "board.renamed", slug, name, description, timestamp }` — post-rename values.

Card `applyBoardCommand` unchanged on the targeted entry. Parent lookup only inside that board’s tasks (id present only on another board ≡ missing parent). Timeline labels: `Board created`, `Board archived`, `Board restored`, `Board renamed: <name>`.

### 5. Guest selection and UI (panel + page)

Preference key `kanban-flow.selected-board-slug` in guest `host.storage` (UI only; service never writes it). Absent/blank/unknown/archived → select `default` and persist. On `kanban-flow.board-changed` / ready reload, if current selection is archived/missing → same recovery to `default`.

Header (both surfaces), concrete controls:
- `select.board-switcher` — options = non-archived boards from `GET /v1/boards` (label = name, value = slug); change → persist preference + `GET /v1/document?boardSlug=` + repaint.
- `button.board-create` opens `form.board-create` with fields slug, name, description; submit → `createBoard` apply; on success select the new slug, persist, repaint; validation errors stay in the form.
- `button.board-rename` opens `form.board-rename` with name and description for the selected board; submit → `renameBoard` apply; on success keep selection and repaint identity; validation errors stay in the form.
- `button.board-archive` visible when selected slug ≠ `default`; confirm → `archiveBoard`; on success recover selection to `default`.
- `button.board-restore-open` opens `dialog.board-restore` listing archived boards from `/v1/boards`; choosing one → `restoreBoard`; on success that board becomes selected (persist + load). Empty archived list shows an explicit empty message in the dialog. Switcher options MUST exclude archived boards.

`applyAndSave` always sends selected `boardSlug` for card commands. Zero `saveBoard(` in `boardReady.ts`.

### 6. Plugin (all ten tools)

Required string `boardSlug` on: `kanban_create`, `kanban_show`, `kanban_comment`, `kanban_move`, `kanban_complete`, `kanban_heartbeat`, `kanban_request_review`, `kanban_return_from_review`, `kanban_block`, `kanban_unblock`.

- Missing/blank → tool `{ content }` names `boardSlug`, no mutate; **no** fallback to `default`.
- `kanban_show` → `GET /v1/cards/:id?boardSlug=<slug>`.
- All apply tools → `POST /v1/apply` with top-level `boardSlug` + existing command bodies.
- Unknown/archived → surface service error content, no mutate.
- No new board-admin tools.

### 7. Spec delta strategy

New capability `multi-board`. Modify `board-service`, `board-persistence`, `agent-board-tools`, and the card/filter/column capabilities in the proposal: replace eighteen-type / unscoped / single-envelope normative text with catalog + `boardSlug` + twenty-two types + board.* events.

## Risks / Trade-offs

- [Full-catalog rewrite on every apply grows cost with board count] → Accept for 15; a later change may split storage on purpose. Mutex still serializes writers.
- [Upgrade-on-read under mutex may delay GETs behind applies] → Accept; correctness over parallel dirty reads.
- [Clients that omit `boardSlug` break] → Intentional; guest and plugin updated here; raw callers get 400.
- [Archived board mid-session] → Client recovery to `default` on reload/event; other clients untouched.
- [Preference key confused with SoT] → Specs label UI-only; never used as board/events SoT.
- [Multi-entry catalog cannot losslessly roll back to legacy envelope] → Recorded; out of scope to ship a reverse tool.

## Migration Plan

1. Ship service that parses catalog, upgrades legacy under mutex, exposes `/v1/boards` and board-scoped routes.
2. First guest ready: migrate courier unchanged if file absent; if legacy file present, first mutex-backed read upgrades and emits once.
3. Guests send `boardSlug`; plugin schemas require it; header controls land on panel and page.
4. Rollback note: removing multi-board code cannot shrink a multi-entry catalog to legacy `{ board, events }` without an explicit reverse tool (not in this change).

## Open Questions

None.
