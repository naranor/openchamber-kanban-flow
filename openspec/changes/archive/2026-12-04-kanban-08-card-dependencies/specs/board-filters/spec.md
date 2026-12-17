## MODIFIED Requirements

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

`setProjects(next)` MUST return with zero DOM mutations when `projectsEqual(this.projects, next)`, and otherwise MUST call `this.refreshCardMeta()` and sync `filterView` in place whenever `this.state !== undefined && this.filterView !== null` BEFORE checking `this.detail === null`. Creating, editing, moving, commenting on, assigning, linking, or unlinking cards MUST NOT clear active filters; clearing `Search` (`Escape` or clear button or typing `''`), clicking `Clear assignee`, or toggling `Show archived` off MUST restore the previously visible cards without deleting any task. Dependency selectors, parent/child lists, and `N/M` child counters MUST read `board.tasks` so hidden and archived cards remain selectable and counted accurately.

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

#### Scenario: Dependency links and child counts read board.tasks across hidden and archived cards

- **WHEN** active filters hide card `hidden` (`search: 'shown'`) and `showArchived` is off with card `arch` in `archived`, and visible card `shown` opens in view mode
- **THEN** `Add parent` options include both `hidden` and `arch`, linking/unlinking preserves active `filters`, and if `shown` has direct children including `hidden` and `arch` (`archived`), `Children` and `span.board-card-children` count all of them (counting `arch` as closed)
