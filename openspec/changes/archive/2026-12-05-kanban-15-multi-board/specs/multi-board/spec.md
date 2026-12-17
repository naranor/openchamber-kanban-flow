## ADDED Requirements

### Requirement: Board catalog identity and slug rules

The service catalog MUST store each board as `{ slug, name, description, archived?, board, events }` inside root `board-document.json` as `{ boards: BoardCatalogEntry[] }`. `archived` MUST be omitted when the board is active and MUST be stored only as `true` when archived (never `false`). Slug MUST match `^[a-z0-9][a-z0-9_-]{0,63}$` (length 1–64) at create and MUST be immutable afterward (no slug-rename command). Name MUST be validated with `trim() === ''` rejected as `Board name is required`; when accepted, the catalog MUST store the **trimmed** name. Description MUST be a string (MAY be `""`), MUST be present on every catalog entry, and MUST be stored **verbatim** (no trim). The catalog MUST always contain exactly one entry with `slug` equal to `default`, and that entry MUST NOT be archived. Duplicate slugs MUST be rejected. Card parent/child resolution MUST use only the targeted board’s `tasks` (an id that exists only on another board MUST be treated as missing).

#### Scenario: Valid slug and default permanence

- **WHEN** a catalog is created or upgraded and a caller attempts to archive slug `default`
- **THEN** the catalog still contains exactly one `default` entry that is not archived, and the archive call fails with `Cannot archive the default board`

#### Scenario: Invalid slug rejected

- **WHEN** `createBoard` runs with slug `Bad_Slug!` or empty slug
- **THEN** the response is 400 `Invalid board slug`, no catalog write occurs, and no emit occurs

#### Scenario: Cross-board parent id is missing

- **WHEN** `linkCardParent` runs on board `a` with `parentId` that exists only on board `b`
- **THEN** the command fails as a missing parent, neither board is written, and no emit occurs

---

### Requirement: Board lifecycle commands and events

The domain/service MUST support apply types `createBoard`, `archiveBoard`, `restoreBoard`, and `renameBoard`. `createBoard` input MUST be exactly `{ slug, name, description }` with **no** top-level `boardSlug`. Successful create MUST append a catalog entry with `createEmptyBoard()`, `events` starting with `board.created` `{ kind: "board.created", slug, name, description, timestamp }`, and return `{ slug, name, description, archived: false, board, events }`. `archiveBoard` / `restoreBoard` MUST use required top-level `boardSlug` and empty `input: {}`. Successful archive MUST set `archived: true`, append `board.archived` `{ kind, slug, timestamp }`, and return identity with `archived: true` plus that board’s `board`/`events`. Successful restore MUST omit `archived`, append `board.restored`, and return `archived: false`. `renameBoard` input MUST allow only `name` and/or `description` (at least one required); a `slug` key in input MUST yield 400 `Invalid apply wire`. Successful rename MUST append `board.renamed` `{ kind, slug, name, description, timestamp }` with post-rename values and return `archived: false`. Rejected lifecycle commands MUST write nothing and emit nothing. Card apply against an archived board MUST return 404 `Board not found: <slug>`; only `restoreBoard` MAY target an archived slug.

#### Scenario: Create board appends created event

- **WHEN** `createBoard` succeeds with slug `ops`, name `Ops`, description `d`
- **THEN** the catalog contains that entry, its first event is `board.created` with those fields, and the response `archived` is `false`

#### Scenario: Archive and restore round-trip

- **WHEN** `archiveBoard` then `restoreBoard` run for a non-default active board
- **THEN** after archive the entry has `archived: true` and a `board.archived` event, after restore `archived` is omitted in storage and the response reports `archived: false` with a `board.restored` event

#### Scenario: Rename rejects slug key

- **WHEN** `renameBoard` input includes `slug`
- **THEN** the response is 400 `Invalid apply wire` with no write and no emit

---

### Requirement: Per-client board selection and header UI

Each guest surface MUST persist the selected board slug under `host.storage` key `kanban-flow.selected-board-slug` (UI preference only; MUST NOT be board SoT; the service MUST NEVER write this key). When the key is absent, blank, unknown, or names an archived board, the surface MUST select `default`, persist that value, and load `default`. Switching the switcher MUST update only that client’s preference and reload that client’s document. When a reload or `kanban-flow.board-changed` shows the current selection archived or missing, that guest MUST recover to `default` as above without changing other clients. Both panel and page MUST render: `select.board-switcher` (non-archived boards only), `button.board-create` + `form.board-create` (slug, name, description), `button.board-rename` + `form.board-rename` (name and description for the selected non-archived board → `renameBoard`), `button.board-archive` when selected slug is not `default`, and `button.board-restore-open` + `dialog.board-restore` listing archived boards (explicit empty message when none). Successful create MUST select the new board; successful archive MUST recover to `default`; successful restore MUST select the restored board; successful rename MUST keep selection and repaint identity. `src/ui/boardReady.ts` MUST contain zero `saveBoard(` call sites.

#### Scenario: Preference falls back to default

- **WHEN** the preference key is missing or names an archived board
- **THEN** the surface persists `default`, loads the `default` document, and paints that board

#### Scenario: Switcher does not change another client

- **WHEN** client A selects board `ops` and client B remains on `default`
- **THEN** client B’s preference and painted board stay `default`

#### Scenario: Archive of current selection recovers locally

- **WHEN** client A’s selected board is archived (by A or via service event) and A reloads boards/document
- **THEN** client A persists and loads `default` while other clients keep their selections

#### Scenario: Header controls exist on panel and page

- **WHEN** either surface is ready with a catalog containing an archived non-default board
- **THEN** both surfaces expose the switcher, create form entry, rename form entry, archive (when not on `default`), and restore dialog listing that archived board
