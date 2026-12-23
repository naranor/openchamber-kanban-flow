# card-dependencies Specification

## Purpose

Cards on a board can link acyclic parent-child dependencies stored on kanban-flow.board, enforce the uniform parent/child gates (unfinished direct children block parent `ready` only), join decomposed parents when children close, and display child completion progress and bidirectional link management across both panel and page surfaces.

## Requirements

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
Otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }` replacing only `child` at its index with `parentIds: [...(child.parentIds ?? []), input.parentId]` and `updatedAtIso: input.nowIso`, leaving `child.columnId` unchanged.

`unlinkCardParent(board, input)` MUST validate in this exact order:
1. missing `input.childId` -> throw `Card not found: <childId>`;
2. `!(child.parentIds ?? []).includes(input.parentId)` -> throw `Parent link not found: <parentId>`;
3. resolve all `parentIds` in array order via `parentCardsOf(board, input.childId)` (throwing `Card not found: <pid>` on the first missing referenced parent id) BEFORE constructing the returned board.
Otherwise it MUST remove `input.parentId` via `filter((pid) => pid !== input.parentId)`, omit the `parentIds` key completely via `withoutParents` when no parent remains, set `updatedAtIso: input.nowIso` on that updated child, and MUST leave `child.columnId` unchanged.

Both `linkCardParent` and `unlinkCardParent` MUST preserve `board.userLabel`, `board.filters`, any in-memory unknown keys on `board` or `child`, and exact object references for every untouched task, MUST impose no count limit on parents or children, and MUST NOT mutate `board` or `input` (including when throwing). Existing domain commands (`updateCard`, `moveCard`, `addComment`, `setCardAssignee`, `clearCardAssignee`, `setUserLabel`, `setBoardFilters`, `linkCardParent`, and `unlinkCardParent`) MUST preserve `runAttempts` verbatim when defined and omit it when absent, MUST preserve `parentIds` when defined and omit it when absent, and every cascaded child `columnId` transition MUST also set that child's `updatedAtIso: nowIso`.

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

#### Scenario: Link adds ordered parent without changing child column

- **WHEN** `linkCardParent` links open parent `p1` to a `ready` card `c` carrying `priority: 2`, `comments`, `assigneeProjectId: 'proj'`, and in-memory extra key `k: 1`, and links parents to cards in `triage`, `todo`, `running`, `blocked`, `review`, `done`, and `archived`
- **THEN** each target keeps its prior `columnId`, gains updated `parentIds` and `updatedAtIso`, and `board.userLabel` and `board.filters` stay intact

#### Scenario: Link validation order

- **WHEN** `linkCardParent` runs with (1) missing `childId` equal to `parentId`, (2) `childId === parentId` on an existing card, (3) missing `parentId` (including a missing id `'ghost'` already listed in `child.parentIds`), (4) duplicate `parentId` on a card whose link already exists, (5) a cycle while `child` also holds another dangling pre-existing parent `'ghost'`, and (6) no cycle while `child` holds pre-existing `parentIds: ['ghost']`
- **THEN** errors throw in exact precedence (`Card not found: <childId>`, `Card cannot depend on itself: <id>`, `Card not found: <parentId>` / `Card not found: ghost`, `Parent link already exists: <parentId>`, `Dependency cycle detected: ...`, and `Card not found: ghost`), and both `board` and `input` stay deeply equal to pre-call clones

#### Scenario: Cycle detection paths, dangling ancestor handling, and diamond DAG determinism

- **WHEN** `linkCardParent` attempts (1) a 2-node cycle (`a` titled `'A'` is parent of `b` titled `'B'`, linking `b` as parent of `a`), (2) a 3-node cycle (`a -> b -> c`, linking `c` as parent of `a`), (3) a diamond DAG (`a` is parent of `b` and `c`, `d` titled `'D'` has `parentIds: ['b', 'c']`, linking `d` as parent of `a`), and (4) an ancestor chain from `parent` whose first branch reaches `'ghost'` before `'a'` vs whose first branch reaches `'a'` before a second branch's `'ghost'`
- **THEN** (1) throws `Dependency cycle detected: "A" (a) -> "B" (b) -> "A" (a)`, (2) throws `Dependency cycle detected: "A" (a) -> "B" (b) -> "C" (c) -> "A" (a)`, (3) deterministically picks the first branch and throws `Dependency cycle detected: "A" (a) -> "B" (b) -> "D" (d) -> "A" (a)`, and (4) throws `Card not found: ghost` when encountered first vs `Dependency cycle detected: ...` when `childId` is encountered first

#### Scenario: Unlink updates parentIds only and validation order

- **WHEN** `unlinkCardParent` runs on children in `todo`, `ready`, and `running` removing open or closed parents
- **THEN** each child keeps its `columnId`, `updatedAtIso` is set to `nowIso`, and `parentIds` reflects the removed edge (omitting `parentIds` when none remain); missing `childId`, absent link (`Parent link not found: <parentId>`), or missing referenced parent (`Card not found: <pid>`) throw without mutating inputs

#### Scenario: Existing domain commands preserve or omit parentIds and queries read board.tasks

- **WHEN** `createCard`, `updateCard`, `moveCard`, `addComment`, `setCardAssignee`, `clearCardAssignee`, `setUserLabel`, and `setBoardFilters` run on cards with and without `parentIds`, and `parentCardsOf` order drives parent-run prompt sections at session start; `parentCardsOf`/`childCardsOf`/`childProgressOf`/`openParentsOf` inspect a board with archived and filtered-out cards
- **THEN** `createCard` emits no `parentIds` key, all other commands preserve `parentIds` when present and omit it when absent, and all query helpers include `archived` and non-matching cards from `board.tasks`
#### Scenario: Link parent preserves runAttempts on child

- **WHEN** `linkCardParent` runs on a child with closed `runAttempts` history
- **THEN** the returned child retains the same `runAttempts` array contents verbatim

#### Scenario: parentCardsOf order drives parent run sections

- **WHEN** `buildSessionStartPrompt` emits parent-run blocks for a child with `parentIds: ['p2', 'p1']` and both parents have completed attempts
- **THEN** blocks appear in `p2` then `p1` order matching `parentIds`

### Requirement: Dependency storage persistence and graph integrity

In `src/store/boardRepository.ts` (`BOARD_STORAGE_KEY = 'kanban-flow.board'`):
- `parseTaskCard`: when `'parentIds' in raw`, it MUST be a non-empty array of strings where every entry has `trim() !== ''` (stored verbatim without trimming), contains no duplicates, and contains no entry equal to `task.id`; otherwise `deserializeBoardState` MUST throw `Invalid task record: malformed fields`. Absent `parentIds` MUST omit the key on `TaskCard`. When `'completionSummary' in raw`, it MUST be a string with non-empty `trim()` returned verbatim; absent `completionSummary` MUST omit the key. When review fields or block fields are present, each MUST parse per living and `block-unblock` rules (block fields with pairing invariant and `blockType` only when `columnId === 'blocked'`). Canonical task key order MUST be `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `completionSummary`, `reviewSummary`, `workReport`, `runAttempts`, `blockType`, `blockReason`, `blockRetryCount`, `blockedFromReview`, `parentIds`. `runAttempts` MUST parse per `run-history` when present; absent MUST omit the key.
- `validateDependencyGraph(tasks)` (invoked by both `deserializeBoardState` after every task passes `parseTaskCard`, and by `serializeBoardState`): MUST check in this exact order—(1) duplicate `task.id`, (2) any `pid` in `task.parentIds` absent from `tasks` (dangling parent), and (3) `findDependencyCycle(tasks) !== null`—throwing `Invalid board payload in storage` for every failure.
- `deserializeBoardState` MUST run all per-task `parseTaskCard` checks before `validateDependencyGraph`, `userLabel`, and `filters`.
- `serializeBoardState` MUST omit empty optional arrays and unset fields, MUST reject malformed review, block, or parent fields and run `validateDependencyGraph(state.tasks)` before guest `saveBoard`'s size check, and MUST serialize all optional fields in canonical order.

Domain `openParentsOf` from this capability MAY be used by prompts and UI; block and unblock MUST NOT route destinations from parent openness.

#### Scenario: Dependency cards serialize review fields in canonical order

- **WHEN** a dependency board contains completion, review, and parent fields
- **THEN** task JSON preserves all values verbatim and places review fields before block keys and `parentIds`

#### Scenario: Dependency validation remains authoritative

- **WHEN** a task has malformed review text, duplicate parent ids, a dangling parent, or a cycle
- **THEN** the existing task error or `Invalid board payload in storage` is raised in the existing validation order

#### Scenario: Dependency persistence round trip and canonical key order

- **WHEN** a dependency board with and without parentIds and completionSummary is serialized and deserialized
- **THEN** all living optional-field and canonical-order rules remain unchanged, with block keys when present before `parentIds`

#### Scenario: Malformed parentIds on deserialize fail loudly before board checks

- **WHEN** malformed parentIds, completionSummary, or review fields are present
- **THEN** per-task malformed-field errors precede board-level graph validation

#### Scenario: Serialize and saveBoard omit empty parentIds and reject malformed or corrupted graphs

- **WHEN** serialization receives empty parentIds or an invalid graph
- **THEN** empty parentIds are omitted and invalid graphs reject before storage writes

#### Scenario: Dependency cards serialize runAttempts before parentIds

- **WHEN** a dependency board task has `runAttempts`, review fields, and `parentIds`
- **THEN** task JSON places `runAttempts` immediately before block keys (when present) and `parentIds` in canonical order

#### Scenario: Dependency cards serialize block fields before parentIds

- **WHEN** a dependency board task has `runAttempts`, review fields, block memory fields, and `parentIds`
- **THEN** task JSON places block keys after `runAttempts` and immediately before `parentIds` in canonical order

#### Scenario: Malformed block fields fail before graph validation

- **WHEN** a task has `blockReason` without valid paired `blockRetryCount`
- **THEN** per-task parse throws `Invalid task record: malformed fields` before `validateDependencyGraph` runs

### Requirement: Dependency link and unlink commands

`BoardHandlers` MUST define `onLinkCardParent(childId: string, parentId: string): Promise<BoardState>` and `onUnlinkCardParent(childId: string, parentId: string): Promise<BoardState>`. In `src/ui/boardReady.ts`, both MUST execute via the single shared `applyAndSave` queue alongside create, edit, move, comment, user-label, assignee, filter, and session-start commands (preserving **zero `saveBoard(` call sites** in `src/ui/boardReady.ts`):
1. Wait behind the surface `tail` queue, then reject with `Host is not ready` if `latestHost` is unset.
2. `POST /v1/apply` with wire `{ type: 'linkCardParent' | 'unlinkCardParent', input: { childId, parentId } }` (no guest `nowIso`; service injects `nowIso`), applying `applyBoardCommand` (emitting `card.linked` or `card.unlinked` without column cascades from link or unlink).
3. After apply resolves, when `host === latestHost`, increment `current += 1` and call `renderer.setEvents(nextEvents)` when present; in every case resolve `outcome.board`.

Errors (missing card, self-dependency, duplicate link, cycle, missing link, apply failure) MUST reject without incrementing `current` or calling `renderer.setEvents` on failure, MUST NOT stall subsequent queued commands, and MUST NOT use guest `storage.set` after migrate. `completeCard` child cascades MUST match `moveCard` to `done` per `board-persistence`.

#### Scenario: Queued link and unlink commands persist once and bump load token

- **WHEN** `onLinkCardParent(c, p)` and `onUnlinkCardParent(c, p)` execute alongside queued commands and stale in-flight loads (including transitions `ready -> todo` on link and `todo -> ready` on unlink)
- **THEN** each successful command persists service events (`card.linked` or `card.unlinked` only) and board state once via apply, calls `renderer.setEvents`, bumps the load token, and prevents older in-flight loads settling later from painting over the saved board

#### Scenario: Failed dependency commands never write on domain or oversize errors and keep queue running

- **WHEN** `onLinkCardParent` or `onUnlinkCardParent` fails with a domain error, apply error, or oversize rejection and another command is queued immediately after it
- **THEN** rejections never succeed at apply, the load token does not advance and `renderer.setEvents` is not called on failure, and the subsequent queued command still executes and succeeds

#### Scenario: Cross-surface stale cycle and already-removed unlink fail loudly on reload

- **WHEN** surface 1 links `x` (titled `'X'`) as parent of `y` (titled `'Y'`) in the service document while surface 2 still holds pre-link state and invokes `onLinkCardParent('x', 'y')`, and when surface 1 unlinks `x` from `y` while stale surface 2 invokes `onUnlinkCardParent('y', 'x')`
- **THEN** surface 2 applies against the fresh service document, rejects the cyclic link with `Dependency cycle detected: "X" (x) -> "Y" (y) -> "X" (x)` and the already-removed unlink with `Parent link not found: x`, never succeeds at apply on either failure, and does not use guest storage for live SoT

### Requirement: Card dependency panel UI, tile progress counter, and source purity

`src/ui/cardDependencies.ts` MUST export `DependencyBusy`, `CardDependenciesCallbacks`, `CardDependenciesUiState` (carrying `busy: DependencyBusy`, `error?: string`, and optional `disabled?: boolean`), and `mountCardDependencies(parent, board, card, ui, callbacks): Array<ButtonHandle | SelectHandle>`, and MUST NOT import `src/ui/surfaceRenderer.ts`. Both `src/ui/surfaceRenderer.ts` and `src/ui/cardDependencies.ts` MUST contain zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, and `scrollIntoView`; `src/ui/cardDependencies.ts` MUST contain zero `focus(` calls, and dependency paths in `SurfaceRenderer` MUST add zero `focus(` calls (SDK `mountSelect` internal popup focus remains exempt). `SurfaceRenderer` assumes store-validated boards; in `paintDetail`, when `detail.mode === 'view'`, it MUST resolve `parentCardsOf(state, card.id)` before creating `section.card-detail` or any detail-panel controls (`card-assignee` select, `card-session` controls, dependency/move/comment handles) so if a board passed directly to `renderBoard` leaves a dangling `parentId` on the card open in view mode, `Card not found: <pid>` propagates with no fallback placeholder, `section.card-detail` and `section.card-assignee` stay unattached, and `.card-dependency-item` is never mounted.

In `div.board-card-meta`, `paintCardMeta` (and `refreshCardMeta` on `setProjects`) MUST use `childProgressOf(state, card.id)` from `board.tasks` and append `{ className: 'board-card-children', text: `${progress.closed}/${progress.total}`, title: `${progress.closed} of ${progress.total} children closed` }` after comment count when `progress.total > 0` (creating `div.board-card-meta` even if it is the sole fact, and omitting `.board-card-children` when `progress.total === 0`).

In view mode only of `section.card-detail`, `SurfaceRenderer` MUST mount `section.card-dependencies` immediately after `div.card-detail-description` and before `div.card-detail-error`/`div.card-detail-actions` (edit mode MUST omit it), passing `disabled: detail.sessionBusy === 'start'` in `ui` and pushing returned SDK disposables into `this.handles`. When `const locked = ui.busy !== null || ui.disabled === true`, direct children of `section.card-dependencies` MUST appear in order (all text via `textContent`):
1. `div.card-dependencies-parents`: `div.card-dependencies-title` (`'Parents'`), plus either `div.card-dependencies-empty` (`'No parents'`) or one `div.card-dependency-item[data-dependency-id="<parent.id>"]` per card from `parentCardsOf(state, card.id)` in `card.parentIds` order containing `span.card-dependency-title` (`parent.title`), `span.card-dependency-status` (`columnTitle(parent.columnId)`), and `Remove` `mountButton` (`aria-label="Remove parent <parent.title>"` attached to `item.lastElementChild`, `loading` when `unlink-parent` for `parent.id`, `disabled: locked`, calling `onUnlinkCardParent(card.id, parent.id)`).
2. `div.card-dependencies-add`: always-mounted searchable `mountSelect` (`label: 'Add parent'`, `searchable: true`, `value: null`, `options` in `board.tasks` order excluding `card.id` and `card.parentIds` as `{ id: task.id, label: task.title, hint: `${columnTitle(task.columnId)} · ${task.id}` }`, `placeholder: candidates.length > 0 ? 'Select card' : 'No other cards'`, `disabled: candidates.length === 0 || locked`, calling `onLinkCardParent(card.id, parentId)`).
3. `div.card-dependencies-children`: `div.card-dependencies-title` (`progress.total > 0 ? `Children ${progress.closed}/${progress.total}` : 'Children'`), plus either `div.card-dependencies-empty` (`'No children'`) or one `div.card-dependency-item[data-dependency-id="<child.id>"]` per card from `childCardsOf(state, card.id)` in `board.tasks` order containing `span.card-dependency-title` (`child.title`), `span.card-dependency-status` (`columnTitle(child.columnId)`), and `Remove` `mountButton` (`aria-label="Remove child <child.title>"` attached to `item.lastElementChild`, `loading` when `unlink-child` for `child.id`, `disabled: locked`, calling `onUnlinkCardParent(child.id, card.id)`).
4. `div.card-dependencies-error` (`textContent: ui.error`): mounted only when `ui.error !== undefined`.

`DetailState` MUST track `dependencyBusy: DependencyBusy` (`null` initially) and `dependencyError: string | undefined` (`undefined` initially). `holdsDrafts` MUST include `detail.dependencyBusy !== null` (`dependencyError` alone MUST NOT hold the panel on card press or `Escape`). Starting a dependency command MUST guard `detail !== null && handlers !== undefined && detail.mode === 'view' && detail.dependencyBusy === null && detail.sessionBusy !== 'start'`, clear `dependencyError = undefined`, set `dependencyBusy`, repaint, and call the handler. Resolve on matching `detailId` MUST clear `dependencyBusy = null` and `dependencyError = undefined` and in all cases call `renderBoard(next, handlers)`; reject on matching `detailId` MUST reset `dependencyBusy = null`, set `dependencyError = messageOf(reason)`, and call `paint()`, ignoring mismatched `detailId`. `Edit` and unrelated loads MUST preserve `dependencyBusy`/`dependencyError`; `Close`, card removal, `detailId` change, `clear()`, and `renderError()` MUST drop them. Busy dependency commands MUST NOT block `Edit`, `Close`, `Move to`, `Assignee`, `Unassign`, `Start`, `Open session`, comments, drag-and-drop, or create form. Conversely, while `detail.sessionBusy === 'start'`, `Add parent` and all `Remove` buttons inside `section.card-dependencies` MUST be disabled without setting `dependencyBusy` (and without `loading` spinners on `Remove`).

#### Scenario: Parents, Add parent candidates, Children N/M, and bidirectional removal across both surfaces

- **WHEN** cards with parent/child links (including duplicate titles across columns) are viewed on both `panel` and `page`
- **THEN** `div.board-card-meta` shows `span.board-card-children` (`<closed>/<total>` with matching `title`) only when `total > 0`, `section.card-dependencies` lists Parents in `parentIds` order, `Add parent` excludes self and already-linked parents with `${columnTitle} · ${id}` hints (and renders disabled `'No other cards'` when none exist), `Children <closed>/<total>` lists Children in `board.tasks` order, and `Remove` removes either end without column cascades from link or unlink alone (and on the other surface after its next load or command)

#### Scenario: Dangling parent on renderBoard throws without fallback

- **WHEN** `renderBoard` is called directly with an unvalidated board whose open card `c` in view mode has `parentIds: ['ghost']`
- **THEN** `renderBoard` throws `Card not found: ghost` with no placeholder text or `.card-dependency-item` mounted, `section.card-detail` not attached to `#root`, and `section.card-assignee` absent from `#root`

#### Scenario: Dependency busy, error lifecycle, edit/close preservation, and source purity

- **WHEN** `onLinkCardParent` or `onUnlinkCardParent` is pending, rejects (including `Dependency cycle detected: "A" (a) -> "B" (b) -> "A" (a)`, `Error`, non-`Error`, or oversize storage), or completes across `Edit`, `Close`/reopen, `loadError`, and `setProjects` (or when `sessionBusy === 'start'` passes `ui.disabled: true`), and when `src/ui/cardDependencies.ts` and `src/ui/surfaceRenderer.ts` are inspected
- **THEN** busy and `ui.disabled: true` disable dependency controls (`holdsDrafts` holds panel, other panel/board actions stay enabled; `ui.disabled: true` leaves `Remove` without `loading` spinners), errors show in `div.card-dependencies-error` while preserving mode/drafts across `Edit` and clearing on `Close`/next command/resolve, `setProjects` retains `.board-card-children`, both UI modules match zero forbidden source tokens, and non-popup dependency paths trigger zero `focus`/`scrollIntoView` calls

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

### Requirement: Dependency UI and commands stay inside selected board

Parent/child pickers, link, and unlink MUST list and resolve cards only from the selected board’s `tasks`. `linkCardParent` / `unlinkCardParent` MUST send required top-level `boardSlug`. A `parentId` that exists only on another board MUST fail as a missing parent with no write and no emit.

#### Scenario: Picker lists only selected board cards

- **WHEN** board `ops` is selected and board `default` has other cards
- **THEN** the dependency picker offers only `ops` cards

#### Scenario: Foreign parent id rejected

- **WHEN** link runs on `ops` with a parent id that exists only on `default`
- **THEN** the command fails without writing either board

### Requirement: Triage decompose composes parent and child links via linkCardParent in chain

`decomposeTriageCard` `kind: 'decompose'` MUST expand all `links` in array order to primitive `linkCardParent` after all child `createCard`/`setCardAssignee` steps, resolving `childIndex` and optional `parentChildIndex` to real ids assigned during expand. Every child MUST have at least one link with `parentCardId` equal to the original target `cardId`; any other `parentCardId` MUST reject the composite before mutation. Cycle detection MUST use existing `linkCardParent` domain rules; failure MUST abort the whole chain with no write. `setTriageDecomposedMarker` MUST run after all links succeed and record created child ids in children array order.

#### Scenario: Parent link required for each child

- **WHEN** decompose wire has two children but only one link pointing at the original parent for child index `0`
- **THEN** apply rejects before write and the board is unchanged

#### Scenario: Child-child link uses parentChildIndex

- **WHEN** decompose wire links child index `1` to parent child index `0` and both also link to the original parent card id
- **THEN** persisted graph includes both parent edges and the child-child edge with events `[card.linked, …]` in wire link order after creates

### Requirement: deleteCard prunes links without parent-driven promotion

`deleteCard` and `deleteCards` MUST prune `parentIds` and `triageDecomposedChildIds` on survivors and MUST NOT promote survivors from `todo` to `ready` solely because a parent was removed or closed. `unlinkCardParent` MUST likewise not promote on unlink. Bulk delete ordering MUST remain descendants-before-parents among selected targets; `deleteCard` MUST NOT invoke `unlinkCardParent`.

#### Scenario: Delete parent leaves child column unchanged

- **WHEN** `deleteCard` removes an open or closed parent and a `todo` child had only that parent
- **THEN** the child stays in `todo` with `parentIds` omitted

---

### Requirement: Bulk move cycle detection among selected targets

When bulk status applies `moveCard` among frozen visible targets, the surface MUST detect a dependency cycle in the selected `parentIds` subgraph before any apply. On cycle it MUST perform zero applies and MUST add one failure row per frozen target id with exact message `Cannot bulk-move cards that form a dependency cycle`. Placement and unfinished-children gate failures on non-cycle batches MUST use living messages per card and continue remaining targets.

#### Scenario: Cycle preflight blocks all moves

- **WHEN** frozen targets `a` and `b` parent each other and bulk move targets `todo`
- **THEN** neither card is moved and both appear in the failure list with `Cannot bulk-move cards that form a dependency cycle`

### Requirement: Create-time parentIds without tenant recompute on link

`createCard` MAY store initial `parentIds` under living link invariants (see `card-creation`). `linkCardParent` and `unlinkCardParent` MUST preserve `card.tenant` when present and MUST NOT recompute or inherit tenant from parents. Canonical task key order in dependency and persistence docs MUST insert `tenant` immediately after `attachments`.

#### Scenario: Link does not change tenant

- **WHEN** child `c` has `tenant: 'acme'` and `linkCardParent` adds open parent `p`
- **THEN** `c.tenant` remains `acme` and `parentIds` gains `p`

#### Scenario: Unlink does not change tenant

- **WHEN** child `c` has `tenant: 'acme'` and `unlinkCardParent` removes a parent
- **THEN** `c.tenant` remains `acme`

### Requirement: Dependencies preserve runtime pin and canonical keys

`linkCardParent` and `unlinkCardParent` MUST preserve `skills`, `model`, and `modelProvider` when present and MUST NOT recompute them from parents. Canonical task key order in dependency and persistence docs MUST insert `skills`, `model`, `modelProvider` immediately after `tenant`.

#### Scenario: Link preserves pin

- **WHEN** a child has `skills: ['s1']` and `model: 'm1'` and a parent is linked or unlinked
- **THEN** the child still has the same `skills` and `model`

### Requirement: Link unlink preserve goal fields

`linkCardParent` and `unlinkCardParent` MUST preserve goal, tenant, and pin fields on both cards.

#### Scenario: Link preserves goal

- **WHEN** two cards are linked and the child had `goal: true`
- **THEN** the child still has `goal: true` after the link

### Requirement: Swarm uses create-time parents only

Swarm expand MUST establish all parent edges through `createCard` `parentIds` and MUST NOT emit `linkCardParent` commands in the swarm chain. After a successful apply, uniform parent/child gates apply: open worker or verifier parents MUST NOT block the verifier or assembler from `ready`, start, review, or `done`; only each card's own unfinished direct children block its entry to `ready`.

#### Scenario: No linkCardParent in swarm chain

- **WHEN** a valid `applySwarmTemplate` apply is expanded to primitive commands
- **THEN** no command has `type: 'linkCardParent'`

#### Scenario: Verifier may reach ready while workers are open

- **WHEN** a swarm was applied, workers remain not closed, and the verifier is moved to `ready` without unfinished direct children
- **THEN** the move succeeds and workers staying open does not block verifier start once the verifier is in `ready` with a project

### Requirement: Dependency remove is quiet

Remove on a parent/child dependency row MUST use ghost or destructive-quiet treatment, not primary weight equal to Edit. Dependency errors MUST use `role="alert"` and `--oc-error-text`.

#### Scenario: Remove dependency is not primary

- **WHEN** a linked parent row shows Remove
- **THEN** Remove does not use the primary default solid treatment

### Requirement: Ready promotion honors column placement

A `todo` card MUST move to `ready` when every direct child is Done or Archived and `resourceWait` is absent. A `ready` card MUST move to `todo` when it has an unfinished direct child or `resourceWait`. `triageSpecified`, parent status, and project MUST NOT change that placement. `unblockCard` MUST land in `triage`. Parent close, parent reopen, link, unlink, or `deleteCard` MUST NOT move a child merely because the parent column changed. Missing `triageSpecified` MUST NOT block promotion of a `todo` card that meets the Ready criteria.

#### Scenario: Unfinished grandchild blocks promotion

- **WHEN** a parent moves to `done` and its direct child is in `todo` and that child has its own direct child in `todo`
- **THEN** the direct child stays in `todo`

#### Scenario: Specified leaf is promoted

- **WHEN** a `todo` leaf with `triageSpecified: true` has no unfinished direct children and no `resourceWait`
- **THEN** that child moves to `ready`

#### Scenario: Unspecified child is not promoted

- **WHEN** a `todo` leaf without `triageSpecified` has no unfinished direct children and no `resourceWait`
- **THEN** that child moves to `ready`

#### Scenario: Decomposed parent join ignores the marker

- **WHEN** every direct child of a decomposed parent in `todo` without `triageSpecified` is Done or Archived, and that parent has no `resourceWait`
- **THEN** the parent moves to `ready`

#### Scenario: Ready parent returns to To Do when a child reopens

- **WHEN** a `ready` card has a direct child that leaves Done or Archived
- **THEN** the parent moves to `todo`

### Requirement: Agent link and unlink use living commands

`kanban_link` MUST apply `linkCardParent` and `kanban_unlink` MUST apply `unlinkCardParent` for the given `childId` and `parentId` on the required `boardSlug`. They MUST NOT implement a second column policy. The graph command `createCardGraph` MUST NOT call `linkCardParent`. A blank `childId` or `parentId` MUST return error content and MUST NOT apply.

#### Scenario: Link keeps ready child in ready

- **WHEN** `kanban_link` links a `ready` child to a parent whose column is `todo`
- **THEN** the child stays `ready` with that parent id, matching `linkCardParent`

#### Scenario: Unlink of a missing edge is the domain error

- **WHEN** `kanban_unlink` names a parent id that is not on the child
- **THEN** the tool content is `Parent link not found: <parentId>` and the board is unchanged

#### Scenario: Graph create does not use link demotion

- **WHEN** `createCardGraph` inserts a `todo` child whose parent node is `ready`
- **THEN** the child stays `todo` because that was the requested column, and `linkCardParent` is not called

### Requirement: Uniform parent-child gates

`parentIds` MUST be the sole source of card ordering. A producer MUST be a child of its consumer. Parent status MUST NOT influence child start, claim, review, completion, eligibility or idle diagnostics. `openParentsOf` MUST remain informational. A parent MUST NOT become or remain Ready while any direct child is outside Done or Archived. Manual and automated starts, placement, review rejection and unblock MUST enforce the same gate. A refused Ready move MUST report `Cannot move card to Ready while direct children are not Done: …` naming the unfinished children.

`expandDecomposeTriageCard` MUST create children in To Do, validate and apply links, mark the Triage parent with every created child ID and each new intermediate consumer with its direct child IDs. It MUST promote eligible leaves to Ready after all links are known. Independent siblings MUST NOT wait for each other.

#### Scenario: Child in ready starts while parent is in todo

- **WHEN** an assigned Ready leaf has a To Do parent
- **THEN** `validateCardReadyToStart` accepts the child without testing parent status

#### Scenario: Parent with open child cannot enter ready

- **WHEN** a parent has an unfinished direct producer
- **THEN** moving the parent to Ready fails and names that producer

#### Scenario: Decompose moves leaf children to ready

- **WHEN** a split contains independent direct children
- **THEN** the eligible leaves enter Ready and the parent waits in To Do

#### Scenario: Sibling link stays in todo

- **WHEN** A and B belong to P and B also has A in its `parentIds`
- **THEN** B can start, request review and finish while A and P are in To Do, and A cannot enter Ready while B is open

#### Scenario: A prerequisite reopens

- **WHEN** a direct child of a Ready card reopens
- **THEN** its parent loses Ready eligibility and cannot be claimed, without demoting other independent producers

### Requirement: Decomposed parent joins to ready when children close

Closing a child as Done or Archived MUST reevaluate each direct parent in To Do in the same command regardless of `triageDecomposedChildIds`. If every direct child is closed and no resource wait remains, the parent MUST move to Ready with a `card.moved` cascade from To Do, never directly to Done. A parent in another column, an unrelated backlog card, or a consumer still waiting MUST NOT be promoted. Completing a joined parent MUST preserve its own completion summary.

#### Scenario: One producer serves multiple parents

- **WHEN** a producer closes and is the last open child of a manually linked parent and a decomposed parent
- **THEN** both eligible parents receive their own cascade move, while an unrelated To Do card stays put

#### Scenario: Last child done moves the parent to ready

- **WHEN** the last open child of an otherwise eligible To Do parent enters Done
- **THEN** the same command emits its parent's cascade move to Ready

#### Scenario: An earlier child close leaves the parent in todo

- **WHEN** a consumer still has an open child or an outstanding resource wait
- **THEN** closing another child does not dispatch the consumer

#### Scenario: Completing the joined parent reaches done

- **WHEN** the joined parent completes successfully
- **THEN** it enters Done with its own completion summary

### Requirement: Repair dependency direction as one graph change

A Triage repair MUST validate removals and additions against the observed graph and evaluate the resulting graph before publishing any move. It MUST reject missing endpoints, self-links, duplicate edges, cycles, incompatible origins and changes that invalidate running work or active resource ownership. It MUST preserve unrelated edges and history. Only affected cards whose blockers changed may advance; an ordinary unlink or deletion alone MUST NOT activate unrelated backlog work.

#### Scenario: Reverse the edge

- **WHEN** producer P waits for report R by mistake and Triage removes P from R's parents and adds R to P's parents
- **THEN** R waits in To Do, P becomes eligible if otherwise clear, and no intermediate state permits R to run first

#### Scenario: Invalid final graph

- **WHEN** another path would create a cycle after a reversal
- **THEN** the whole repair fails and the original links, placements and event history remain intact
