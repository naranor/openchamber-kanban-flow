## ADDED Requirements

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

`BoardHandlers` (in `src/ui/surfaceRenderer.ts`) MUST include `onSetBoardFilters(input: SetBoardFiltersInput): Promise<BoardState>`. In `src/ui/boardReady.ts`, `onSetBoardFilters` MUST run through the shared private `applyAndSave` helper alongside all other board commands: wait behind `tail`, call `loadBoard(BOARD_STORAGE_KEY)` on `latestHost` (rejecting with `Host is not ready` if unset), apply `setBoardFilters(board, input)`, persist via the single `saveBoard(` call site in `src/ui/boardReady.ts`, increment the load token `current` by one, and resolve `next`.

Sequential re-reads before applying the patch MUST preserve changes to cards or independent filter keys saved earlier by another surface, while overlapping reads across two surfaces still follow last-write-wins per `card-creation`. Repeating equal filter values or calling `onSetBoardFilters({})` MUST still call `storage.set` once and increment the load token by one. Errors (read, domain, oversize `GUEST_STORAGE_VALUE_BYTES`, or write) MUST reject without advancing the load token, MUST NOT call `storage.set` on read/domain/oversize errors, and MUST NOT stall subsequent queued commands. This command MUST write only `kanban-flow.board`, MUST NOT call `storage.delete`, and MUST NOT create any event-log key or entry (`setBoardFilters` is view state: a later event-journal slice MUST NOT log it, narrowing `queue.md` entry 9 for slice 7). Both panel and page MUST execute `onSetBoardFilters` identically.

#### Scenario: Filter command patches stored board once under board key

- **WHEN** storage holds a board with `filters: { search: 'bug' }` and card `a`, `onSetBoardFilters({ assigneeProjectId: 'p1' })` runs, and then `onSetBoardFilters({})` and `onSetBoardFilters({ assigneeProjectId: 'p1' })` run
- **THEN** the first call calls `storage.set` once on `kanban-flow.board` with `filters: { search: 'bug', assigneeProjectId: 'p1' }` and card `a` intact, each idempotent repeat also calls `storage.set` once and advances the load token, no other key or `storage.delete` is touched, and no event log entry is written

#### Scenario: Concurrent surface patches compose cleanly

- **WHEN** the panel paints `board` and saves `{ search: 'alpha' }`, and the page (painted from the earlier board) then calls `onSetBoardFilters({ showArchived: true })`
- **THEN** storage holds `{ search: 'alpha', showArchived: true }`

#### Scenario: Filter command failures do not write or stall queue

- **WHEN** `onSetBoardFilters` encounters a read rejection, `{ assigneeProjectId: '   ' }` (`Project id is required`), oversize payload (`Board is too large for host storage: <bytes> bytes, limit 65536`), or write rejection, and a valid `onSetBoardFilters` or `onCreateCard` is queued immediately after
- **THEN** load token stays unchanged on failure, `storage.set` is skipped on read/domain/oversize failures, and the queued follow-up command succeeds and saves

#### Scenario: Queue sharing, stale load guard, and single save site

- **WHEN** `onCreateCard('todo', 'New')` and `onSetBoardFilters({ showArchived: true })` are queued concurrently, and an earlier `loadBoard` resolves after `onSetBoardFilters` finishes
- **THEN** `onSetBoardFilters` reads after `onCreateCard` writes so both card and filter persist, the earlier load paints nothing, and `src/ui/boardReady.ts` keeps exactly one `saveBoard(` call

---

### Requirement: Board filter bar DOM and sync lifecycle

`src/ui/boardFilters.ts` MUST export:
- `BoardFiltersErrors`: `{ readonly search?: string; readonly assignee?: string; readonly toggle?: string }`
- `BoardFiltersUi`: `{ readonly searchDraft: string | undefined; readonly assigneeBusy: 'select' | 'clear' | null; readonly toggleBusy: boolean; readonly errors: BoardFiltersErrors }`
- `BoardFiltersCallbacks`: `{ onSearch(value: string): void; onAssignee(projectId: string): void; onClearAssignee(): void; onToggle(checked: boolean): void }`
- `BoardFiltersView`: `{ readonly section: HTMLElement; readonly controls: HTMLElement; readonly assigneeGroup: HTMLElement; readonly searchHandle: SearchFieldHandle; selectHandle: SelectHandle; clearHandle: ButtonHandle | null; readonly switchHandle: CheckboxHandle; readonly callbacks: BoardFiltersCallbacks }`
- `mountBoardFilters(root: HTMLElement, state: BoardState, projects: ProjectsState, ui: BoardFiltersUi, callbacks: BoardFiltersCallbacks): BoardFiltersView`
- `syncBoardFilters(view: BoardFiltersView, state: BoardState, projects: ProjectsState, ui: BoardFiltersUi): void`
- `disposeBoardFilters(view: BoardFiltersView): void`

`SurfaceRenderer` MUST hold `private filterView: BoardFiltersView | null = null` outside `this.handles`. Before first `renderBoard` and after `clear()` or `renderError()`, `section.board-filters` MUST NOT exist and `this.filterView` MUST be `null` (`root.innerHTML === ''` after `clear()`). On first `paint()`, `SurfaceRenderer` MUST mount `section.board-filters` as `#root`'s first child immediately above `nav.board-switcher` and `.board-columns` (yielding `#root` child order: `section.board-filters`, `nav.board-switcher`, `div.board-columns`, optional root `section.card-move`, optional `section.card-detail`); on subsequent `paint()` calls, the body teardown (`removeBoardBody()`) MUST remove only `.board-switcher, .board-columns, .card-detail, .card-move, .board-error` (keeping `section.board-filters` mounted), preserve `.board-columns.scrollLeft`, and update `this.filterView` in place via `syncBoardFilters`, preserving the `Search` `<input>` element, focus, and caret. `paintSwitcher` MUST render one `<Title> <Count>` button per column in `visibleColumns(state)` using `visibleCardsInColumn(state, column.id).length` (7 buttons by default, 8 when `showArchived` is `true`, keeping counts aligned with filtered column headings). `clear()` (called directly and by `renderError()`) MUST dispose `this.filterView` via `disposeBoardFilters` (which disposes `searchHandle`, `selectHandle`, `clearHandle` if non-null, and `switchHandle` once and calls `view.section.remove()`) and set `this.filterView = null`. `SurfaceRenderer`'s root `keydown` `Escape` handler (`handleEscape`) MUST return early when `event.target instanceof Node && this.filterView?.section.contains(event.target) === true`, so pressing `Escape` inside an empty `Search` field (where `@openchamber/sdk`'s `mountSearchField` does not call `preventDefault()`) or on any filter control never closes an open move prompt, create form, or detail panel.

Direct children of `section.board-filters` MUST appear in order:
1. `div.board-filters-controls`:
   - `div.board-filters-search`: `@openchamber/sdk/ui` `mountSearchField` with `label: 'Search'`, `placeholder: 'Search'`, `value: ui.searchDraft ?? state.filters?.search ?? ''`, `onChange: (value) => callbacks.onSearch(value)` (calling `onSetBoardFilters({ search: value })`, staying enabled while async saves run).
   - `div.board-filters-assignee`: `@openchamber/sdk/ui` `mountSelect` with `label: 'Filter by assignee'`, `searchable` omitted, `options` verbatim from `projects.projects` (`{ id: p.id, label: p.name, hint: p.directory }`), `value` matching `state.filters?.assigneeProjectId` or `null`, `disabled: options.length === 0 || ui.assigneeBusy !== null`, `onChange: (projectId) => callbacks.onAssignee(projectId)` (calling `onSetBoardFilters({ assigneeProjectId: projectId })`), and `placeholder`: `'Loading projects...'` (`loading` + 0 options), `'Projects unavailable'` (`error` + 0 options), `'No projects available'` (`ready` + 0 options), `'All projects'` (>0 options + unset filter), `'Select project'` (>0 options + set filter); PLUS `@openchamber/sdk/ui` `mountButton` (`label: 'Clear assignee'`, `loading: ui.assigneeBusy === 'clear'`, `disabled: ui.assigneeBusy !== null`, `onClick: () => callbacks.onClearAssignee()`, calling `onSetBoardFilters({ assigneeProjectId: null })`) mounted ONLY when `state.filters?.assigneeProjectId !== undefined`. On `syncBoardFilters`: if `selectProps.disabled` and `.oc-sdk-popup` is open inside `div.board-filters-assignee`, `selectHandle` MUST be disposed and remounted in place; `Clear assignee` MUST be mounted/updated/disposed in place via `view.clearHandle` and kept immediately after `.oc-sdk-select`.
   - `div.board-filters-archived`: `@openchamber/sdk/ui` `mountSwitch` with `label: 'Show archived'`, `checked: state.filters?.showArchived === true`, `disabled: ui.toggleBusy`, `onChange: (checked) => callbacks.onToggle(checked)` (calling `onSetBoardFilters({ showArchived: checked })`).
2. `div.board-filters-assignee-current` (`textContent`: `Filtered project: <id>`): mounted only when `state.filters?.assigneeProjectId` is defined and unmatched in `projects.projects`.
3. `div.board-filters-status` (`textContent`: `'Loading projects...'`): mounted only when `projects.status === 'loading'` and `projects.projects.length > 0`.
4. `div.board-filters-host-error` (`textContent`: `projects.message`): mounted only when `projects.status === 'error'`.
5. `div.board-filters-error` (`textContent`: active non-undefined owner errors from `[search, assignee, toggle]` joined with `'\n'`): mounted only when at least one owner error is defined.

`setProjects(next)` MUST return with zero DOM mutations when `projectsEqual(this.projects, next)`, and otherwise MUST call `this.refreshCardMeta()` and sync `filterView` in place whenever `this.state !== undefined && this.filterView !== null` BEFORE checking `this.detail === null`. Creating, editing, moving, commenting on, or assigning cards MUST NOT clear active filters; clearing `Search` (`Escape` or clear button or typing `''`), clicking `Clear assignee`, or toggling `Show archived` off MUST restore the previously visible cards without deleting any task.

#### Scenario: Filter controls, placeholders, and unmatched assignee note

- **WHEN** boards render across `loading []`, `error []`, `ready []`, `ready [p1]` (unfiltered), and `ready [p1]` with `assigneeProjectId: 'missing'`
- **THEN** `section.board-filters` mounts before `.board-columns`, `Filter by assignee` displays `'Loading projects...'`, `'Projects unavailable'`, `'No projects available'`, `'All projects'`, and `'Select project'` respectively, `Clear assignee` and `div.board-filters-assignee-current` (`'Filtered project: missing'`) appear only when `assigneeProjectId` is set / unmatched, and `Show archived` reflects `showArchived === true`

#### Scenario: Resetting filters restores prior visible cards without deletion

- **WHEN** `Search` (including a whitespace-only query `'   '` via `Escape`) is cleared via `Escape` or `.oc-sdk-search-clear`, `Clear assignee` is clicked, and `Show archived` is toggled on then off
- **THEN** each reset executes `onSetBoardFilters` with `{ search: '' }`, `{ assigneeProjectId: null }`, or `{ showArchived: false }`, restores the previously visible card set and counts without altering `state.tasks`, and removes `Clear assignee` once cleared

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
- **THEN** `Filter by assignee` updates in place before any `detail === null` guard, equal updates emit zero `MutationObserver` mutations, `section.board-filters` `outerHTML` matches a fresh mount after `oc-sdk-select-<N>` normalization with zero duplicate note nodes, closing popup removes `.oc-sdk-popup` and keeps `Clear assignee` after `.oc-sdk-select`, every `BoardFiltersView` SDK handle disposes once, `window` `resize`/`scroll` listener add/remove counts stay balanced, and `clear()` leaves `root.innerHTML === ''`

---

### Requirement: Board filter async lifecycle and error isolation

Filter commands in `SurfaceRenderer` MUST track `filterGeneration` (incremented on `clear()` and `renderError()`, which also reset `searchDraft = undefined`, `searchSeq = 0`, `assigneeBusy = null`, `toggleBusy = false`, and `filterErrors = {}`). Typing in `Search` MUST guard `this.handlers !== undefined`, capture `generation`, set `searchDraft = value`, clear `filterErrors.search`, sync `filterView` in place immediately (`mountSearchField.update({ value })` keeps `data-active` and `<input>` synchronized without rebuilding columns), increment `const seq = ++this.searchSeq`, and call `handlers.onSetBoardFilters({ search: value })`.

On `Search` resolve: if `generation === this.filterGeneration && seq === this.searchSeq`, `SurfaceRenderer` MUST clear `searchDraft` and `filterErrors.search`; in every resolve case (including after `clear()`/`renderError()`), it MUST call `this.renderBoard(next, handlers)` (painting the saved board over any error screen while keeping any newer `searchDraft` and `filterErrors.search` when `seq !== this.searchSeq`). Every `renderBoard` call (any load or non-search command result) MUST keep `searchDraft !== undefined` in the `Search` input until its search request resolves for the current `searchSeq`, or `clear()`/`renderError()` runs. While `searchDraft !== undefined`, the `Search` input displays `searchDraft` while columns display the last saved `state.filters?.search`. On `Search` reject: if `generation === this.filterGeneration && seq === this.searchSeq`, `SurfaceRenderer` MUST set `filterErrors.search = messageOf(reason)`, keep `searchDraft`, and sync `filterView` in place; older rejections MUST be ignored.

Selecting/clearing assignee (`assigneeBusy: 'select' | 'clear'`) and toggling `Show archived` (`toggleBusy: true`) MUST guard `this.handlers !== undefined` and their own busy flag, clear only their own error, sync `filterView` in place, and call `onSetBoardFilters`. On resolve: reset their busy flag and own error when `generation` matches, and always call `this.renderBoard(next, handlers)`. On reject: reset their busy flag, set only their own error, and sync `filterView` in place when `generation` matches (ignoring mismatched `generation`). Resolving one filter owner MUST NOT clear errors owned by another filter owner.

#### Scenario: Search typing preserves input identity and handles out-of-order settle

- **WHEN** a user focuses `Search`, types `'a'` and `'ab'` before either settles (renderer-level test with controllable `onSetBoardFilters` promises; the production queue settles in call order), and `'ab'` (`seq = 2`) rejects with `'err'` before `'a'` (`seq = 1`) resolves (and in another run `'a'` resolves before `'ab'` resolves)
- **THEN** the `<input>` element reference, focus, and caret remain identical across every sync and repaint, `'a'` resolving after `'ab'` rejects preserves `searchDraft` `'ab'` and error `'err'` while columns show `'a'`, and `'ab'` resolving clears `searchDraft` and renders matching cards across title and raw Markdown description

#### Scenario: Unrelated repaints preserve searchDraft while clear drops it

- **WHEN** `Search` has `searchDraft: 'pending'` (in flight or errored) and an unrelated `renderBoard` load or `onCreateCard` resolves, and later `clear()` or `renderError()` runs
- **THEN** the unrelated repaint keeps `'pending'` in the `Search` input while columns reflect the saved board, and `clear()`/`renderError()` resets `searchDraft` and drops any late rejection

#### Scenario: Per-owner error isolation, blank project id rejection, and stale generation guard

- **WHEN** `Search` fails with `'search boom'`, selecting a blank-id host project `'  '` in `Filter by assignee` rejects with `'Project id is required'`, toggling `Show archived` succeeds, and `clear()` / `renderError()` runs before an in-flight filter settles
- **THEN** each owner (`search`, `assignee`, `toggle`) clears only its own error on new attempt or success while `div.board-filters-error` joins active errors with `'\n'`, `'Project id is required'` leaves the assignee filter untouched, a stale rejection after `clear()`/`renderError()` is ignored, and a stale resolve after `renderError()` paints the saved board over the error screen

---

### Requirement: Board filter source purity

`src/ui/boardFilters.ts` MUST NOT import `src/ui/surfaceRenderer.ts` and MUST import `ProjectsState` strictly via `import type` from `../host/projects.ts`. `src/ui/surfaceRenderer.ts` MUST contain zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, or `scrollIntoView`. `src/ui/boardFilters.ts`, `src/panel.ts`, and `src/page.ts` MUST contain none of `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, or `scrollIntoView`.

#### Scenario: Both surfaces, cross-surface reload visibility, and source guards

- **WHEN** panel and page entries mount on a shared store, `Search` and `Show archived` update on panel and page reloads, and `src/ui/boardFilters.ts`, `src/ui/surfaceRenderer.ts`, `src/panel.ts`, and `src/page.ts` are inspected alongside `focus`/`scrollIntoView` spies
- **THEN** both surfaces mount identical `section.board-filters` structures, page observes panel's saved filters on reload, `src/ui/surfaceRenderer.ts` has zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, or `scrollIntoView`, `src/ui/boardFilters.ts` does not import `surfaceRenderer.ts` and imports `ProjectsState` via `import type` only, `src/ui/boardFilters.ts`, `src/panel.ts`, and `src/page.ts` contain none of `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, or `scrollIntoView`, and filter mount, search typing, sync, `Clear assignee`, `Show archived`, popup-closed `setProjects`, and popup-disable `setProjects` make zero `focus`/`scrollIntoView` calls

---

### Requirement: Board filter styles

`panel/style.css` MUST define:
- `display: flex`, `flex-direction: column`, `gap: var(--board-gap)`, `margin-bottom: var(--board-gap)`, and `min-width: 0` for `.board-filters`;
- `display: flex`, `flex-wrap: wrap`, `align-items: flex-end`, `gap: var(--board-gap)`, and `min-width: 0` for `.board-filters-controls`;
- `flex: 0 1 var(--board-column-width)` and `min-width: 0` for `.board-filters-search`;
- `display: flex`, `flex-wrap: wrap`, `align-items: flex-end`, `gap: var(--board-gap)`, and `min-width: 0` for `.board-filters-assignee`;
- `display: flex`, `align-items: center`, and `min-width: 0` for `.board-filters-archived`;
- `min-width: 0` and `overflow-wrap: anywhere` for `.board-filters-assignee-current` and `.board-filters-status`;
- `min-width: 0`, `overflow-wrap: anywhere`, and `color: var(--oc-error-text)` for `.board-filters-host-error`;
- `min-width: 0`, `overflow-wrap: anywhere`, `white-space: pre-line`, and `color: var(--oc-error-text)` for `.board-filters-error`;
- `margin-top: var(--board-gap)` for `.board-columns + .card-move`;
- inside `@media (min-width: 40rem)`, `margin-inline-end: var(--board-detail-width)` for `#root:has(> .card-detail) > .board-filters` and `#root:has(> .card-detail) > .card-move` alongside `#root:has(> .card-detail) > .board-columns`.

Those rule blocks MUST NOT contain a `--name:` custom-property definition or any `px` value (`var(--board-gap)`, `var(--board-column-width)`, and `var(--board-detail-width)` are allowed), and `#root` MUST preserve `padding: 12px`.

#### Scenario: Filter styles

- **WHEN** `panel/style.css` is read
- **THEN** every listed selector contains all required declarations without `--name:` definitions or `px` tokens, and `#root` preserves `padding: 12px`
