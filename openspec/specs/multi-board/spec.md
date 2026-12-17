# multi-board Specification

## Purpose

Board catalog identity (slug/name/description/archived), lifecycle commands/events, per-client selection preference, and header UI on panel and page.

## Requirements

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

Each guest surface MUST persist the selected board slug under `host.storage` key `kanban-flow.selected-board-slug` (UI preference only; MUST NOT be board SoT; the service MUST NEVER write this key). When the key is absent, blank, unknown, or names an archived board, the surface MUST select `default`, persist that value, and load `default`. Switching the switcher MUST update only that client’s preference and reload that client’s document. When a reload or `kanban-flow.board-changed` shows the current selection archived or missing, that guest MUST recover to `default` as above without changing other clients. Both panel and page MUST render a `header.board-header` with: `select.board-picker` (non-archived boards only; MUST NOT reuse class `board-switcher`, which belongs to column jump `nav.board-switcher`), `button.board-create` labeled «Create board», `button.board-rename` labeled «Rename board» when the selected board is non-archived, `button.board-archive` when selected slug is not `default`, and `button.board-restore-open` that opens `dialog.board-chrome-dialog.board-restore` listing archived boards (explicit empty message when none). Create and rename MUST open a modal `dialog.board-chrome-dialog` hosting `form.board-create` (slug, name, description) or `form.board-rename` (name and description → `renameBoard`) with titled fields, primary submit, and Cancel that closes the dialog without apply. Successful create MUST select the new board; successful archive MUST recover to `default`; successful restore MUST select the restored board; successful rename MUST keep selection and repaint identity. `src/ui/boardReady.ts` MUST contain zero `saveBoard(` call sites.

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
- **THEN** both surfaces expose `select.board-picker`, Create board / Rename board entry points that open `dialog.board-chrome-dialog`, archive (when not on `default`), and restore dialog listing that archived board

### Requirement: Active-board unread fetches without changing selection

Panel unread clear and badge recompute MUST use `GET /v1/boards` and, for each entry with `archived === false`, `GET /v1/document?boardSlug=` without writing `kanban-flow.selected-board-slug` and without treating those fetches as a board switch. Archived boards MUST remain out of unread scope. Card apply/document for the working board MUST continue to use the selected slug preference unchanged.

#### Scenario: Clear protocol leaves selection preference alone

- **WHEN** the panel clear protocol fetches documents for active boards `default` and `ops` while selection preference is `ops`
- **THEN** after clear the preference remains `ops` and the painted selected board remains `ops`

### Requirement: Triage composite applies are boardSlug-scoped

Guest `onSpecifyTriageCard`, `onDecomposeTriageCard`, and `onSetBoardAutoDecompose` handlers MUST `POST /v1/apply` with top-level `boardSlug` equal to the selected slug per living multi-board preference rules. Plugin `kanban_clarify` and `kanban_decompose` MUST include the same non-blank `boardSlug`. Composite expansion, chained primitives, marker checks, and idempotent no-ops MUST run only against the catalog entry for that slug; unknown or archived slug MUST surface `Board not found: <slug>` with no cross-board mutation.

#### Scenario: Specify on ops slug mutates only ops board

- **WHEN** selected slug is `ops` and `specifyTriageCard` applies for a triage card on `ops`
- **THEN** `default` board tasks and events remain byte-identical and only `ops` document events gain the triage chain

#### Scenario: Clarify tool rejects missing boardSlug before HTTP

- **WHEN** `kanban_clarify` runs without `boardSlug`
- **THEN** tool content names `boardSlug` and no service request is sent

### Requirement: Dispatcher passes are boardSlug scoped

Dispatcher settings, claim, stale-release, and tick MUST operate per catalog entry. Cards MUST NOT be claimed across boards. Tick without `boardSlug` MUST skip archived boards.

#### Scenario: Tick skips archived board

- **WHEN** tick runs without slug and one board is archived
- **THEN** no claim or stale mutations run against the archived entry

### Requirement: Attachment routes are boardSlug scoped

`POST /v1/attachments`, `GET /v1/attachments/:id`, `removeCardAttachment`, and attachment-aware show MUST require `boardSlug` and MUST validate that `cardId` (and attachment membership) belong to that board’s `tasks`. An attachment id present only on another board MUST 404 for the requested boardSlug/cardId pair without mutating either board. Root SoT filename MUST remain `board-document.json` at the data-dir root. GC MUST NOT unlink a file while any board in the catalog still references that attachment id.

#### Scenario: Cross-board read is forbidden

- **WHEN** GET attachment is called with boardSlug `a` and an attachment that exists only on board `b`
- **THEN** the response is 404 and both boards’ documents and files are unchanged

#### Scenario: GC respects other board refs

- **WHEN** board `a` removes its last ref to id `x` while board `b` still references `x`
- **THEN** `$DATA_DIR/attachments/x` remains on disk

### Requirement: Idempotency keys are boardSlug scoped

Create idempotency keys MUST be unique only within the board document addressed by `boardSlug`. The same trimmed key string on another non-archived board MUST create a separate card and a separate map entry. A create on board A MUST NEVER read or write board B’s `idempotencyKeys`. Cross-board living 404 rules for unknown/archived slugs remain unchanged.

#### Scenario: Same key on two boards creates two cards

- **WHEN** create with key `shared` succeeds on board `alpha`, then create with key `shared` succeeds on board `beta`
- **THEN** each board has its own card id and its own `idempotencyKeys` own entry `shared`, and neither board’s task list contains the other’s card

#### Scenario: Replay stays on one board

- **WHEN** boards `alpha` and `beta` both exist, key `shared` exists only on `alpha`, and create with `shared` runs again with `boardSlug: "alpha"`
- **THEN** the response returns `alpha`’s existing `cardId` and `beta`’s tasks and `idempotencyKeys` are byte-identical to before that replay

### Requirement: Tenant filter and labels stay board-scoped

Tenant labels and `filters.tenant` MUST live on each board’s document. Switching boards MUST load that board’s tenant filter and MUST NOT copy another board’s filter. Cards from another board MUST remain invisible. The same tenant string on two slugs MUST be independent label spaces.

#### Scenario: Tenant filter does not cross boards

- **WHEN** board `ops` has `filters.tenant: 'acme'` and the user switches to `default` with no filters
- **THEN** `default` shows the tenant select with placeholder `All tenants` and no selected value, and `ops` still stores `filters.tenant: 'acme'`

### Requirement: Runtime pin is boardSlug-scoped

Pin fields and `POST /v1/session/start` MUST apply only to the selected `boardSlug`. A card on another board with the same id or pin strings MUST NOT appear or be started via the wrong slug.

#### Scenario: Session start uses boardSlug

- **WHEN** `POST /v1/session/start` runs with `boardSlug: 'alpha'` and `cardId` that exists only on `beta`
- **THEN** the service reports card-not-found for `alpha` and does not start a session from `beta`

### Requirement: Goal loop is boardSlug scoped

All goal last-reply, apply, and judge in-flight state MUST be scoped by `boardSlug`. Only the selected board on a mounted surface MUST run catch-up/turn judge. Switching selection MUST abandon in-flight generate without late apply and MUST keep persisted pending on the prior board’s cards.

#### Scenario: Other board is not judged

- **WHEN** the selected slug is `default` and a goal card is `running` only on board `other`
- **THEN** the open surface does not call `generateText` for that other-board card

### Requirement: Swarm apply is boardSlug scoped

Guest swarm apply MUST send the selected `boardSlug`. Switching board selection while the swarm form is open MUST abandon the form without writing. While a swarm apply for slug S is in flight, switching away from S MUST NOT apply that response into another board’s renderer; returning to S MUST reload from the service (ignore stale responses when the load token advanced).

#### Scenario: Apply uses selected board slug

- **WHEN** the user submits swarm on selected board `alpha`
- **THEN** `POST /v1/apply` body includes `boardSlug: "alpha"`

#### Scenario: Switching board abandons open swarm form

- **WHEN** the swarm form is open on board `alpha` and the user selects board `beta`
- **THEN** the swarm form is abandoned without a write for `alpha`

#### Scenario: Stale swarm response ignored after switch

- **WHEN** a swarm apply for `alpha` is in flight and the user switches to `beta` before the response returns
- **THEN** the `alpha` response MUST NOT mutate the `beta` board renderer

### Requirement: PR gate scoped by boardSlug

PR contract updates and done gates MUST apply only to the board named by `boardSlug` on the apply. Cards on another board MUST remain untouched. Cross-board PR fields MUST NOT be linked.

#### Scenario: Complete on board A leaves board B unchanged

- **WHEN** a contracted complete runs for `boardSlug` A
- **THEN** board B document bytes are unchanged

### Requirement: Hotspot counts are board-scoped

Hotspot path counts, action eligibility, and `ensureHotspotFileCard` applies MUST use only the board document selected by `boardSlug` on the apply or guest session. Comments on other slugs MUST NOT affect threshold on the active board.

#### Scenario: Other board does not affect threshold

- **WHEN** board `a` has one hotspot for `src/x.ts` and board `b` has one hotspot for `src/x.ts`
- **THEN** neither board shows the action for `src/x.ts` until a second hotspot exists on that same board document

### Requirement: Board lifecycle actions share primary secondary language

Create board and Rename board dialogs MUST style Save/submit as primary and Cancel as secondary per `surface-form-chrome`. `button.board-restore-open` MUST remain available but MUST sit with Create/Rename lifecycle controls in `header.board-header` (not isolated as a far-end hero CTA). Restore dialog listing and empty message semantics MUST remain unchanged.

#### Scenario: Create dialog primary Save

- **WHEN** Create board dialog is open
- **THEN** Save is primary and Cancel is secondary

#### Scenario: Restore grouped with lifecycle

- **WHEN** the board header is painted
- **THEN** Restore board is adjacent to Create/Rename lifecycle controls rather than alone at the far trailing edge as the strongest CTA

### Requirement: Create and rename rejections stay in the dialog

When create or rename board apply rejects, the lifecycle dialog MUST stay open, MUST keep the entered drafts, and MUST show the error inside the dialog with `role="alert"`. The invalid field MUST be associated when the error names a field. The dialog MUST NOT rely on `window.alert`. Successful create and rename behavior MUST stay as in the living header requirement.

#### Scenario: Rejected create shows an in-dialog error

- **WHEN** create board apply rejects with `Slug is required`
- **THEN** the create dialog stays open, the slug draft remains, and an alert inside the dialog shows `Slug is required`

#### Scenario: Rejected rename keeps the name draft

- **WHEN** rename apply rejects
- **THEN** the rename dialog stays open with the name draft and an in-dialog alert

---

### Requirement: Archive board uses a chrome confirm

`button.board-archive` MUST open the `surface-form-chrome` confirm dialog and MUST NOT call `window.confirm`. The body MUST include the selected board name and MUST state that the board can be restored later. Cancel MUST NOT archive. Confirm MUST run the living archive command. The primary action MUST NOT use the delete destructive treatment.

#### Scenario: Archive names the board and the restore promise

- **WHEN** the user activates Archive board on a board named `Ops`
- **THEN** the confirm dialog includes `Ops` and states that the board can be restored later

#### Scenario: Cancel does not archive

- **WHEN** the user cancels that confirm
- **THEN** the board stays selected and no archive apply runs

---

### Requirement: Lifecycle drafts survive unrelated paint

Create and rename drafts MUST live in renderer state. An unrelated paint while the lifecycle dialog is open MUST keep slug, name, and description drafts. `removeBoardBody` MUST NOT blank those fields. Switching boards MUST still abandon an open swarm form per the living swarm rule and MUST abandon an open create or rename dialog without writing.

#### Scenario: Rename draft survives paint

- **WHEN** the rename name field holds unsaved text and an unrelated paint runs
- **THEN** the rename dialog stays open and the name text is unchanged

### Requirement: Page board lifecycle sits in Board actions

On the page surface, Create board, Rename board, Archive board, and Restore boards MUST be reachable from one Board actions control (dialog or menu) and MUST NOT each occupy the always-visible header row beside the board picker. The board picker MUST remain visible. Controls MUST use the shared SDK button language per surface-form-chrome.

#### Scenario: Page header hides raw lifecycle row

- **WHEN** the page header is painted for an active board
- **THEN** Create board, Rename board, and Archive board are not each always-visible siblings of the board picker and one Board actions control reaches them
