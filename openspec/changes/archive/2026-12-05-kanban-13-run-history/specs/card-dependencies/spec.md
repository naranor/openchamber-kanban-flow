# card-dependencies Specification

## MODIFIED Requirements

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
- `parseTaskCard`: when `'parentIds' in raw`, it MUST be a non-empty array of strings where every entry has `trim() !== ''` (stored verbatim without trimming), contains no duplicates, and contains no entry equal to `task.id`; otherwise `deserializeBoardState` MUST throw `Invalid task record: malformed fields`. Absent `parentIds` MUST omit the key on `TaskCard`. When `'completionSummary' in raw`, it MUST be a string with non-empty `trim()` returned verbatim; absent `completionSummary` MUST omit the key. When `'reviewSummary' in raw` or `'reviewReturnReason' in raw`, each MUST be a string with non-empty `trim()` returned verbatim; absent fields MUST be omitted. Canonical task key order MUST be `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `completionSummary`, `reviewSummary`, `reviewReturnReason`, `runAttempts`, `parentIds`. `runAttempts` MUST parse per `run-history` when present; absent MUST omit the key.
- `validateDependencyGraph(tasks)` (invoked by both `deserializeBoardState` after every task passes `parseTaskCard`, and by `serializeBoardState`): MUST check in this exact order—(1) duplicate `task.id`, (2) any `pid` in `task.parentIds` absent from `tasks` (dangling parent), and (3) `findDependencyCycle(tasks) !== null`—throwing `Invalid board payload in storage` for every failure. `validateDependencyGraph` MUST NOT let `Duplicate card id` or `Card not found` from `findDependencyCycle` escape.
- `deserializeBoardState` MUST run all per-task `parseTaskCard` checks before `validateDependencyGraph`, `userLabel`, and `filters`.
- `serializeBoardState` MUST omit `parentIds` when `undefined` or an empty array (`[]`), MUST omit unset completion/review fields, MUST reject malformed review or parent fields and run `validateDependencyGraph(state.tasks)` including `runAttempts` before graph validation; before guest `saveBoard`'s `GUEST_STORAGE_VALUE_BYTES` check (service live writes do not enforce that cap per `board-service`), throwing `Invalid board payload in storage`, and MUST serialize all optional fields in canonical order. Slice 1–10 documents without review fields and without duplicate task ids MUST remain byte-identical across deserialize -> serialize.

`id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `completionSummary`, `reviewSummary`, `reviewReturnReason`, `parentIds`.

Both review fields MUST be optional, non-empty trimmed strings when present, preserved verbatim, omitted when absent, and rejected as `Invalid task record: malformed fields` when malformed. Graph validation MUST continue to run after per-task validation and MUST not change the direct-parent ordering used by review gates.

`serializeBoardState` MUST omit `parentIds` when `undefined` or an empty array and MUST preserve the existing dependency validation order. It MUST not introduce a count or byte limit beyond the existing guest storage guard; service live writes do not enforce `GUEST_STORAGE_VALUE_BYTES`.

#### Scenario: Dependency cards serialize review fields in canonical order

- **WHEN** a dependency board contains completion, review, and parent fields
- **THEN** task JSON preserves all values verbatim and places review fields before `parentIds`

#### Scenario: Dependency validation remains authoritative

- **WHEN** a task has malformed review text, duplicate parent ids, a dangling parent, or a cycle
- **THEN** the existing task error or `Invalid board payload in storage` is raised in the existing validation order

#### Scenario: Dependency persistence round trip and canonical key order

- **WHEN** a dependency board with and without parentIds and completionSummary is serialized and deserialized
- **THEN** all living optional-field and canonical-order rules remain unchanged, with the review fields before `parentIds`

#### Scenario: Malformed parentIds on deserialize fail loudly before board checks

- **WHEN** malformed parentIds, completionSummary, or review fields are present
- **THEN** per-task malformed-field errors precede board-level graph validation

#### Scenario: Serialize and saveBoard omit empty parentIds and reject malformed or corrupted graphs

- **WHEN** serialization receives empty parentIds or an invalid graph
- **THEN** empty parentIds are omitted and invalid graphs reject before storage writes
#### Scenario: Dependency cards serialize runAttempts before parentIds

- **WHEN** a dependency board task has `runAttempts`, review fields, and `parentIds`
- **THEN** task JSON places `runAttempts` immediately before `parentIds` in canonical order

