## Design Summary

The eighth slice adds card dependencies (parent and child links) across the domain, storage, commands, and both UI surfaces (`panel` and `page`), per `openspec/goals/hermes-kanban-board/queue.md` entry 8, `brainstorm.md`, and `design.md`.

In the view mode of the card detail panel, a user inspects the card's direct parents and direct children, removes any parent or child link with an explicit `Remove` button, and adds a new parent selected from the other cards of the same board (`board.tasks`). On the board itself, every card tile that has one or more direct children displays an `N/M` progress counter in `div.board-card-meta` showing how many direct children are in `done` or `archived` (`isClosedColumn`) out of all direct children `M` across `board.tasks`.

Dependency rules live strictly in `src/domain/board.ts`:
- `isClosedColumn(columnId)` is `true` for `'done'` and `'archived'`, and `false` for all other columns.
- Linking an open parent to a card in `ready` demotes that child to `todo`.
- Moving a card into `done` or `archived` from an open column promotes every direct child in `todo` whose direct parents are now all closed (`done` or `archived`) to `ready`.
- Reopening a closed card (`done` or `archived` -> open column) demotes every direct child in `ready` to `todo`.
- Unlinking an open parent from a `todo` child promotes that child to `ready` when no open parent remains.
- Self-links and cycles are rejected without mutating either card, with an explicit cycle error naming the cycle path.
- Moving a card into `done` or `review` while it has any open direct parent is rejected with an explicit error listing those open direct parents.
- Per `kanban-07` downstream obligations, all dependency lookups, link candidate lists, child counters, and status cascades read `board.tasks` (never `visibleCardsInColumn` or `matchesBoardFilters`), so archived and filtered cards participate fully.

### Capabilities & Build

- **New capability**: `card-dependencies`
- **Modified capabilities**: `board-columns`, `card-move`, `card-editing`, `card-comments`, `card-assignee` (`card-creation` already specifies the exact 6-key `createCard` output without `parentIds` and needs no delta).
- **Manifest & Build**: `package.json` `openchamber.contributes.capabilities` stays `['sessions']` (unchanged for slice 8). Tracked bundles `panel/main.js` and `panel/page.js` MUST be rebuilt via `bun run build` and verified with `bun run check` (`lint`, `typecheck`, `test`, `build`, `verify:manifest`).

### Contract

**Domain (`src/domain/board.ts`, exported from `src/domain/index.ts`):**

- `TaskCard` gains `readonly parentIds?: readonly string[]`. Absent means no parents; domain functions never create or store `parentIds: []`, `undefined`, blank strings, duplicates, or self-ids. `createCard` continues producing a 6-key card without `parentIds`.
- Internal (non-exported) helper `formatCardRef(card: TaskCard): string` formats `"<title>" (<id>)` and is shared by `moveCard` open-parent errors and `linkCardParent` cycle errors.
- New exported types and functions:
  - `LinkCardParentInput = { readonly childId: string; readonly parentId: string; readonly nowIso: string }`
  - `UnlinkCardParentInput = { readonly childId: string; readonly parentId: string; readonly nowIso: string }`
  - `ChildProgress = { readonly closed: number; readonly total: number }` (using `closed` rather than `done` so UI files importing `ChildProgress` never match `/blocked|done|archived/`).
  - `isClosedColumn(columnId: ColumnId): boolean` — returns `true` iff `columnId === 'done' || columnId === 'archived'`.
  - `openParentsOf(board: BoardState, cardId: string): TaskCard[]` — throws `Card not found: <cardId>` if missing; resolves each `pid` in `card.parentIds ?? []` in order (throwing `Card not found: <pid>` if missing from `board.tasks`) and returns direct parents with `!isClosedColumn(parent.columnId)`. Shared by `moveCard` and downstream slices 12, 14, and 18.
  - `parentCardsOf(board: BoardState, cardId: string): TaskCard[]` — throws `Card not found: <cardId>` if missing; resolves each `pid` in `card.parentIds ?? []` in order, throwing `Card not found: <pid>` if any parent id is missing from `board.tasks` (no silent ignore or fallback placeholder).
  - `childCardsOf(board: BoardState, cardId: string): TaskCard[]` — throws `Card not found: <cardId>` if missing; returns all direct children in `board.tasks` (in `board.tasks` order) whose `parentIds` contains `cardId`.
  - `childProgressOf(board: BoardState, cardId: string): ChildProgress` — throws `Card not found: <cardId>` if missing; returns `{ closed, total }` where `total` is direct children count and `closed` is the count with `isClosedColumn(child.columnId)`.
  - `findDependencyCycle(tasks: readonly TaskCard[]): TaskCard[] | null` — iterative explicit-stack DFS (each node visited once via a visited set during full-graph inspection; no depth or count limits) scanning `tasks` in array order and each task's `parentIds` in array order. Returns the first cycle found as `[...]` in prerequisite order (`A -> B` means `A` is a parent of `B`, closing `[start, ..., start]`), or `null` if acyclic. Shared by `src/store/boardRepository.ts`. (Only inspects existing tasks; missing `parentId` references are checked separately.)
  - `linkCardParent(board: BoardState, input: LinkCardParentInput): BoardState`:
    1. If no task has `input.childId` -> throws `Card not found: <childId>`.
    2. If `input.childId === input.parentId` -> throws `Card cannot depend on itself: <childId>`.
    3. If no task has `input.parentId` -> throws `Card not found: <parentId>`.
    4. If `(child.parentIds ?? []).includes(input.parentId)` -> throws `Parent link already exists: <parentId>`.
    5. Iterative explicit-stack DFS (with visited set) upward from `parent` following `parentIds` in array order, stopping early on first arrival at `input.childId`:
       - If `input.childId` is reached before any dangling `pid` is dereferenced, reverses the simple path `parent => ... => childId` to `[childId, ..., parent]` and appends `childId` (arrow `A -> B` meaning `A` is a parent of `B`, e.g. `a` parent of `b`, `b` parent of `c`, linking `c` as parent of `a` gives `"a" (a) -> "b" (b) -> "c" (c) -> "a" (a)`), and throws `Dependency cycle detected: <cyclePath>` using `formatCardRef`.
       - If a dangling `pid` in an ancestor's `parentIds` is encountered while traversing before `input.childId` is reached, throws `Card not found: <pid>`.
    6. Otherwise appends `input.parentId` to `child.parentIds`, sets `child.updatedAtIso = input.nowIso`, and if `child.columnId === 'ready'` and `!isClosedColumn(parent.columnId)`, sets `child.columnId = 'todo'`. When `child.columnId` is any other column (`triage`, `todo`, `running`, `blocked`, `review`, `done`, `archived`), `child.columnId` stays unchanged and `updatedAtIso` updates (see D3a). Preserves `board.userLabel`, `board.filters`, any in-memory unknown keys on `board` or `child`, and object identity of every other task. Imposes no limit on parent/child count. Never mutates inputs, including on throw.
  - `unlinkCardParent(board: BoardState, input: UnlinkCardParentInput): BoardState`:
    1. If no task has `input.childId` -> throws `Card not found: <childId>`.
    2. If `!(child.parentIds ?? []).includes(input.parentId)` -> throws `Parent link not found: <parentId>`.
    3. Before constructing any updated board, validates that `input.parentId` and every remaining `pid` in `child.parentIds` exist in `board.tasks` -> throws `Card not found: <pid>` if any is missing.
    4. Removes `input.parentId` via `withoutParents` (omitting `parentIds` key completely if no parent remains) and updates `child.updatedAtIso = input.nowIso`.
    5. Status rule: if `child.columnId === 'todo'`, `!isClosedColumn(removedParent.columnId)`, and every remaining direct parent is closed (`openParents` is empty, including when 0 parents remain), sets `child.columnId = 'ready'`; in all other combinations (removed parent closed, or another open parent remains, or `child` not in `'todo'`), `child.columnId` stays unchanged. Preserves `board.userLabel`, `board.filters`, in-memory extra keys, and object identity of every other task. Never mutates inputs.
  - `moveCard(board, input)` extension (per `kanban-04` notes and `queue.md` entry 8):
    1. Keeps existing check order: `Unknown column: <columnId>`, `Card not found: <id>`, `Card already in column: <columnId>`.
    2. If `input.columnId === 'done' || input.columnId === 'review'`: calls `openParentsOf(board, input.id)` (throwing `Card not found: <pid>` if any direct parent is missing); if non-empty, throws `Cannot move card to ${columnTitle(input.columnId)} while direct parents are open: ${openParents.map(formatCardRef).join(', ')}`.
    3. Builds `movedTasks` with `old` replaced by `{ ...old, columnId: input.columnId, updatedAtIso: input.nowIso }`.
    4. Transition check:
       - `closed -> closed` (`done` <-> `archived`) or `open -> open`: no child status cascade.
       - `open -> closed` (`!isClosedColumn(old.columnId) && isClosedColumn(input.columnId)`): validates direct parent references of ALL direct children of `old` in `movedTasks` (throwing `Card not found: <pid>` if any direct child references a missing parent id), then promotes every direct child of `old` whose `columnId === 'todo'` and whose direct parents in `movedTasks` are all closed (`isClosedColumn`) to `'ready'` with `updatedAtIso: input.nowIso`.
       - `closed -> open` (`isClosedColumn(old.columnId) && !isClosedColumn(input.columnId)`): validates direct parent references of all direct children of `old` in `movedTasks`, then demotes every direct child of `old` whose `columnId === 'ready'` to `'todo'` with `updatedAtIso: input.nowIso`. (Cascades are non-transitive because `todo <-> ready` never crosses closedness.)
    5. Preserves `old.parentIds`, `board.userLabel`, `board.filters`, in-memory extra keys, `tasks` length/order, and object identity of every unaffected task.
- Existing commands (`updateCard`, `addComment`, `setCardAssignee`, `clearCardAssignee`, `setUserLabel`, `setBoardFilters`) preserve `parentIds` (omitted when absent) alongside `userLabel` and `filters`.

**Store (`src/store/boardRepository.ts`, key `kanban-flow.board` unchanged):**

- Backward compatibility: Slice 1–7 boards without `parentIds` (and without duplicate task ids) load cleanly and serialize byte-identically. (Note: `parseTaskCard` / `serializeBoardState` serialize canonical TaskCard keys, discarding arbitrary extra keys on storage round-trip as in slices 1–7.)
- `parseTaskCard(raw)`: if `'parentIds' in raw`, must be a non-empty array of strings where each string has `trim() !== ''`, with no duplicates, and none equal to `id`; else throws `Invalid task record: malformed fields`. Absent `parentIds` omits the key on `TaskCard`.
- `validateDependencyGraph(tasks)` (shared by `deserializeBoardState` and `serializeBoardState`, throwing `Invalid board payload in storage`):
  - Requires unique `task.id` across `tasks` (so dependency targets are unambiguous).
  - Requires every `pid` in each task's `parentIds ?? []` to exist in `tasks` (no dangling parent id).
  - Calls domain `findDependencyCycle(tasks)` and throws if non-null (no dependency cycle).
- `deserializeBoardState(raw)`: runs all per-task `parseTaskCard` checks FIRST across every element of `raw.tasks` (so any task error throws `Invalid task record: expected object` or `Invalid task record: malformed fields` before board-level checks), then runs `validateDependencyGraph(tasks)`, `userLabel`, and `filters` validation (each throwing `Invalid board payload in storage`).
- `serializeBoardState(state)`: omits `parentIds` when `undefined` or `[]` (matching `comments: []`); rejects any non-empty `parentIds` containing blank strings, duplicates, or self-id, and runs `validateDependencyGraph(state.tasks)`, throwing `Invalid board payload in storage` on failure. Writes `parentIds` on a task only when non-empty as the last canonical task key (`id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `parentIds`).
- Size guard: `saveBoard` enforces `GUEST_STORAGE_VALUE_BYTES` (64 KiB) without writing when exceeded; `loadBoard` never writes or rejects by size.

**Command (`src/ui/boardReady.ts`):**

- `BoardHandlers` gains:
  - `onLinkCardParent(childId: string, parentId: string): Promise<BoardState>`
  - `onUnlinkCardParent(childId: string, parentId: string): Promise<BoardState>`
- In `src/ui/boardReady.ts`, both run through the single shared `applyAndSave` queue (preserving the single `saveBoard(` call site, re-reading `kanban-flow.board`, incrementing `current`, rejecting without writing or stalling queue on read/domain/oversize/write errors, and adding no event log entries until slice 9). Both `panel` and `page` run identically.

**UI (`src/ui/cardDependencies.ts`, `src/ui/surfaceRenderer.ts`, `panel/style.css`):**

- **Module boundary & source guards**: Dedicated helper module `src/ui/cardDependencies.ts` (parallel to `src/ui/boardFilters.ts`) builds `section.card-dependencies` DOM, keeping `src/ui/surfaceRenderer.ts` concise and keeping BOTH `src/ui/surfaceRenderer.ts` and `src/ui/cardDependencies.ts` free of `/blocked|done|archived/` across identifiers, strings, and comments, free of `.get(`, `.set(`, `.delete(`, `saveBoard`, and `scrollIntoView`, and keeping `cardDependencies.ts` and all dependency paths in `surfaceRenderer.ts` free of `focus(` calls and `surfaceRenderer` imports.
- **Card tile footer (`div.board-card-meta`)**:
  - `paintCardMeta` (and `refreshCardMeta` when `setProjects` refreshes footers) uses `childProgressOf(state, card.id)` and appends `<span class="board-card-children">${progress.closed}/${progress.total}</span>` to `facts` (after priority, assignee name, and comment count) whenever `progress.total > 0`.
  - When `progress.total > 0`, `div.board-card-meta` is mounted even if the card has no priority, assignee, or comments; when `progress.total === 0`, no `.board-card-children` node is emitted (`div.board-card-meta` remains absent on bare cards). Reads `board.tasks`, never `visibleCardsInColumn`.
- **Move gate & cascade UI behavior**:
  - Rejections from `moveCard` open-parent gates (`done`, `review`) are delivered by the existing `submitMove` path and displayed in `div.card-move-error` inside `section.card-move` (for both drag-and-drop and `Move to` select, including after `Move` confirmation for `done`); the UI performs no duplicate gate pre-check.
  - Successful parent closing/reopening cascades (`todo <-> ready`) repaint affected children across columns automatically via `renderBoard(next, handlers)`.
- **Detail panel (`section.card-detail` view mode)**:
  - `section.card-dependencies` mounts in view mode immediately after `div.card-detail-description` and before `div.card-detail-error` / `div.card-detail-actions` (leaving `card-detail-actions` -> `card-detail-move` -> `card-comments` contiguous). Edit mode omits `section.card-dependencies` while preserving `dependencyBusy` and `dependencyError`.
  - Typed busy state in `DetailState`:
    `type DependencyBusy = { readonly op: 'link' } | { readonly op: 'unlink-parent' | 'unlink-child'; readonly cardId: string } | null`
    and `dependencyError: string | undefined` (initially `null` and `undefined`). `holdsDrafts` includes `detail.dependencyBusy !== null` (`dependencyError` alone does not hold the panel on card press).
  - Direct children of `section.card-dependencies`:
    1. `div.card-dependencies-parents`: heading `Parents` (`div.card-dependencies-title`); either `div.card-dependencies-empty` (`'No parents'`) or one `div.card-dependency-item` (`data-dependency-id="<parent.id>"`) per direct parent in `parentIds` order containing `span.card-dependency-title` (`parent.title`), `span.card-dependency-status` (`columnTitle(parent.columnId)`), and `mountButton` (`label: 'Remove'`, with `btn.el.setAttribute('aria-label', 'Remove parent ' + parent.title)`, `loading: dependencyBusy?.op === 'unlink-parent' && dependencyBusy.cardId === parent.id`, `disabled: dependencyBusy !== null`, `onClick` calling `onUnlinkCardParent(card.id, parent.id)`).
    2. `div.card-dependencies-add`: `@openchamber/sdk/ui` `mountSelect` (`label: 'Add parent'`, `searchable: true`, `value: null`, `placeholder: candidates.length > 0 ? 'Select card' : 'No other cards'`, `options` built in `board.tasks` order excluding `card.id` and already-linked `card.parentIds` as `{ id: task.id, label: task.title, hint: `${columnTitle(task.columnId)} · ${task.id}` }`, `disabled: candidates.length === 0 || dependencyBusy !== null`, `onChange: (parentId) => onLinkCardParent(card.id, parentId)`). Choosing a candidate that introduces a cycle calls `onLinkCardParent`, rejects, leaves both cards unmodified, shows `Dependency cycle detected: ...` in `div.card-dependencies-error`, and repaints `Add parent` with `value: null`.
    3. `div.card-dependencies-children`: heading `Children` (or `Children ${progress.closed}/${progress.total}` when `progress.total > 0`) in `div.card-dependencies-title`; either `div.card-dependencies-empty` (`'No children'`) or one `div.card-dependency-item` (`data-dependency-id="<child.id>"`) per direct child in `board.tasks` order containing `span.card-dependency-title` (`child.title`), `span.card-dependency-status` (`columnTitle(child.columnId)`), and `mountButton` (`label: 'Remove'`, with `btn.el.setAttribute('aria-label', 'Remove child ' + child.title)`, `loading: dependencyBusy?.op === 'unlink-child' && dependencyBusy.cardId === child.id`, `disabled: dependencyBusy !== null`, `onClick` calling `onUnlinkCardParent(child.id, card.id)`).
    4. `div.card-dependencies-error` (`textContent: detail.dependencyError`): mounted only when `detail.dependencyError !== undefined`.
  - Lifecycle of `dependencyBusy` & `dependencyError`:
    - Cleared on starting any dependency command (`link`, `unlink-parent`, `unlink-child`), on `detailId` change (switching cards or closing/reopening), on `Close`, on card removal from `board.tasks`, and on `clear()` / `renderError()`.
    - Preserved across `Edit` / `Save` / `Cancel` (edit mode hides `section.card-dependencies`, returning to view mode preserves `dependencyBusy` / `dependencyError`).
    - Busy `dependencyBusy !== null` disables `Add parent` and all `Remove` buttons in `section.card-dependencies`, and does NOT block `Edit`, `Close`, `Move to`, `Assignee`, `Unassign`, comments, drag-and-drop, or create form.
    - Resolve: if `this.detail?.detailId === detailId`, clears `dependencyBusy = null` and `dependencyError = undefined`; in ALL cases calls `this.renderBoard(next, handlers)` (painting over load-error screens while keeping open create form / move prompt).
    - Reject: if `this.detail?.detailId === detailId`, sets `dependencyBusy = null`, `dependencyError = messageOf(reason)`, and repaints (with `Add parent` `value: null`); otherwise ignored.
  - Note on `7e6970b` deviations vs `openspec/specs/`: `card-move` `Move buttons` in living specs still mentions 7 `Move to <Column>` buttons whereas real `src/ui/surfaceRenderer.ts` uses one `mountSelect` (`'Choose column'`); `design.md` and `specs/card-move/spec.md` align with the real code while preserving existing scenario names.

**CSS (`panel/style.css`):**

- `.card-dependencies`, `.card-dependencies-parents`, `.card-dependencies-children`, `.card-dependencies-add`: `display: flex; flex-direction: column; gap: var(--board-gap); min-width: 0; overflow-wrap: anywhere;`
- `.card-dependency-item`: `display: flex; flex-wrap: wrap; align-items: center; gap: var(--board-gap); min-width: 0; overflow-wrap: anywhere;`
- `.card-dependency-title`: `min-width: 0; overflow-wrap: anywhere;`
- `.card-dependency-status`, `.card-dependencies-empty`: `color: var(--oc-muted); min-width: 0; overflow-wrap: anywhere;`
- `.card-dependencies-error`: grouped with `.card-assignee-error` (`color: var(--oc-error-text); min-width: 0; overflow-wrap: anywhere;`) so long cycle/parent lists wrap cleanly.
- `.board-card-children`: `font-variant-numeric: tabular-nums;`
- `@media (pointer: coarse)`: include `.card-dependencies-add .oc-sdk-trigger` and `.card-dependency-item button` alongside existing `min-height: 2.75rem;` touch targets.
- Zero `px` values and zero `--*` declarations in any added rule (preserving `#root { padding: 12px; }`).

**Test Support & Existing Test Updates (`tests/`):**

- `tests/support/dom.ts`: `UNUSED_HANDLERS` adds `onLinkCardParent` and `onUnlinkCardParent` rejecting with `new Error('unused')`.
- `tests/support/host.ts`: `seedCard` accepts optional `parentIds?: readonly string[]` (omitting `parentIds` when undefined/empty).
- `tests/support/panel.ts`: `panelButton` and `panelAllButtons` exclude `section.card-dependencies` alongside `section.card-comments` and `section.card-assignee` (since repeated `'Remove'` buttons cannot be identified by `panelButton`). Add dependency helpers: `dependenciesSection(root)`, `parentItems(root)`, `childItems(root)`, `childrenHeadingText(root)`, `parentSelectTrigger(root)`, `parentSelectTriggerText(root)`, `openParentSelect(root)`, `parentOptionLabels(root)`, `pickParent(root, parentId)`, `dependencyRemoveButton(root, 'parent' | 'child', cardId)`, `dependencyButtons(root)`, and `dependencyErrorText(root)`.
- Updated existing tests:
  - `tests/commentPanel.test.ts` & `tests/assigneePanel.test.ts`: include `'card-dependencies'` after `'card-detail-description'` in `section.card-detail` view-mode children assertions.
  - `tests/createCard.test.ts` (`mounts only the allowed controls`): update view-mode button totals (`+1` for `Add parent` `mountSelect` trigger inside `section.card-dependencies` when another card exists on the board), plus assert `dependenciesSection(root)` is present in view mode and `null` in edit mode.
  - Add cross-surface stale sync test: two surfaces sharing one storage where surface 1 links `X -> Y` and surface 2 attempts `Y -> X`, proving `applyAndSave` reloads fresh state and rejects with `Dependency cycle detected: ...`.

## Alternatives Considered

### Alternative A: `parentIds?: readonly string[]` on `TaskCard` + pure domain graph rules + `section.card-dependencies` in detail view mode (chosen)

- **Approach**: Store ordered `parentIds` only on the child `TaskCard`; derive direct children (`childCardsOf`, `childProgressOf`) from `board.tasks`; enforce cycle/self-link/gate/cascade rules inside `src/domain/board.ts` (`linkCardParent`, `unlinkCardParent`, `moveCard`); validate graph integrity on store load/save; mount `section.card-dependencies` in detail view mode using searchable `mountSelect` (`Add parent`) + `Remove` buttons and `N/M` in `div.board-card-meta`.
- **Pros**: Single source of truth for edges (parents and children can never go out of sync); naturally preserves parent order needed by slice 22 (`kanban-22-tenant-filter`); automatically preserved by existing `updateCard` (`withoutPriority`), `moveCard`, `addComment`, and assignee commands; slice 1–7 boards stay byte-identical; keeps `surfaceRenderer.ts` and `cardDependencies.ts` free of `/blocked|done|archived/`.
- **Cons**: Computing children scans `board.tasks` linearly (no caching or unapproved index cap); requires updating `card-detail` child order expectations and `mounts only the allowed controls` button counts (+1 for `Add parent` trigger) in existing tests.
- **Why chosen**: Cleanest single-source representation aligned with all downstream slices (`9, 11, 12, 13, 14, 15, 17, 18, 19, 22, 25`) and strict storage/domain invariants.

### Alternative B: Dual `parentIds` + `childIds` on `TaskCard` or top-level `dependencies` edge list on `BoardState`

- **Approach**: Store `childIds` alongside `parentIds` on cards, or store a separate `links: Array<{ parentId, childId }>` array at top level of `BoardState`.
- **Pros**: O(1) lookup of children from a parent card (`childIds`) or standalone edge metadata.
- **Cons**: Dual `parentIds`/`childIds` duplicates state that can diverge on malformed storage payloads and doubles JSON size against the 64 KiB limit; a separate top-level `links` array duplicates cleanup logic across slice 19 delete and makes card-local key preservation in `updateCard`/slice 11 harder without extra normalization.
- **Why not chosen**: Higher risk of inconsistent edges and extra storage overhead for zero slice-8 gain.

### Alternative C: Hide cycle-forming candidates from `Add parent` dropdown instead of rejecting on selection

- **Approach**: Pre-filter transitive descendants out of the `Add parent` select options so the user cannot pick a cycle from the UI.
- **Pros**: Prevents accidental cycle clicks in UI.
- **Cons**: Directly weakens `queue.md` entry 8 ("Новая связь выбирается из остальных карточек этой доски. Цикл отклоняется, обе карточки остаются как были, сообщение называет цикл") by making cycle rejection unreachable from the UI, and duplicates graph traversal in the UI layer.
- **Why not chosen**: Keeping all other non-already-parent cards in `Add parent` lets the UI match `queue.md` literally and lets the domain remain the single source of cycle rejection and naming.

### Alternative D: Add an `Add child` selector on parent cards alongside or instead of `Add parent`

- **Approach**: Render `Add child` (or both `Add parent` and `Add child`) inside `section.card-dependencies` in view mode.
- **Pros**: Allows adding links downward from a parent card without opening the child card.
- **Cons**: `queue.md` entry 8 states "Новая связь выбирается из остальных карточек этой доски" (one picker for adding a new link); rendering two pickers crowds the narrow rail drawer and duplicates candidate filtering, error/busy UX, and cycle rejection tests.
- **Why not chosen**: Single `Add parent` selector (`candidates` = other cards not yet direct parents) plus `Remove` buttons on both Parents and Children lists satisfies "В карточке видны родители и дети. Каждая связь снимается. Новая связь выбирается из остальных карточек этой доски" cleanly; `Add child` can be added later only if requested.

## Agreed Approach

Alternative A: ordered `parentIds?: readonly string[]` on `TaskCard`, pure domain dependency functions (`openParentsOf`, `findDependencyCycle`, `linkCardParent`, `unlinkCardParent`, `childProgressOf`) and `moveCard` gate/cascades in `src/domain/board.ts`, strict store graph validation in `src/store/boardRepository.ts`, queued `onLinkCardParent`/`onUnlinkCardParent` in `src/ui/boardReady.ts`, and `section.card-dependencies` (`src/ui/cardDependencies.ts`) + `N/M` child counter in `div.board-card-meta` on both `panel` and `page`.

## Key Decisions

- **D1 (`parentIds` canonical field)**: Store `parentIds?: readonly string[]` only on child `TaskCard`s, omitted when empty, ordered by link addition; never store `parentIds: []`, duplicates, or self-ids.
- **D2 (Closed columns = `done` and `archived`, counter field `closed`)**: `isClosedColumn(columnId)` is `true` iff `columnId === 'done' || columnId === 'archived'`, shared consistently across parent gate (`done`/`review`), child auto-promotion (`todo -> ready`), child auto-demotion (`ready -> todo`), and `N/M` child progress counters (`ChildProgress.closed`, avoiding `/done/` in UI code).
- **D3 (Gate & cascade scope in `moveCard`)**: `moveCard` rejects moving to `'done'` or `'review'` when any **direct** parent is open (`openParentsOf`), listing those direct parents (`"<title>" (<id>)`). Transitioning `closed <-> closed` or `open <-> open` performs no cascade. Closing (`open -> done|archived`) promotes direct `'todo'` children whose direct parents are all closed to `'ready'`; reopening (`done|archived -> open`) demotes direct `'ready'` children to `'todo'` (non-transitive).
- **D3a (Manual moves & non-`ready` link targets — deliberate deviation from strict invariant reading)**: Manual `moveCard` into `'archived'`, `'ready'`, `'todo'`, `'triage'`, `'blocked'`, or `'running'` is NOT blocked by open parents (preserving `kanban-04` design notes, allowing `archived` to close independent of parents, and keeping slice 18's explicit closed-parents guard meaningful). Similarly, linking an open parent demotes `'ready' -> 'todo'` only (`'triage'`, `'todo'`, `'running'`, `'blocked'`, `'review'`, `'done'`, `'archived'` keep their status while updating `updatedAtIso`), and reopening a closed parent demotes `'ready' -> 'todo'` only. Recorded deliberately here as a deviation from an absolute interpretation of `queue.md` line 70.
- **D4 (Link/unlink status transitions & validation)**:
  - Linking an open parent to a `'ready'` child demotes it to `'todo'`. Duplicate link throws `Parent link already exists: <parentId>`; unlinking an absent link throws `Parent link not found: <parentId>`.
  - `unlinkCardParent` validates child existence, link presence, and existence of ALL referenced parents (`input.parentId` and remaining) BEFORE computing the result. Promotion matrix:
    - Removed parent OPEN & child `'todo'` & no remaining open parent (0 remaining or all remaining closed) -> child moves to `'ready'`.
    - Removed parent OPEN & child `'todo'` & another remaining parent is open -> stays `'todo'`.
    - Removed parent CLOSED & child `'todo'` -> stays `'todo'` (removing an already-closed parent does not alter a card intentionally placed in `'todo'`).
    - Child not in `'todo'` -> status unchanged.
- **D5 (Cycle detection & missing-parent handling — no silent defaults)**: Self-link throws `Card cannot depend on itself: <id>`. Any missing `childId`, `parentId`, or referenced parent id throws `Card not found: <id>` in domain functions (never silently treated as closed or ignored). Cycles are detected by iterative explicit-stack DFS with visited set along `parentIds` in array order (`findDependencyCycle` in store; early-exit ancestor search from `parentId` in `linkCardParent`, returning cycle error if `childId` is reached before any dangling ancestor id). Store validates unique `task.id`, referential integrity, and acyclicity via `validateDependencyGraph` (`Invalid board payload in storage`), running after all per-task `parseTaskCard` checks.
- **D6 (Read `board.tasks`, never `visibleCardsInColumn`)**: Parent/child pickers, lists, `N/M` badges, cascades, and gates always read `board.tasks`, so archived and filter-hidden cards work cleanly per `kanban-07` downstream obligations.
- **D7 (UI placement, `data-dependency-id`, and `surfaceRenderer.ts` purity)**: `section.card-dependencies` mounts in view mode between `div.card-detail-description` and `div.card-detail-error`/`div.card-detail-actions` (built via `src/ui/cardDependencies.ts` so both `cardDependencies.ts` and `surfaceRenderer.ts` have zero `/blocked|done|archived/` matches, zero `.get(`/`.set(`/`.delete(`, zero `saveBoard`, zero `scrollIntoView`, and zero `focus(` in dependency paths), uses `data-dependency-id` (avoiding `[data-card-id]` collisions), uses typed `DependencyBusy`, adds `searchable: true` and `${columnTitle} · ${id}` hints on `Add parent`, and mounts `span.board-card-children` (`N/M`) in `div.board-card-meta` whenever `total > 0`. Zero unapproved limits or implicit fallbacks.
- **D8 (`panelButton` / `panelAllButtons` & `7e6970b` alignment)**: `panelButton` and `panelAllButtons` in `tests/support/panel.ts` exclude `section.card-dependencies` alongside `section.card-comments` and `section.card-assignee`; `design.md` and `specs/card-move/spec.md` record `7e6970b`'s `Move to` select (`'Choose column'`) cleanly without altering unrelated archived specs.
- **D9 (`Add parent` only)**: Single `Add parent` selector + bidirectional `Remove` buttons on Parents and Children sections (Alternative D rejected).

## Downstream Obligations

- **Slice 9 (`kanban-09-board-persistence`)**: `linkCardParent`, `unlinkCardParent`, and cascading `moveCard` transitions (`todo <-> ready`) mutate card dependencies and/or third-party card statuses in one atomic `BoardState` return; slice 9 must decide and log events for both direct link changes and cascaded child status changes (or scope entry 9 explicitly).
- **Slices 11 & 18 (`kanban-11-agent-board-tools`, `kanban-18-board-dispatcher`)**: Reuse exported `parentCardsOf`, `openParentsOf`, `childProgressOf`, `isClosedColumn`, and `moveCard` directly; `complete` uses `moveCard` so direct open-parent gates apply identically; slice 18 still verifies `openParentsOf(board, card.id).length === 0` on `ready` cards per D3a.
- **Slices 12 & 14 (`kanban-12-review-handoff`, `kanban-14-block-unblock`)**: Review return, dependency block, and unblock transitions call `openParentsOf` to choose between `ready`/`review` and `todo` consistently with slice 8.
- **Slice 13 (`kanban-13-run-history`)**: Reads completed run summaries/handoffs from `parentCardsOf(board, card.id)` in stored `parentIds` order.
- **Slice 15 (`kanban-15-multi-board`)**: Dependency links live inside each board's `TaskCard.parentIds` and `validateDependencyGraph` validates per board document, enforcing board-scoped links automatically.
- **Slices 17 & 25 (`kanban-17-triage-orchestration`, `kanban-25-swarm-template`)**: Create cards via `createCard` and wire edges via `linkCardParent` (or ordered `parentIds`) so roots, workers, reviewer, and assembler satisfy cycle and gate invariants (`slice 25` creates root in `done`, workers in `ready`, reviewer/assembler in `todo` with parents).
- **Slice 19 (`kanban-19-bulk-card-actions`)**: Implement card deletion as a dedicated domain function that removes the deleted card from `board.tasks`, strips its id from remaining cards' `parentIds` (omitting `parentIds` if empty), and recalculates eligible `todo -> ready` promotions for affected children in the same transition (do not call `unlinkCardParent` after removing the parent from `tasks`, because `unlinkCardParent` enforces `Card not found: <parentId>` on missing parents). Also document whether deleting a *closed* parent of a `todo` child promotes or keeps `'todo'` cleanly with D4.
- **Slice 22 (`kanban-22-tenant-filter`)**: `parentIds` array order preserves the order in which parents were linked (`linkCardParent` appends) for first-parent label inheritance.

## Open Questions

None. All domain contracts, error formats, cycle & missing-parent behavior, status matrices, store validation rules, UI lifecycle & CSS rules, test support updates, and downstream slice boundaries are explicitly decided above with zero unapproved limits or implicit defaults.
