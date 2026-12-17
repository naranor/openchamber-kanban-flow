## Context

Slices 1–7 (`kanban-01-board-columns` through `kanban-07-board-filters`) are archived and implemented on `master`:
- `src/domain/board.ts` exposes `BOARD_COLUMNS` (8 columns: `triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done`, `archived`), `TaskCard` (`id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, optional `priority`, `comments`, `assigneeProjectId`), `BoardState` (`columns`, `tasks`, optional `userLabel`, `filters`), pure commands (`createCard`, `updateCard`, `moveCard`, `addComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`, `setBoardFilters`), and projections (`cardsInColumn`, `visibleColumns`, `columnTitle`, `matchesBoardFilters`, `visibleCardsInColumn`).
- `src/store/boardRepository.ts` persists `kanban-flow.board`, validates tasks before `userLabel`/`filters`, enforces `GUEST_STORAGE_VALUE_BYTES` (64 KiB) in `saveBoard` only, and keeps canonical key ordering (`tasks`, `userLabel`, `filters`; task keys `id`..`assigneeProjectId`).
- `src/ui/boardReady.ts` routes every mutation through a single per-surface `tail` queue and `applyAndSave` with exactly one `saveBoard(` call site, while subscribing to `HostClient.onProjects` (`src/host/projects.ts`) via `subscribeHostProjects`.
- `src/ui/surfaceRenderer.ts` mounts `section.board-filters` (`src/ui/boardFilters.ts`), `nav.board-switcher`, `.board-columns`, `div.board-card-meta` footers (`Priority`, assignee name, comment count), optional root/column `section.card-move`, and fixed/bottom drawer `section.card-detail`. Source-reading tests forbid `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, and `scrollIntoView` inside `src/ui/surfaceRenderer.ts`, while `surfaceRenderer.ts` keeps its existing `focus()` calls (`focusFirstField` on open form/`Edit`, `focusCard` on `Close`). `focus(` stays forbidden in `src/ui/boardFilters.ts`, `src/panel.ts`, `src/page.ts`, and the new `src/ui/cardDependencies.ts`.

### Deviations Recorded on `master` from `7e6970b` vs Living `openspec/specs/`
Commit `7e6970b` (`feat(board): host dark theme, move select, column switcher, focus and retry`) updated UI controls and tests on `master` before `kanban-07` synced `board-columns`, leaving three areas in living `openspec/specs/` behind the real code:
1. **`openspec/specs/card-move/spec.md` (`Move buttons`)**: Living spec text still describes seven `Move to <Column title>` buttons (`9` buttons outside assignee and comments), whereas `src/ui/surfaceRenderer.ts` renders one `@openchamber/sdk/ui` `mountSelect` (`label: 'Move to'`, `placeholder: 'Choose column'`, options for all other columns in `BOARD_COLUMNS`, `disabled: this.move?.busy === true`). `tests/moveButtons.test.ts` asserts `['Edit', 'Close', 'Choose column']`, and `tests/createCard.test.ts` asserts `['Edit', 'Close']` and `['Choose column']` separately. `Move buttons`'s six scenarios (`Buttons for the other seven columns`, `Direct button press`, `Confirmed button press`, `Buttons follow the card`, `No buttons in edit mode`, `Buttons are disabled while busy`) all need to align with this `mountSelect` UI (`## Purpose` in `card-move/spec.md` is left unchanged because OpenSpec delta files merge only `## Requirements`).
2. **`openspec/specs/card-comments/spec.md` (`Comment feed and composer UI`)**: Living spec text still states `time.card-comment-time` has `textContent` equal to raw `comment.createdAtIso` without locale formatting, whereas `src/ui/surfaceRenderer.ts` (`formatCommentTime`) formats valid dates via `toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })` (keeping invalid-date strings like `'T1'` verbatim) and stores raw `comment.createdAtIso` in both `datetime` and `title` (`tests/boardPolish.test.ts`; scenario `<time datetime="T1">T1</time>` gains `title="T1"`).
3. **Undefined "board polish baseline" (`board-columns` / `card-assignee`)**: No living requirement formally specifies `div.board-card-meta` (facts rendered in order `span.board-card-priority` `Priority <n>`, `span.board-card-assignee` for listed projects only, `span.board-card-comments` `1 comment` / `<n> comments`, omitted when there are no facts), `aria-current="true"` on the opened `div.board-card`, `.is-dragging`/`.is-drop-target` drag classes, `handleEscape` closing the innermost layer when `!holdsDrafts` and no `.oc-sdk-popup` is open, or `@media (pointer: coarse)` `min-height: 2.75rem` rules.

Slice 8 relies strictly on the real code on `master`. Where slice 8 updates shared requirements (`Column headings` and `All columns stay on one row` in `board-columns`, `Move buttons` in `card-move`, `Comment feed and composer UI` in `card-comments`), those restated requirements explicitly include the `div.board-card-meta` baseline, `Move to` select, and `formatCommentTime` + `title` behavior as spec-sync corrections with zero behavior change to existing controls.

### Upstream Goals and Archived Slice Obligations
- `openspec/goals/hermes-kanban-board/queue.md` entry 8, `brainstorm.md`, and `design.md` specify parent/child visibility and removal in the card detail panel, selecting a new link from other cards on the same board, `todo` / `ready` transitions on open vs closed (`done`/`archived`) parents, self-link and cycle rejection (naming the cycle without altering either card), `N/M` child completion progress on cards with children, and rejection of `done`/`review` moves when a direct parent is open (listing those parents).
- `kanban-04/proposal.md` states moves into `running`, `ready`, and `review` check no parent until slices 8, 10, 12, and 13 extend `moveCard`, and `kanban-04/design.md` requires slice 8 dependency move gates and cascades to extend `moveCard` directly rather than adding a parallel move command.
- `kanban-07/design.md` requires slice 8 pickers, link validation, gates, cascades, and `N/M` counters to read `board.tasks` / `cardsInColumn`, never `visibleCardsInColumn` or `matchesBoardFilters`.

## Goals / Non-Goals

**Goals:**
- Represent parent-child edges canonically on `TaskCard.parentIds?: readonly string[]`, add pure dependency query/mutation helpers and cycle detection (`findDependencyCycle`, `openParentsOf`, `parentCardsOf`, `childCardsOf`, `childProgressOf`, `linkCardParent`, `unlinkCardParent`, `isClosedColumn`), and extend `moveCard` with direct open-parent gating (`done`/`review`) and direct-child `todo <-> ready` cascades (`open <-> closed`).
- Validate `parentIds` syntax, unique task ids, absence of dangling parent ids, and acyclicity in `src/store/boardRepository.ts` (`deserializeBoardState` and `serializeBoardState`) while preserving byte-identical output for valid slice 1–7 boards without `parentIds` and without duplicate task ids.
- Expose `onLinkCardParent` and `onUnlinkCardParent` in `BoardHandlers` and `src/ui/boardReady.ts` through the single shared `applyAndSave` queue (`saveBoard(` call count stays `1`).
- Render `section.card-dependencies` (`src/ui/cardDependencies.ts`) in `section.card-detail` view mode and `span.board-card-children` (`N/M`) in `div.board-card-meta` on both `panel` and `page`, styled in `panel/style.css` without `px` or new `--*` definitions, keeping `surfaceRenderer.ts` and `cardDependencies.ts` free of `/blocked|done|archived/`.

**Non-Goals:**
- Adding an `Add child` selector alongside `Add parent` (`Add parent` + bidirectional `Remove` buttons on Parents/Children is the chosen UX; `Add child` stays out of scope).
- Enforcing the `todo` open-parent invariant on manual `moveCard` targets other than `done` and `review`, or rewriting non-`ready` statuses when linking an open parent (intentional decision D3a).
- Adding UI or automatic repair for corrupted stored graphs with duplicate task ids, dangling parent ids, or cycles (rejected with `Invalid board payload in storage` on the existing load-error `Retry` screen).
- Adding any dependency count or depth limit (`no-unapproved-limits.mdc`), event log persistence (slice 9), host service migration (slice 11), bulk deletion (`deleteCard`, slice 19), batch multi-card creation (slices 17/25), or manifest capability changes (`package.json` stays `["sessions"]`).
- Editing `openspec/goals/hermes-kanban-board/*`.

## Decisions

### 1. Edge Representation & Domain API (`src/domain/board.ts`, `src/domain/index.ts`)
- **Single-source `parentIds` on `TaskCard` (Alternative A over dual `parentIds`/`childIds` or board-level `links`)**:
  - `TaskCard` gains `readonly parentIds?: readonly string[]`, omitted completely when empty (`createCard` still outputs 6 keys without `parentIds`).
  - Why: Zero possibility of diverging `parentIds`/`childIds` lists, half the serialized byte footprint under the 64 KiB limit, automatic preservation via object rest/spread in `updateCard` (`withoutPriority`), `moveCard`, `addComment`, `setCardAssignee`, `clearCardAssignee`, `setUserLabel`, and `setBoardFilters`, and natural preservation of parent insertion order required by slices 13 and 22.
- **Exported types & helpers (`src/domain/index.ts`)**:
  ```ts
  export interface LinkCardParentInput {
    readonly childId: string;
    readonly parentId: string;
    readonly nowIso: string;
  }
  export interface UnlinkCardParentInput {
    readonly childId: string;
    readonly parentId: string;
    readonly nowIso: string;
  }
  export interface ChildProgress {
    readonly closed: number;
    readonly total: number;
  }
  ```
  - Naming `ChildProgress.closed` instead of `done` avoids matching `/blocked|done|archived/` in UI files importing `ChildProgress`.
  - `isClosedColumn(columnId: ColumnId): boolean` checks membership in module-private `CLOSED_COLUMNS: readonly ColumnId[] = ['done', 'archived']`. Module-private `OPEN_PARENT_GATED_COLUMNS: readonly ColumnId[] = ['done', 'review']`, `PARENT_BLOCKED_COLUMN: ColumnId = 'todo'`, and `PARENT_RELEASED_COLUMN: ColumnId = 'ready'` keep status literals out of domain transition logic without changing `src/domain/index.ts` exports.
  - Internal `formatCardRef(card: TaskCard): string` formats `` `"${card.title}" (${card.id})` `` for both `moveCard` open-parent rejections and `linkCardParent` cycle errors (combining readable title with unique id).
  - `openParentsOf(board, cardId)`, `parentCardsOf(board, cardId)`, `childCardsOf(board, cardId)`, and `childProgressOf(board, cardId)` all read `board.tasks` directly (never `visibleCardsInColumn`), resolve any card id lookup to the first matching task in `board.tasks` (duplicate task ids are rejected explicitly by `findDependencyCycle` and the store's `validateDependencyGraph`), and throw `Card not found: <cardId>` when `cardId` is absent from `board.tasks`.
    - `parentCardsOf` (returning direct parents in `card.parentIds` order) and `openParentsOf` (filtering direct parents with `!isClosedColumn(parent.columnId)` in `card.parentIds` order) dereference every `pid` in `card.parentIds ?? []` in array order and throw `Card not found: <pid>` immediately on any dangling parent id—never silently treating a missing parent as closed or substituting a placeholder.
    - `childCardsOf` returns all direct children in `board.tasks` order whose `parentIds` includes `cardId`; `childProgressOf` counts `total` and `closed` (`isClosedColumn(child.columnId)`) over `childCardsOf(board, cardId)`.

### 2. Cycle Detection Algorithm (`findDependencyCycle` & `linkCardParent`)
- **Iterative explicit frame-stack DFS (`{ card, nextIndex }`) with visited state (no recursion, no depth limit)**:
  - Why: Unbounded recursion can overflow the JS call stack on long chains, while introducing a depth cap violates `no-unapproved-limits.mdc`. Using per-frame `{ card, nextIndex }` explores `parentIds` strictly in array index order `0, 1, ...` (unlike naive push-all stacks that pop children in reverse order), keeping diamond DAG traversal linear and preventing infinite loops on corrupted in-memory graphs.
  - **In `linkCardParent(board, { childId, parentId, nowIso })`** validation order:
    1. Missing `childId` -> `Card not found: <childId>`
    2. `childId === parentId` -> `Card cannot depend on itself: <childId>`
    3. Missing `parentId` -> `Card not found: <parentId>` (including a missing id already listed in `child.parentIds`, checked before duplicate link)
    4. `(child.parentIds ?? []).includes(parentId)` -> `Parent link already exists: <parentId>`
    5. Upward iterative frame-stack DFS (`{ card, nextIndex }`, marking `visited` on push so the active stack holds the current simple path `[parent, ..., current]`) from `parentId` following `parentIds` in array order, stopping early on first arrival at `childId`:
       - Reaching `childId` reverses `[...stack.map((f) => f.card), child]` to prerequisite order `[child, ..., parent]` and appends `child`, throwing ``Dependency cycle detected: ${cycle.map(formatCardRef).join(' -> ')}`` (arrow `A -> B` means `A` is a parent of `B`: e.g., `a` parent of `b`, `b` parent of `c`, linking `c` as parent of `a` yields `"a" (a) -> "b" (b) -> "c" (c) -> "a" (a)`; 2-node cycle `a` parent of `b` linking `b` as parent of `a` yields `"a" (a) -> "b" (b) -> "a" (a)`; diamond with two paths picks the first `parentIds` branch deterministically).
       - Dereferencing any dangling ancestor `pid` before reaching `childId` throws `Card not found: <pid>`.
    6. Validates that any pre-existing `pid` in `child.parentIds ?? []` exists in `board.tasks` (throwing `Card not found: <pid>` in array order) before constructing the updated board, so `linkCardParent` never propagates dangling links on `child`.
  - **In `findDependencyCycle(tasks)`** (exported for `boardRepository.ts`):
    - Requires unique `task.id` (throwing `Duplicate card id: <id>` on duplicate) and throws `Card not found: <pid>` if any dereferenced `pid` in `parentIds` is absent from `tasks` (no silent skip; `validateDependencyGraph` still runs duplicate-id and dangling-parent checks first so store load/save always throw `Invalid board payload in storage`).
    - Scans `tasks` in array order and each card's `parentIds` in array order using an iterative frame stack `{ card, nextIndex }` and a single visitation map storing `-1` for `visited`, absent for `unvisited`, and non-negative integer `stackIndex >= 0` while `visiting` (no recursion, no depth limit, and no silent fallback when reading `startIndex`). When a `parentId` targets a `visiting` node (`state >= 0`) `start` at stack index `state` (including a self-loop where `start === top`), extracts `[...stack.slice(state).map((f) => f.card), start].reverse()`—yielding `[start, top, ..., start]` in prerequisite order (`A -> B` means `A` is a parent of `B`; `[card, card]` for a self-loop)—or returns `null` when acyclic.

### 3. Status Gate & Cascade Semantics (`moveCard`, `linkCardParent`, `unlinkCardParent`)
- **Explicit rules D3, D3a, and D4 (decided per goals docs and documented deviations)**:
  - **`moveCard` (D3, D3a)**: checks in order: `Unknown column: <columnId>` -> `Card not found: <id>` -> `Card already in column: <columnId>` -> if `columnId === 'done' || columnId === 'review'`, `openParentsOf(board, id)` (throwing `Card not found: <pid>` if any direct parent is missing) and if non-empty throws ``Cannot move card to ${columnTitle(columnId)} while direct parents are open: ${open.map(formatCardRef).join(', ')}``.
  - **Scope boundary D3a**: Moves to `archived`, `ready`, `todo`, `triage`, `blocked`, or `running` are NOT gated by open parents. This deliberately preserves `archived` independence (and keeps slice 18's explicit `openParentsOf` guard on `ready` cards meaningful), while narrowing `kanban-04/proposal.md` line 11 (which originally left `ready`/`running` open for slice 8 to gate); `done` and `review` implement `queue.md` entry 8 ("Завершение и запрос ревью карточки с открытым прямым родителем отклоняются").
  - **Post-move direct-child cascade**: builds `movedBoard = { ...board, columns: BOARD_COLUMNS, tasks: movedTasks }` (where `old` is replaced at its index by `{ ...old, columnId, updatedAtIso: nowIso }`). Only when crossing closedness (`!isClosedColumn(old.columnId) && isClosedColumn(columnId)` or `isClosedColumn(old.columnId) && !isClosedColumn(columnId)`, never on `done <-> archived` or `open <-> open`), operates on direct children `task.id !== id && (task.parentIds?.includes(id) ?? false)` in `movedTasks` order:
    1. First validates every direct child's `parentIds` in `movedTasks` order and each child's `parentIds` array order (`Card not found: <pid>` if any direct child has a dangling parent id), before creating any cascaded card copies.
    2. On `open -> closed`: any direct child in `todo` with `openParentsOf(movedBoard, child.id).length === 0` promotes to `ready` (`updatedAtIso: nowIso`).
    3. On `closed -> open`: any direct child in `ready` demotes to `todo` (`updatedAtIso: nowIso`).
    4. Cascades are non-transitive (`todo <-> ready` never crosses closedness) and preserve `old.parentIds`, `board.userLabel`, `board.filters`, in-memory extra keys, `tasks` length/order, and object identity of every unaffected task.
  - **`linkCardParent` (D3a)**: appends `parentId` to `child.parentIds` and sets `child.updatedAtIso = nowIso`; only when `child.columnId === 'ready'` and `!isClosedColumn(parent.columnId)` does `child.columnId` become `'todo'`. Cards in `triage`, `todo`, `running`, `blocked`, `review`, `done`, or `archived` keep their column while updating `updatedAtIso`.
  - **`unlinkCardParent` (addition D4 to `queue.md` entry 8)**: checks in order: (1) missing `childId` -> `Card not found: <childId>`; (2) `!(child.parentIds ?? []).includes(parentId)` -> `Parent link not found: <parentId>`; (3) resolves all referenced parents in `child.parentIds` array order via `parentCardsOf(board, childId)` (throwing `Card not found: <pid>` on the first missing parent id) BEFORE constructing the result. Removes all occurrences of `parentId` (`filter((pid) => pid !== parentId)`), omits `parentIds` key completely via `withoutParents` when empty, and sets `child.updatedAtIso = nowIso`. Promotes a `todo` child to `ready` iff the removed parent was open (`!isClosedColumn(removedParent.columnId)`) AND no remaining direct parent is open (0 remaining or all closed); removing an already-closed parent or unlinking a child outside `todo` leaves `child.columnId` unchanged.
- **Preservation**: `linkCardParent`, `unlinkCardParent`, and `moveCard` (and existing `updateCard`, `addComment`, `setCardAssignee`, `clearCardAssignee`, `setUserLabel`, `setBoardFilters`) preserve `parentIds`, `board.userLabel`, `board.filters`, and in-memory extra keys without mutating inputs.

### 4. Store Persistence & Graph Integrity (`src/store/boardRepository.ts`)
- **Per-task validation (`parseTaskCard`)**: after `priority`, `comments`, and `assigneeProjectId`, if `'parentIds' in raw`: must be a non-empty array of strings where each entry has `trim() !== ''`, no duplicates occur, and none equals `task.id`; else throws `Invalid task record: malformed fields`. Entries are preserved verbatim without trimming. Absent `parentIds` leaves the key omitted.
- **Board-wide graph validation (`validateDependencyGraph(tasks)`)**: runs in `deserializeBoardState` AFTER all tasks pass `parseTaskCard` (so task errors always precede board-level errors) and before `userLabel` and `filters` checks, throwing `Invalid board payload in storage` on:
  1. duplicate `task.id` across `tasks`;
  2. any `pid` in `task.parentIds` absent from `tasks` (dangling parent);
  3. `findDependencyCycle(tasks) !== null`.
  Checking (1) duplicate id and (2) dangling parent before calling `findDependencyCycle(tasks)` ensures `Duplicate card id` and `Card not found` never escape from `validateDependencyGraph` (all three failures throw `Invalid board payload in storage`).
- **Canonical serialization (`serializeBoardState`)**: treats `parentIds: undefined` and `Array.isArray(task.parentIds) && task.parentIds.length === 0` identically by omitting `parentIds`; rejects non-array `parentIds` or any non-empty `parentIds` containing a non-string, blank (`trim() === ''`), duplicate, or self-id entry (preserving valid entries verbatim without trimming), and runs `validateDependencyGraph(state.tasks)`, throwing `Invalid board payload in storage` on failure before checking `GUEST_STORAGE_VALUE_BYTES` in `saveBoard`. Writes `parentIds` as the last task key (`id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `parentIds`). Valid slice 1–7 boards without `parentIds` and without duplicate task ids remain 100% byte-identical.

### 5. Command Wiring (`src/ui/boardReady.ts`)
- `BoardHandlers` gains `onLinkCardParent(childId: string, parentId: string): Promise<BoardState>` and `onUnlinkCardParent(childId: string, parentId: string): Promise<BoardState>`.
- Both run through the existing private `applyAndSave` and per-surface `tail` queue, keeping exactly one `saveBoard(` call in `src/ui/boardReady.ts`, reading `BOARD_STORAGE_KEY` from `latestHost`, using `deps.nowIso()`, advancing `current` on save, and rejecting read/domain/oversize/write errors without writing or stalling subsequent queued calls.

### 6. UI Architecture, DOM Contract, Purity & CSS (`src/ui/cardDependencies.ts`, `src/ui/surfaceRenderer.ts`, `panel/style.css`)
- **Module separation & exported contract (`src/ui/cardDependencies.ts`)**:
  ```ts
  export type DependencyBusy =
    | { readonly op: 'link' }
    | { readonly op: 'unlink-parent' | 'unlink-child'; readonly cardId: string }
    | null;

  export interface CardDependenciesCallbacks {
    onLink(parentId: string): void;
    onUnlinkParent(parentId: string): void;
    onUnlinkChild(childId: string): void;
  }

  export function mountCardDependencies(
    parent: HTMLElement,
    board: BoardState,
    card: TaskCard,
    ui: { readonly busy: DependencyBusy; readonly error: string | undefined },
    callbacks: CardDependenciesCallbacks,
  ): Array<ButtonHandle | SelectHandle>;
  ```
  `src/ui/cardDependencies.ts` MUST NOT import `src/ui/surfaceRenderer.ts`. Both `src/ui/surfaceRenderer.ts` and `src/ui/cardDependencies.ts` MUST contain zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, and `scrollIntoView`. `src/ui/cardDependencies.ts` MUST contain zero `focus(` calls, and slice 8 adds zero `focus(` calls to `src/ui/surfaceRenderer.ts` (preserving only existing form/edit/close `focus()` calls). SDK `mountSelect` internal focus on popup open/pick remains exempt.
- **Renderer assumption on in-memory boards**: `SurfaceRenderer` relies on store validation (`loadBoard`/`applyAndSave`, which rejects any dangling `parentId` across the whole board before `renderBoard` runs) and calls `parentCardsOf`/`childCardsOf`/`childProgressOf` directly; in `paintDetail`, when `detail.mode === 'view'`, `SurfaceRenderer` validates `parentCardsOf(state, card.id)` BEFORE creating `section.card-detail` or allocating any detail-panel controls (`card-assignee` select, dependency, move, or comment handles), so any dangling `parentId` passed directly to `renderBoard` throws `Card not found: <pid>` with zero placeholder fallback and leaves `section.card-detail`, `section.card-assignee`, and `.card-dependency-item` unattached (column/filter/switcher handles mounted earlier in `paint()` are disposed by the next `removeBoardBody()`).
- **Card tile footer (`paintCard` -> `paintCardMeta` & `refreshCardMeta`)**:
  - Update `paintCard(list, state, card)` (and its call from `paintColumn`) and `paintCardMeta(node, state, card)` (called by `paintCard` and `refreshCardMeta`) so both receive `BoardState`. Extend `facts` element type with optional `title?: string`. `paintCardMeta` appends facts in order: `Priority <n>` (`.board-card-priority`), listed project name (`.board-card-assignee`), `<n> comment(s)` (`.board-card-comments`), and when `childProgressOf(state, card.id).total > 0`, `{ className: 'board-card-children', text: `${progress.closed}/${progress.total}`, title: `${progress.closed} of ${progress.total} children closed` }` (applied via `node.title = fact.title` when present).
  - Creates `div.board-card-meta` whenever `facts.length > 0` (even when child progress is the only fact), omits it when `facts.length === 0`, and refreshes cleanly in `refreshCardMeta` on `setProjects`. Reads `board.tasks`, never `visibleCardsInColumn`.
- **Detail panel `section.card-dependencies`**:
  - Placed in view mode only, between `div.card-detail-description` and `div.card-detail-error`/`div.card-detail-actions` (edit mode omits it). `SurfaceRenderer` pushes every `Disposable` returned by `mountCardDependencies` into `this.handles` so `removeBoardBody()` disposes them cleanly.
  - Direct children of `section.card-dependencies` (all texts via `textContent`):
    1. `div.card-dependencies-parents`: `div.card-dependencies-title` (`'Parents'`), followed by `div.card-dependencies-empty` (`'No parents'`) or one `div.card-dependency-item[data-dependency-id="<parent.id>"]` per card from `parentCardsOf(state, card.id)` in `card.parentIds` order, containing `span.card-dependency-title` (`parent.title`), `span.card-dependency-status` (`columnTitle(parent.columnId)`), and a `Remove` `mountButton` (`loading: ui.busy?.op === 'unlink-parent' && ui.busy.cardId === parent.id`, `disabled: ui.busy !== null`, `onClick: () => callbacks.onUnlinkParent(parent.id)`, setting `aria-label="Remove parent <parent.title>"` on `item.lastElementChild` right after `mountButton`, because SDK `ButtonHandle` exposes no DOM element).
    2. `div.card-dependencies-add`: always-mounted searchable `mountSelect` (`label: 'Add parent'`, `searchable: true`, `value: null`, `options` in `board.tasks` order excluding `card.id` and `card.parentIds` as `{ id: task.id, label: task.title, hint: `${columnTitle(task.columnId)} · ${task.id}` }`, `placeholder: candidates.length > 0 ? 'Select card' : 'No other cards'`, `disabled: candidates.length === 0 || ui.busy !== null`, `onChange: (parentId) => callbacks.onLink(parentId)`).
    3. `div.card-dependencies-children`: `div.card-dependencies-title` (`progress.total > 0 ? `Children ${progress.closed}/${progress.total}` : 'Children'`), followed by `div.card-dependencies-empty` (`'No children'`) or one `div.card-dependency-item[data-dependency-id="<child.id>"]` per card from `childCardsOf(state, card.id)` in `board.tasks` order, containing `span.card-dependency-title` (`child.title`), `span.card-dependency-status` (`columnTitle(child.columnId)`), and a `Remove` `mountButton` (`loading: ui.busy?.op === 'unlink-child' && ui.busy.cardId === child.id`, `disabled: ui.busy !== null`, `onClick: () => callbacks.onUnlinkChild(child.id)`, setting `aria-label="Remove child <child.title>"` on `item.lastElementChild` right after `mountButton`).
    4. `div.card-dependencies-error` (`textContent: ui.error`): mounted only when `ui.error !== undefined`.
  - Using `data-dependency-id` (not `data-card-id`) prevents collisions with existing `[data-card-id]` board-card and detail-panel selectors.
  - In `DetailState`: `dependencyBusy: DependencyBusy` (initially `null`) and `dependencyError: string | undefined` (initially `undefined`; using explicit `| undefined` rather than `?: string` for `exactOptionalPropertyTypes: true`). Any optional props passed to SDK `mount*` helpers use the `...(x === undefined ? {} : { x })` conditional spread pattern.
  - `holdsDrafts` includes `detail.dependencyBusy !== null` (blocking card press and `handleEscape` while busy; `dependencyError` alone does NOT hold the panel). `Edit` and unrelated `renderBoard` calls preserve both while `detail.cardId` stays in `state.tasks`; `Close`, card removal from `state.tasks`, `detailId` changes, and `clear()`/`renderError()` drop them.
  - `runDependencyCommand(op, call)` guards `detail !== null && handlers !== undefined && detail.mode === 'view' && detail.dependencyBusy === null`, sets `detail.dependencyBusy = op`, sets `detail.dependencyError = undefined`, repaints (`this.paint()`), and invokes `call(detail.cardId)`. On resolve: if `this.detail?.detailId === detailId`, resets `dependencyBusy = null` and `dependencyError = undefined`; in ALL cases calls `this.renderBoard(next, handlers)` (painting over load-error screens while keeping open create form / move prompt). On reject: if `this.detail?.detailId === detailId`, resets `dependencyBusy = null`, sets `dependencyError = messageOf(reason)`, and calls `this.paint()` (preserving edit mode if switched to edit, or repainting `Add parent` with `value: null` in view mode); otherwise ignores the rejection. Busy dependency state does not block `Edit`, `Close`, `Move to`, `Assignee`, `Unassign`, comments, drag-and-drop, or create form.
  - Move open-parent gate rejections flow through existing `submitMove` -> `div.card-move-error` without UI pre-checks.
- **CSS (`panel/style.css`)** (zero `px` values and zero `--*` definitions in every added/touched rule; `#root { padding: 12px; }` stays untouched):
  - `.card-dependencies`, `.card-dependencies-parents`, `.card-dependencies-children`, `.card-dependencies-add`: `display: flex; flex-direction: column; gap: var(--board-gap); min-width: 0; overflow-wrap: anywhere;`
  - `.card-dependencies-title`: `font-size: 0.8125rem; font-weight: 600;`
  - `.card-dependency-item`: `display: flex; flex-wrap: wrap; align-items: center; gap: var(--board-gap); min-width: 0; overflow-wrap: anywhere;`
  - `.card-dependency-title`: `min-width: 0; overflow-wrap: anywhere;`
  - `.card-dependency-status`, `.card-dependencies-empty`: `color: var(--oc-muted); min-width: 0; overflow-wrap: anywhere;`
  - `.card-dependencies-error`: grouped into the `color: var(--oc-error-text)` rule alongside `.card-assignee-error`, plus `min-width: 0; overflow-wrap: anywhere;`
  - `.board-card-children`: `font-variant-numeric: tabular-nums;`
  - `@media (pointer: coarse)`: include `.card-dependencies-add .oc-sdk-trigger` and `.card-dependency-item .oc-sdk-btn` with `min-height: 2.75rem;`.
- **Test support & build**:
  - `tests/support/dom.ts`: add `onLinkCardParent` and `onUnlinkCardParent` to `UNUSED_HANDLERS`.
  - `tests/support/host.ts`: `seedCard` accepts a 6th positional parameter `parentIds?: readonly string[]` (omitting `parentIds` when `undefined` or empty). Store tests asserting corrupted graphs write raw JSON directly into `store.set(BOARD_STORAGE_KEY, ...)` since `serializeBoardState` validates and throws on corrupted graphs.
  - `tests/support/panel.ts`: exclude `section.card-dependencies` in `panelButton` and `panelAllButtons`; add scoped dependency test helpers.
  - Update affected existing assertions in `tests/commentPanel.test.ts`, `tests/assigneePanel.test.ts`, `tests/createCard.test.ts` (`27/28/28/29/29/28` plus per-link `Remove` buttons), `tests/moveButtons.test.ts`, `tests/cardMove.test.ts`, `tests/moveCommand.test.ts`, and `tests/boardPolish.test.ts`.
  - Rebuild tracked `panel/main.js` and `panel/page.js` via `bun run build` and verify full `bun run check`.

### 7. Downstream Obligations
- **Slice 9 (`kanban-09`)**: MUST log `link`/`unlink` (per `queue.md` entry 9) AND each cascaded child `columnId` change returned by `moveCard`, `linkCardParent`, or `unlinkCardParent` as its own event. Slice 8 keeps the `BoardState` command return type; slice 9 derives affected cards by id-diffing `board.tasks` before/after or updates command return types uniformly.
- **Slice 10 (`kanban-10`)**: Starting a `ready` card that still has an open direct parent (reachable via manual `moveCard` under D3a) is not blocked by `queue.md` entry 10. Recommendation (not installed in slice 8): reject starting a card while `openParentsOf(board, id).length > 0` (requires explicit approval in slice 10).
- **Slices 11, 12, 14, 18**: Import `openParentsOf`, `parentCardsOf`, `childProgressOf`, `isClosedColumn`, and `moveCard` directly; slice 18 enforces `openParentsOf(board, id).length === 0` before claiming a `ready` card (D3a).
- **Slices 13 & 22**: Consume `parentCardsOf` in insertion order (`parentIds`); slice 22 owns extending `CreateCardInput` with ordered `parentIds` and inheriting tenant from the first non-empty parent label in that order.
- **Slice 15**: Per-board `BoardState` isolates `parentIds` and `validateDependencyGraph` per board automatically.
- **Slices 17 & 25**: Add their own atomic handler executing `createCard` + `linkCardParent` calls inside one `applyAndSave` callback (`createCard` stays 6-key in slice 8 and no batch API is introduced here; `linkCardParent` on freshly created cards cannot cycle).
- **Slice 19**: Implement dedicated `deleteCard` stripping deleted id from surviving tasks' `parentIds` and recalculating eligible `todo -> ready` transitions in one atomic save (do not call `unlinkCardParent` post-removal). Note: `queue.md` entry 19 calls for a full recount (promoting any `todo` child whose remaining parents are closed even if the deleted parent was already closed), differing deliberately from slice-8 `unlinkCardParent` (D4); slice 19 must document that distinction explicitly. Slice 19 bulk status changes MUST also order targets parent-first (or report per-card gate rejections) because `moveCard` enforces open-parent gates and applies cascades individually per move.

## Risks / Trade-offs

- **Corrupted legacy boards with duplicate task ids** -> Rejecting duplicate `task.id` in `validateDependencyGraph` protects edge integrity cleanly, at the cost that any hand-edited pre-existing board with duplicate ids stops loading (`Invalid board payload in storage`) until repaired externally (`no-implicit-defaults-fallbacks.mdc`).
- **Manual moves outside `done`/`review` (D3a)** -> Leaving `ready`/`running`/`blocked`/`archived` ungated by open parents deviates from `kanban-04/proposal.md` line 11 (`running`/`ready`/`review`) and a literal invariant reading of `queue.md` line 70, relying on slice-18 dispatcher (`openParentsOf`), slice-12 checks, the slice-10 recommendation, and the `done`/`review` gate to block premature completion while preserving `archived` independence.
- **Linking an open parent to a `done`/`review`/`running` card (D3a)** -> Accepted without changing status (`updatedAtIso` updates); a subsequent `moveCard` targeting `done` or `review` of that card is rejected by the open-parent gate, and `N/M` still counts a child as closed whenever its column is `done` or `archived`.
- **Searchable `Add parent` `mountSelect` hint filtering** -> `@openchamber/sdk/ui`'s built-in `searchable: true` filters by option `label` (`title`) and `id`, while `hint` (`${columnTitle} · ${id}`) only renders visually; duplicate card titles remain visually distinguishable via their hint once listed or searched by id.
- **Unlink promotion asymmetry (D4)** -> Only removing an open parent promotes an eligible `todo` child to `ready`; removing an already-closed parent keeps `todo` untouched so explicitly parked `todo` cards do not auto-promote unexpectedly.
- **Linear child scan across `board.tasks`** -> `childCardsOf` / `childProgressOf` iterate `board.tasks` per painted card; negligible inside the 64 KiB storage budget and introduces zero cached state or unapproved limits.
- **UI `focus()` source check on SDK `mountSelect`** -> `@openchamber/sdk/ui` `mountSelect` calls `.focus()` internally on popup open/option pick; dependency code in `src/ui/cardDependencies.ts` keeps zero `focus(` calls in source, and runtime spies isolate SDK popup interactions just as in `tests/assigneePanel.test.ts`.

## Open Questions

None. All domain contracts, cycle DFS ordering, gate/cascade scope (D3/D3a), unlink policy (D4), store validation rules, UI DOM/CSS contracts, `7e6970b` spec-sync alignments, and downstream boundaries (slices 9, 11–15, 17–19, 22, 25) are decided above in accordance with `openspec/goals/hermes-kanban-board/*` and recorded in `brainstorm.md`, `proposal.md`, and this document without unapproved limits or implicit fallbacks.
