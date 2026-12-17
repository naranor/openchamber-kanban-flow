## Why

The board is still one anonymous document: humans cannot create a second named board, archive one without deleting it, or keep an independent selection per client. Queue entry 15 requires a header switcher with create/archive/restore, immutable slugs, a permanent non-archivable `default` board, no cross-board card links, and per-client selection — while slice 11’s sole-writer `board-document.json` at the data-dir root and per-board `userLabel` stay intact. Without this slice, later work (attachments, tenant, dispatcher caps per board) has no board identity to hang on.

## What Changes

**Multi-board catalog SoT**
- From: Root `$OPENCHAMBER_SERVICE_DATA_DIR/board-document.json` is `{ board, events }` for a single unnamed board; document/apply/show are unscoped; living specs still describe that single-board envelope as live SoT (guest keys only as migrate courier after slice 11).
- To: Same root filename holds `{ boards: [{ slug, name, description, archived?, board, events }] }` (`archived` stored only as `true`, omitted when active). Legacy `{ board, events }` upgrades in place on first successful read to slug `default` / name `Default` / description `""`. `GET /v1/boards` lists metadata. Card document/show/apply require `boardSlug`; unknown or **archived** board → 404 for card ops (archived readable only via `restoreBoard`). Live SoT remains the catalog file; `kanban-flow.board` / `kanban-flow.events` stay migrate-courier only.
- Reason: Queue 15 + slice-11 note that 15/20 keep `board-document.json` at data-dir root.
- Impact: Breaking wire; `board-service` / persistence deltas replace single-board live schema.

**Board lifecycle and header UI**
- From: No board identity, switcher, or create/archive/restore.
- To: APPLY_TYPES 18→22: `createBoard` wire `{ command: { type:'createBoard', input:{ slug, name, description } } }` (**omit** top-level `boardSlug`); `archiveBoard` / `restoreBoard` `{ boardSlug, command:{ type, input:{} } }`; `renameBoard` `{ boardSlug, command:{ type:'renameBoard', input:{ name? , description? } } }` with at least one of name/description, **no** `slug` key (slug immutable; slug in rename input → `Invalid apply wire`). Events on the affected board’s log: `board.created` `{ slug, name, description, timestamp }`, `board.archived` / `board.restored` `{ slug, timestamp }`, `board.renamed` `{ slug, name, description, timestamp }`; rejected lifecycle → no write, no emit. Header on panel/page: active-board switcher, create, archive (not for `default`), restore for archived. Per-client preference `kanban-flow.selected-board-slug`; absent/blank/unknown/archived → select and persist `default` (including when another client archives the current selection on reload). Zero `saveBoard(` in `boardReady`.
- Reason: Queue 15 visible behavior on both surfaces.
- Impact: UI, service, catalog helpers, tests; rebuild panel/service/plugin bundles.

**Agent and card-command scoping**
- From: Ten plugin tools and card apply assume one document; parent lookup is global to that document.
- To: Every card tool requires `boardSlug` (missing/blank → tool error, **no** fallback to `default`); apply/show use top-level/`?boardSlug=`. `linkCardParent` resolves parents **only** inside the targeted board’s tasks; a parent id that exists only on another board is missing → same reject as unknown parent, no write, no emit.
- Reason: Queue 15 isolation + no implicit defaults.
- Impact: Plugin schemas; all card apply wires gain board scope via `board-service` / shared apply contract.

## Capabilities

### New Capabilities
- `multi-board`: Catalog identity, slug rules, `default` permanence, create/archive/restore/rename (+ events), per-client selection preference and archive-collision recovery, header UI on panel/page, scoped parent resolution (cross-board links impossible).

### Modified Capabilities
- `board-service`: Catalog SoT; legacy upgrade-on-read; `GET /v1/boards`; required `boardSlug` on document/cards/card-apply; lifecycle wires; archived-board 404 for card ops; APPLY_TYPES 22; identity fields on success responses; single write helper for root `board-document.json` only.
- `board-persistence`: Catalog parse/serialize; legacy wrap semantics; board.* event kinds + timeline labels; BoardCommand +4; lifecycle dispatch; guest keys remain courier-only (not live SoT).
- `agent-board-tools`: Required `boardSlug` on all ten tools; show uses `GET /v1/cards/:id?boardSlug=`; apply passes `boardSlug`; no default fallback.
- `card-creation`: Replace “until multi-board” single-document wording; createCard apply requires `boardSlug`.
- `card-comments`: ADDED requirement — `userLabel`/comments scoped per selected board via `boardSlug` (living domain text kept; scoping delta only).
- `board-filters`: ADDED requirement — filters stay on each board’s `BoardState`; switch does not copy filters; `setBoardFilters` requires `boardSlug`.
- `board-columns`: ADDED requirement — header hosts board switcher; columns reflect the selected slug.
- `card-dependencies`: ADDED requirement — pickers/link/unlink resolve only selected-board cards.
- `card-editing`, `card-move`, `card-assignee`, `session-start`, `review-handoff`, `block-unblock`, `run-history`: ADDED requirement each — guest/plugin apply paths carry required `boardSlug` per `board-service` (no other behavior change).

## Impact

- `src/domain`, `src/store`, `src/service`, `src/plugin`, `src/ui`, tests; rebuild `panel/*.js`, `service/main.js`, `plugin/index.js`.
- Non-goals: board delete, slug rename, agent board-admin tools, live badges (16), dispatcher (18), attachments (20), inventing limits or silent multi-file repair, foreign dirty staging.
