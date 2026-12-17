## ADDED Requirements

### Requirement: Domain dependency links and graph queries

The domain (`src/domain/board.ts` and barrel `src/domain/index.ts`) MUST export `LinkCardParentInput`, `UnlinkCardParentInput`, `ChildProgress`, `isClosedColumn`, `openParentsOf`, `parentCardsOf`, `childCardsOf`, `childProgressOf`, `findDependencyCycle`, `linkCardParent`, and `unlinkCardParent`. `TaskCard` MAY carry `readonly parentIds?: readonly string[]`, which MUST be omitted when empty (`createCard` MUST keep returning its 6-key card without `parentIds`, and domain functions MUST never store `parentIds: []`, blanks, duplicates, or self-ids).

- `LinkCardParentInput`: `{ readonly childId: string; readonly parentId: string; readonly nowIso: string }`.
- `UnlinkCardParentInput`: `{ readonly childId: string; readonly parentId: string; readonly nowIso: string }`.
- `ChildProgress`: `{ readonly closed: number; readonly total: number }` (using `closed` so UI consumers never contain `/done/`).
- `isClosedColumn(columnId: ColumnId)`: MUST return `true` iff `columnId === 'done' || columnId === 'archived'`.
- `parentCardsOf(board, cardId)`: MUST read `board.tasks` directly (never `visibleCardsInColumn`), resolve any card id lookup to the first matching task in `board.tasks` (duplicate task ids are rejected explicitly by `findDependencyCycle` and the store's `validateDependencyGraph`), throw `Card not found: <cardId>` if absent, and resolve each `pid` in `card.parentIds ?? []` in array order, throwing `Card not found: <pid>` immediately if any referenced parent id `pid` is missing from `board.tasks` (where `<pid>` is the missing referenced parent id; never silently skipping or substituting placeholders).
- `openParentsOf(board, cardId)`: MUST resolve direct parents via `parentCardsOf(board, cardId)` and return those with `!isClosedColumn(parent.columnId)` in `card.parentIds` order.
- `childCardsOf(board, cardId)`: MUST throw `Card not found: <cardId>` if `cardId` is absent from `board.tasks` and return all tasks in `board.tasks` order whose `parentIds` includes `cardId`.
- `childProgressOf(board, cardId)`: MUST count `total` and `closed` (`isClosedColumn(child.columnId)`) over `childCardsOf(board, cardId)`.
- `findDependencyCycle(tasks)`: MUST require unique `task.id` (throwing `Duplicate card id: <id>` on duplicate) and throw `Card not found: <pid>` on any missing referenced parent `pid` in `parentIds`, scanning `tasks` in array order and each card's `parentIds` in array order via an iterative explicit `{ card, nextIndex }` frame stack and a single visitation map storing `-1` (`visited`), absent (`unvisited`), or `stackIndex >= 0` while `visiting` (no recursion, no depth limit, and no silent fallback when resolving stack index). On encountering a `visiting` target (`state >= 0`) `start` at stack index `state` (including self-loops), it MUST return `[...stack.slice(state).map((f) => f.card), start].reverse()` in prerequisite order (`A -> B` means `A` is a parent of `B`; `[card, card]` for a self-loop), or `null` when acyclic.

`linkCardParent(board, input)` MUST validate in this exact order:
1. missing `input.childId` -> throw `Card not found: <childId>`;
2. `input.childId === input.parentId` -> throw `Card cannot depend on itself: <childId>`;
3. missing `input.parentId` (including a missing id already listed in `child.parentIds`, checked before the duplicate check) -> throw `Card not found: <parentId>`;
4. `(child.parentIds ?? []).includes(input.parentId)` -> throw `Parent link already exists: <parentId>`;
5. iterative upward frame-stack `{ card, nextIndex }` DFS (with visited tracking) from `parent` following `parentIds` in array order, stopping early on first arrival at `input.childId`:
   - reaching `input.childId` MUST reverse `[...stack.map((f) => f.card), child]` to prerequisite order `[child, ..., parent]` and append `child`, throwing ``Dependency cycle detected: ${cycle.map(formatCardRef).join(' -> ')}`` where internal `formatCardRef(card)` formats `"${card.title}" (${card.id})`;
   - dereferencing a missing ancestor `pid` before reaching `input.childId` MUST throw `Card not found: <pid>`;
6. any pre-existing `pid` in `child.parentIds ?? []` missing from `board.tasks` -> throw `Card not found: <pid>` in array order.
Otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }` replacing only `child` at its index with `parentIds: [...(child.parentIds ?? []), input.parentId]`, `updatedAtIso: input.nowIso`, and `columnId: child.columnId === 'ready' && !isClosedColumn(parent.columnId) ? 'todo' : child.columnId` (statuses other than `'ready'` MUST stay unchanged).

`unlinkCardParent(board, input)` MUST validate in this exact order:
1. missing `input.childId` -> throw `Card not found: <childId>`;
2. `!(child.parentIds ?? []).includes(input.parentId)` -> throw `Parent link not found: <parentId>`;
3. resolve all `parentIds` in array order via `parentCardsOf(board, input.childId)` (throwing `Card not found: <pid>` on the first missing referenced parent id) BEFORE constructing the returned board.
Otherwise it MUST remove `input.parentId` via `filter((pid) => pid !== input.parentId)`, omit the `parentIds` key completely via `withoutParents` when no parent remains, set `updatedAtIso: input.nowIso` on that updated child (even when `columnId` also promotes `todo -> ready`), and promote `columnId` from `'todo'` to `'ready'` ONLY when `!isClosedColumn(removedParent.columnId)` AND every remaining direct parent is closed (including 0 remaining parents); removing an already-closed parent or unlinking a child outside `'todo'` MUST leave `child.columnId` unchanged.

Both `linkCardParent` and `unlinkCardParent` MUST preserve `board.userLabel`, `board.filters`, any in-memory unknown keys on `board` or `child`, and exact object references for every untouched task, MUST impose no count limit on parents or children, and MUST NOT mutate `board` or `input` (including when throwing). Existing domain commands (`updateCard`, `moveCard`, `addComment`, `setCardAssignee`, `clearCardAssignee`, `setUserLabel`, `setBoardFilters`) MUST preserve `parentIds` when defined and omit it when absent, and every cascaded child `columnId` transition MUST also set that child's `updatedAtIso: nowIso`.

#### Scenario: Barrel exports the dependency API

- **WHEN** `src/domain/index.ts` is imported
- **THEN** it exports `isClosedColumn`, `openParentsOf`, `parentCardsOf`, `childCardsOf`, `childProgressOf`, `findDependencyCycle`, `linkCardParent`, and `unlinkCardParent` alongside the `LinkCardParentInput`, `UnlinkCardParentInput`, and `ChildProgress` types

#### Scenario: isClosedColumn truth table

- **WHEN** `isClosedColumn` is called for all eight `ColumnId` values
- **THEN** it returns `true` for `'done'` and `'archived'`, and `false` for `'triage'`, `'todo'`, `'ready'`, `'running'`, `'blocked'`, and `'review'`

#### Scenario: Query helpers throw on missing card or dangling parent

- **WHEN** `parentCardsOf`, `openParentsOf`, `childCardsOf`, or `childProgressOf` is called with an id absent from `board.tasks`, and when `parentCardsOf` or `openParentsOf` is called on card `c` having `parentIds: ['p1', 'ghost']` where `'ghost'` is absent from `board.tasks`
- **THEN** the missing-card calls throw `Card not found: <cardId>` and the dangling-parent calls throw `Card not found: ghost`

#### Scenario: findDependencyCycle returns prerequisite-ordered path or null

- **WHEN** `findDependencyCycle` checks an empty list, a diamond DAG, a self-loop on card `a` (`"A" (a)` with `parentIds: ['a']`), a 2-node cycle (`[a, b]` with `a.parentIds: ['b']`, `b.parentIds: ['a']`), a 3-node cycle (`[a, b, c]` with `a.parentIds: ['c']`, `b.parentIds: ['a']`, `c.parentIds: ['b']`), duplicate task id `'dup'`, and a task referencing missing `'ghost'`
- **THEN** empty/acyclic/diamond inputs return `null`, the self-loop returns `[a, a]`, the 2-node cycle returns `[a, b, a]`, the 3-node cycle returns `[a, b, c, a]` (exact card references in prerequisite order), duplicate ids throw `Duplicate card id: dup`, and missing parents throw `Card not found: ghost`

#### Scenario: Link adds ordered parent, demotes ready child to todo, and preserves unrelated statuses and keys

- **WHEN** `linkCardParent` links open parent `p1` to a `ready` card `c` carrying `priority: 2`, `comments`, `assigneeProjectId: 'proj'`, and in-memory extra key `k: 1`, and then links a closed (`done` or `archived`) parent `p2` to another `ready` card `d`, a closed parent `p2` to a `todo` card `tTodo`, and an open parent `p1` to cards in `triage`, `todo`, `running`, `blocked`, `review`, `done`, and `archived`
- **THEN** `c` moves to `todo` with `parentIds: ['p1']`, updated `updatedAtIso`, and all sibling/unknown keys preserved, `board.userLabel` and `board.filters` stay intact, `d` remains `ready` with `parentIds: ['p2']`, `tTodo` stays `todo` with `parentIds: ['p2']`, and non-`ready` targets keep their `columnId` with updated `parentIds` and `updatedAtIso`

#### Scenario: Link validation order

- **WHEN** `linkCardParent` runs with (1) missing `childId` equal to `parentId`, (2) `childId === parentId` on an existing card, (3) missing `parentId` (including a missing id `'ghost'` already listed in `child.parentIds`), (4) duplicate `parentId` on a card whose link already exists, (5) a cycle while `child` also holds another dangling pre-existing parent `'ghost'`, and (6) no cycle while `child` holds pre-existing `parentIds: ['ghost']`
- **THEN** errors throw in exact precedence (`Card not found: <childId>`, `Card cannot depend on itself: <id>`, `Card not found: <parentId>` / `Card not found: ghost`, `Parent link already exists: <parentId>`, `Dependency cycle detected: ...`, and `Card not found: ghost`), and both `board` and `input` stay deeply equal to pre-call clones

#### Scenario: Cycle detection paths, dangling ancestor handling, and diamond DAG determinism

- **WHEN** `linkCardParent` attempts (1) a 2-node cycle (`a` titled `'A'` is parent of `b` titled `'B'`, linking `b` as parent of `a`), (2) a 3-node cycle (`a -> b -> c`, linking `c` as parent of `a`), (3) a diamond DAG (`a` is parent of `b` and `c`, `d` titled `'D'` has `parentIds: ['b', 'c']`, linking `d` as parent of `a`), and (4) an ancestor chain from `parent` whose first branch reaches `'ghost'` before `'a'` vs whose first branch reaches `'a'` before a second branch's `'ghost'`
- **THEN** (1) throws `Dependency cycle detected: "A" (a) -> "B" (b) -> "A" (a)`, (2) throws `Dependency cycle detected: "A" (a) -> "B" (b) -> "C" (c) -> "A" (a)`, (3) deterministically picks the first branch and throws `Dependency cycle detected: "A" (a) -> "B" (b) -> "D" (d) -> "A" (a)`, and (4) throws `Card not found: ghost` when encountered first vs `Dependency cycle detected: ...` when `childId` is encountered first

#### Scenario: Unlink decision matrix and validation order

- **WHEN** `unlinkCardParent` runs on a `todo` child removing (1) its last open parent, (2) one open parent when a closed parent remains, (3) one open parent when another open parent remains, (4) an already-closed parent when no open parent remains, and on a `running` child removing an open parent
- **THEN** cases (1) and (2) promote the child to `ready` with `updatedAtIso: nowIso` (`(1)` omitting `parentIds` completely), cases (3), (4), and `running` keep the child's `columnId` unchanged with `updatedAtIso: nowIso`, and missing `childId`, absent link (`Parent link not found: <parentId>`), or missing referenced parent (`Card not found: <pid>`) throw without mutating inputs

#### Scenario: Existing domain commands preserve or omit parentIds and queries read board.tasks

- **WHEN** `createCard`, `updateCard`, `moveCard`, `addComment`, `setCardAssignee`, `clearCardAssignee`, `setUserLabel`, and `setBoardFilters` run on cards with and without `parentIds`, and `parentCardsOf`/`childCardsOf`/`childProgressOf`/`openParentsOf` inspect a board with archived and filtered-out cards
- **THEN** `createCard` emits no `parentIds` key, all other commands preserve `parentIds` when present and omit it when absent, and all query helpers include `archived` and non-matching cards from `board.tasks`

### Requirement: Dependency storage persistence and graph integrity

In `src/store/boardRepository.ts` (`BOARD_STORAGE_KEY = 'kanban-flow.board'`):
- `parseTaskCard`: when `'parentIds' in raw`, it MUST be a non-empty array of strings where every entry has `trim() !== ''` (stored verbatim without trimming), contains no duplicates, and contains no entry equal to `task.id`; otherwise `deserializeBoardState` MUST throw `Invalid task record: malformed fields`. Absent `parentIds` MUST omit the key on `TaskCard`.
- `validateDependencyGraph(tasks)` (invoked by both `deserializeBoardState` after every task passes `parseTaskCard`, and by `serializeBoardState`): MUST check in this exact order—(1) duplicate `task.id`, (2) any `pid` in `task.parentIds` absent from `tasks` (dangling parent), and (3) `findDependencyCycle(tasks) !== null`—throwing `Invalid board payload in storage` for every failure. `validateDependencyGraph` MUST NOT let `Duplicate card id` or `Card not found` from `findDependencyCycle` escape.
- `deserializeBoardState` MUST run all per-task `parseTaskCard` checks before `validateDependencyGraph`, `userLabel`, and `filters`.
- `serializeBoardState` MUST omit `parentIds` when `undefined` or an empty array (`[]`), MUST reject non-array `parentIds` or invalid `parentIds` entries (non-string, blank `trim() === ''`, duplicate, or self-id) and run `validateDependencyGraph(state.tasks)` (before `saveBoard`'s `GUEST_STORAGE_VALUE_BYTES` check), throwing `Invalid board payload in storage`, and MUST serialize `parentIds` as the last canonical task key (`id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `parentIds`). Slice 1–7 documents without `parentIds` and without duplicate task ids MUST remain byte-identical across deserialize -> serialize.

#### Scenario: Dependency persistence round trip and canonical key order

- **WHEN** a board containing tasks with and without `parentIds` (including a task with `id` `' p '` referenced verbatim as `parentIds: [' p ']`) is serialized and deserialized, and a valid slice-7 payload without `parentIds` is round-tripped
- **THEN** `parentIds` round-trips verbatim in order as the last task key, cards without `parentIds` omit the key, `serializeBoardState` omits `parentIds: []`, and the slice-7 JSON output equals `JSON.stringify(raw)`

#### Scenario: Malformed parentIds on deserialize fail loudly before board checks

- **WHEN** `deserializeBoardState` receives per-task malformed `parentIds` (`null`, `[]`, `{}`, `['']`, `['   ']`, `[12]`, `['a', 'a']`, `[selfId]`), or a payload with both malformed per-task `parentIds` and malformed `userLabel`, or a payload with board-level graph errors (duplicate `task.id`, dangling `parentId`, 2-node or 3-node cycle)
- **THEN** per-task malformed fields throw `Invalid task record: malformed fields` before any board-level check (`validateDependencyGraph`, `userLabel`, `filters`), and board-level graph errors throw `Invalid board payload in storage`

#### Scenario: Serialize and saveBoard omit empty parentIds and reject malformed or corrupted graphs

- **WHEN** `serializeBoardState` receives an in-memory card with `parentIds: []` or `parentIds: undefined`, or `serializeBoardState` / `saveBoard` receives non-array `parentIds`, `[12]`, `['']`, `['   ']`, `['a', 'a']`, `[selfId]`, duplicate `task.id`, dangling `parentId`, or a cycle (including on a board larger than `GUEST_STORAGE_VALUE_BYTES`)
- **THEN** `parentIds: []` and `parentIds: undefined` omit the `parentIds` key cleanly, every invalid or corrupted in-memory graph throws `Invalid board payload in storage` (before the byte-size check in `saveBoard`), and `storage.set` is never called

### Requirement: Dependency link and unlink commands

`BoardHandlers` MUST define `onLinkCardParent(childId: string, parentId: string): Promise<BoardState>` and `onUnlinkCardParent(childId: string, parentId: string): Promise<BoardState>`. In `src/ui/boardReady.ts`, both MUST execute via the single shared `applyAndSave` queue alongside create, edit, move, comment, user-label, assignee, and filter commands: wait behind `tail`, read `loadBoard(BOARD_STORAGE_KEY)` on `latestHost` (rejecting with `Host is not ready` if unset), apply `linkCardParent` / `unlinkCardParent` using `deps.nowIso()`, save via the single `saveBoard(` call site, bump the load token `current`, and resolve `next` synchronously. Errors (read, domain, oversize `GUEST_STORAGE_VALUE_BYTES`, or write) MUST reject without incrementing `current`, MUST NOT call `storage.set` on read/domain/oversize errors, and MUST NOT stall subsequent queued commands.

#### Scenario: Queued link and unlink commands persist once and bump load token

- **WHEN** `onLinkCardParent(c, p)` and `onUnlinkCardParent(c, p)` execute alongside queued commands and stale in-flight loads
- **THEN** each successful command persists to `kanban-flow.board` once via `saveBoard` and bumps the load token so older loads settling later do not paint over the saved board

#### Scenario: Failed dependency commands never write on domain or oversize errors and keep queue running

- **WHEN** `onLinkCardParent` or `onUnlinkCardParent` fails with a domain error, read error, oversize `GUEST_STORAGE_VALUE_BYTES` error, or write error and another command is queued immediately after it
- **THEN** read/domain/oversize rejections never call `storage.set`, the load token does not advance, and the subsequent queued command still executes and succeeds

#### Scenario: Cross-surface stale cycle and already-removed unlink fail loudly on reload

- **WHEN** surface 1 links `x` (titled `'X'`) as parent of `y` (titled `'Y'`) in shared storage while surface 2 still holds pre-link state and invokes `onLinkCardParent('x', 'y')`, and when surface 1 unlinks `x` from `y` while stale surface 2 invokes `onUnlinkCardParent('y', 'x')`
- **THEN** surface 2 reloads fresh storage before applying the domain mutation, rejects the cyclic link with `Dependency cycle detected: "X" (x) -> "Y" (y) -> "X" (x)` and the already-removed unlink with `Parent link not found: x`, and never calls `storage.set` on either failure

### Requirement: Card dependency panel UI, tile progress counter, and source purity

`src/ui/cardDependencies.ts` MUST export `DependencyBusy`, `CardDependenciesCallbacks`, and `mountCardDependencies(parent, board, card, ui, callbacks): Array<ButtonHandle | SelectHandle>`, and MUST NOT import `src/ui/surfaceRenderer.ts`. Both `src/ui/surfaceRenderer.ts` and `src/ui/cardDependencies.ts` MUST contain zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, and `scrollIntoView`; `src/ui/cardDependencies.ts` MUST contain zero `focus(` calls, and dependency paths in `SurfaceRenderer` MUST add zero `focus(` calls (SDK `mountSelect` internal popup focus remains exempt). `SurfaceRenderer` assumes store-validated boards; in `paintDetail`, when `detail.mode === 'view'`, it MUST resolve `parentCardsOf(state, card.id)` before creating `section.card-detail` or any detail-panel controls (`card-assignee` select, dependency/move/comment handles) so if a board passed directly to `renderBoard` leaves a dangling `parentId` on the card open in view mode, `Card not found: <pid>` propagates with no fallback placeholder, `section.card-detail` and `section.card-assignee` stay unattached, and `.card-dependency-item` is never mounted.

In `div.board-card-meta`, `paintCardMeta` (and `refreshCardMeta` on `setProjects`) MUST use `childProgressOf(state, card.id)` from `board.tasks` and append `{ className: 'board-card-children', text: `${progress.closed}/${progress.total}`, title: `${progress.closed} of ${progress.total} children closed` }` after comment count when `progress.total > 0` (creating `div.board-card-meta` even if it is the sole fact, and omitting `.board-card-children` when `progress.total === 0`).

In view mode only of `section.card-detail`, `SurfaceRenderer` MUST mount `section.card-dependencies` immediately after `div.card-detail-description` and before `div.card-detail-error`/`div.card-detail-actions` (edit mode MUST omit it), pushing returned SDK disposables into `this.handles`. Direct children of `section.card-dependencies` MUST appear in order (all text via `textContent`):
1. `div.card-dependencies-parents`: `div.card-dependencies-title` (`'Parents'`), plus either `div.card-dependencies-empty` (`'No parents'`) or one `div.card-dependency-item[data-dependency-id="<parent.id>"]` per card from `parentCardsOf(state, card.id)` in `card.parentIds` order containing `span.card-dependency-title` (`parent.title`), `span.card-dependency-status` (`columnTitle(parent.columnId)`), and `Remove` `mountButton` (`aria-label="Remove parent <parent.title>"` attached to `item.lastElementChild`, `loading` when `unlink-parent` for `parent.id`, `disabled: ui.busy !== null`, calling `onUnlinkCardParent(card.id, parent.id)`).
2. `div.card-dependencies-add`: always-mounted searchable `mountSelect` (`label: 'Add parent'`, `searchable: true`, `value: null`, `options` in `board.tasks` order excluding `card.id` and `card.parentIds` as `{ id: task.id, label: task.title, hint: `${columnTitle(task.columnId)} · ${task.id}` }`, `placeholder: candidates.length > 0 ? 'Select card' : 'No other cards'`, `disabled: candidates.length === 0 || ui.busy !== null`, calling `onLinkCardParent(card.id, parentId)`).
3. `div.card-dependencies-children`: `div.card-dependencies-title` (`progress.total > 0 ? `Children ${progress.closed}/${progress.total}` : 'Children'`), plus either `div.card-dependencies-empty` (`'No children'`) or one `div.card-dependency-item[data-dependency-id="<child.id>"]` per card from `childCardsOf(state, card.id)` in `board.tasks` order containing `span.card-dependency-title` (`child.title`), `span.card-dependency-status` (`columnTitle(child.columnId)`), and `Remove` `mountButton` (`aria-label="Remove child <child.title>"` attached to `item.lastElementChild`, `loading` when `unlink-child` for `child.id`, `disabled: ui.busy !== null`, calling `onUnlinkCardParent(child.id, card.id)`).
4. `div.card-dependencies-error` (`textContent: ui.error`): mounted only when `ui.error !== undefined`.

`DetailState` MUST track `dependencyBusy: DependencyBusy` (`null` initially) and `dependencyError: string | undefined` (`undefined` initially). `holdsDrafts` MUST include `detail.dependencyBusy !== null` (`dependencyError` alone MUST NOT hold the panel on card press or `Escape`). Starting a dependency command MUST guard `detail !== null && handlers !== undefined && detail.mode === 'view' && detail.dependencyBusy === null`, clear `dependencyError = undefined`, set `dependencyBusy`, repaint, and call the handler. Resolve on matching `detailId` MUST clear `dependencyBusy = null` and `dependencyError = undefined` and in all cases call `renderBoard(next, handlers)`; reject on matching `detailId` MUST reset `dependencyBusy = null`, set `dependencyError = messageOf(reason)`, and call `paint()`, ignoring mismatched `detailId`. `Edit` and unrelated loads MUST preserve `dependencyBusy`/`dependencyError`; `Close`, card removal, `detailId` change, `clear()`, and `renderError()` MUST drop them. Busy dependency commands MUST NOT block `Edit`, `Close`, `Move to`, `Assignee`, `Unassign`, comments, drag-and-drop, or create form.

#### Scenario: Parents, Add parent candidates, Children N/M, and bidirectional removal across both surfaces

- **WHEN** cards with parent/child links (including duplicate titles across columns) are viewed on both `panel` and `page`
- **THEN** `div.board-card-meta` shows `span.board-card-children` (`<closed>/<total>` with matching `title`) only when `total > 0`, `section.card-dependencies` lists Parents in `parentIds` order, `Add parent` excludes self and already-linked parents with `${columnTitle} · ${id}` hints (and renders disabled `'No other cards'` when none exist), `Children <closed>/<total>` lists Children in `board.tasks` order, and `Remove` removes either end while updating `todo`/`ready` states on the acting surface (and on the other surface after its next load or command)

#### Scenario: Dangling parent on renderBoard throws without fallback

- **WHEN** `renderBoard` is called directly with an unvalidated board whose open card `c` in view mode has `parentIds: ['ghost']`
- **THEN** `renderBoard` throws `Card not found: ghost` with no placeholder text or `.card-dependency-item` mounted, `section.card-detail` not attached to `#root`, and `section.card-assignee` absent from `#root`

#### Scenario: Dependency busy, error lifecycle, edit/close preservation, and source purity

- **WHEN** `onLinkCardParent` or `onUnlinkCardParent` is pending, rejects (including `Dependency cycle detected: "A" (a) -> "B" (b) -> "A" (a)`, `Error`, non-`Error`, or oversize storage), or completes across `Edit`, `Close`/reopen, `loadError`, and `setProjects`, and when `src/ui/cardDependencies.ts` and `src/ui/surfaceRenderer.ts` are inspected
- **THEN** busy disables dependency controls (`holdsDrafts` holds panel, other panel/board actions stay enabled), errors show in `div.card-dependencies-error` while preserving mode/drafts across `Edit` and clearing on `Close`/next command/resolve, `setProjects` retains `.board-card-children`, both UI modules match zero forbidden source tokens, and non-popup dependency paths trigger zero `focus`/`scrollIntoView` calls

### Requirement: Dependency styles

`panel/style.css` MUST define (with zero `px` values and zero `--*` custom-property definitions in any added or modified rule block):
- `display: flex`, `flex-direction: column`, `gap: var(--board-gap)`, `min-width: 0`, and `overflow-wrap: anywhere` for `.card-dependencies`, `.card-dependencies-parents`, `.card-dependencies-children`, and `.card-dependencies-add`;
- `font-size: 0.8125rem` and `font-weight: 600` for `.card-dependencies-title`;
- `display: flex`, `flex-wrap: wrap`, `align-items: center`, `gap: var(--board-gap)`, `min-width: 0`, and `overflow-wrap: anywhere` for `.card-dependency-item`;
- `min-width: 0` and `overflow-wrap: anywhere` for `.card-dependency-title`;
- `color: var(--oc-muted)`, `min-width: 0`, and `overflow-wrap: anywhere` for `.card-dependency-status` and `.card-dependencies-empty`;
- `color: var(--oc-error-text)`, `min-width: 0`, and `overflow-wrap: anywhere` for `.card-dependencies-error`;
- `font-variant-numeric: tabular-nums` for `.board-card-children`;
- inside `@media (pointer: coarse)`, `min-height: 2.75rem` for `.card-dependencies-add .oc-sdk-trigger` and `.card-dependency-item .oc-sdk-btn`.

#### Scenario: Dependency styles

- **WHEN** `panel/style.css` is read
- **THEN** every dependency selector declares all required properties without `--*` definitions or `px` tokens while `#root` preserves `padding: 12px`
