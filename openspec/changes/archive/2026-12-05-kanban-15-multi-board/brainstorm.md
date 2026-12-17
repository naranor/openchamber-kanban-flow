## Design Summary

Slice 15 (`kanban-15-multi-board`) adds multiple named boards on top of the sole-writer host service (11) and the living card/domain stack through block/unblock (14). The header gains a board switcher plus create and archive (with restore). Each board has an immutable `slug`, a mutable `name`, and a `description`. Slug rules are locked by the queue: lowercase Latin letters, digits, hyphen, underscore; must start with a letter or digit; length at most 64 characters. The board with slug `default` always exists and cannot be archived. Archiving removes a board from the switcher without deleting its document payload. Card parent/child links stay inside one board. The switcher’s selection is **per client**: changing the board on one surface must not rewrite the board another client is viewing.

It resolves every slice-15 obligation from working-tree `openspec/goals/hermes-kanban-board/queue.md` entry 15, goals `design.md` / `proposal.md` (one domain model; service sole writer from slice 11), and the archived slice-11 downstream note that slices **15** and **20** keep the filename `board-document.json` at the service data-dir **root** (no rename, no move of the SoT file into a subdirectory). `userLabel` remains a field of each board’s `BoardState` (per-board), not a global app setting. Guest writes stay on the service path only (`boardReady.ts` keeps zero `saveBoard(` call sites). No hardcodes, no silent fallbacks, no new unapproved limits.

This change **must** ship a living-spec delta for `board-service` (and related persistence/UI capabilities) that replaces the single-board `{ board, events }` SoT schema and the unscoped document/apply/show contracts with the catalog and board-scoped contracts below.

1. **Root file stays `board-document.json`**: the sole service SoT path remains `$OPENCHAMBER_SERVICE_DATA_DIR/board-document.json`. Schema upgrades from the single-board envelope `{ board, events }` to a **multi-board catalog envelope** that still lives in that one root file (see Agreed Approach). Per-board card/event payloads stay inside that file; slice 20 may still add attachment bytes under the data dir without relocating this JSON.

2. **Board identity**: each catalog entry has `slug` (immutable after create), `name` (mutable), `description` (string; mutable with name via the same meta command), `archived` (boolean; omit when active — store `true` only when archived; never persist `false`). The entry also holds that board’s `{ board: BoardState, events: BoardEvent[] }`.

3. **Always-present `default`**: after migrate or empty create, the catalog always contains slug `default` with an explicit product name `Default` and description `""` unless a later rename changes name/description. Archive of `default` is rejected. Create may not reuse an existing slug.

4. **Client selection (not global active board)**: the service does **not** store a single shared “active board”. Each guest surface holds its own selected slug. Initial / recovered selection rules are explicit (see Key Decisions). Card-scoped document read, show, and apply always carry an explicit `boardSlug`. Board-lifecycle apply uses the wire shapes below (create carries the new slug in `input.slug`, not as a pre-existing scope).

5. **Commands / routes**: add board-lifecycle apply types and board-scoped document/show/apply. Existing card commands require `boardSlug` on the wire. Plugin tools require `boardSlug` the same way. Cross-board `linkCardParent` is impossible because each apply targets one board’s task list.

## Alternatives Considered

### Alternative A: One file per board + separate index

- **Approach**: Keep `board-document.json` as the `default` board’s `{ board, events }` for backward compatibility; put other boards in `boards/<slug>.json` (or similar) and maintain a separate `boards-index.json` registry.
- **Pros**: Smaller per-write payloads for non-default boards; clear file-per-board story for operators.
- **Cons**: Splits the SoT across many files; “exactly one module-local write helper” for `board-document.json` no longer covers every board write; archive/restore must coordinate index + file; higher risk of inventing fallbacks when the index and files disagree; conflicts with the slice-11 note that 15 keeps the root document as the living board SoT filename without proliferating parallel SoT files.
- **Why not chosen**: Multiplies writers/paths and weakens the single-root-file obligation that 15/20 must preserve.

### Alternative B: Subdirectory per board; root file is only an index

- **Approach**: `board-document.json` becomes a thin registry (`slug`, `name`, `description`, `archived`); each board’s `{ board, events }` lives under `boards/<slug>/document.json`.
- **Pros**: Keeps the root filename; scales file size; attachments (20) fit naturally beside per-board folders.
- **Cons**: Moves the living card document off the root file that slice 11 called the sole SoT; migrate and the single write helper become a multi-file protocol; empty/partial folders invite silent repair logic (forbidden without an explicit contract).
- **Why not chosen**: Violates the spirit of “keep `board-document.json` at data-dir root” as the board document SoT for 15/20 — the root file would no longer hold board card state.

### Alternative C: Multi-board catalog envelope inside root `board-document.json`

- **Approach**: Upgrade the root file schema to a catalog that embeds every board’s metadata and `{ board, events }` payload. One write helper, one mutex, one migrate path that wraps legacy `{ board, events }` as slug `default`. Guests and the plugin pass an explicit `boardSlug` on every document/apply/show call. Selection is per-client, not stored as a global active pointer in the catalog.
- **Pros**: Honors the root filename obligation; preserves sole-writer + single write helper; no second SoT; `userLabel`/filters stay per `BoardState`; archive is a flag (no delete); restore is clear; cross-board links cannot appear.
- **Cons**: The whole catalog is rewritten on every apply (same class of trade-off as today’s single document). Very large multi-board installs pay that cost until a later change splits storage on purpose.
- **Why it won**: Only option that keeps one root SoT file, one writer, zero implicit multi-file repair, and matches queue 15 + slice-11 downstream notes.

## Agreed Approach

Alternative C. The service still owns one root `board-document.json`. That file becomes the multi-board catalog. Humans switch, create, archive, and restore from the header on panel and page. Agents and apply callers name `boardSlug` explicitly on card operations. The board with slug `default` is always present and never archived. Card domain rules are unchanged and run inside the selected board’s `BoardState`.

## Key Decisions

### Catalog schema

- Root JSON is `{ "boards": BoardCatalogEntry[] }`.
- Each `BoardCatalogEntry` is `{ slug: string, name: string, description: string, archived?: true, board: BoardState, events: BoardEvent[] }`.
- `archived` is omitted when the board is active; present only as `true` when archived. Never store `archived: false`.
- No second SoT filename. Exactly one module-local write helper still performs every write of `board-document.json`.

### Legacy upgrade trigger (single rule)

- On **every** successful read of an existing root file (GET document, GET boards, GET cards, POST apply, and the post-migrate re-read path), if the parsed JSON is the legacy shape `{ board, events }` (has `board` + `events`, no `boards` array), the service **upgrades in place** through the sole write helper to:
  `{ boards: [{ slug: "default", name: "Default", description: "", board: <parsed board>, events: <parsed events> }] }`
  then continues the request against the catalog. That upgrade **emits** `kanban-flow.board-changed` once.
- If the file is already a catalog (`boards` is a present array), never wrap again.
- Malformed root JSON (neither legacy nor valid catalog) → 400/500 with an explicit parse error; **no** silent repair, **no** inventing a `default` board on top of corrupt bytes.
- `POST /v1/migrate` when the file is absent creates the catalog with one `default` entry (`name: "Default"`, `description: ""`, `board` from payload or `createEmptyBoard()`, `events` from payload or `[]`) via exclusive create + emit (same empty-side rules as living migrate, adapted to write a catalog).
- `POST /v1/migrate` when the file already exists remains 200 no-op (no write, no emit), whether legacy or catalog; the next read upgrades legacy if needed.
- Semantic preservation: after upgrade, `BoardState` and `BoardEvent[]` of `default` MUST deserialize equal to the legacy document’s board/events (including optional fields the living parsers already accept). This is **not** a raw byte-identical rewrite of the whole file.

### `default` board

- Slug literal `default`; initial name literal `Default`; initial description `""`; not archived.
- Always present after any successful document create/migrate/upgrade.
- Archive of `default` → explicit error `Cannot archive the default board` (400), no write, no emit.
- Create must not reuse any existing slug → `Board slug already exists: <slug>` (400).

### Slug / name / description

- Slug validation (create only): must match `^[a-z0-9][a-z0-9_-]{0,63}$` (length 1–64). Reject otherwise with `Invalid board slug`. No rename-slug command.
- Name: required; `trim() === ''` → `Board name is required` on create and rename; store the **trimmed** name. Description stored verbatim (no trim).
- Description: string; may be `""`; required key on create (clients send `description`, possibly empty). Rename may update name and/or description (see wire).

### Archive / restore / live selection collision

- Archive sets `archived: true`, keeps entry and payloads, removes the board from the active switcher list.
- Restore omits `archived` again. Restore of a non-archived board → `Board is not archived` (400). Archive of an already-archived board → `Board is already archived` (400).
- Unknown slug on any board-scoped call → 404 `Board not found: <slug>`.
- **Card** apply/document/show against an **archived** board → 404 `Board not found: <slug>` (archived boards are not writable/readable as the working board). Lifecycle `restoreBoard` is allowed on archived slugs; `archiveBoard` is not.
- When a guest has selected board S and a reload / `kanban-flow.board-changed` / boards list shows S archived or missing: that guest switches selection to `default`, persists `kanban-flow.selected-board-slug = "default"`, loads the `default` document, and repaints. Other clients are untouched.

### Per-client selection

- Guest preference key: `kanban-flow.selected-board-slug` in `host.storage` (UI only; never board SoT; service never writes it).
- Absent, blank, unknown, or archived → select `default` and persist that value.
- Switching updates only that client’s preference and reloads that client’s document; no catalog “active board” field.

### HTTP API (exact)

- `GET /v1/boards` → 200 `{ boards: Array<{ slug, name, description, archived: boolean }> }` where `archived` is always a boolean in the response (`true`/`false`) even though storage omits false. Includes archived boards so the UI can offer restore. No emit. Missing root file → 404 (same migrate gate as today).
- `GET /v1/document?boardSlug=<slug>` → required query `boardSlug` (non-blank string). Missing/blank query → 400 `boardSlug is required`. Unknown/archived → 404 `Board not found: <slug>`. Success → 200 `{ slug, name, description, archived: false, board, events }`.
- `GET /v1/cards/:id?boardSlug=<slug>` → same `boardSlug` rules; card lookup only inside that board; 404 if board or card missing.
- `POST /v1/apply` body: `{ boardSlug?: string, command: ApplyCommandWire }`.
  - For **card** commands (the eighteen living types): `boardSlug` is **required** (non-blank); missing → 400 `boardSlug is required`; unknown/archived → 404 `Board not found: <slug>`. Success → 200 `{ slug, name, description, archived: false, board, events }` for that board (full catalog still written).
  - For **lifecycle** commands:
    - `createBoard`: **omit** top-level `boardSlug`. Body `{ command: { type: "createBoard", input: { slug, name, description } } }` only those input keys. Appends a new catalog entry with `createEmptyBoard()` + `[]` events + event `board.created`. Success → 200 `{ slug, name, description, archived: false, board, events }` of the **new** board.
    - `archiveBoard`: `{ boardSlug, command: { type: "archiveBoard", input: {} } }` — `boardSlug` required; targets that board; `input` must be empty object.
    - `restoreBoard`: `{ boardSlug, command: { type: "restoreBoard", input: {} } }` — same shape; board may be archived.
    - `renameBoard`: `{ boardSlug, command: { type: "renameBoard", input: { name?: string, description?: string } } }` — at least one of `name`/`description` required; only those keys allowed; `boardSlug` required; target must be non-archived.
  - APPLY_TYPES grows **18 → 22** with `createBoard`, `archiveBoard`, `restoreBoard`, `renameBoard`.
  - Wire still omits `nowIso` / create-card `id`; service injects clocks for lifecycle events.
  - Extra keys / wrong types → 400 `Invalid apply wire`, no write, no emit.
- Missing root document on apply/document/boards/cards → 404 with the living migrate message (apply does not create).

### Lifecycle events (on the affected board’s `events` array)

- `board.created`: `{ kind: "board.created", slug, name, description, timestamp }` — appended to the **new** board’s events as the first event when create succeeds.
- `board.archived`: `{ kind: "board.archived", slug, timestamp }` — appended to that board’s events.
- `board.restored`: `{ kind: "board.restored", slug, timestamp }` — appended to that board’s events.
- `board.renamed`: `{ kind: "board.renamed", slug, name, description, timestamp }` — appended with the post-rename name and description.
- These events are returned by `GET /v1/document` for that board like any other events. Rejected lifecycle commands emit nothing and write nothing.
- Card event kinds and append orders are unchanged and stay on their board.

### Plugin tools

- All ten existing tools add required string `boardSlug` to their input JSON Schema and pass it as query/body scope to document/apply/show. Missing/blank `boardSlug` → tool error content naming `boardSlug`, no board change. Unknown/archived slug → surface service error content, no mutate. **No** fallback to `default`.
- No new agent board-admin tools in this slice (create/archive/restore/rename are human UI + apply).

### `userLabel` / surfaces / out of scope

- `userLabel` stays on each `BoardState`; comments never read another board’s label.
- Panel and page: header switcher (active boards only), create form (slug/name/description), archive on non-`default` active board, restore entry point for archived boards (e.g. archived list/dialog). Both surfaces use the service writer; `boardReady.ts` keeps zero `saveBoard(`.
- Out of scope: live session badges (16), triage LLM (17), dispatcher (18), bulk delete (19), attachments (20), idempotent create (21), tenant filter (22), board delete, slug rename, agent board-admin tools.

## Open Questions

None. Migration trigger, wire shapes, archive/selection collision, lifecycle events, plugin `boardSlug`, and the `board-service` living-spec delta obligation are decided above.
