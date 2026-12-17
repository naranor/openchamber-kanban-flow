## Context

Slices 1–6 (`kanban-01-board-columns` through `kanban-06-card-assignee`) are archived and define the living specifications `board-columns`, `card-creation`, `card-ordering`, `card-markdown`, `card-editing`, `card-move`, `card-comments`, and `card-assignee`. Currently:
- `src/domain/board.ts` exports `BOARD_COLUMNS` (all 8 columns: `triage` through `archived`), `BoardState` (`columns`, `tasks`, optional `userLabel`), `cardsInColumn`, `createCard`, `updateCard`, `moveCard`, `addComment`, `setUserLabel`, `setCardAssignee`, and `clearCardAssignee`. There is no filter state, no `visibleColumns`, and no `visibleCardsInColumn`.
- `src/store/boardRepository.ts` persists `kanban-flow.board` with top-level keys `tasks` and optional `userLabel`, ignoring unknown top-level keys and enforcing `GUEST_STORAGE_VALUE_BYTES` (64 KiB) on `saveBoard` only.
- `src/host/projects.ts` provides `ProjectsState` (`{ status: 'loading' | 'ready' | 'error', projects, message? }`) and `subscribeHostProjects`, wired in `src/ui/boardReady.ts` and passed to `SurfaceRenderer.setProjects(projects)`.
- `src/ui/boardReady.ts` owns `applyAndSave` with a single `saveBoard(` call site and serialized per-surface queue `tail`, passing retry handler `() => { void ready(host); }` to `renderer.renderError(reason.message, ...)`.
- `src/ui/surfaceRenderer.ts` renders all 8 columns inside `div.board-columns` (plus `nav.board-switcher` above it on narrow screens) with every card visible, `div.board-card-meta` card footers, `div.card-detail-move` single `mountSelect` (`Choose column`), focus helpers on form/edit/close, Escape handler on `#root`, and `renderError(message, onRetry)` (`div.board-error[role="alert"]` + `Retry` button); keeps zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, or `scrollIntoView`.

### Deviations Introduced by `7e6970b` vs Archived `openspec/specs/` (master baseline)
Commit `7e6970b` (`feat(board): host dark theme, move select, column switcher, focus and retry`) updated UI behavior and existing test suites on `master` without editing `openspec/specs/`:
- **`board-columns` archived spec**:
  - `renderError(message)` became `renderError(message, onRetry)` rendering `div.board-error[role="alert"]` with `mountText` + `'Retry'` `mountButton` (and `boardReady.ts` passes `() => { void ready(host); }`); `root.textContent` on load error is `${message}Retry` (read via `errorMessage(root)`).
  - `paint()` mounts `nav.board-switcher[aria-label="Columns"]` immediately before `div.board-columns[role="region"][aria-label="Kanban board"]` (hidden on `>= 40rem`, sticky on `<= 40rem`), preserves `.board-columns.scrollLeft` across repaints, and attaches a `scroll` listener updating `aria-current="true"` on the nearest column button (`tests/boardAccess.test.ts`).
  - `div.board-column-header` renders `span.board-column-dot[aria-hidden="true"]`, `h2.board-column-heading#board-column-heading-<id>` (`span.board-column-title` + `' '` + `span.board-column-count`), and `+` with `aria-label="Add card to <Title>"` (`tests/boardPolish.test.ts`).
  - `div.board-card` adds `tabindex="0"`, `aria-current="true"` on the open card, drag classes `.is-dragging`/`.is-drop-target`, and optional `div.board-card-meta` footer (`Priority <n>`, listed project name, `<N> comment(s)`), refreshed in place by `setProjects` (`refreshCardMeta()`).
- **`card-move` archived spec**:
  - `div.card-detail-move` replaced the seven `Move to <Column title>` buttons with one `@openchamber/sdk/ui` `mountSelect` (`label: 'Move to'`, `placeholder: 'Choose column'`, options for the 7 other columns in `BOARD_COLUMNS`, `disabled: this.move?.busy === true`). Baseline button counts in `tests/createCard.test.ts` became `25`/`26`/`26`/`27` (8 switcher + 8 `+` + 1 move select trigger).
- **`card-comments` archived spec**:
  - Valid ISO dates in `time.card-comment-time` are localized via `formatCommentTime` (`toLocaleString`) with the raw `createdAtIso` stored in the `title` attribute (non-date strings stay verbatim; `src/ui/surfaceRenderer.ts`, `tests/boardPolish.test.ts`).
- **`card-editing`, `card-creation`, `card-assignee` archived specs**:
  - `.card-detail` is a fixed right drawer (`>= 40rem`, shifting `#root:has(> .card-detail) > .board-columns` by `margin-inline-end: var(--board-detail-width)`) or bottom sheet (`<= 40rem`).
  - `SurfaceRenderer` binds a `#root` `'keydown'` Escape handler closing `move.shown` -> `form` -> view-mode `detail` (when `!holdsDrafts` and `.oc-sdk-popup === null`), and calls `focus()` in `openForm`, failed-create `submit()`, `beginEdit()`, and `closeDetail()` (`tests/assigneeStyles.test.ts` removed `'focus('` from its `surfaceRenderer.ts` source guard).
  - Slice 7 relies strictly on this real `master` code and records `MODIFIED` requirements only where slice 7 changes behavior (`board-columns`, `card-ordering`, `card-creation`, `card-editing`, `card-move`, `card-comments`, `card-assignee`), without altering unrelated archived requirements.

Per `openspec/goals/hermes-kanban-board/queue.md` line 9 and entry 7 (lines 59–65) and slice 6's `design.md` / `apply.md` obligations:
- The `archived` column is hidden by default until the "Show archived" filter is enabled.
- Above `.board-columns`, the board renders three filters: text search (across card title and description), assignee project filter reading `ProjectsState` and comparing `card.assigneeProjectId`, and the "Show archived" toggle.
- Filters are non-destructive view state stored in the `kanban-flow.board` document, and resetting filters restores the previously visible card set.

## Goals / Non-Goals

**Goals:**
- Provide pure domain filter types, patch command (`setBoardFilters`), and visibility projections (`visibleColumns`, `columnTitle`, `matchesBoardFilters`, `visibleCardsInColumn`) in `src/domain/board.ts` and `src/domain/index.ts`, while all existing domain commands (`createCard`, `updateCard`, `moveCard`, `addComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`) preserve `board.filters`.
- Persist optional `filters?: BoardFilters` inside `kanban-flow.board` (`src/store/boardRepository.ts`), keeping slice 1–6 documents byte-identical when filters are unset and strictly validating `filters` when present.
- Add `onSetBoardFilters(input: SetBoardFiltersInput): Promise<BoardState>` to `BoardHandlers` and wire it in `src/ui/boardReady.ts` through the single shared `applyAndSave` queue (`saveBoard(` call count remains 1).
- Mount an in-place-updated `section.board-filters` bar above `.board-columns` on both panel and page (`src/ui/boardFilters.ts` + `src/ui/surfaceRenderer.ts` + `panel/style.css`), preserving `Search` input focus/caret and keeping `src/ui/surfaceRenderer.ts` free of `/blocked|done|archived/`.
- Support `Move to Archived` confirmation when `archived` is hidden by mounting `section.card-move` directly under `#root` between `.board-columns` and `section.card-detail`.

**Non-Goals:**
- Adding a tenant filter (`tenant` key in `filters`, slice 22), saved views, label filters, priority filters, or comment-body search.
- Adding a search debounce timer, queue-depth cap, or text length limit (none approved under `no-unapproved-limits.mdc`; recommendation noted in Open Questions).
- Modifying or filtering the `div.board-card-meta` footer added in `7e6970b` (`Priority`, assignee name, comment count), modifying `package.json` `capabilities` (`["sessions"]`), writing event-log entries (slice 9), migrating persistence to a host service (slice 11), or implementing live cross-surface refresh (slice 16).
- Filtering non-view domain pickers or counts (slices 8, 11, 17–19, 25 continue reading `board.tasks` / `cardsInColumn`).
- Editing goal files in `openspec/goals/hermes-kanban-board/*`.

## Decisions

### Domain (`src/domain/board.ts`, `src/domain/index.ts`)
- **Types and exports**: `src/domain/index.ts` exports `BoardFilters`, `SetBoardFiltersInput`, `setBoardFilters`, `visibleColumns`, `columnTitle`, `matchesBoardFilters`, and `visibleCardsInColumn`.
- **Canonical filter state**:
  ```ts
  export interface BoardFilters {
    readonly search?: string;
    readonly assigneeProjectId?: string;
    readonly showArchived?: boolean;
  }
  export interface SetBoardFiltersInput {
    readonly search?: string;
    readonly assigneeProjectId?: string | null;
    readonly showArchived?: boolean;
  }
  ```
  `BoardState` gains `readonly filters?: BoardFilters`. `createEmptyBoard()` remains `{ columns: BOARD_COLUMNS, tasks: [] }` without a `filters` key. In canonical `BoardFilters`, inactive fields are omitted completely (consistent with `exactOptionalPropertyTypes`): `search` appears only when `!== ''`, `assigneeProjectId` appears only when `trim() !== ''`, and `showArchived` appears only when strictly `true` (never stored as `false`).
- **`setBoardFilters(board, input)`**:
  - Applies a partial patch where `!== undefined` keys in `input` replace values from `board.filters` and omitted keys read from `board.filters` (`input = {}` is valid), then canonicalizes all merged values before building the output:
    - `search`: `''` clears `search`; any non-empty string (including whitespace-only like `'   '`) is kept verbatim without trimming. Clearing uses `''` rather than `null` because `@openchamber/sdk/ui` `mountSearchField` emits `''` on Escape/clear-button/backspace (slice 22 tenant filter will use `null` because `''` has semantic meaning there).
    - `assigneeProjectId`: `null` clears `assigneeProjectId`; if the resulting defined value is a string with `trim() === ''`, throws `'Project id is required'` (matching `setCardAssignee`); otherwise stores it verbatim.
    - `showArchived`: kept iff strictly `true` (`false` clears `showArchived`).
  - When all three canonicalized fields are unset, executes:
    ```ts
    const { filters: _omitted, ...rest } = board;
    return { ...rest, columns: BOARD_COLUMNS };
    ```
    so `'filters' in next === false`, reusing the exact `board.tasks` array reference and preserving `userLabel` and any future board keys. When at least one field is active, constructs `filters` via conditional spreads (`exactOptionalPropertyTypes` safe) in canonical key order (`search`, `assigneeProjectId`, `showArchived`) and returns `{ ...board, columns: BOARD_COLUMNS, filters }`.
  - `setBoardFilters` is intentionally idempotent and never mutates `board` or `input` (including on throw), with no string length limits.
- **Preservation in existing commands**: All existing pure commands (`createCard`, `updateCard`, `moveCard`, `addComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`) already construct `{ ...board, columns: BOARD_COLUMNS, ... }` and therefore keep `board.filters` when present and omit it when absent. All seven preservation assertions (`createCard`, `updateCard`, `moveCard`, `addComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`) live in `tests/boardFiltersDomain.test.ts` and are referenced by the modified capability specs.
- **Column & card projections**:
  - `visibleColumns(board)`: returns `BOARD_COLUMNS` (all 8 columns) when `board.filters?.showArchived === true`, else `BOARD_COLUMNS.filter((column) => column.id !== 'archived')` (the 7 columns `triage`..`done`).
  - `columnTitle(columnId)`: finds `columnId` in `BOARD_COLUMNS` and returns `column.title`, throwing `Unknown column: <columnId>` if not found. Using `columnTitle(move.columnId)` keeps column title resolution table-driven and eliminates `'blocked' | 'done' | 'archived'` literals from UI code.
  - `matchesBoardFilters(card, filters)`: composes three named internal predicates (`matchesArchiveFilter`, `matchesSearchFilter`, `matchesAssigneeFilter`) so future filter dimensions (such as slice 22 `tenant`) plug in without altering existing rules:
    1. Archive: `card.columnId === 'archived' && filters?.showArchived !== true` -> `false`.
    2. Search: when `filters?.search !== undefined && filters.search !== ''`, `const query = filters.search.toLowerCase();` matches `card.title.toLowerCase().includes(query) || card.description.toLowerCase().includes(query)`. Searches raw Markdown `description` only; comments and priority are not searched; whitespace queries match literally (`'   '`).
    3. Assignee: when `filters?.assigneeProjectId !== undefined`, requires `card.assigneeProjectId === filters.assigneeProjectId`.
  - `visibleCardsInColumn(board, columnId)`: returns `[]` when `columnId === 'archived' && board.filters?.showArchived !== true`; otherwise returns `cardsInColumn(board, columnId).filter((card) => matchesBoardFilters(card, board.filters))`, preserving exact `cardsInColumn` sort order (priority ascending, then `createdAtIso` ascending, then `tasks` array order).

### Store (`src/store/boardRepository.ts`)
- **Validation order in `deserializeBoardState(raw)`**: `undefined` -> `createEmptyBoard()`; non-plain-object or non-array `tasks` -> `Invalid board payload in storage`; each task in `tasks` -> `Invalid task record: ...`; `userLabel` -> `Invalid board payload in storage`; `filters` -> `Invalid board payload in storage`.
- **Strict `filters` parsing (`parseBoardFilters`)**:
  - Executed only when `'filters' in raw`. `raw.filters` must be a plain object (`isRecord`); arrays, `null`, and primitives throw `'Invalid board payload in storage'`.
  - Allowed keys are strictly `'search'`, `'assigneeProjectId'`, `'showArchived'`. Any unrecognized key anywhere in `raw.filters` (whether alone like `{ unknown: 1 }` or alongside valid keys like `{ unknown: 1, showArchived: true }`) throws `'Invalid board payload in storage'` so unknown/corrupted fields are never silently dropped on subsequent saves (slice 22 will add `'tenant'` explicitly when implementing tenant filters).
  - `'search' in raw.filters`: must be `typeof === 'string' && raw.filters.search !== ''` (else throws `'Invalid board payload in storage'`).
  - `'assigneeProjectId' in raw.filters`: must be `typeof === 'string' && raw.filters.assigneeProjectId.trim() !== ''` (stored verbatim without re-trimming; else throws `'Invalid board payload in storage'`).
  - `'showArchived' in raw.filters`: must be strictly `=== true` (`false`, `'true'`, `1`, `null` throw `'Invalid board payload in storage'`).
  - At least one of those three valid active keys must be present (`{}` throws `'Invalid board payload in storage'`).
  - Returns a fresh `BoardFilters` object in canonical key order `search`, `assigneeProjectId`, `showArchived`. Top-level `{ tasks: [], filters: { showArchived: true } }` retains `{ columns: BOARD_COLUMNS, tasks: [], filters: { showArchived: true } }` rather than collapsing to `createEmptyBoard()`.
- **Serialization (`serializeBoardState(state)`)**:
  - When `state.filters !== undefined`: if `state.filters.assigneeProjectId !== undefined && state.filters.assigneeProjectId.trim() === ''`, throws `'Invalid board payload in storage'` so corrupted in-memory state cannot produce an unloadable JSON payload.
  - Builds normalized `filters` with keys in canonical order `search` (when non-empty), `assigneeProjectId` (when defined), `showArchived` (when `=== true`), and writes top-level `filters` after `userLabel` only when at least one key is active.
  - When `filters` is absent (or effectively empty in memory), top-level JSON omits `filters` and stays byte-identical to slice 6.
- **Size guard**: Unchanged—`saveBoard` enforces `GUEST_STORAGE_VALUE_BYTES` (64 KiB) via `TextEncoder` UTF-8 length and rejects without writing if exceeded; `loadBoard` never writes and never rejects by byte size.

### Command Wiring (`src/ui/boardReady.ts`)
- `BoardHandlers` (in `src/ui/surfaceRenderer.ts`) adds `onSetBoardFilters(input: SetBoardFiltersInput): Promise<BoardState>`.
- In `src/ui/boardReady.ts`, `onSetBoardFilters` uses the same single shared `applyAndSave` helper: waits behind `tail`, reads `loadBoard(BOARD_STORAGE_KEY)` from `latestHost`, applies `setBoardFilters(board, input)`, writes via the single `saveBoard(` call site, increments load token `current`, and resolves `next`. Re-reading storage ensures concurrent card edits or independent filter changes (e.g., panel sets `search`, page toggles `showArchived`) compose cleanly rather than clobbering one another. No event-log key or entry is added.

### UI & CSS (`src/ui/boardFilters.ts`, `src/ui/surfaceRenderer.ts`, `panel/style.css`)
- **Module separation, signatures & source guards**:
  - New `src/ui/boardFilters.ts` owns building, updating in place, and disposing `section.board-filters` (holding `'Show archived'`, `board-filters-archived`, SDK `mountSearchField`, `mountSelect`, `mountButton`, `mountSwitch`, and `import type { ProjectsState } from '../host/projects.ts'`). `boardFilters.ts` MUST NOT import `surfaceRenderer.ts` (zero circular imports).
  - Exact exported interface/function contract of `src/ui/boardFilters.ts`:
    ```ts
    export interface BoardFiltersErrors {
      readonly search?: string;
      readonly assignee?: string;
      readonly toggle?: string;
    }
    export interface BoardFiltersUi {
      readonly searchDraft: string | undefined;
      readonly assigneeBusy: 'select' | 'clear' | null;
      readonly toggleBusy: boolean;
      readonly errors: BoardFiltersErrors;
    }
    export interface BoardFiltersCallbacks {
      onSearch(value: string): void;
      onAssignee(projectId: string): void;
      onClearAssignee(): void;
      onToggle(checked: boolean): void;
    }
    export interface BoardFiltersView {
      readonly section: HTMLElement;
      readonly controls: HTMLElement;
      readonly assigneeGroup: HTMLElement;
      readonly searchHandle: SearchFieldHandle;
      selectHandle: SelectHandle;
      clearHandle: ButtonHandle | null;
      readonly switchHandle: CheckboxHandle;
      readonly callbacks: BoardFiltersCallbacks;
    }
    export function mountBoardFilters(
      root: HTMLElement,
      state: BoardState,
      projects: ProjectsState,
      ui: BoardFiltersUi,
      callbacks: BoardFiltersCallbacks,
    ): BoardFiltersView;
    export function syncBoardFilters(
      view: BoardFiltersView,
      state: BoardState,
      projects: ProjectsState,
      ui: BoardFiltersUi,
    ): void;
    export function disposeBoardFilters(view: BoardFiltersView): void;
    ```
  - `src/ui/surfaceRenderer.ts` imports `mountBoardFilters`, `syncBoardFilters`, `disposeBoardFilters`, and `BoardFiltersView` from `./boardFilters.ts` plus `visibleColumns`, `visibleCardsInColumn`, `columnTitle` from `../domain/index.ts`. Methods in `SurfaceRenderer` use unified non-column names `submitSearchFilter`, `submitAssigneeFilter`, `submitClearAssigneeFilter`, `submitToggleFilter` and fields `filterGeneration`, `searchSeq`, `searchDraft`, `assigneeBusy`, `toggleBusy`, `filterErrors`. Thus `src/ui/surfaceRenderer.ts` has zero matches for case-sensitive `/blocked|done|archived/` (matching `assigneeStyles.test.ts` and `cardDrag.test.ts`; UI filter strings `'Show archived'` and `'board-filters-archived'` stay isolated in `src/ui/boardFilters.ts`), `src/ui/surfaceRenderer.ts` keeps zero `.get(`, `.set(`, `.delete(`, `saveBoard`, or `scrollIntoView` (and zero runtime `focus`/`scrollIntoView` calls on all filter paths; `focus(` remains only in pre-existing `openForm`/failed-create/`beginEdit`/`closeDetail` polish helpers), and `src/ui/boardFilters.ts` keeps zero `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, or `scrollIntoView`.
- **In-place `BoardFiltersView` lifecycle, switcher ordering, and `Escape` guard**:
  - Tearing down `<input type="text">` on every keystroke would destroy the DOM input, dropping focus and caret position, while calling `focus()` from filter paths violates runtime focus safety.
  - Therefore `SurfaceRenderer` keeps `private filterView: BoardFiltersView | null = null` outside `this.handles` (no handle inside `BoardFiltersView` is ever pushed to `SurfaceRenderer.handles`, avoiding double disposal).
  - `removeRendered` is renamed/narrowed to `removeBoardBody()` (called by `paint()` and `clear()`), which disposes `this.assigneeView?.selectHandle`, clears `this.assigneeView = null`, disposes `this.handles`, and removes `.board-switcher, .board-columns, .card-detail, .card-move, .board-error`. Thus `paint()` leaves `section.board-filters` mounted as `#root`'s first child: if `this.filterView === null`, `paint()` calls `mountBoardFilters` before appending `nav.board-switcher` and `div.board-columns` (resulting `#root` order: `section.board-filters` -> `nav.board-switcher` -> `div.board-columns` -> optional root `section.card-move` -> optional `section.card-detail`); otherwise `paint()` calls `syncBoardFilters(this.filterView, state, this.projects, ui)` in place while preserving `.board-columns.scrollLeft` across repaints and syncing `nav.board-switcher`.
  - **`handleEscape` empty-search isolation**: `@openchamber/sdk/ui`'s `mountSearchField` calls `event.preventDefault()` on `Escape` ONLY when `input.value !== ''`. When `Search` is empty, `Escape` bubbles to `#root`'s `keydown` listener (`handleEscape`), which would otherwise close an open move prompt, create form, or detail panel. `handleEscape` MUST check `if (event.target instanceof Node && this.filterView?.section.contains(event.target) === true) return;` right after checking `event.key`/`defaultPrevented` so `Escape` inside `section.board-filters` (including empty `Search`) never dismisses layers outside the filter bar.
  - Only `clear()` (called directly and by `renderError(message, onRetry)`) increments `this.filterGeneration`, resets `this.searchDraft = undefined`, `this.searchSeq = 0`, `this.assigneeBusy = null`, `this.toggleBusy = false`, `this.filterErrors = {}`, calls `disposeBoardFilters(this.filterView)` when `this.filterView !== null` and sets `this.filterView = null`, and then calls `removeBoardBody()`. `disposeBoardFilters(view)` disposes `searchHandle`, `selectHandle`, `clearHandle` (if non-null), and `switchHandle` exactly once and calls `view.section.remove()`. Consequently `root.innerHTML === ''` after `clear()` and `renderError(message, onRetry)` mounts only `div.board-error[role="alert"]` (`message` + `Retry` button, with zero filter labels).
- **Exact DOM inside `section.board-filters`** (children in deterministic order):
  1. `div.board-filters-controls`:
     - `div.board-filters-search`: `@openchamber/sdk/ui` `mountSearchField({ label: 'Search', placeholder: 'Search', value: ui.searchDraft ?? state.filters?.search ?? '', onChange: (value) => callbacks.onSearch(value) })`. SDK mounts `<button class="oc-sdk-search-clear">` (empty `textContent`, `aria-label="Clear search"`) and sets `data-active` from `value.trim() !== ''`; the `<input>` stays enabled while async commands run.
     - `div.board-filters-assignee`: `@openchamber/sdk/ui` `mountSelect({ label: 'Filter by assignee', value: matched ? matched.id : null, options, placeholder, disabled: options.length === 0 || ui.assigneeBusy !== null, onChange: (projectId) => callbacks.onAssignee(projectId) })` (where `options` are `{ id: p.id, label: p.name, hint: p.directory }` verbatim and `placeholder` is `'Loading projects...'` when `loading && options.length === 0`, `'Projects unavailable'` when `error && options.length === 0`, `'No projects available'` when `ready && options.length === 0`, `'All projects'` when `options.length > 0 && activeAssigneeId === undefined`, `'Select project'` when `options.length > 0 && activeAssigneeId !== undefined`), PLUS conditional `mountButton({ label: 'Clear assignee', loading: ui.assigneeBusy === 'clear', disabled: ui.assigneeBusy !== null, onClick: () => callbacks.onClearAssignee() })` (`clearHandle`) mounted **only** when `state.filters?.assigneeProjectId !== undefined`.
       - During `syncBoardFilters`: if `selectProps.disabled && view.assigneeGroup.querySelector('.oc-sdk-popup') !== null`, disposes `view.selectHandle` and mounts a fresh `mountSelect(view.assigneeGroup, selectProps)`; otherwise calls `view.selectHandle.update(...)`. For `clearHandle`: when `activeAssigneeId !== undefined` and `view.clearHandle === null`, mounts `mountButton` in `view.assigneeGroup`; when `activeAssigneeId === undefined` and `view.clearHandle !== null`, calls `view.clearHandle.dispose()` and sets `view.clearHandle = null`; when `activeAssigneeId !== undefined` and `view.clearHandle !== null`, calls `view.clearHandle.update({ loading: ui.assigneeBusy === 'clear', disabled: ui.assigneeBusy !== null })` and, if needed (such as after `selectHandle` remount), re-appends the `Clear assignee` button (`button.oc-sdk-btn`) so `.oc-sdk-select` stays child 0 and `Clear assignee` stays child 1.
     - `div.board-filters-archived`: `@openchamber/sdk/ui` `mountSwitch({ label: 'Show archived', checked: state.filters?.showArchived === true, disabled: ui.toggleBusy, onChange: (checked) => callbacks.onToggle(checked) })`.
  2. `div.board-filters-assignee-current` (`textContent`: `Filtered project: ${activeAssigneeId}`): mounted only when `activeAssigneeId !== undefined` and no project in `projects.projects` has `id === activeAssigneeId`.
  3. `div.board-filters-status` (`textContent`: `'Loading projects...'`): mounted only when `projects.status === 'loading' && projects.projects.length > 0`.
  4. `div.board-filters-host-error` (`textContent`: `projects.message`): mounted only when `projects.status === 'error'`.
  5. `div.board-filters-error` (`textContent`: active non-undefined messages from `[ui.errors.search, ui.errors.assignee, ui.errors.toggle]` joined with `'\n'`): mounted only when at least one owner error is defined (prior note nodes are removed before re-mounting notes on every sync).
- **Async filter state & error isolation**:
  - Typing in `Search`: guards `this.handlers !== undefined`, captures `generation = this.filterGeneration`, sets `this.searchDraft = value`, clears `filterErrors.search` (omitting the `search` key via object destructuring so `exactOptionalPropertyTypes` holds), calls `this.syncFiltersInPlace()` immediately (synchronizing SDK `props.value`, `data-active`, and hiding prior search error without rebuilding columns), increments `const seq = ++this.searchSeq`, and invokes `handlers.onSetBoardFilters({ search: value })`.
    - On resolve: if `generation === this.filterGeneration && seq === this.searchSeq`, clears `searchDraft = undefined` and clears `filterErrors.search`; in **all** resolve cases (including after `clear()`/`renderError()`), calls `this.renderBoard(next, handlers)` (painting the latest saved board while keeping `searchDraft` and any newer `filterErrors.search` if a newer `searchSeq` exists — so when an older request resolves after a newer request rejected out-of-order, `searchDraft` and `filterErrors.search` are preserved while columns show the saved board!). Note: while `searchDraft !== undefined`, the Search `<input>` shows `searchDraft` and the columns reflect `state.filters?.search` from the last saved board.
    - On reject: if `generation === this.filterGeneration && seq === this.searchSeq`, sets `filterErrors.search = messageOf(reason)`, keeps `searchDraft` in the input, and calls `this.syncFiltersInPlace()`; older rejections (`seq !== this.searchSeq` or mismatched `generation`) are ignored.
  - Selecting/clearing assignee (`submitAssigneeFilter` / `submitClearAssigneeFilter`) or toggling `Show archived` (`submitToggleFilter`): guards `this.handlers !== undefined` and matching busy flag idle (`this.assigneeBusy === null` or `!this.toggleBusy`), captures `generation = this.filterGeneration`, sets busy (`'select'`/`'clear'` or `toggleBusy = true`), clears only its own error (`filterErrors.assignee` or `filterErrors.toggle`), calls `this.syncFiltersInPlace()`, and invokes `onSetBoardFilters`. On resolve: if `generation === this.filterGeneration`, resets busy and clears only its own error; always calls `this.renderBoard(next, handlers)`. On reject: if `generation === this.filterGeneration`, resets busy, sets only its own error, and calls `this.syncFiltersInPlace()`; ignores mismatched `generation`. Resolving one filter owner never clears errors owned by another filter owner.
  - `setProjects(next)`: returns immediately on `projectsEqual(this.projects, next)`; otherwise clones `next`, calls `this.refreshCardMeta()` (preserving `7e6970b` footer updates), updates `this.filterView` via `this.syncFiltersInPlace()` whenever `this.state !== undefined && this.filterView !== null` **before** checking `this.detail === null`, and updates `this.assigneeView` if a view-mode detail panel is open. When `this.filterView === null` (before first `renderBoard` or after `clear()`/`renderError()`), `setProjects` mutates no DOM.
- **Columns, column switcher, forms, move prompts, and detail panels**:
  - `paint()` projects columns via `visibleColumns(state)` (7 columns default, 8 when `showArchived === true`) and cards/counts via `visibleCardsInColumn(state, column.id)`. `paintSwitcher` likewise iterates `visibleColumns(state)` and counts `visibleCardsInColumn(state, column.id).length` (7 switcher buttons default, 8 when `showArchived === true`), matching visible column headings. Empty visible columns still display with `<Title> 0`.
  - Create/edit/move/comment/assign actions never clear filters. A newly created card that fails `matchesBoardFilters` is saved in `kanban-flow.board`, closes `this.form`, and is omitted from rendered columns.
  - `paint()` drops `this.form = null` when `this.form !== null && !this.form.busy` and `this.form.columnId` is absent from `visibleColumns(state)`. If `this.form.busy`, it stays until `onCreateCard` settles (while a busy form's column is hidden, `+` on other columns is ignored like any busy form with no extra UI note; resolving paints cleanly, and rejecting sets `open.busy = false` so `paint()` drops the form without showing an error because its host column is hidden — accepted loss when the user hides the form's column before settlement).
  - `Archived` remains in `div.card-detail-move`'s `Move to` select options even when `showArchived` is off. In `paintMove(section, state, move, title)` (parameter renamed from `columnTitle` to `title` so it does not shadow imported domain `columnTitle`), when `this.move?.shown` targets a column in `visibleColumns(state)`, `section.card-move` mounts inside that `section.board-column` before `div.board-cards`; when `this.move?.shown` targets a column absent from `visibleColumns(state)` (`archived` with archive off), `paint()` calls `this.paintMove(this.root, state, this.move, columnTitle(this.move.columnId))`, mounting `section.card-move` directly under `#root` between `div.board-columns` and `section.card-detail`. Toggling `Show archived` migrates an open `archived` move prompt cleanly between `#root` and `section.board-column[data-column-id="archived"]`.
  - Drag-and-drop listeners live on visible `section.board-column` nodes, so dropping onto `archived` requires `showArchived: true`.
  - An open `section.card-detail` persists as long as `detail.cardId` exists in `state.tasks` (ignoring filter hiding and archiving), remaining the last child of `#root` (after `nav.board-switcher`, `div.board-columns`, and any root `section.card-move`).
  - Note on `card-assignee` wording: `7e6970b` added optional `div.board-card-meta` footers (`Priority`, assignee project name, comment count) to `div.board-card`; slice 7 keeps cards free of inline filter controls, while `board-columns` drops `"eight"` and replaces `no filter control` / `The archived column MUST be included` with filtered 7/8 column visibility.
- **CSS (`panel/style.css`)**:
  - `.board-filters`: `display: flex; flex-direction: column; gap: var(--board-gap); margin-bottom: var(--board-gap); min-width: 0;`
  - `.board-filters-controls`: `display: flex; flex-wrap: wrap; align-items: flex-end; gap: var(--board-gap); min-width: 0;`
  - `.board-filters-search`: `flex: 0 1 var(--board-column-width); min-width: 0;`
  - `.board-filters-assignee`: `display: flex; flex-wrap: wrap; align-items: flex-end; gap: var(--board-gap); min-width: 0;`
  - `.board-filters-archived`: `display: flex; align-items: center; min-width: 0;`
  - `.board-filters-assignee-current`, `.board-filters-status`: `min-width: 0; overflow-wrap: anywhere;`
  - `.board-filters-host-error`: `min-width: 0; overflow-wrap: anywhere; color: var(--oc-error-text);`
  - `.board-filters-error`: `min-width: 0; overflow-wrap: anywhere; white-space: pre-line; color: var(--oc-error-text);` (preserving newline separation between simultaneous per-owner errors)
  - `.board-columns + .card-move`: `margin-top: var(--board-gap);` (giving root-level `section.card-move` gap spacing below `.board-columns`)
  - Inside `@media (min-width: 40rem)`: extend the drawer margin rule from `#root:has(> .card-detail) > .board-columns` to `#root:has(> .card-detail) > .board-filters, #root:has(> .card-detail) > .board-columns, #root:has(> .card-detail) > .card-move { margin-inline-end: var(--board-detail-width); }` so the fixed right detail drawer (`--board-detail-width`) never overlaps `section.board-filters` or root-mounted `section.card-move` (`.board-switcher` is already `display: none` above `40rem`, and sticky below `.board-filters` at `<= 40rem`).
  - Zero `--name:` definitions and zero `px` tokens in any new/updated rule block (`#root` `padding: 12px` remains unchanged).

### Test Architecture
- `tests/support/dom.ts`: add `onSetBoardFilters` to `UNUSED_HANDLERS`; update `ZERO_HEADINGS` to the 7 default visible headings (`Triage 0` .. `Done 0`) and export `ALL_ZERO_HEADINGS` (all 8 headings including `Archived 0`).
- `tests/support/host.ts`: export `boardWithFilters(filters: BoardFilters, ...tasks: TaskCard[]): BoardState`.
- `tests/support/panel.ts`: add filter helpers strictly scoped to `section.board-filters`: `filterSection`, `searchInput`, `searchClearButton`, `setSearch`, `filterAssigneeTrigger`, `filterAssigneeTriggerText`, `openFilterAssignee`, `pickFilterAssignee`, `filterAssigneeOptionLabels`, `clearAssigneeFilterButton`, `showArchivedSwitch`, `filterErrorText`, `filterHostErrorText`, `filterCurrentText`. Existing `panel*`, `comment*`, and `assignee*` helpers remain scoped to `section.card-detail` / `section.card-assignee`.
- Update `tests/assigneePanelSync.test.ts`: scope all six `root.querySelector('.oc-sdk-select')` lookups (lines 277, 283, 290, 297, 305, 313) to `assigneeSection(root)?.querySelector('.oc-sdk-select') ?? null`, so `section.board-filters`'s select is never shadowed.
- Update impacted suites:
  - `tests/surface.test.ts` (7 default columns/headings/`+` buttons plus 3 filter bar buttons `['', 'No projects available', 'Show archived']` and 7 `nav.board-switcher` buttons, list of 7 default column ids without `archived`, `8` columns when `showArchived: true`, zero filter bar on pending/error).
  - `tests/createCard.test.ts` (lines 337–346 `ZERO_HEADINGS`/7 headings on cancel, line 529 `'+'` count 7, `nav.board-switcher` 7, `div.card-detail-move` `['Choose column']`, `mounts only the allowed controls`: 26 default / 27 labeled / 27 assigned / 28 both / +2 with `showArchived: true` / +1 with active `filters.assigneeProjectId` `Clear assignee`, filter bar preserved in edit mode, line 652 7 headings after reload error recovery).
  - `tests/commentPanel.test.ts` and `tests/assigneePanel.test.ts` (empty board assertions: 7 `+` buttons inside `.board-column-header`, 7 buttons inside `nav.board-switcher`, and 3 buttons inside `section.board-filters`).
  - `tests/boardPolish.test.ts` (`board with no tasks still has seven default columns` and `8` with `showArchived: true`).
  - `tests/boardAccess.test.ts` (`column switcher`: 7 buttons by default, 8 with `showArchived: true`, and switcher counts match `visibleCardsInColumn` under active search/assignee filters).
  - `tests/movePrompt.test.ts` (seed `{ filters: { showArchived: true } }` in drag-to-archived tests, plus tests for `Move to Archived` prompt in `#root` between `.board-columns` and `section.card-detail` when archive is hidden, and prompt migration when `Show archived` toggles).
- New test suites:
  - `tests/boardFiltersDomain.test.ts`: `setBoardFilters` patch/clear/canonicalization/idempotence/throw/immutability/reference-reuse, `visibleColumns`, `columnTitle`, `matchesBoardFilters` (case-insensitive `title`+raw `description`, comments ignored, whitespace `search` verbatim, `assigneeProjectId`, `showArchived`), `visibleCardsInColumn` ordering, and all seven `board.filters` preservation checks (`createCard`, `updateCard`, `moveCard`, `addComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`).
  - `tests/boardFiltersStore.test.ts`: serialization/deserialization round trips, canonical key order (`search`, `assigneeProjectId`, `showArchived`), byte-identical slice-6 boards when unset, `{ tasks: [], filters: ... }` not collapsing, strict rejection of `{}`, unrecognized keys (alone or alongside valid keys), `search: ''`, `showArchived: false`, or blank `assigneeProjectId`, validation order after `userLabel`, in-memory serialize blank-project guard, oversize `saveBoard` error and oversize `loadBoard`.
  - `tests/boardFiltersCommand.test.ts`: `onSetBoardFilters` via `applyAndSave`, queue ordering, token bump, single `saveBoard(` check, concurrent cross-surface patch preservation (`search` + `showArchived`), failure recovery, oversize error, both panel and page writing `kanban-flow.board`.
  - `tests/boardFiltersPanel.test.ts`: static render & all 5 placeholders, `Filtered project: <id>` fallback, Search typing keeping `<input>` identity/focus/caret + out-of-order async resolve/reject (`seq === searchSeq`, `searchDraft` preserved while columns hold last saved `state.filters?.search`) + `Escape`/clear reset, `Escape` on empty `Search` keeping open move prompt / create form / detail panel intact, `Filter by assignee` + `Clear assignee` reset, `Show archived` toggling 7 <-> 8 columns & switcher buttons and card visibility, non-destructive filter reset, no auto-clear on create/move, busy vs non-busy create form on hidden column, open `card-detail` survival, root `section.card-move` mount & migration, `setProjects` running `refreshCardMeta()` and in-place filter sync before `detail === null` check + popup-disable remount, single disposal of all four `BoardFiltersView` handles + balanced `window` `resize`/`scroll` listeners across `clear()`/`renderError()`/popup-disable remount, `outerHTML` parity (`normalizeSelectIds`) without duplicate note nodes, zero `MutationObserver` DOM mutations on equal `ProjectsState` with `detail === null`, zero `focus`/`scrollIntoView` calls during mount/typing/sync/`Clear assignee`/`Show archived`/popup-closed `setProjects`/popup-disable `setProjects`, both `panel` & `page` surfaces and reload persistence.
  - `tests/boardFiltersStyles.test.ts`: CSS rules for `.board-filters*` (including `white-space: pre-line` on `.board-filters-error`), `.board-columns + .card-move`, and `@media (min-width: 40rem)` drawer margins (`#root:has(> .card-detail) > .board-filters` and `> .card-move`), zero `--` and zero `px` in all new/modified rules, `#root` `padding: 12px` preserved, and `src/ui/surfaceRenderer.ts` clean of `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, and `scrollIntoView`.
  - `tests/boardFiltersSource.test.ts`: `src/ui/boardFilters.ts` free of circular `surfaceRenderer` import, importing `ProjectsState` via `import type` only, and clean of `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, `scrollIntoView`, and host session/list APIs; `src/ui/surfaceRenderer.ts` importing `columnTitle` and `moveNeedsConfirmation`; `src/panel.ts` and `src/page.ts` clean of `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, and `scrollIntoView`.

### Downstream Obligations
- **Goal documents**: `openspec/goals/hermes-kanban-board/*` stay unedited; queue item 1's initial 8-column unfiltered description is superseded for default view by queue line 9 and entry 7.
- **Slice 8 (`kanban-08-card-dependencies`) & non-view logic (slices 11, 17–19, 25)**: Read `board.tasks` / `cardsInColumn`, never `visibleCardsInColumn` or `matchesBoardFilters`, so links, child counters, agent tools, and dispatchers see archived and filtered cards.
- **Slice 9 (`kanban-09-board-persistence`)**: As slice 6 established for assign/unassign without editing `queue.md`, slice 9 narrows `queue.md` entry 9 in its own design/specs: `setBoardFilters` is per-keystroke view-state without a card and MUST NOT append event-log entries.
- **Slice 11 (`kanban-11-host-service`)**: `onSetBoardFilters` moves to a dedicated service command alongside card commands; service import/persistence MUST preserve and validate `filters` using the same canonical schema (`parseBoardFilters` / `serializeBoardState` rules), and agent tools/dispatcher read `board.tasks`.
- **Slices 17, 18, 20 (`kanban-17`, `kanban-18`, `kanban-20` board settings)**: Do NOT place board settings inside `BoardFilters` (strict key allowlist rejects unknown keys); any new top-level document keys must be added explicitly to `deserializeBoardState` and `serializeBoardState` (otherwise `saveBoard` drops them).
- **Slice 15 (`kanban-15-multi-board`) & Slice 16 (`kanban-16-live-board`)**: `filters` remain stored per board document (`kanban-flow.board`); slice 16 must decide how incoming live updates apply remote `filters` to open surfaces and MUST at minimum preserve active `searchDraft` without closing open `card-detail` or `card-move` panels.
- **Slice 19 (`kanban-19-bulk-card-actions`)**: Use `visibleCardsInColumn` as the single source of visible cards and explicitly define selection behavior when active filters or bulk archive hide selected cards.
- **Slice 22 (`kanban-22-tenant-filter`)**: Extends `BoardFilters`, `parseBoardFilters`, `serializeBoardState`, and `matchesBoardFilters`'s predicate pipeline with `tenant` (`null` clear convention).

## Risks / Trade-offs

- [No approved debounce or queue cap: rapid typing in `Search` triggers one `applyAndSave` cycle per keystroke against `host.storage` (and `host.serviceRequest` in slice 11)] → Serialized `tail` queue, `searchSeq`, and `searchDraft` prevent out-of-order UI flickers and preserve input focus/caret; debounce recommendation stays documented in Open Questions for user approval.
- [Boards near the 64 KiB `GUEST_STORAGE_VALUE_BYTES` limit can reject filter changes once serialized JSON grows by `filters`] → `saveBoard` rejects without partial write, `searchDraft` stays intact, and `div.board-filters-error` surfaces the storage size error cleanly until slice 11 moves persistence to the host service.
- [Rejecting unrecognized keys in `filters` prevents silent data loss on save, at the cost that rolling back from a future slice writing a new filter key (e.g., slice 22 `tenant`) fails deserialization on a slice-7 build, and any externally corrupted `filters` object blocks all `applyAndSave` commands since `loadBoard` runs before every command and `storage.delete` is never called] → Strict validation is intentional under `no-implicit-defaults-fallbacks` so corrupted or unsupported `filters` fail loud until externally repaired or explicitly migrated.
- [Two open surfaces sharing one board document overwrite or interleave filters per patch (`search` from panel, `showArchived` from page) without live sync until slice 16] → Partial-patch `setBoardFilters` inside `applyAndSave` re-reads storage before writing so independent filter keys and card edits from the other surface are preserved.

## Migration Plan

No storage migration is required: existing slice 1–6 boards without `filters` load cleanly and serialize byte-identically when filters stay unset. Rebuild `panel/main.js` and `panel/page.js` with `bun run build`, and verify with `bun run check` (`format:check`, `lint`, `typecheck`, `test`, `build`, `verify:manifest`). Rollback to a slice-6 build loads slice-7 boards without throwing (`deserializeBoardState` ignores unknown top-level keys) and drops `filters` on the next `saveBoard`. Conversely, rolling back from a future slice that writes an unrecognized filter key (such as slice 22 `tenant`) to slice 7 fails deserialization until upgraded back or cleared.

## Open Questions

- **Debounce / queue-depth limit (recommendation only, NOT installed under `no-unapproved-limits.mdc`)**: Recommend approving a search input debounce timer or queue-depth bound before or during slice 11 (`host.serviceRequest`), since every search keystroke currently runs a full `applyAndSave` storage round trip. Left un-installed (`every keystroke = one applyAndSave`).
