# board-filters Specification

## Purpose

A person narrows the visible board by text search, assignee project, show-archived, and tenant (including empty «No tenant»); filters are stored on the board document and never delete cards.

## Requirements

### Requirement: Domain board filter model and projections

The domain module (`src/domain/board.ts`) and domain barrel (`src/domain/index.ts`) MUST export `BoardFilters`, `SetBoardFiltersInput`, `setBoardFilters`, `visibleColumns`, `columnTitle`, `matchesBoardFilters`, and `visibleCardsInColumn`.

`BoardFilters` MUST be `{ readonly search?: string; readonly assigneeProjectId?: string; readonly showArchived?: boolean }`, and `SetBoardFiltersInput` MUST be `{ readonly search?: string; readonly assigneeProjectId?: string | null; readonly showArchived?: boolean }`. `BoardState` MAY carry `readonly filters?: BoardFilters`, and `createEmptyBoard()` MUST continue omitting `filters`. In canonical `BoardFilters`, inactive fields MUST be omitted (`search` MUST appear only when `!== ''`, `assigneeProjectId` only when `trim() !== ''`, and `showArchived` only as `true`, never `false`).

`setBoardFilters(board, input)` MUST merge `input` onto `board.filters` as a partial patch (updating only keys where `input[key] !== undefined`, reading omitted keys from `board.filters`, and accepting `{}`), and MUST canonicalize all resulting values (e.g. `search: ''` or `showArchived: false` omitted; key order `search`, `assigneeProjectId`, `showArchived` regardless of input key order):
- `search`: `''` clears `search`; any non-empty string (including whitespace-only strings such as `'   '`) MUST be stored verbatim without trimming;
- `assigneeProjectId`: `null` clears `assigneeProjectId`; if defined as a string with `trim() === ''`, `setBoardFilters` MUST throw `Project id is required`; otherwise it MUST store the string verbatim without trimming;
- `showArchived`: `true` sets `showArchived: true`; `false` clears `showArchived`.

When no filter remains active after canonicalization, `setBoardFilters` MUST omit the `filters` key completely from the returned `BoardState` (`const { filters: _omitted, ...rest } = board; return { ...rest, columns: BOARD_COLUMNS };`), preserving `board.userLabel`, any unknown keys on `board`, and the exact `board.tasks` array reference. Otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, filters }` with `filters` keys in canonical order (`search`, `assigneeProjectId`, `showArchived`). `setBoardFilters` MUST be idempotent, MUST impose no length limit on `search` or `assigneeProjectId`, and MUST NOT mutate `board`, `board.filters`, or `input` (including when throwing).

`visibleColumns(board)` MUST return a `readonly ColumnDefinition[]` deep-equal to `BOARD_COLUMNS` (all 8 columns) when `board.filters?.showArchived === true`, and `BOARD_COLUMNS.filter((column) => column.id !== 'archived')` (the 7 columns `triage` through `done`) otherwise; reference identity to `BOARD_COLUMNS` is not required.

`columnTitle(columnId)` MUST return the `title` of the matching entry in `BOARD_COLUMNS`, and MUST throw `Unknown column: <columnId>` if `columnId` is absent.

`matchesBoardFilters(card, filters)` MUST compose three internal predicates (`matchesArchiveFilter`, `matchesSearchFilter`, `matchesAssigneeFilter`) and return `true` iff all three pass:
1. Archive predicate: `card.columnId !== 'archived' || filters?.showArchived === true`;
2. Search predicate: `filters?.search === undefined || filters.search === '' || card.title.toLowerCase().includes(filters.search.toLowerCase()) || card.description.toLowerCase().includes(filters.search.toLowerCase())` (raw Markdown `description` only; comments and priority are NOT searched; whitespace-only queries match literally);
3. Assignee predicate: `filters?.assigneeProjectId === undefined || card.assigneeProjectId === filters.assigneeProjectId`.

`visibleCardsInColumn(board, columnId)` MUST return `[]` when `columnId === 'archived' && board.filters?.showArchived !== true`, and otherwise MUST return `cardsInColumn(board, columnId).filter((card) => matchesBoardFilters(card, board.filters))`, preserving exact `cardsInColumn` sort order. `cardsInColumn` MUST stay unfiltered for invariants and non-view domain pickers. Filter preservation across `createCard`, `updateCard`, `moveCard`, `addComment`, `setUserLabel`, `setCardAssignee`, and `clearCardAssignee` is specified normatively in each respective capability specification.

#### Scenario: Set board filters patches, canonicalizes, clears, and stays immutable

- **WHEN** `setBoardFilters` sets `{ showArchived: true, assigneeProjectId: ' p1 ', search: '  Fix ' }`, patches `{ search: '' }`, then `{ assigneeProjectId: null }`, and then `{ showArchived: false }` (and in another call runs `{}` on an in-memory board carrying `{ search: '', showArchived: false }`)
- **THEN** each step preserves unmodified filter keys, keeps `'  Fix '` and `' p1 '` verbatim without trimming, serializes active keys in canonical order `search`, `assigneeProjectId`, `showArchived`, omits `search: ''` / `showArchived: false`, omits `'filters'` once all three are cleared, reuses the exact `board.tasks` array reference, preserves `userLabel`, and leaves the input board and input objects untouched

#### Scenario: Blank assignee project id throws without mutating

- **WHEN** `setBoardFilters` runs with `{ assigneeProjectId: '' }`, `{ assigneeProjectId: '   ' }`, or `{ assigneeProjectId: '\t\n' }` (or `{}` on an in-memory board whose `filters.assigneeProjectId` is `'   '`)
- **THEN** it throws `Project id is required` and leaves input objects unmutated

#### Scenario: Idempotence, empty patch, and no length limit

- **WHEN** `setBoardFilters` runs with `{}`, repeats the active values, or sets a 100000-character `search` string
- **THEN** every call succeeds without truncation and returns a valid `BoardState`

#### Scenario: Visible columns and columnTitle

- **WHEN** `visibleColumns` runs with `filters` omitted and with `{ showArchived: true }`, and `columnTitle` runs on `'archived'` and `'backlog' as ColumnId`
- **THEN** `visibleColumns` returns deep-equal arrays for the 7 columns `triage`..`done` by default and all 8 columns `BOARD_COLUMNS` when `showArchived` is `true`, and `columnTitle` returns `'Archived'` for `'archived'` and throws `Unknown column: backlog`

#### Scenario: Search matches title and raw description case-insensitively without comments

- **WHEN** cards exist with `title: 'Deploy App'`, `description: 'Uses **Markdown** token'`, and comment `'secret comment'`, and queries run for `'deploy'`, `'**markdown**'`, `'   '` (whitespace), and `'secret comment'`
- **THEN** `'deploy'` and `'**markdown**'` match, `'   '` matches only when title or raw description contains three consecutive spaces, and `'secret comment'` does not match

#### Scenario: Assignee, archive, and combined filter ordering

- **WHEN** cards `a` (`todo`, `assigneeProjectId: 'p1'`, `priority: 1`, title `'x'`), `b` (`todo`, `assigneeProjectId: 'p2'`, title `'x'`), `c` (`todo`, unassigned, title `'y'`), `e` (`todo`, `assigneeProjectId: 'p1'`, `priority: 2`, title `'x2'`), and `d` (`archived`, `assigneeProjectId: 'p1'`, title `'x'`) are queried with `{ assigneeProjectId: 'p1' }`, `{ assigneeProjectId: 'p1', showArchived: true }`, and `{ search: 'x', showArchived: true }`
- **THEN** `visibleCardsInColumn(board, 'todo')` returns `['a', 'e']` under `{ assigneeProjectId: 'p1' }`, `visibleCardsInColumn(board, 'archived')` returns `[]` when `showArchived` is unset and `['d']` under `{ assigneeProjectId: 'p1', showArchived: true }`, and `{ search: 'x', showArchived: true }` returns `['a', 'e', 'b']` in `todo` and `['d']` in `archived` preserving `cardsInColumn` sort order

---

### Requirement: Board filter command

`BoardHandlers` (in `src/ui/surfaceRenderer.ts`) MUST include `onSetBoardFilters(input: SetBoardFiltersInput): Promise<BoardState>`. In `src/ui/boardReady.ts`, `onSetBoardFilters` MUST run through the shared private `applyAndSave` helper alongside all other board commands: wait behind `tail`, reject with `Host is not ready` if `latestHost` is unset, `POST /v1/apply` with `{ type: 'setBoardFilters', input }` (delegating to `setBoardFilters(board, input)` and returning `{ board: next, events: [] }` without guest or service injecting `nowIso`), and after apply resolves, when `host === latestHost` increment the load token `current` by one (without calling `renderer.setEvents` because no events append); in every case `applyAndSave` MUST resolve `outcome.board`.

Apply reads the service-backed board state before patching filters. Repeating equal filter values or calling `onSetBoardFilters({})` MUST still call apply once and increment the load token by one. Errors (read, domain, apply/write) MUST reject without advancing the load token, MUST NOT stall subsequent queued commands, and MUST NOT append any event (`setBoardFilters` is view state). Agent tools and future dispatcher code MUST read unfiltered `board.tasks` / `cardsInColumn`, never `visibleCardsInColumn` helpers, per slice 7. Both panel and page MUST execute `onSetBoardFilters` identically. `src/ui/boardReady.ts` MUST contain exactly **zero** `saveBoard(` call sites.

#### Scenario: Filter command patches stored board once under board key

- **WHEN** the service document holds a board with `filters: { search: 'bug' }` and card `a`, `onSetBoardFilters({ assigneeProjectId: 'p1' })` runs, and then `onSetBoardFilters({})` and `onSetBoardFilters({ assigneeProjectId: 'p1' })` run
- **THEN** the first call applies once with `filters: { search: 'bug', assigneeProjectId: 'p1' }` and card `a` intact, each idempotent repeat also applies once and advances the load token, no event log entries are written, `renderer.setEvents` is not called for filter-only applies, and guest does not `storage.set` board keys after migrate

#### Scenario: Concurrent surface patches compose cleanly

- **WHEN** the panel saves `{ search: 'alpha' }` via apply, and the page then calls `onSetBoardFilters({ showArchived: true })` after reload or service event
- **THEN** the service document holds `{ search: 'alpha', showArchived: true }` without losing prior card mutations

#### Scenario: Filter command failures do not write or stall queue

- **WHEN** `onSetBoardFilters` encounters an apply rejection, `{ assigneeProjectId: '   ' }` (`Project id is required`), service write rejection, and a valid `onSetBoardFilters` or `onCreateCard` is queued immediately after
- **THEN** load token stays unchanged on failure, no successful filter apply occurs on domain failures, and the queued follow-up command succeeds

#### Scenario: Queue sharing, stale load guard, and single save site

- **WHEN** `onCreateCard('todo', 'New')` and `onSetBoardFilters({ showArchived: true })` are queued concurrently, and an earlier document reload resolves after `onSetBoardFilters` finishes
- **THEN** `onSetBoardFilters` runs in surface queue order relative to other commands on that surface, both card and filter persist in the service document (`onCreateCard` appends `card.created`; filter apply writes board only), the earlier reload calls none of `setEvents`, `renderBoard`, `renderError`, or `clear`, and `src/ui/boardReady.ts` contains exactly zero `saveBoard(` calls

### Requirement: Board filter bar DOM and sync lifecycle

`src/ui/boardFilters.ts` MUST export:
- `BoardFiltersErrors`: `{ readonly search?: string; readonly assignee?: string; readonly toggle?: string; readonly autoDecompose?: string }`
- `BoardFiltersUi`: `{ readonly searchDraft: string | undefined; readonly assigneeBusy: 'select' | 'clear' | null; readonly toggleBusy: boolean; readonly autoDecomposeBusy: boolean; readonly errors: BoardFiltersErrors }`
- `BoardFiltersCallbacks`: `{ onSearch(value: string): void; onAssignee(projectId: string): void; onClearAssignee(): void; onToggle(checked: boolean): void; onAutoDecompose(checked: boolean): void }`
- `BoardFiltersView`: `{ readonly section: HTMLElement; readonly controls: HTMLElement; readonly assigneeGroup: HTMLElement; readonly searchHandle: SearchFieldHandle; selectHandle: SelectHandle; clearHandle: ButtonHandle | null; readonly switchHandle: CheckboxHandle; readonly autoDecomposeSwitchHandle: CheckboxHandle; readonly callbacks: BoardFiltersCallbacks }`
- `mountBoardFilters(root: HTMLElement, state: BoardState, projects: ProjectsState, ui: BoardFiltersUi, callbacks: BoardFiltersCallbacks): BoardFiltersView`
- `syncBoardFilters(view: BoardFiltersView, state: BoardState, projects: ProjectsState, ui: BoardFiltersUi): void`
- `disposeBoardFilters(view: BoardFiltersView): void`

`SurfaceRenderer` MUST hold `private filterView: BoardFiltersView | null = null` outside `this.handles`. Before first `renderBoard` and after `clear()` or `renderError()`, `section.board-filters` MUST NOT exist and `this.filterView` MUST be `null` (`root.innerHTML === ''` after `clear()`). On first `paint()`, `SurfaceRenderer` MUST mount `section.board-filters` as `#root`'s first child immediately above `nav.board-switcher` and `.board-columns` (yielding `#root` child order: `section.board-filters`, `nav.board-switcher`, `div.board-columns`, optional root `section.card-move`, optional `section.card-detail`); on subsequent `paint()` calls, the body teardown (`removeBoardBody()`) MUST remove only `.board-switcher, .board-columns, .card-detail, .card-move, .board-error` (keeping `section.board-filters` mounted), preserve `.board-columns.scrollLeft`, and update `this.filterView` in place via `syncBoardFilters`, preserving the `Search` `<input>` element, focus, and caret. `paintSwitcher` MUST render one `<Title> <Count>` button per column in `visibleColumns(state)` using `visibleCardsInColumn(state, column.id).length` (7 buttons by default, 8 when `showArchived` is `true`, keeping counts aligned with filtered column headings). `clear()` (called directly and by `renderError()`) MUST dispose `this.filterView` via `disposeBoardFilters` (which disposes `searchHandle`, `selectHandle`, `clearHandle` if non-null, `switchHandle`, `autoDecomposeSwitchHandle` once and calls `view.section.remove()`) and set `this.filterView = null`. `SurfaceRenderer`'s root `keydown` `Escape` handler (`handleEscape`) MUST return early when `event.target instanceof Node && this.filterView?.section.contains(event.target) === true`, so pressing `Escape` inside an empty `Search` field (where `@openchamber/sdk`'s `mountSearchField` does not call `preventDefault()`) or on any filter control never closes an open move prompt, create form, or detail panel.

Direct children of `section.board-filters` MUST appear in order:
1. `div.board-filters-controls`:
   - `div.board-filters-search`: `@openchamber/sdk/ui` `mountSearchField` with `label: 'Search'`, `placeholder: 'Search'`, `value: ui.searchDraft ?? state.filters?.search ?? ''`, `onChange: (value) => callbacks.onSearch(value)` (calling `onSetBoardFilters({ search: value })`, staying enabled while async saves run).
   - `div.board-filters-assignee`: `@openchamber/sdk/ui` `mountSelect` with `label: 'Filter by project'`, `searchable` omitted, `options` verbatim from `projects.projects` (`{ id: p.id, label: p.name, hint: p.directory }`), `value` matching `state.filters?.assigneeProjectId` or `null`, `disabled: options.length === 0 || ui.assigneeBusy !== null`, `onChange: (projectId) => callbacks.onAssignee(projectId)` (calling `onSetBoardFilters({ assigneeProjectId: projectId })`), and `placeholder`: `'Loading projects...'` (`loading` + 0 options), `'Projects unavailable'` (`error` + 0 options), `'No projects available'` (`ready` + 0 options), `'All projects'` (>0 options + unset filter), `'Select project'` (>0 options + set filter); PLUS `@openchamber/sdk/ui` `mountButton` (`label: 'Clear project'`, `loading: ui.assigneeBusy === 'clear'`, `disabled: ui.assigneeBusy !== null`, `onClick: () => callbacks.onClearAssignee()`, calling `onSetBoardFilters({ assigneeProjectId: null })`) mounted ONLY when `state.filters?.assigneeProjectId !== undefined`. On `syncBoardFilters`: if `selectProps.disabled` and `.oc-sdk-popup` is open inside `div.board-filters-assignee`, `selectHandle` MUST be disposed and remounted in place; `Clear project` MUST be mounted/updated/disposed in place via `view.clearHandle` and kept immediately after `.oc-sdk-select`.
   - `div.board-filters-tenant`: tenant select per the tenant filter bar control requirement (after assignee, before archived).
   - `div.board-filters-archived`: `@openchamber/sdk/ui` `mountSwitch` with `label: 'Show archived'`, `checked: state.filters?.showArchived === true`, `disabled: ui.toggleBusy`, `onChange: (checked) => callbacks.onToggle(checked)` (calling `onSetBoardFilters({ showArchived: checked })`).
   - `div.board-filters-select-mode`: `button.board-select-cards` with visible label `Select cards` (or `Selecting…` while select mode is on), `type="button"`, and `aria-pressed` reflecting select mode.
2. `details.board-settings` with `summary.board-settings-summary` labeled `Board settings`, containing:
   - `div.board-filters-auto-decompose`: `@openchamber/sdk/ui` `mountSwitch` with `label: 'Auto-decompose'`, `checked: state.autoDecompose === true`, `disabled: ui.autoDecomposeBusy`, `onChange: (checked) => callbacks.onAutoDecompose(checked)` (calling `onSetBoardAutoDecompose(checked)` via `boardReady`, not `setBoardFilters`).
   - dispatcher settings strip (including Save) per the board dispatcher settings requirement.
3. `div.board-filters-assignee-current` (`textContent`: `Filtered project: <id>`): mounted only when `state.filters?.assigneeProjectId` is defined and unmatched in `projects.projects`.
4. `div.board-filters-status` (`textContent`: `'Loading projects...'`): mounted only when `projects.status === 'loading'` and `projects.projects.length > 0`.
5. `div.board-filters-host-error` (`textContent`: `projects.message`): mounted only when `projects.status === 'error'`.
6. `div.board-filters-error` (`textContent`: active non-undefined owner errors from `[search, assignee, toggle, autoDecompose]` joined with `'\n'`): mounted only when at least one owner error is defined.

`setProjects(next)` MUST return with zero DOM mutations when `projectsEqual(this.projects, next)`, and otherwise MUST call `this.refreshCardMeta()` and sync `filterView` in place whenever `this.state !== undefined && this.filterView !== null` BEFORE checking `this.detail === null`. Creating, editing, moving, commenting on, assigning, linking, or unlinking cards MUST NOT clear active filters; clearing `Search` (`Escape` or clear button or typing `''`), clicking `Clear project`, or toggling `Show archived` off MUST restore the previously visible cards without deleting any task. Dependency selectors, parent/child lists, and `N/M` child counters MUST read `board.tasks` so hidden and archived cards remain selectable and counted accurately.

#### Scenario: Filter controls, placeholders, and unmatched assignee note

- **WHEN** boards render across `loading []`, `error []`, `ready []`, `ready [p1]` (unfiltered), and `ready [p1]` with `assigneeProjectId: 'missing'`
- **THEN** `section.board-filters` mounts before `.board-columns`, `Filter by project` displays `'Loading projects...'`, `'Projects unavailable'`, `'No projects available'`, `'All projects'`, and `'Select project'` respectively, `Clear project` and `div.board-filters-assignee-current` (`'Filtered project: missing'`) appear only when `assigneeProjectId` is set / unmatched, `Show archived` reflects `showArchived === true`, and `Auto-decompose` inside `details.board-settings` reflects `autoDecompose === true`

#### Scenario: Resetting filters restores prior visible cards without deletion

- **WHEN** `Search` (including a whitespace-only query `'   '` via `Escape`) is cleared via `Escape` or `.oc-sdk-search-clear`, `Clear project` is clicked, and `Show archived` is toggled on then off
- **THEN** each reset executes `onSetBoardFilters` with `{ search: '' }`, `{ assigneeProjectId: null }`, or `{ showArchived: false }`, restores the previously visible card set and counts without altering `state.tasks`, and removes `Clear project` once cleared

#### Scenario: Toggle archived updates visible columns between seven and eight

- **WHEN** a board has cards in `todo` and `archived` and the user toggles `Show archived` on and then off
- **THEN** `.board-column` and `nav.board-switcher` button counts transition from 7 (`Triage`..`Done`) to 8 (adding `Archived` and showing archived cards/counts filtered by active search/assignee) and back to 7

#### Scenario: Escape on empty Search keeps open layers intact

- **WHEN** a move prompt, create form, or view-mode detail panel is open while `Search` is empty (`''`) and `Escape` is dispatched on the `Search` `<input>`
- **THEN** the open move prompt, create form, and detail panel remain open (while `Escape` with non-empty `Search` clears `Search` via the SDK without closing layers outside `section.board-filters`, and `Escape` outside `section.board-filters` still closes the innermost layer)

#### Scenario: No auto-clear on card creation or move

- **WHEN** an active `assigneeProjectId: 'p1'` or `search: 'alpha'` filter is set and the user creates an unassigned card `'beta'` (or moves `'alpha'` to `archived` while `showArchived` is off)
- **THEN** filters stay active, the newly created or archived card is saved in storage and omitted from visible columns/counts, and the create form closes cleanly

#### Scenario: In-place setProjects sync, zero mutation equality, outerHTML parity, and handle disposal

- **WHEN** `setProjects` delivers new projects while `detail === null`, delivers an equal `ProjectsState`, closes an open filter select popup on disable (`ready []`), and when `clear()` and `renderError()` run
- **THEN** `Filter by project` updates in place before any `detail === null` guard, equal updates emit zero `MutationObserver` mutations, `section.board-filters` `outerHTML` matches a fresh mount after `oc-sdk-select-<N>` normalization with zero duplicate note nodes, closing popup removes `.oc-sdk-popup` and keeps `Clear project` after `.oc-sdk-select`, every `BoardFiltersView` SDK handle disposes once, `window` `resize`/`scroll` listener add/remove counts stay balanced, and `clear()` leaves `root.innerHTML === ''`

#### Scenario: Dependency links and child counts read board.tasks across hidden and archived cards

- **WHEN** active filters hide card `hidden` (`search: 'shown'`) and `showArchived` is off with card `arch` in `archived`, and visible card `shown` opens in view mode
- **THEN** `Add parent` options include both `hidden` and `arch`, linking/unlinking preserves active `filters`, and if `shown` has direct children including `hidden` and `arch` (`archived`), `Children` and `span.board-card-children` count all of them (counting `arch` as closed)

#### Scenario: Auto-decompose switch follows document on sync

- **WHEN** `syncBoardFilters` runs after `renderBoard` with `autoDecompose: true` on the board
- **THEN** `div.board-filters-auto-decompose` switch is checked without remounting `section.board-filters`

---

### Requirement: Board filter async lifecycle and error isolation

Filter commands in `SurfaceRenderer` MUST track `filterGeneration` (incremented on `clear()` and `renderError()`, which also reset `searchDraft = undefined`, `searchSeq = 0`, `assigneeBusy = null`, `toggleBusy = false`, and `filterErrors = {}`). Typing in `Search` MUST guard `this.handlers !== undefined`, capture `generation`, set `searchDraft = value`, clear `filterErrors.search`, and sync `filterView` in place immediately so the input stays responsive. Typing MUST NOT call `handlers.onSetBoardFilters` on every keystroke. Persist of search MUST occur on blur of the search field and when the clear control sets search to `''` (Escape clear / clear button), using the living `onSetBoardFilters({ search: value })` path with `searchSeq` sequencing as today. No debounce timer duration is introduced in this change.

On `Search` resolve: if `generation === this.filterGeneration && seq === this.searchSeq`, `SurfaceRenderer` MUST clear `searchDraft` and `filterErrors.search`; in every resolve case (including after `clear()`/`renderError()`), it MUST call `this.renderBoard(next, handlers)`. Every `renderBoard` call MUST keep `searchDraft !== undefined` in the `Search` input until its search request resolves for the current `searchSeq`, or `clear()`/`renderError()` runs. While `searchDraft !== undefined`, the `Search` input displays `searchDraft` while columns display the last saved `state.filters?.search`. On `Search` reject: if `generation === this.filterGeneration && seq === this.searchSeq`, set `filterErrors.search` and keep `searchDraft`; older rejections MUST be ignored.

Selecting/clearing assignee and toggling `Show archived` keep the living immediate persist behavior. Resolving one filter owner MUST NOT clear errors owned by another filter owner.

#### Scenario: Search typing preserves input identity and handles out-of-order settle

- **WHEN** a user focuses `Search`, types `'a'` and `'ab'` before either settles (renderer-level test with controllable `onSetBoardFilters` promises; the production queue settles in call order), and `'ab'` (`seq = 2`) rejects with `'err'` before `'a'` (`seq = 1`) resolves (and in another run `'a'` resolves before `'ab'` resolves)
- **THEN** the `<input>` element reference, focus, and caret remain identical across every sync and repaint, `'a'` resolving after `'ab'` rejects preserves `searchDraft` `'ab'` and error `'err'` while columns show `'a'`, and `'ab'` resolving clears `searchDraft` and renders matching cards across title and raw Markdown description

#### Scenario: Unrelated repaints preserve searchDraft while clear drops it

- **WHEN** `Search` has `searchDraft: 'pending'` (in flight or errored) and an unrelated `renderBoard` load or `onCreateCard` resolves, and later `clear()` or `renderError()` runs
- **THEN** the unrelated repaint keeps `'pending'` in the `Search` input while columns reflect the saved board, and `clear()`/`renderError()` resets `searchDraft` and drops any late rejection

#### Scenario: Per-owner error isolation, blank project id rejection, and stale generation guard

- **WHEN** `Search` fails with `'search boom'`, selecting a blank-id host project `'  '` in `Filter by project` rejects with `'Project id is required'`, toggling `Show archived` succeeds, and `clear()` / `renderError()` runs before an in-flight filter settles
- **THEN** each owner (`search`, `assignee`, `toggle`) clears only its own error on new attempt or success while `div.board-filters-error` joins active errors with `'\n'`, `'Project id is required'` leaves the assignee filter untouched, a stale rejection after `clear()`/`renderError()` is ignored, and a stale resolve after `renderError()` paints the saved board over the error screen

#### Scenario: Keystrokes update draft without persisting

- **WHEN** the user types `ab` into Search without blurring
- **THEN** `searchDraft` is `ab`, columns still reflect the last saved search, and `onSetBoardFilters` has not been called for those keystrokes

#### Scenario: Blur persists search

- **WHEN** the user types `alpha` and the search input blurs
- **THEN** `onSetBoardFilters({ search: 'alpha' })` runs once for that commit

#### Scenario: Clear still persists empty search

- **WHEN** Search is cleared via Escape or the clear control
- **THEN** `onSetBoardFilters({ search: '' })` runs and visible cards restore per living reset rules

---

### Requirement: Board filter source purity

`src/ui/boardFilters.ts` MUST NOT import `src/ui/surfaceRenderer.ts` and MUST import `ProjectsState` strictly via `import type` from `../host/projects.ts`. `src/ui/surfaceRenderer.ts` MUST contain zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, or `scrollIntoView`. `src/ui/boardFilters.ts`, `src/panel.ts`, and `src/page.ts` MUST contain none of `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, or `scrollIntoView`.

#### Scenario: Both surfaces, cross-surface reload visibility, and source guards

- **WHEN** panel and page entries mount on a shared store, `Search` and `Show archived` update on panel and page reloads, and `src/ui/boardFilters.ts`, `src/ui/surfaceRenderer.ts`, `src/panel.ts`, and `src/page.ts` are inspected alongside `focus`/`scrollIntoView` spies
- **THEN** both surfaces mount identical `section.board-filters` structures, page observes panel's saved filters on reload, `src/ui/surfaceRenderer.ts` has zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, or `scrollIntoView`, `src/ui/boardFilters.ts` does not import `surfaceRenderer.ts` and imports `ProjectsState` via `import type` only, `src/ui/boardFilters.ts`, `src/panel.ts`, and `src/page.ts` contain none of `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, or `scrollIntoView`, and filter mount, search typing, sync, `Clear project`, `Show archived`, popup-closed `setProjects`, and popup-disable `setProjects` make zero `focus`/`scrollIntoView` calls

---

### Requirement: Board filter styles

`panel/style.css` MUST define:
- `display: flex`, `flex-direction: column`, `gap: var(--board-gap)`, `margin-bottom: var(--board-gap)`, and `min-width: 0` for `.board-filters`;
- `display: flex`, `flex-wrap: wrap`, `align-items: flex-end`, `gap: var(--board-gap)`, and `min-width: 0` for `.board-filters-controls`;
- `flex: 0 1 var(--board-column-width)` and `min-width: 0` for `.board-filters-search`;
- `display: flex`, `flex-wrap: wrap`, `align-items: flex-end`, `gap: var(--board-gap)`, and `min-width: 0` for `.board-filters-assignee`;
- `display: flex`, `align-items: center`, and `min-width: 0` for `.board-filters-archived` and `.board-filters-auto-decompose`;
- `min-width: 0` and `overflow-wrap: anywhere` for `.board-filters-assignee-current` and `.board-filters-status`;
- `min-width: 0`, `overflow-wrap: anywhere`, and `color: var(--oc-error-text)` for `.board-filters-host-error`;
- `min-width: 0`, `overflow-wrap: anywhere`, `white-space: pre-line`, and `color: var(--oc-error-text)` for `.board-filters-error`;
- `margin-top: var(--board-gap)` for `.board-columns + .card-move`;
- inside `@media (min-width: 40rem)`, `margin-inline-end: var(--board-detail-width)` for `#root:has(> .card-detail) > .board-filters` and `#root:has(> .card-detail) > .card-move` alongside `#root:has(> .card-detail) > .board-columns`.

Those rule blocks MUST NOT contain a `--name:` custom-property definition or any `px` value (`var(--board-gap)`, `var(--board-column-width)`, and `var(--board-detail-width)` are allowed), and `#root` MUST preserve `padding: 12px`.

#### Scenario: Filter styles

- **WHEN** `panel/style.css` is read
- **THEN** every listed selector contains all required declarations without `--name:` definitions or `px` tokens, and `#root` preserves `padding: 12px`

---

### Requirement: Filters are scoped per board

`BoardFilters` MUST continue to live on each board’s `BoardState`. `setBoardFilters` MUST `POST /v1/apply` with required top-level `boardSlug` for the selected board. Switching from board A to board B MUST load B’s stored filters and MUST NOT copy A’s filters onto B. Filter UI MUST bind only to the selected board’s document.

#### Scenario: Filters stay on their board

- **WHEN** board `ops` has search `foo` and the user switches to `default` which has no filters
- **THEN** the filter bar shows `default`’s filters (none) and `ops` still stores search `foo`

#### Scenario: setBoardFilters sends boardSlug

- **WHEN** the user changes the archive filter on selected board `ops`
- **THEN** apply includes `boardSlug: "ops"` and only that board’s `filters` change

### Requirement: Foreign board-changed preserves in-flight search draft

When `kanban-flow.board-changed` reloads the selected document into `renderBoard`, persisted document `filters` MUST replace saved filter fields on `BoardState` without bumping `filterGeneration` and without disposing `section.board-filters` solely for that reload. Reloaded `board.autoDecompose` MUST replace the in-memory board auto-decompose flag on `BoardState` the same way (sync `Auto-decompose` via `syncBoardFilters` without bumping `filterGeneration` solely for that field). In-flight `searchDraft`, `searchSeq`, and `filterErrors.search` MUST remain until the current search request settles per the living async filter rules. While `searchDraft !== undefined`, the Search input MUST display `searchDraft` and columns MUST reflect `state.filters?.search` from the last saved board (including the reloaded document’s saved search).

#### Scenario: board-changed reload keeps pending searchDraft

- **WHEN** Search has `searchDraft: 'ab'` in flight and a foreign apply changes another card, emitting `board-changed`
- **THEN** after reload the Search input still shows `ab`, `filterGeneration` is unchanged by the reload alone, and columns reflect the document’s saved filters

#### Scenario: board-changed reload syncs auto-decompose switch

- **WHEN** a foreign apply toggles `autoDecompose` on the selected board and emits `board-changed`
- **THEN** after reload `Auto-decompose` checked state matches the document without remounting `section.board-filters` and without bumping `filterGeneration` solely for that sync

### Requirement: Board dispatcher settings strip

Both surfaces MUST mount `section.board-dispatcher-settings` inside `dialog.board-chrome-dialog.board-settings-dialog` after the auto-decompose control. The strip MUST edit the optional board numbers (empty clears / omits) with human-readable labels: `Max concurrent running`, `Max concurrent per project`, `Dispatch failure limit`, `Claim hold time (milliseconds)`, and `Max attachment size (bytes)`. Saving MUST apply `setBoardDispatcherSettings` with required `boardSlug` via a Save control labeled `Save dispatcher settings` styled as a primary action. While save is in flight, filters UI MUST set `dispatcherSettingsBusy` and disable the settings controls (same pattern as auto-decompose busy). When per-project cap is set without global, the UI MUST show note text `Global concurrent cap is required for claiming when a per-project cap is set.` Dispatcher settings MUST NOT be stored inside `BoardFilters`. Wire input for settings MUST be `{ type: 'setBoardDispatcherSettings', input: { maxConcurrentRunning?: number | null, maxConcurrentRunningPerProject?: number | null, dispatchFailureLimit?: number | null, claimTtlMs?: number | null } }` with extra keys rejected as invalid wire.

#### Scenario: Settings strip saves maxConcurrentRunning

- **WHEN** the user opens Board settings, sets global concurrent running to `2`, and saves on panel and on page
- **THEN** each surface applies `setBoardDispatcherSettings` once for the selected boardSlug and the board document stores `maxConcurrentRunning: 2`

#### Scenario: Settings busy disables controls

- **WHEN** `setBoardDispatcherSettings` apply is in flight
- **THEN** dispatcher settings controls are disabled until the apply settles

### Requirement: Bulk apply uses selection intersect visible

At bulk-action start the surface MUST freeze `targets` as the intersection of the in-memory selection set with currently visible card ids (per active board filters and column visibility). Selected ids not in `targets` MUST NOT receive apply in that batch.

#### Scenario: Filtered-out selection excluded from targets

- **WHEN** card `b` is selected but hidden by active filters
- **THEN** `b` is not in frozen `targets` for that bulk action

---

### Requirement: Hidden selected failure message

Each selected card id absent from frozen `targets` because of filters MUST be recorded on the bulk failure list with exact message `Hidden by filters` before any apply on visible targets. Mid-batch filter changes MUST NOT add newly visible selected ids to the frozen `targets` set.

#### Scenario: Hidden id gets exact filter message

- **WHEN** selected id `b` is not visible due to filters at bulk start
- **THEN** the failure list contains `{ cardId: b, message: 'Hidden by filters' }` and no apply runs for `b`

### Requirement: Search does not match attachment fields

Board text search MUST continue to match card title and description only. Attachment `name`, `relativePath`, and absolute paths MUST NOT participate in the search substring comparison.

#### Scenario: Attachment name alone does not match search

- **WHEN** a card’s only match for query `invoice` would be an attachment name and the title/description lack that substring
- **THEN** the card is filtered out of visible results

### Requirement: Tenant filter on BoardFilters

The domain MUST export `NO_TENANT_FILTER_OPTION_ID` equal to the string `__no_tenant__`. `BoardFilters` MUST gain optional `readonly tenant?: string`. `SetBoardFiltersInput` MUST gain optional `readonly tenant?: string | null`. Canonical filter key order MUST be `search`, `assigneeProjectId`, `showArchived`, `tenant`.

`setBoardFilters` MUST treat `tenant` as a partial patch key: omitted leaves the prior filter; `null` clears `tenant`; `''` stores active No tenant (`tenant: ''`); a string equal to `NO_TENANT_FILTER_OPTION_ID` MUST throw `Tenant label is reserved` without mutating the board; any other string MUST be stored verbatim (no trim). Unlike `search`, `tenant: ''` MUST remain active and alone MUST keep the `filters` object present. Whitespace-only tenant filter strings MUST be stored verbatim.

`matchesBoardFilters` MUST AND-compose a `matchesTenantFilter` predicate: when `filters?.tenant === undefined`, pass; when `filters.tenant === ''`, pass iff `card.tenant` is absent; otherwise pass iff `card.tenant === filters.tenant` (exact equality, no case fold). Board text search MUST still match title and description only and MUST NOT match `tenant`.

Store `parseBoardFilters` / `serializeBoardFilters` MUST allow key `tenant` as `''` or any string; non-string MUST throw `Invalid board payload in storage`. Unknown filter keys MUST still throw.

#### Scenario: Empty tenant filter stays active alone

- **WHEN** `setBoardFilters` runs with `{ tenant: '' }` on a board with no other filters
- **THEN** the returned board has `filters: { tenant: '' }` and `'filters' in next` is true

#### Scenario: Null clears tenant filter

- **WHEN** a board has `filters: { tenant: '', search: 'x' }` and `setBoardFilters` runs with `{ tenant: null }`
- **THEN** the returned filters are `{ search: 'x' }` with no `tenant` key

#### Scenario: No tenant matches cards without tenant

- **WHEN** cards `a` (no tenant) and `b` (`tenant: 'acme'`) exist and filters are `{ tenant: '' }`
- **THEN** `matchesBoardFilters(a, filters)` is true and `matchesBoardFilters(b, filters)` is false

#### Scenario: Exact tenant match is case-sensitive

- **WHEN** a card has `tenant: 'Acme'` and filters are `{ tenant: 'acme' }`
- **THEN** `matchesBoardFilters` returns false

#### Scenario: Tenant combines with search assignee and archive

- **WHEN** filters are `{ search: 'x', assigneeProjectId: 'p1', showArchived: true, tenant: 'acme' }`
- **THEN** a card must pass all four predicates to appear in `visibleCardsInColumn`

### Requirement: Tenant filter bar control

Both surfaces MUST mount `div.board-filters-tenant` inside `div.board-filters-controls` after the assignee group and before the archived switch. It MUST use `mountSelect` with label `Filter by tenant`, placeholder `All tenants` when unset, and clear button `Clear tenant` when a tenant filter is set (calling `onSetBoardFilters({ tenant: null })`). Busy/error owner key MUST be `tenant`, included in living filter error join / `filterGeneration` reset / dispose alongside search, assignee, toggle, and autoDecompose. Living empty-board “three filter controls” count is superseded: the empty board MUST show the tenant select as a fourth filter control.

The select MUST always include option `{ id: NO_TENANT_FILTER_OPTION_ID, label: 'No tenant' }`. Selecting it MUST call `onSetBoardFilters({ tenant: '' })`. When `state.filters?.tenant === ''`, select `value` MUST be `NO_TENANT_FILTER_OPTION_ID`. Additional options MUST be distinct non-empty `tenant` values from all `board.tasks` (including archived and cards hidden by other filters), in `board.tasks` array order, first-seen. When `filters.tenant` is a non-empty string absent from current cards, that value MUST remain as a selected option. Mapping between `NO_TENANT_FILTER_OPTION_ID` and domain `''` MUST live only in the filter UI layer.

#### Scenario: No tenant option maps to empty filter

- **WHEN** the user selects `No tenant` on panel and on page
- **THEN** each surface applies `setBoardFilters` with `{ tenant: '' }` and columns hide cards that have a non-empty tenant

#### Scenario: Options include archived and hidden card tenants

- **WHEN** an archived card has `tenant: 'ops'` and search hides another card with `tenant: 'dev'`, and no tenant filter is set
- **THEN** the tenant select options include both `ops` and `dev` plus `No tenant`

#### Scenario: Orphan tenant filter value stays selected

- **WHEN** `filters.tenant` is `'gone'` and no card still has that tenant
- **THEN** the select keeps `'gone'` selected and the filter is not auto-cleared

#### Scenario: Whitespace-only tenant filter matches nothing

- **WHEN** `filters.tenant` is `'   '` and cards have no tenant or non-whitespace tenants
- **THEN** every `visibleCardsInColumn` result is empty until the filter is cleared

#### Scenario: Reserved sentinel rejected as filter value

- **WHEN** `setBoardFilters` runs with `{ tenant: NO_TENANT_FILTER_OPTION_ID }`
- **THEN** it throws `Tenant label is reserved` and the board is unchanged

#### Scenario: Empty board mounts tenant control

- **WHEN** an empty unfiltered board is painted on panel and on page
- **THEN** `div.board-filters-tenant` exists inside `div.board-filters-controls` with placeholder `All tenants`

### Requirement: Board settings opens from filter chrome

`section.board-filters` MUST expose a control that opens the board-settings chrome dialog defined by `surface-form-chrome`. Auto-decompose and dispatcher settings MUST NOT remain children of an in-flow `details.board-settings` under `section.board-filters`. Sync of Auto-decompose checked state after `board-changed` MUST update the control inside the settings dialog (or its draft) without remounting `section.board-filters`.

#### Scenario: Filters section has settings opener

- **WHEN** the board paints ready
- **THEN** `section.board-filters` includes a Board settings opener and does not expand Auto-decompose inline above columns

### Requirement: Guest chrome paints header then filters

On every successful board paint the guest chrome order under `#root` MUST be `header.board-header`, then `section.board-filters`, then `nav.board-switcher`, then `.board-columns`. Later paints MUST keep that order. This requirement MUST replace the living clause that mounts `section.board-filters` as `#root`'s first child. Filter behavior, search draft rules, and column counts MUST stay unchanged.

#### Scenario: Header precedes filters

- **WHEN** the board paints ready on panel and on page
- **THEN** `header.board-header` precedes `section.board-filters`, which precedes `nav.board-switcher` and `.board-columns`

#### Scenario: Repaint does not swap header and filters

- **WHEN** a second paint runs after the board is already shown
- **THEN** the header still precedes the filters section

---

### Requirement: Filter errors are alerts

When `div.board-filters-error` is mounted it MUST have `role="alert"`. The joined error text MUST stay the living owner-error join. A search failure MUST still keep `searchDraft`.

#### Scenario: Search failure is announced

- **WHEN** search apply rejects with `search boom`
- **THEN** `div.board-filters-error` has `role="alert"` and its text includes `search boom`

---

### Requirement: Search keystrokes do not remount dispatcher settings

A search keystroke that only syncs the search field MUST NOT dispose or remount `section.board-dispatcher-settings` or its field handles. Dispatcher drafts and focus inside the open settings dialog MUST remain. Dispatcher fields MUST update in place when their own drafts or saved values change.

#### Scenario: Typing search keeps dispatcher fields

- **WHEN** Board settings is open with a dispatcher draft and the user types in Search
- **THEN** the dispatcher field elements are the same nodes and the draft text is unchanged

### Requirement: Non-search filters sit in a disclosure

`div.board-filters-controls` MUST keep Search always visible. Project filter, tenant filter, Show archived, and Select cards MUST mount inside a disclosure labeled Filters (or equivalent) that starts collapsed when no non-search filter is active. When any non-search filter is active, the disclosure MAY start open. Auto-decompose and dispatcher fields MUST remain only in Board settings per living rules.

#### Scenario: Search stays outside the disclosure

- **WHEN** the filter toolbar is painted with no active filters
- **THEN** Search is visible and project, tenant, archived, and select-mode controls are inside a collapsed Filters disclosure

#### Scenario: Active project opens or marks Filters

- **WHEN** a project filter is active
- **THEN** the Filters disclosure is open or otherwise shows that filters are active without hiding Clear filters

---

### Requirement: Clear filters control

When any board filter is active (search, project, tenant, or show archived), the filter chrome MUST offer a Clear filters control that clears all of those filter fields in one activation. Clear filters MUST NOT clear Auto-decompose or dispatcher settings.

#### Scenario: Clear filters resets search and project

- **WHEN** search and project filters are active and the user activates Clear filters
- **THEN** search is empty, project filter is cleared, and dispatcher settings are unchanged
