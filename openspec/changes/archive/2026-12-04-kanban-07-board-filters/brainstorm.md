> Superseded where updated in `design.md` and `specs/` (strict `filters` key whitelist rejecting any unrecognized key, `seq === searchSeq` replacing `searchInFlight`, `white-space: pre-line` on `.board-filters-error`, and `tests/assigneePanelSync.test.ts` lines 270–306).

## Design Summary

The seventh slice adds three board filters above `.board-columns` on both the rail panel and the full-screen page: a case-insensitive substring search across card `title` and `description`, an assignee project filter backed by `ProjectsState` and `card.assigneeProjectId`, and a "Show archived" switch that controls whether the `archived` column and its cards are visible. Filters never delete cards, resetting/clearing filters restores the prior card set, and selected filters are persisted in the `kanban-flow.board` document per `queue.md` entry 7.

### Contract

Domain (`src/domain/board.ts`, exported from `src/domain/index.ts`):

- Exports added from `src/domain/index.ts`: `BoardFilters`, `SetBoardFiltersInput`, `setBoardFilters`, `visibleColumns`, `columnTitle`, `matchesBoardFilters`, `visibleCardsInColumn`.
- `BoardFilters = { readonly search?: string; readonly assigneeProjectId?: string; readonly showArchived?: boolean }`. Absent fields mean that filter is off: `search` is present only when non-empty (`!== ''`), `assigneeProjectId` is present only when non-blank (`trim() !== ''`, matching `setCardAssignee`), and `showArchived` is present only as `true` (never stored as `false`).
- `BoardState` gains `readonly filters?: BoardFilters`. `createEmptyBoard()` is unchanged and omits `filters`. Existing pure commands (`createCard`, `updateCard`, `moveCard`, `addComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`) already return `{ ...board, columns: BOARD_COLUMNS, ... }` and preserve `board.filters` when present and omit it when absent.
- `SetBoardFiltersInput = { readonly search?: string; readonly assigneeProjectId?: string | null; readonly showArchived?: boolean }`. Only fields provided (`!== undefined`) in `input` are updated; omitted fields keep their existing value from `board.filters` (`input = {}` is valid and returns an unchanged filter set):
  - `input.search`: `''` clears `search`; any non-empty string (including spaces, stored verbatim without trimming) sets `search`.
  - `input.assigneeProjectId`: `null` clears `assigneeProjectId`; if a string has `trim() === ''`, `setBoardFilters` throws `Project id is required` (matching `setCardAssignee`); otherwise stores `input.assigneeProjectId` verbatim.
  - `input.showArchived`: `true` sets `showArchived: true`; `false` clears `showArchived`.
  - Clearing convention note: unlike `assigneeProjectId` (which clears via `null`), `search` clears via `''` because SDK `mountSearchField` emits `''` on clear. Slice 22 (`kanban-22-tenant-filter`, where empty string means "no tenant") will use `null` for clear.
  - When all three resulting fields are unset, `setBoardFilters` omits `filters` completely from the returned `BoardState` (preserving `columns`, `tasks`, `userLabel`, and any unknown future board keys, and reusing the exact `board.tasks` array reference). Input `board` and `input` are never mutated, including when throwing. `setBoardFilters` is idempotent: calling it with values matching the current filters succeeds and returns a valid `BoardState` (and writes once when invoked via `onSetBoardFilters`). No length limit is imposed on `search` or `assigneeProjectId`.
- `visibleColumns(board: BoardState): readonly ColumnDefinition[]` returns `BOARD_COLUMNS` (all 8 columns) when `board.filters?.showArchived === true`, and `BOARD_COLUMNS.filter((column) => column.id !== 'archived')` (the 7 columns `triage` through `done`) otherwise.
- `columnTitle(columnId: ColumnId): string` returns the `title` of the matching entry in `BOARD_COLUMNS` (or throws `Unknown column: <columnId>` if absent), so UI code never switches on or embeds `archived` literals.
- `matchesBoardFilters(card: TaskCard, filters: BoardFilters | undefined): boolean` composes three named internal predicates (facilitating slice 22 adding tenant filtering cleanly without rewriting existing logic):
  1. Archive predicate: returns `false` if `card.columnId === 'archived' && filters?.showArchived !== true`.
  2. Search predicate: if `filters?.search !== undefined && filters.search !== ''`, checks `filters.search.toLowerCase()` as a substring against `card.title.toLowerCase()` and raw `card.description.toLowerCase()` (Markdown source, unrendered; comment text is not searched); returns `false` if neither contains it.
  3. Assignee predicate: if `filters?.assigneeProjectId !== undefined`, returns `false` unless `card.assigneeProjectId === filters.assigneeProjectId`.
  - Otherwise returns `true`.
- `visibleCardsInColumn(board: BoardState, columnId: ColumnId): TaskCard[]` returns `[]` when `columnId === 'archived' && board.filters?.showArchived !== true`; otherwise returns `cardsInColumn(board, columnId).filter((card) => matchesBoardFilters(card, board.filters))`, preserving `cardsInColumn` ordering (priority ascending, then `createdAtIso` ascending, then `tasks` array order).
- All domain invariants and non-view pickers in current and later slices (dependencies, `N/M` child counters, agent tools, dispatcher, decompose, swarm) operate on `board.tasks` / `cardsInColumn`, never `visibleCardsInColumn` (`visibleCardsInColumn` and `matchesBoardFilters` are strictly for view projection and slice-19 visible bulk selection).

Store (`src/store/boardRepository.ts`, storage key `kanban-flow.board` unchanged):

- Backward compatibility: every new field is optional. Slice 1–6 boards without `filters` load cleanly with `filters` omitted, and `serializeBoardState` produces byte-identical JSON when `filters` is absent. Rollback to a slice-6 build is non-destructive on load (`deserializeBoardState` ignores unknown top-level keys) but will drop `filters` on the next `saveBoard`.
- `serializeBoardState(state)`:
  - If `state.filters !== undefined` and `state.filters.assigneeProjectId !== undefined && state.filters.assigneeProjectId.trim() === ''`, throws `Invalid board payload in storage` so invalid in-memory filters can never write an un-loadable payload.
  - Otherwise writes `filters` at the top level after `userLabel` only when `state.filters` has at least one active value (`search` non-empty, `assigneeProjectId` non-blank, or `showArchived === true`), with canonical key order `search`, `assigneeProjectId`, `showArchived` (omitting `search: ''`, `showArchived: false`, and an empty `filters` object).
- `deserializeBoardState(raw)` validates in order: `undefined` -> `createEmptyBoard()`; non-plain-object or non-array `tasks` -> `Invalid board payload in storage`; every task element in `tasks` in order -> `Invalid task record: ...`; top-level `userLabel` -> `Invalid board payload in storage`; top-level `filters` -> `Invalid board payload in storage`.
  - When `'filters' in raw`: `raw.filters` must be a plain object (`isRecord`); if `'search' in raw.filters`, it must be a string with `!== ''`; if `'assigneeProjectId' in raw.filters`, it must be a string with `trim() !== ''` (kept verbatim); if `'showArchived' in raw.filters`, it must be strictly `true` (`false`, `null`, strings, or numbers throw); at least one of those three active filter keys must be present (an empty `{}` or unrecognized-only `{ unknown: 1 }` `filters` throws `Invalid board payload in storage`, while unrecognized keys alongside a valid active filter key are ignored on load and omitted on serialize; slice 22 will add `tenant` via its own spec delta).
  - Returns a fresh `filters` object containing only the recognized active keys in canonical order `search`, `assigneeProjectId`, `showArchived`, included on `BoardState` only when `'filters' in raw` (`{ tasks: [], filters: { showArchived: true } }` does not collapse to `createEmptyBoard()`).
- Size guard: `saveBoard` keeps rejecting serialized boards over `GUEST_STORAGE_VALUE_BYTES` (`Board is too large for host storage: <bytes> bytes, limit <limit>`) without truncation; `loadBoard` never writes and never rejects by byte size.

Command (`src/ui/boardReady.ts`):

- `BoardHandlers` gains `onSetBoardFilters(input: SetBoardFiltersInput): Promise<BoardState>`.
- In `src/ui/boardReady.ts`, `onSetBoardFilters` executes through the shared private `applyAndSave` helper alongside all prior commands: waits on `tail`, reads `loadBoard(BOARD_STORAGE_KEY)` from `latestHost`, applies `setBoardFilters(board, input)`, writes via the single `saveBoard(` call site, increments load token `current`, and resolves `next`. Re-reading storage before applying the patch preserves concurrent changes to other cards or other filter keys made on the other surface. Errors reject without writing or advancing `current` and never stall subsequent queued commands. No event log entry is written in this slice.

UI (`src/ui/surfaceRenderer.ts`, `src/ui/boardFilters.ts`, `panel/style.css`):

- **Module split for `/blocked|done|archived/` compliance**: Filter bar DOM construction, state synchronization, and UI labels (`'Show archived'`, `board-filters-archived`) live in a dedicated module `src/ui/boardFilters.ts` (parallel to `src/ui/markdownView.ts`). `src/ui/surfaceRenderer.ts` imports `mountBoardFilters` / `syncBoardFilters` / `disposeBoardFilters` and domain helpers (`visibleColumns`, `visibleCardsInColumn`, `columnTitle`), keeping `src/ui/surfaceRenderer.ts` 100% free of any match for `/blocked|done|archived/` in any case, string, identifier, or comment, and keeping `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, `scrollIntoView` absent from both `src/ui/surfaceRenderer.ts` and `src/ui/boardFilters.ts` (and no `startSession`/`openSession`/`listProjects`/`listWorktrees`/`listSessions` anywhere in `src/`).
- **`FilterView` lifecycle & DOM structure**:
  - `SurfaceRenderer` mounts `section.board-filters` once on the first board paint (after `clear()` / `renderError()` / initial render) as the first child of `#root`, before `div.board-columns`. Subsequent `paint()` calls remove only the board body (`.board-columns, .card-detail, .card-move`) and update `section.board-filters` in place via `syncBoardFilters`, preserving the Search `<input>` element, focus, and caret position. Filter handles are owned by `FilterView` (NOT pushed to `SurfaceRenderer.handles`) and disposed only by `clear()` and `renderError()`.
  - `section.board-filters` children in order:
    1. `div.board-filters-controls` containing:
       - `div.board-filters-search` mounting `@openchamber/sdk/ui` `mountSearchField` (`label: 'Search'`, `placeholder: 'Search'`, `value: searchDraft ?? state.filters?.search ?? ''`, `onChange: (value) => submitSearchFilter(value)`). Note: SDK `mountSearchField` always mounts `<button class="oc-sdk-search-clear" aria-label="Clear search">`, sets `data-active` via `value.trim() !== ''`, and calls `onChange('')` on Escape (when `input.value !== ''`) or clear-button click (when `props.value !== ''`; clear-button click triggers SDK's internal `input.focus()`). Note on whitespace-only search (`'   '`): kept verbatim and filters cards, while SDK sets `data-active="false"` (clear icon hidden by SDK CSS; `Escape` or backspace still clears it).
       - `div.board-filters-assignee` mounting `@openchamber/sdk/ui` `mountSelect` (`label: 'Filter by assignee'` — distinct from `'Assignee'` inside `section.card-assignee` — `searchable` omitted, `options: projects.map((p) => ({ id: p.id, label: p.name, hint: p.directory }))`, `value: matched ? matched.id : null`, `placeholder`: `'Loading projects...'` / `'Projects unavailable'` / `'No projects available'` when `options.length === 0`, `'All projects'` when `options.length > 0 && activeAssigneeId === undefined`, `'Select project'` when `options.length > 0 && activeAssigneeId !== undefined`, `disabled: options.length === 0 || assigneeFilterBusy !== null`, `onChange: (projectId) => submitAssigneeFilter(projectId)`) plus, ONLY when `activeAssigneeId = state.filters?.assigneeProjectId` is defined, `mountButton` labeled `'Clear assignee'` (`loading: assigneeFilterBusy === 'clear'`, `disabled: assigneeFilterBusy !== null`, `onClick: () => submitClearAssigneeFilter()`). When remounting `mountSelect` on open-popup disable during `setProjects`, `Clear assignee` (if present) is re-appended inside `div.board-filters-assignee` after the select container.
       - `div.board-filters-archived` mounting `@openchamber/sdk/ui` `mountSwitch` (`label: 'Show archived'`, `checked: isArchiveShown`, `disabled: toggleFilterBusy`, `onChange: (checked) => submitToggleFilter(checked)`).
    2. `div.board-filters-assignee-current` (`textContent`: `Filtered project: <activeAssigneeId>`) — mounted whenever `activeAssigneeId !== undefined` and no item in `this.projects.projects` matches it (mirroring `card-assignee-current`).
    3. `div.board-filters-status` (`textContent`: `'Loading projects...'`) — mounted when `this.projects.status === 'loading'` and `options.length > 0` (mirroring `card-assignee-status`).
    4. `div.board-filters-host-error` (`textContent`: `this.projects.message`) — mounted when `this.projects.status === 'error'`.
    5. `div.board-filters-error` (`textContent`: active owner errors joined with `'\n'`) — mounted when at least one filter error (`errors.search`, `errors.assignee`, `errors.toggle`) is defined.
- **Visible columns, counts, and post-command card visibility**:
  - `paint()` renders `visibleColumns(state)` (7 columns `triage`..`done` when `showArchived !== true`, 8 columns when `showArchived === true`), and `paintColumn()` counts and renders `visibleCardsInColumn(state, id)`. Column headings show the filtered visible count (e.g. `Triage 0` when all cards in `triage` are filtered out; empty visible columns remain on screen).
  - Creating, editing, moving, or assigning a card never auto-clears active filters: if the resulting card no longer passes `matchesBoardFilters` (e.g. newly created card with unassigned project under an active assignee filter), it is saved in storage and omitted from visible columns/counts while the create form closes cleanly.
  - When `paint()` runs and `this.form !== null` targets a column not in `visibleColumns(state)`: if `!this.form.busy`, `this.form` is dropped (`null`) cleanly without error; if `this.form.busy`, it remains until its `onCreateCard` promise settles.
- **Async filter command lifecycle, generation guard, and error isolation**:
  - Filter controller tracks `filterGeneration` (incremented on `clear()` and `renderError()`), `searchSeq`, `searchInFlight`, `searchDraft: string | undefined`, `assigneeFilterBusy: 'select' | 'clear' | null`, `toggleFilterBusy: boolean`, and per-owner errors `{ search?: string; assignee?: string; toggle?: string }`.
  - Typing in Search updates `searchDraft` synchronously, updates `searchHandle.update({ value })` immediately so SDK `props.value` and `data-active` stay synchronized, clears `errors.search`, increments `searchSeq` and `searchInFlight`, and calls `handlers.onSetBoardFilters({ search: value })` without disabling the search input. On settle (resolve OR reject) with matching `generation`: `searchInFlight` decrements by 1. On resolve with matching `generation`: if `searchInFlight === 0`, clears `searchDraft = undefined` and `errors.search = undefined`; in every resolve case (including after `clear()`/`renderError()`), calls `renderBoard(next, handlers)` (painting the saved board over any error screen, while keeping `searchDraft` in the input if newer searches remain in flight). On reject with matching `generation` and `seq === searchSeq`: sets `errors.search = messageOf(reason)`, preserves `searchDraft` in the input, and syncs the filter bar (`paint` / `syncBoardFilters`); stale search rejections (`seq !== searchSeq` or old `generation`) are ignored. Any `searchDraft !== undefined` persists across unrelated `renderBoard` calls until `search` succeeds or `clear()`/`renderError()` resets it.
  - Assignee select/clear (`assigneeFilterBusy`) and Show archived toggle (`toggleFilterBusy`) set their respective busy flag, clear only their own error, sync `FilterView`, and call `handlers.onSetBoardFilters(...)`. On resolve: reset their busy flag and own error, and always call `renderBoard(next, handlers)` (even after `clear()`/`renderError()`). On reject with matching `generation`: reset their busy flag, set only their own error (`errors.assignee` or `errors.toggle`), and re-sync `FilterView`; rejections with old `generation` are ignored. `errors` from one filter control are never cleared by another filter control resolving.
  - `setProjects(next)`: skips work (`0` DOM mutations) when `projectsEqual(this.projects, next)`; otherwise clones `next`, updates `filterView` (whenever `state !== undefined && filterView !== null`, BEFORE any `detail` early return!), and updates `assigneeView` (when view-mode detail panel is open). Before first `renderBoard` (`state === undefined`), `setProjects` only stores `this.projects`.
- **Interaction with `Move to Archived`, `card-detail`, and `card-move`**:
  - `Move to Archived` button remains in `div.card-detail-move` even when `showArchived` is off.
  - When `this.move?.shown` targets a column in `visibleColumns(state)`, `section.card-move` mounts inside that `section.board-column` before `div.board-cards`; when `this.move?.shown` targets a column NOT in `visibleColumns(state)` (`archived` when `showArchived !== true`), `paint()` mounts `section.card-move` as a direct child of `#root` immediately after `div.board-columns` and before `section.card-detail` (using `columnTitle(move.columnId)` for the prompt text), keeping `root.lastElementChild === panel(root)` whenever a panel is open. `removeBoardBody` / `clear` remove `.columns, .card-detail, .card-move` so root prompts never duplicate. Toggling `showArchived` moves an open `archived` prompt between `#root` and `section.board-column[data-column-id="archived"]`.
  - An open `section.card-detail` remains open as long as `detail.cardId` exists in `state.tasks` (filters never delete cards, so a filtered-out card or newly archived card keeps its panel until `Close`, deletion, or load error).
  - Non-popup paths in `surfaceRenderer.ts` and `boardFilters.ts` make zero `focus(` or `scrollIntoView` calls (note SDK's internal `clearValue` calls `input.focus()`, excluded like SDK `mountSelect` popup calls).
- **CSS (`panel/style.css`)**:
  - `.board-filters`: `display: flex; flex-direction: column; gap: var(--board-gap); margin-bottom: var(--board-gap); min-width: 0;`
  - `.board-filters-controls`: `display: flex; flex-wrap: wrap; align-items: flex-end; gap: var(--board-gap); min-width: 0;`
  - `.board-filters-search`: `flex: 0 1 var(--board-column-width); min-width: 0;`
  - `.board-filters-assignee`: `display: flex; flex-wrap: wrap; align-items: flex-end; gap: var(--board-gap); min-width: 0;`
  - `.board-filters-archived`: `display: flex; align-items: center; min-width: 0;`
  - `.board-filters-assignee-current`, `.board-filters-status`, `.board-filters-host-error`, `.board-filters-error`: `min-width: 0; overflow-wrap: anywhere;`
  - Zero `--name:` definitions and zero `px` values in any new rule block (`#root` `padding: 12px` stays untouched).

Spec deltas:

- **ADDED `board-filters`**: domain filter types & functions (`BoardFilters`, `SetBoardFiltersInput`, `setBoardFilters`, `visibleColumns`, `columnTitle`, `matchesBoardFilters`, `visibleCardsInColumn`), `onSetBoardFilters` command, filter bar UI (`src/ui/boardFilters.ts` + `src/ui/surfaceRenderer.ts`), filter styles, and filter preservation across existing domain commands.
- **MODIFIED `board-columns`**:
  - `Empty board document`: `BoardState` MAY carry `filters?: BoardFilters`; `createEmptyBoard()` omits `filters`.
  - `Board storage load`: `deserializeBoardState` validates `filters` after `userLabel` (`Invalid board payload in storage`), rejects invalid/empty `filters`, normalizes recognized keys in canonical order `search`, `assigneeProjectId`, `showArchived`; `Empty task array` includes `filters`; `serializeBoardState` writes `filters` after `userLabel` when valid and non-empty (throwing on blank in-memory `assigneeProjectId`); `saveBoard` single-caller list includes `onSetBoardFilters`.
  - `Column headings`: paints `section.board-filters` above `.board-columns`; `.board-columns` paints `visibleColumns(state)` (7 columns by default, 8 with `showArchived: true`) and counts `visibleCardsInColumn(state, id)`; `clear()` / `renderError()` also remove `section.board-filters` and `.card-move`.
  - `All columns stay on one row`: visible columns (7 default, 8 with `showArchived: true`) stay in one horizontal scrolling row; allowed controls include `section.board-filters` (`Search` input + `.oc-sdk-search-clear`, `Filter by assignee` trigger + optional `Clear assignee`, `Show archived` switch), updating `No controls` (3 filter buttons + 7 `+` buttons = 10 on empty default board) and `Only the allowed controls` (25 / 26 / 27 / +1 for `showArchived` / +1 for active filter assignee).
- **MODIFIED `card-creation`**:
  - `Domain function createCard`: preserves `board.filters` when present, omits when absent.
  - `Create form` scenario `Empty board has eight plus buttons` (kept with same scenario name or updated body noting 7 visible `+` buttons by default, 8 with `showArchived: true`, plus filter controls).
- **MODIFIED `card-editing`**:
  - `Domain function updateCard`: preserves `board.filters`.
  - `Detail panel`: notes open panel remains when a card is hidden by filters (`state.tasks` membership, not visible list).
  - `Panel follows loads`: adds filter command results to `renderBoard` list keeping panel drafts/mode/errors/busy flags.
- **MODIFIED `card-move`**:
  - `Domain function moveCard`: preserves `board.filters`.
  - `Move prompt`: `section.card-move` mounts inside `section.board-column` when target column is in `visibleColumns(state)` and as direct child of `#root` after `.board-columns` (before `section.card-detail`) when target column is hidden; `dragover`/`drop` apply to visible columns; drag onto `archived` requires `showArchived: true`.
  - `Move follows renders and loads`: adds filter command results to `renderBoard` list keeping open prompt (or moving it between `#root` and `archived` column when `showArchived` toggles).
- **MODIFIED `card-comments` & `card-assignee`**: note preservation of `board.filters` alongside `userLabel` (and `card-assignee` clarifies select helper scoping vs `Filter by assignee` in `section.board-filters`).

Test support & impacted tests:

- `tests/support/dom.ts`: add `onSetBoardFilters` to `UNUSED_HANDLERS`; define `ZERO_HEADINGS` (7 default visible headings: `Triage 0` .. `Done 0`) and `ALL_ZERO_HEADINGS` (8 headings including `Archived 0`).
- `tests/support/host.ts`: add concrete `export function boardWithFilters(filters: BoardFilters, ...tasks: TaskCard[]): BoardState`.
- `tests/support/panel.ts`: add helpers strictly scoped to `section.board-filters` (`filterSection`, `searchInput`, `searchClearButton`, `setSearch`, `filterAssigneeTrigger`, `filterAssigneeTriggerText`, `openFilterAssignee`, `pickFilterAssignee`, `filterAssigneeOptionLabels`, `clearAssigneeFilterButton`, `showArchivedSwitch`, `filterErrorText`, `filterHostErrorText`, `filterCurrentText`).
- Scope all existing select lookups in `tests/assigneePanelSync.test.ts` (lines 245–306) to `section.card-assignee` (`assigneeSection(root)`), so the earlier `.oc-sdk-select` inside `section.board-filters` is never shadowed.
- Update impacted tests with exact updated column/button counts: `tests/surface.test.ts` (7 default columns/headings/`+` buttons, 8 with `showArchived: true`, filter controls present), `tests/createCard.test.ts` (7 default headings, `mounts only the allowed controls`: 25 default / 26 labeled or assigned / 27 both / +1 with `showArchived: true`, edit mode preserves `section.board-filters`, load error drops `section.board-filters`), `tests/commentPanel.test.ts` (7 `+` buttons in `.board-columns`, 3 filter buttons in `section.board-filters`), `tests/assigneePanel.test.ts` (7 `+` buttons in `.board-columns`, 3 filter buttons in `section.board-filters`), and `tests/movePrompt.test.ts` (seed `{ filters: { showArchived: true } }` when testing drag/drop onto `archived` column, plus tests for `Move to Archived` prompt in `#root` when `showArchived` is off and toggling `showArchived` with open prompt).

## Alternatives Considered

### Alternative A: Optional `BoardFilters` in `kanban-flow.board` + partial-patch `setBoardFilters` + persistent `FilterView` in `src/ui/boardFilters.ts` (chosen)

- **Approach**: Store optional `filters` in `BoardState` (`kanban-flow.board`), update via partial-patch `setBoardFilters` through `applyAndSave`, derive `visibleColumns` / `visibleCardsInColumn` / `columnTitle` in `src/domain/board.ts`, and mount a persistent `section.board-filters` bar in `src/ui/boardFilters.ts`.
- **Pros**: Satisfies `queue.md` ("Выбранные фильтры сохраняются в документе доски"); keeps slice 1–6 documents byte-identical when filters are unset; keeps Search `<input>` identity/focus without an unapproved debounce timer; keeps `src/ui/surfaceRenderer.ts` 100% free of `/blocked|done|archived/`; preserves concurrent surface updates via patch semantics.
- **Cons**: Requires updating existing tests that assumed 8 always-visible columns and `+`-only empty boards, and shares document-level filters across surfaces.
- **Why chosen**: Smallest, cleanest architecture faithful to `queue.md`, slices 1–6 patterns, and the no-implicit-default / no-unapproved-limit rules.

### Alternative B: Keep filters as ephemeral UI-only state in `SurfaceRenderer`

- **Approach**: Hold `search`, `assigneeProjectId`, `showArchived` only in memory on `SurfaceRenderer` without touching `BoardState` or `boardRepository.ts`.
- **Pros**: Simpler store and no serialization changes or cross-surface coupling.
- **Cons**: Directly contradicts `queue.md` line 65 ("Выбранные фильтры сохраняются в документе доски"): reloading the panel or page would lose selected filters.
- **Why not chosen**: Violates explicit requirement in `queue.md`.

### Alternative C: Store filters in a separate `kanban-flow.filters` storage key

- **Approach**: Read/write a second storage key alongside `kanban-flow.board`.
- **Pros**: Avoids adding `filters` to `BoardState`.
- **Cons**: Violates `queue.md` ("в документе доски") and the slices 1–10 two-key constraint (one key for board document, second key for event log in slice 9), and would complicate slice 11 service migration and slice 15 per-board documents.
- **Why not chosen**: Breaks the single-document model.

### Alternative D: Optimistic local filtering + debounced timer save

- **Approach**: Filter cards immediately in UI memory and wait N ms via `setTimeout` before saving to `kanban-flow.board`.
- **Pros**: Fewer storage writes during rapid typing.
- **Cons**: Introduces an unapproved wall-clock timer limit (`no-unapproved-limits.mdc`), risks losing filter state on quick close/reload or showing filtered state after a 64 KiB `saveBoard` failure, and diverges from every prior slice's "paint saved `BoardState` on resolve" model.
- **Why not chosen**: Unapproved timing limit and inconsistent failure semantics.

## Agreed Approach

Alternative A with the contract above.

## Key Decisions

- D1 (decided): `BoardFilters` (`search`, `assigneeProjectId`, `showArchived`) is persisted optionally in `BoardState.filters` inside `kanban-flow.board`, omitted when all three filters are unset/off so slice 1–6 boards remain unchanged.
- D2 (decided): `setBoardFilters` accepts a partial patch (`SetBoardFiltersInput`) and applies it to the freshly re-read board inside `applyAndSave` (single `saveBoard(` call site), preventing concurrent filter or card commands from overwriting unrelated keys. `setBoardFilters` is idempotent.
- D3 (decided): `visibleColumns`, `visibleCardsInColumn`, `matchesBoardFilters`, and `columnTitle` live in `src/domain/board.ts`, and filter UI code/labels (`'Show archived'`, `board-filters-archived`) live in `src/ui/boardFilters.ts`, so `src/ui/surfaceRenderer.ts` has zero matches for `/blocked|done|archived/`.
- D4 (decided): Search matches exact non-empty substring case-insensitively (`toLowerCase().includes(...)`) against card `title` and raw `description` (Markdown source, unrendered; comments are not searched), without trimming `search` or imposing length limits (whitespace-only `search` is stored/matched verbatim; accepted SDK quirk: `mountSearchField` sets `data-active="false"` hiding `.oc-sdk-search-clear`, while `Escape` or backspace still clears it).
- D5 (decided): `archived` column and `archived` cards are hidden whenever `showArchived !== true`; when `showArchived === true`, `archived` appears as the 8th column and its cards are also filtered by active `search` and `assigneeProjectId`.
- D6 (decided): Assignee filter reads `ProjectsState` (`Filter by assignee` select with `All projects` placeholder when non-empty and unselected) and matches `card.assigneeProjectId === selectedProjectId`; when selected project is missing from host projects or list is empty, `.board-filters-assignee-current` shows `Filtered project: <id>` and `Clear assignee` is disabled only while an assignee filter command is in flight (`assigneeFilterBusy !== null`).
- D7 (decided): Filter UI uses `@openchamber/sdk/ui` `mountSearchField`, `mountSelect` (plus conditional `Clear assignee` button), and `mountSwitch` (`Show archived`) in a persistent `FilterView` updated in place (`syncBoardFilters`) so typing in `Search` keeps DOM element identity and focus.
- D8 (decided): `Move to Archived` remains in `div.card-detail-move`; when `showArchived` is off, its confirmation prompt `section.card-move` mounts in `#root` between `.board-columns` and `section.card-detail`. Creating/editing/moving cards does not clear filters; an open detail panel closes only when `cardId` is absent from `state.tasks`.
- D9 (decided): Column headers display the count of visible filtered cards in that column (`visibleCardsInColumn(board, columnId).length`); hidden cards are not counted in visible column totals, and empty visible columns remain shown with `0`.
- D10 (decided): Because `queue.md` entry 7 saves filters in the board document, `filters` is shared across `panel` and `page` surfaces, travels with the document into slice 11 (`service`) and slice 15 (per-board files), and obeys the 64 KiB `GUEST_STORAGE_VALUE_BYTES` guard until slice 11 (any error displays in `div.board-filters-error`, leaving `searchDraft` intact).
- D11 (decided): No manifest capability changes (`capabilities` stays `["sessions"]`), `panel/main.js` and `panel/page.js` are rebuilt, and no event log entries are added before slice 9.

## Open Questions

- **Recommendation (not installed — requires explicit user approval of existence and size under `no-unapproved-limits.mdc`)**: Debounce timer (or max queue depth) for `onSetBoardFilters` calls triggered during rapid search typing, since without approval every keystroke executes a full `applyAndSave` cycle against `host.storage` (and later `host.serviceRequest` in slice 11). Left un-installed (`every keystroke = one applyAndSave`).
- **Downstream Slice 9 decision (`openspec/goals/hermes-kanban-board/queue.md` entry 9)**: `queue.md` entry 9 states "Каждая команда срезов 2–8 дописывает событие в журнал". Slice 9 must explicitly decide whether to exclude `setBoardFilters` (view-state persisted per keystroke, no card id) via an explicit narrowing/amendment of entry 9, or log settled filter changes without a card id.
