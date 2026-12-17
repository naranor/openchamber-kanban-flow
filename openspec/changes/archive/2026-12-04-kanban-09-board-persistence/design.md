## Context

Slices 1–8 (`kanban-01-board-columns` through `kanban-08-card-dependencies`) are archived and implemented on `master`:
- `src/domain/board.ts` exports `BOARD_COLUMNS`, `TaskCard`, `BoardState`, pure `BoardState`-returning commands (`createCard`, `updateCard`, `moveCard`, `addComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`, `linkCardParent`, `unlinkCardParent`, `setBoardFilters`), and query/filter projections (`cardsInColumn`, `visibleColumns`, `columnTitle`, `matchesBoardFilters`, `visibleCardsInColumn`, `isClosedColumn`, `openParentsOf`, `parentCardsOf`, `childCardsOf`, `childProgressOf`, `findDependencyCycle`).
- `src/store/boardRepository.ts` persists `BOARD_STORAGE_KEY = 'kanban-flow.board'` via `deserializeBoardState` and `serializeBoardState`, enforcing `GUEST_STORAGE_VALUE_BYTES` (65,536 bytes) in `saveBoard` before writing `storage.set`. Neither `EVENT_LOG_STORAGE_KEY` nor any `storage.delete` call currently exists.
- `src/ui/boardReady.ts` runs all ten commands through a per-surface promise queue (`tail`) and private `applyAndSave` containing **one** `saveBoard(` call site, while `ready(host)` starts `subscribeHostProjects` (`../host/projects.ts`) and loads `BOARD_STORAGE_KEY`. `onSetUserLabel` does not yet call `deps.nowIso()`.
- `src/ui/surfaceRenderer.ts` renders `section.board-filters`, `nav.board-switcher`, `.board-columns`, optional `section.card-move`, and `section.card-detail` (view mode currently ending at `section.card-comments`), using private `formatCommentTime` for comment timestamps and preserving `this.projects` across `clear()`/`renderError()`.

### Deviations Recorded on `master` from `7e6970b` vs Living Specs
Commit `7e6970b` (`feat(board): host dark theme, move select, column switcher, focus and retry`) changed the UI before slice 8 (`kanban-08-card-dependencies`), and slice 8 already spec-synced `Move to` select (`card-move`), `formatCommentTime` + `title` (`card-comments`), `div.board-card-meta`, `nav.board-switcher`, `handleEscape`, and coarse touch targets into `openspec/specs/`. Checking real code on `master` against living specs surfaces these slice-9 touchpoints:
1. **Shared timestamp formatter (`src/ui/surfaceRenderer.ts` -> `src/ui/formatTime.ts`)**: `formatCommentTime(iso)` is currently a private helper inside `src/ui/surfaceRenderer.ts` (formatting valid dates via `new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })` and leaving invalid strings like `'T1'` verbatim). Extracting it into `src/ui/formatTime.ts` as `formatDisplayTime(iso)` lets both comment and event timestamps share identical formatting without `cardEvents.ts` importing `surfaceRenderer.ts`.
2. **Last child of `section.card-detail` (`card-editing` / `card-comments`)**: Living `card-editing` (`Detail panel`) and `card-comments` (`Comment feed and composer UI`) place `section.card-comments` last in view mode. Slice 9 mounts `section.card-events` as the new last child immediately after `section.card-comments` in view mode (omitted in edit mode).
3. **Focus and purity baseline (`src/ui/surfaceRenderer.ts`)**: `surfaceRenderer.ts` keeps its existing two literal `focus(` calls (`focusFirstField` and `focusCard`, invoked across `openForm`, failed `submit`, `beginEdit`, and `closeDetail` — asserted as `2` in `tests/cardDependenciesSource.test.ts`) and contains zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, and `scrollIntoView`. New UI modules (`src/ui/cardEvents.ts`, `src/ui/formatTime.ts`) keep zero `focus(` calls alongside those same restrictions.
4. **Manifest capabilities (`package.json`)**: `openchamber.contributes.capabilities` remains `['sessions']` (unchanged for slice 9; `tests/manifest.test.ts` checks this).

### Upstream Goals, Clarifications, and Archived Slice 5–8 Obligations
Every deferred slice-9 obligation from archived changes `kanban-05`–`kanban-08` is resolved explicitly here (goal files in `openspec/goals/hermes-kanban-board/*` remain untouched):
- **From `kanban-05-card-comments` (5a, 5b, & 80% warning)**:
  - `addComment` appends `card.commented` (`{ kind: 'card.commented', cardId, author: board.userLabel, timestamp }`), storing full comment text only in `kanban-flow.board`.
  - `setUserLabel` calls `deps.nowIso()` and appends board-scoped `board.user_label_set` (`{ kind: 'board.user_label_set', userLabel: next.userLabel, timestamp }`) with `cardId` omitted (excluded from `eventsForCard`; persisted in `kanban-flow.events` and never duplicated per card).
  - The 80% `GUEST_STORAGE_VALUE_BYTES` warning (`52,429` bytes) carried over from `kanban-05` remains a **recommendation only** (`no-unapproved-limits.mdc`) — NOT installed.
- **From `kanban-06-card-assignee`**:
  - `setCardAssignee` emits `card.assigned` (`previousProjectId` optional) **only when `after.assigneeProjectId !== before.assigneeProjectId`**.
  - `clearCardAssignee` emits `card.unassigned` (`previousProjectId`) **only when `before.assigneeProjectId !== undefined`**.
  - Idempotent repeats (`p1 -> p1`, clearing when already unassigned) mutate `updatedAtIso` on `kanban-flow.board`, emit `[]` (0 events), and neither read nor write `kanban-flow.events`.
  - Living `card-assignee` (`Domain card assignee functions`) removes `"This slice writes no event log"` while keeping `"and no assigneeSessionId; clearCardAssignee removes only assigneeProjectId"`.
- **From `kanban-07-board-filters`**:
  - `setBoardFilters` emits `[]` (0 events) and writes only `kanban-flow.board`, never touching `kanban-flow.events` or `storage.delete`. (`board-filters` / `Board filter command` updates only to note routing through `applyBoardCommand` returning `events: []`.)
- **From `kanban-08-card-dependencies`**:
  - `moveCard` emits primary `card.moved` plus a separate `card.moved` (`cascade: true`) for every direct child whose `columnId` transitions (`todo <-> ready`), in `next.tasks` order.
  - `linkCardParent` / `unlinkCardParent` emit `card.linked` / `card.unlinked` (`cardId: childId`, `parentId`, `timestamp`) plus `card.moved` (`cascade: true`) if `child.columnId` transitioned (`ready -> todo` / `todo -> ready`).
- **Clarifications vs `openspec/goals/hermes-kanban-board/*` and `kanban-02`**:
  - Follows `goals/design.md` (`applyBoardCommand(board, command) -> { board, events }`) instead of mutating existing `createCard`–`unlinkCardParent` return types (`kanban-02` note).
  - Follows `queue.md` and `goals/design.md` (`host.storage` through slice 10; host service writer at slice 11, overriding `goals/brainstorm.md` "slices 1–17").
  - `queue.md` "последние события этой карточки" renders **all** events matching that card newest-first (reverse append order) without an unapproved display count cap.

## Goals / Non-Goals

**Goals:**
- Introduce pure `applyBoardCommand`, `eventsForCard`, `BoardEvent`, `BoardCommand`, `BoardCommandResult`, and `CardUpdatedField` in `src/domain/events.ts` (re-exported from `src/domain/index.ts`) with zero DOM, `Date`, `crypto`, or SDK imports.
- Add `EVENT_LOG_STORAGE_KEY = 'kanban-flow.events'`, `loadEvents`, `deserializeEventLog`, `serializeEventLog`, and two-key all-or-nothing `saveBoard(storageKey, state, eventsOptions?)` with `GUEST_STORAGE_VALUE_BYTES` validation on both keys and compare-before-restore conditional rollback in `src/store/boardRepository.ts`.
- Update `src/ui/boardReady.ts` so `ready(host)` loads `BOARD_STORAGE_KEY` then `EVENT_LOG_STORAGE_KEY` (`renderer.setEvents(events)` before `renderBoard`) and `applyAndSave` executes all 10 commands via `applyBoardCommand` through the single `saveBoard(` call site (`onSetUserLabel` passing `deps.nowIso()`).
- Render read-only `section.card-events` (`src/ui/cardEvents.ts` + shared `src/ui/formatTime.ts` + `src/ui/surfaceRenderer.ts`) last inside `section.card-detail` view mode (omitted in edit mode) and style `.card-event*` cleanly in `panel/style.css` across both `panel` and `page`, rebuilding `panel/main.js` and `panel/page.js`.

**Non-Goals:**
- Changing the `BoardState` return signature of existing domain functions (`createCard`, `updateCard`, `moveCard`, `addComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`, `linkCardParent`, `unlinkCardParent`, `setBoardFilters`).
- Installing any event-log cap, rotation, pruning, UI display limit, or 80% storage usage warning (`no-unapproved-limits.mdc`).
- Introducing event `id` UUIDs or monotonic `seq` numbers under the slice 9–10 64 KiB `host.storage` cap, or adding cross-surface live push / multi-key transactions (slice 11 / 16), agent tools / `heartbeat` / `authorKind: 'agent'` (slice 11), or event deletion (slice 19).
- Adding recovery UI or silent fallback for corrupted `kanban-flow.events` (`ready` surfaces `reason.message` — e.g., `Invalid event log in storage`, `Invalid event record: expected object`, or `Invalid event record: malformed fields` — with `Retry` per `no-implicit-defaults-fallbacks.mdc`).
- Modifying `package.json` `capabilities` (`['sessions']`) or `openspec/goals/hermes-kanban-board/*`.

## Decisions

### 1. Pure Domain Event Model (`src/domain/events.ts`, `src/domain/index.ts`)

- **Chosen design (Alternative A: pure `applyBoardCommand` wrapper) vs refactoring all commands (Alternative B)**:
  - Keep every existing command in `src/domain/board.ts` returning `BoardState` cleanly so existing domain contracts and 30+ tests stay unchanged, while adding `src/domain/events.ts` (`export *` via `src/domain/index.ts`) as the single command-dispatcher returning `BoardCommandResult = { readonly board: BoardState; readonly events: readonly BoardEvent[] }` per `openspec/goals/.../design.md`.
  - Storing events in `kanban-flow.board` (variant of Alternative B) is rejected because `queue.md` / `design.md` mandate a separate `kanban-flow.events` key and embedding events would starve the board key's 64 KiB budget.

- **Exported types & constants (`src/domain/events.ts`)**:
  ```ts
  export type CardUpdatedField = 'title' | 'description' | 'priority';
  export const CARD_UPDATED_FIELDS: readonly CardUpdatedField[] = [
    'title',
    'description',
    'priority',
  ];

  export type BoardEvent =
    | {
        readonly kind: 'card.created';
        readonly cardId: string;
        readonly columnId: ColumnId;
        readonly timestamp: string;
      }
    | {
        readonly kind: 'card.updated';
        readonly cardId: string;
        readonly changedFields?: readonly CardUpdatedField[];
        readonly timestamp: string;
      }
    | {
        readonly kind: 'card.moved';
        readonly cardId: string;
        readonly fromColumnId: ColumnId;
        readonly toColumnId: ColumnId;
        readonly cascade?: true;
        readonly timestamp: string;
      }
    | {
        readonly kind: 'card.commented';
        readonly cardId: string;
        readonly author: string;
        readonly timestamp: string;
      }
    | {
        readonly kind: 'board.user_label_set';
        readonly userLabel: string;
        readonly timestamp: string;
      }
    | {
        readonly kind: 'card.assigned';
        readonly cardId: string;
        readonly projectId: string;
        readonly previousProjectId?: string;
        readonly timestamp: string;
      }
    | {
        readonly kind: 'card.unassigned';
        readonly cardId: string;
        readonly previousProjectId: string;
        readonly timestamp: string;
      }
    | {
        readonly kind: 'card.linked';
        readonly cardId: string;
        readonly parentId: string;
        readonly timestamp: string;
      }
    | {
        readonly kind: 'card.unlinked';
        readonly cardId: string;
        readonly parentId: string;
        readonly timestamp: string;
      };

  export type CardEvent = Exclude<BoardEvent, { readonly kind: 'board.user_label_set' }>;

  export type SetUserLabelCommandInput = SetUserLabelInput & { readonly nowIso: string };

  export type BoardCommand =
    | { readonly type: 'createCard'; readonly input: CreateCardInput }
    | { readonly type: 'updateCard'; readonly input: UpdateCardInput }
    | { readonly type: 'moveCard'; readonly input: MoveCardInput }
    | { readonly type: 'addComment'; readonly input: AddCommentInput }
    | { readonly type: 'setUserLabel'; readonly input: SetUserLabelCommandInput }
    | { readonly type: 'setCardAssignee'; readonly input: SetCardAssigneeInput }
    | { readonly type: 'clearCardAssignee'; readonly input: ClearCardAssigneeInput }
    | { readonly type: 'linkCardParent'; readonly input: LinkCardParentInput }
    | { readonly type: 'unlinkCardParent'; readonly input: UnlinkCardParentInput }
    | { readonly type: 'setBoardFilters'; readonly input: SetBoardFiltersInput };

  export interface BoardCommandResult {
    readonly board: BoardState;
    readonly events: readonly BoardEvent[];
  }
  ```

- **Why omit event `id` UUID and large text payloads**:
  - Calling `crypto` inside the domain breaks purity, calling `deps.newId()` for every edit/move/comment/cascade alters deterministic `counterDeps()` card-id sequences (`id-1`, `id-2`, ...) across tests, and duplicating a 36-byte UUID (`"id":"..."`) costs ~44 B per event (~140–170 B/event without `id` -> ~380–450 events in 64 KiB vs ~300–340 with `id`). Similarly, omitting `title`/`description`/`comment.text` avoids copying arbitrarily large user text into the event log (`kanban-05` obligation 5a).

- **Exact command execution & validation order (`applyBoardCommand`)**:
  1. First run the matching domain function to obtain `next` (pure and non-mutating, preserving exact original error precedence such as `Card title is required`, `Unknown column: ...`, `Card id already exists: ...`, `Card not found: ...`, `Priority must be an integer`, `Comment text is required`, `User label is not set`, `User label is required`, `Project id is required`, `Card already in column: ...`, `Card cannot depend on itself: ...`, `Parent link already exists: ...`, `Dependency cycle detected: ...`, `Parent link not found: ...`, `Cannot move card to ...`).
     - Then, on `createCard`, validate `input.id.trim() !== ''` (`throw new Error('Card id is required')`), giving `createCard` exact error precedence: `Card title is required` -> `Unknown column: <columnId>` -> `Card id already exists: <id>` -> `Card id is required` -> `Timestamp is required`.
     - Then, on every logged command (all 9 except `setBoardFilters`), validate `nowIso.trim() !== ''` (`throw new Error('Timestamp is required')`) before returning (so blank `nowIso` fails even on no-op `setCardAssignee`/`clearCardAssignee`, with zero mutation of `board` or `command`).
     - `setBoardFilters` takes no `nowIso` and returns `{ board: setBoardFilters(board, command.input), events: [] }`.
  2. Event construction rules per branch (`[primary, ...cascades]`):
     - `createCard`: `[{ kind: 'card.created', cardId: input.id, columnId: input.columnId, timestamp: input.nowIso }]`.
     - `updateCard`: compare via strict inequality (`before.title !== after.title`, `before.description !== after.description`, `before.priority !== after.priority` — NOT `Object.is`, so in-memory `priority: -0` normalized to `0` by `parsePriority` does not emit a spurious `'priority'` change) in canonical `CARD_UPDATED_FIELDS` order; include `changedFields` only when `changedFields.length > 0`, omitting `changedFields` when all three match (`Edit without a change still saves` logs `{ kind: 'card.updated', cardId: input.id, timestamp: input.nowIso }`).
     - `moveCard`: primary `{ kind: 'card.moved', cardId: input.id, fromColumnId: before.columnId, toColumnId: after.columnId, timestamp: input.nowIso }`, followed in `next.tasks` order by `{ kind: 'card.moved', cardId: child.id, fromColumnId: prevChild.columnId, toColumnId: child.columnId, cascade: true, timestamp: input.nowIso }` for each direct child (`task.id !== input.id && (task.parentIds?.includes(input.id) ?? false)`) whose `columnId` changed.
     - `addComment`: `[{ kind: 'card.commented', cardId: input.id, author: board.userLabel, timestamp: input.nowIso }]` (same verbatim `author` written to `CardComment`).
     - `setUserLabel`: `[{ kind: 'board.user_label_set', userLabel: next.userLabel, timestamp: input.nowIso }]` (trimmed `next.userLabel`; `cardId` omitted).
     - `setCardAssignee`: if `after.assigneeProjectId !== before.assigneeProjectId`, `[{ kind: 'card.assigned', cardId: input.id, projectId: after.assigneeProjectId, ...(before.assigneeProjectId === undefined ? {} : { previousProjectId: before.assigneeProjectId }), timestamp: input.nowIso }]`; else `[]`.
     - `clearCardAssignee`: if `before.assigneeProjectId !== undefined`, `[{ kind: 'card.unassigned', cardId: input.id, previousProjectId: before.assigneeProjectId, timestamp: input.nowIso }]`; else `[]`.
     - `linkCardParent`: primary `{ kind: 'card.linked', cardId: input.childId, parentId: input.parentId, timestamp: input.nowIso }`, plus `{ kind: 'card.moved', cardId: input.childId, fromColumnId: beforeChild.columnId, toColumnId: afterChild.columnId, cascade: true, timestamp: input.nowIso }` if `beforeChild.columnId !== afterChild.columnId`.
     - `unlinkCardParent`: primary `{ kind: 'card.unlinked', cardId: input.childId, parentId: input.parentId, timestamp: input.nowIso }`, plus `{ kind: 'card.moved', cardId: input.childId, fromColumnId: beforeChild.columnId, toColumnId: afterChild.columnId, cascade: true, timestamp: input.nowIso }` if `beforeChild.columnId !== afterChild.columnId`.
     - `setBoardFilters`: `[]`.

- **`eventsForCard(events: readonly BoardEvent[], cardId: string): readonly CardEvent[]`**:
  - Filters `events` strictly in array append order (never re-sorting by `timestamp`, which can collide or drift across clients) and returns narrow `readonly CardEvent[]` (`Exclude<BoardEvent, { readonly kind: 'board.user_label_set' }>`, giving exhaustive `switch (event.kind)` typing in `src/ui/cardEvents.ts` without dead branches) matching:
    - `event.kind !== 'board.user_label_set' && event.cardId === cardId`, OR
    - `(event.kind === 'card.linked' || event.kind === 'card.unlinked') && event.parentId === cardId`.
  - Excludes board-scoped events (`board.user_label_set`).

### 2. Two-Key Store Repository (`src/store/boardRepository.ts`, `src/store/index.ts`)

- **Exports**: `EVENT_LOG_STORAGE_KEY = 'kanban-flow.events'`, `SaveBoardEventsOptions`, `deserializeEventLog`, `serializeEventLog`, and extended `BoardRepository` (`loadEvents`, `saveBoard(storageKey, state, eventsOptions?)`).
- **Validation (`deserializeEventLog` & `serializeEventLog`)**:
  - `deserializeEventLog(undefined)` returns `[]` without writing storage.
  - `deserializeEventLog` checks `!isRecord(raw) || !Array.isArray(raw.events)` -> throws `Error('Invalid event log in storage')` (top-level extra keys ignored; `{ events: [] }` -> `[]`).
  - Each item in `raw.events`: non-record -> `Error('Invalid event record: expected object')`; uniformly inspect optional keys on the variant(s) declaring or forbidding them via `'cascade' in raw` (on `card.moved`), `'previousProjectId' in raw` (on `card.assigned`/`card.unassigned`), `'changedFields' in raw` (on `card.updated`), and `'cardId' in raw` (forbidden on `board.user_label_set`) so any invalid value—including `undefined`, `null`, `false`, `[]`, or blank string—throws `Error('Invalid event record: malformed fields')`: invalid `kind` / missing, wrong-type, or `trim() === ''` string fields / invalid `ColumnId` / `fromColumnId === toColumnId` on `card.moved` / `'cascade' in raw` not strictly `true`, or `cascade: true` outside `((fromColumnId === 'todo' && toColumnId === 'ready') || (fromColumnId === 'ready' && toColumnId === 'todo'))` / `'previousProjectId' in raw` on `card.assigned` non-string, blank, or `=== projectId` / missing or blank `previousProjectId` on `card.unassigned` / `parentId === cardId` on `card.linked` or `card.unlinked` / `'cardId' in raw` on `board.user_label_set` / `'changedFields' in raw` not a non-empty strict canonical subsequence of `CARD_UPDATED_FIELDS` -> `Error('Invalid event record: malformed fields')`. On any other variant, those optional keys are treated as unknown per-event keys and stripped cleanly.
  - String fields stay verbatim without re-trimming; extra unknown per-event keys are ignored/stripped (consistent with `parseTaskCard`/`parseCardComment`); `cardId`/`parentId` are never checked against `board.tasks` (orphaned events from concurrent overwrites stay readable); byte length never fails `loadEvents` / `deserializeEventLog`.
  - **Intentional strictness boundary (`no-implicit-defaults-fallbacks.mdc`)**: Slice 9 strictly validates the slice-9 schema on both read (`deserializeEventLog`) and write (`serializeEventLog`), matching `board-columns` (`authorKind === 'human'`). When slices 10–14 add session-start events, `heartbeat`, `authorKind`, or new cascade transitions, those slices extend `BoardEvent` and both parsers additively.
  - `serializeEventLog(events)` validates `Array.isArray(events)` and every element with symmetric invariants, treating `undefined` optional fields (`changedFields`, `cascade`, `previousProjectId`) as absent/omitted (just like `serializeBoardState`) while rejecting `'cardId' in event` on `board.user_label_set` and any non-`undefined` malformed value (including `changedFields: []`, `cascade: false`, blank `previousProjectId`, invalid `cascade` endpoints) with `Error('Invalid event log in storage')`, and outputs `{ events: [...] }` with canonical key order (`kind`, `cardId`?, command-specific fields, `timestamp`), stripping any unknown per-event keys from prior records when `[...priorEvents, ...appendedEvents]` is re-serialized.
- **Two-key `saveBoard` protocol (Chosen: events-first + compare-before-restore vs board-first / no-rollback Alternative C)**:
  - Why events-first: `loadEvents` inside `saveBoard` already fetched `priorEventsRaw`; writing `eventsKey` first requires zero extra pre-read of `boardKey`, and if `eventsKey` write rejects, neither storage key changed (`0` keys mutated).
  - Define module-private helper `messageOf(reason: unknown): string { return reason instanceof Error ? reason.message : String(reason); }` inside `src/store/boardRepository.ts` for composite rollback error reporting.
  - **Step 0 (always first when `eventsOptions !== undefined`, BEFORE inspecting `.length`; `0` storage reads/writes on failure)**: verify `typeof eventsOptions.eventsKey === 'string' && eventsOptions.eventsKey.trim() !== '' && eventsOptions.eventsKey !== storageKey` (`throw new Error('Invalid event log storage key')`), then validate `eventsOptions.appendedEvents` via `serializeEventLog(eventsOptions.appendedEvents)` (`throw new Error('Invalid event log in storage')` if not an array or any element is malformed).
  - **Step 1 (always)**: serialize `state` via `serializeBoardState(state)` (`Invalid board payload in storage`) and verify UTF-8 byte length `<= GUEST_STORAGE_VALUE_BYTES` (`Board is too large for host storage: <bytes> bytes, limit 65536`).
  - **If `eventsOptions === undefined || eventsOptions.appendedEvents.length === 0`**: write `await storage.set(storageKey, boardValue)` and return `undefined` (never reading or writing `eventsKey`).
  - **Otherwise (`eventsOptions.appendedEvents.length > 0`)**:
    2. `const priorEventsRaw = await storage.get(eventsOptions.eventsKey);` and `const priorEvents = deserializeEventLog(priorEventsRaw);` (corrupted log throws before any write).
    3. `const nextEvents = [...priorEvents, ...eventsOptions.appendedEvents];`, `const eventsValue = serializeEventLog(nextEvents);`, verify UTF-8 byte length `<= GUEST_STORAGE_VALUE_BYTES` (`Event log is too large for host storage: <bytes> bytes, limit 65536`) — events are never dropped or truncated; `0` writes on overflow.
    4. `await storage.set(eventsOptions.eventsKey, eventsValue);` (write failure leaves `0` keys modified).
    5. `try { await storage.set(storageKey, boardValue); } catch (boardError) { ... }`:
       - Read `const currentEventsRaw = await storage.get(eventsOptions.eventsKey);`.
       - **Conditional compare-before-restore**: ONLY when structural JSON equality `jsonValuesEqual(currentEventsRaw, eventsValue)` holds (proving no interleaved write occurred on `eventsKey`, independent of host object key ordering), restore via `priorEventsRaw !== undefined ? await storage.set(eventsOptions.eventsKey, priorEventsRaw) : await storage.delete(eventsOptions.eventsKey)`.
       - Rethrow `boardError` if rollback succeeds or is skipped because another writer altered `eventsKey` in between (leaving appended events as orphan entries — accepted Risk 1 in `proposal.md`); if reading/setting/deleting during rollback throws `rollbackError`, throw `new Error(\`Board write failed: \${messageOf(boardError)}; event log rollback failed: \${messageOf(rollbackError)}\`)`.
    6. Return `nextEvents`.

### 3. Command Queue & Surface Wiring (`src/ui/boardReady.ts`)

- `ready(host)`:
  1. `latestHost = host`, cancel/start `subscribeHostProjects`, `token = ++current`.
  2. `const repository = createHostBoardRepository(host.storage);`
  3. `const state = await repository.loadBoard(BOARD_STORAGE_KEY); if (token !== current) { return; }`
  4. `const events = await repository.loadEvents(EVENT_LOG_STORAGE_KEY); if (token !== current) { return; }`
  5. `renderer.setEvents(events); renderer.renderBoard(state, handlers);`
  - Pending & stale semantics: while `loadBoard` or `loadEvents` is still pending, nothing new is mounted (no headings, filter bar, switcher, `mountEmpty`, or error; any previously painted board stays until settled); if `token !== current` after `loadBoard` or `loadEvents` resolves OR rejects, none of `renderer.setEvents`, `renderer.renderBoard`, `renderer.renderError`, or `renderer.clear` runs.
  - Error policy: when `token === current`, any `Error` from either `loadBoard` or `loadEvents` (e.g., `Invalid event log in storage`, `Invalid event record: expected object`, or `Invalid event record: malformed fields`) hits the existing `renderError(reason.message, () => { void ready(host); })` path; non-`Error` calls `renderer.clear()`. Never falls back silently to `[]`.
- `applyAndSave(toCommand: () => BoardCommand)` (invoked strictly AFTER `loadBoard` resolves so `deps.newId()` and `deps.nowIso()` are never called on read failure or when `host === undefined`):
  - Remains the single private helper inside `createBoardReady`, containing **exactly one `saveBoard(` call site** across all 10 handlers (`onSetUserLabel` now passes `deps.nowIso()`):
    ```ts
    const host = latestHost;
    if (host === undefined) {
      throw new Error('Host is not ready');
    }
    const repository = createHostBoardRepository(host.storage);
    const board = await repository.loadBoard(BOARD_STORAGE_KEY);
    const outcome = applyBoardCommand(board, toCommand());
    const nextEvents = await repository.saveBoard(
      BOARD_STORAGE_KEY,
      outcome.board,
      outcome.events.length === 0
        ? undefined
        : { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: outcome.events },
    );
    if (host === latestHost) {
      current += 1;
      if (nextEvents !== undefined) {
        renderer.setEvents(nextEvents);
      }
    }
    return outcome.board;
    ```
  - Checking `host === latestHost` ensures a command started on a superseded host neither invalidates the newer host's pending `ready` token (`current`) nor pushes old-host events onto the newer host's renderer, while checking `nextEvents !== undefined` leaves `setBoardFilters` and no-op assign/unassign zero-overhead on `EVENT_LOG_STORAGE_KEY`.

### 4. Event Timeline UI, Shared Formatter, Source Purity & CSS (`src/ui/formatTime.ts`, `src/ui/cardEvents.ts`, `src/ui/surfaceRenderer.ts`, `panel/style.css`)

- **`src/ui/formatTime.ts`**:
  - Exports `formatDisplayTime(iso: string): string` (`Number.isNaN(new Date(iso).getTime()) ? iso : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })`). Used by `surfaceRenderer.ts` (`card-comment-time`) and `cardEvents.ts` (`card-event-time`).
- **`SurfaceRenderer` (`src/ui/surfaceRenderer.ts`)**:
  - Holds `private events: readonly BoardEvent[] = []`. `setEvents(events: readonly BoardEvent[]): void` stores a defensive shallow/array copy (`cloneEvents`, cloning `changedFields` array on `card.updated`) and triggers **zero DOM mutations** — the next `renderBoard` / `paint()` paints `this.events` directly, avoiding redundant double renders and transient mismatches between `board` and `events`. `clear()` and `renderError()` preserve `this.events` just like `this.projects` (overwritten by `ready` before the next `renderBoard`); consequently, if `loadEvents` rejects and the user then runs an unlogged command (`setBoardFilters` or a no-op assignee), `renderBoard` paints from the last cached `this.events` (`[]` on an initial failure or the previous load's `this.events` on a repeat `ready` failure).
  - `paintDetailView` mounts `mountCardEvents(panel, state, card, this.events)` as the **last child** of `section.card-detail` immediately after `this.paintCommentSection(panel, state, card, detail)` (edit mode omits `section.card-events`).
- **`src/ui/cardEvents.ts`**:
  - Exports `mountCardEvents(parent: HTMLElement, board: BoardState, card: TaskCard, events: readonly BoardEvent[]): void`.
  - Contains **zero** interactive controls (`button`, `input`, `select`, `[role="menu"]`), preserving existing `allowed controls` counts across all seven checks (`27/28/28/29/29/28` and linked `28`).
  - Uses `textContent` only (no `innerHTML`, no `mountText`, no Markdown).
  - DOM structure inside `section.card-events`:
    1. `div.card-events-title`: `` `Events ${String(cardEvents.length)}` `` (`cardEvents = eventsForCard(events, card.id)`).
    2. `div.card-event-list`:
       - When `cardEvents.length === 0`: `div.card-event-empty` with `'No events yet'`.
       - Otherwise for each `event` in `[...cardEvents].reverse()` (reverse append order: latest event first; within one command `[primary, cascade]`, cascaded transition appears immediately above the triggering move/link/unlink):
         - `div.card-event` containing:
           - `div.card-event-summary`:
             - `card.created`: `` `Created in ${columnTitle(event.columnId)}` ``
             - `card.updated` (`event.changedFields !== undefined`): `` `Edited ${event.changedFields.join(', ')}` ``
             - `card.updated` (`event.changedFields === undefined`): `'Edited card'`
             - `card.moved` (`event.cascade !== true`): `` `Moved from ${columnTitle(event.fromColumnId)} to ${columnTitle(event.toColumnId)}` ``
             - `card.moved` (`event.cascade === true`): `` `Auto-moved from ${columnTitle(event.fromColumnId)} to ${columnTitle(event.toColumnId)}` ``
             - `card.commented`: `` `Commented by ${event.author}` ``
             - `card.assigned` (`event.previousProjectId === undefined`): `` `Assigned to ${event.projectId}` ``
             - `card.assigned` (`event.previousProjectId !== undefined`): `` `Reassigned from ${event.previousProjectId} to ${event.projectId}` ``
             - `card.unassigned`: `` `Unassigned from ${event.previousProjectId}` ``
             - `card.linked` (`event.cardId === card.id`): `` `Linked parent ${cardLabel(board, event.parentId)}` ``
             - `card.linked` (`event.parentId === card.id`): `` `Linked child ${cardLabel(board, event.cardId)}` ``
             - `card.unlinked` (`event.cardId === card.id`): `` `Unlinked parent ${cardLabel(board, event.parentId)}` ``
             - `card.unlinked` (`event.parentId === card.id`): `` `Unlinked child ${cardLabel(board, event.cardId)}` ``
             (where `cardLabel(board, id)` looks up via `board.tasks.find(...)` — never `Map.get(` — returning `` `"${found.title}" (${id})` `` if found in `board.tasks`, and raw `id` if historical/orphaned; `projectId`/`previousProjectId` render verbatim without `ProjectsState`).
           - `time.card-event-time` with `datetime={event.timestamp}`, `title={event.timestamp}`, and `textContent={formatDisplayTime(event.timestamp)}`.
- **Source purity & CSS (`panel/style.css`)**:
  - `src/domain/events.ts`: zero `document`, `window`, `Date`, `crypto`, `randomUUID`, `toISOString`, or `@openchamber/sdk`.
  - `src/ui/boardReady.ts`: exactly one `saveBoard(` occurrence, zero `randomUUID`, zero `toISOString`.
  - `src/ui/cardEvents.ts` and `src/ui/formatTime.ts` MUST NOT import `surfaceRenderer.ts` and MUST match zero of: `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, `scrollIntoView`, `startSession`, `openSession`, `listProjects`, `listWorktrees`, `listSessions`.
  - `src/ui/surfaceRenderer.ts` keeps zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, `scrollIntoView`, and keeps only the existing baseline `focus(` calls.
  - `src/store/boardRepository.ts` is the ONLY file in `src/` permitted to call `storage.delete(...)` (strictly inside `saveBoard` compare-before-restore rollback).
  - `panel/style.css` adds (zero `--*` declarations, zero `px` tokens, zero comments directly before selectors, preserving `#root { padding: 12px; }`):
    - `.card-events`, `.card-event-list`, `.card-event`: `display: flex; flex-direction: column; gap: var(--board-gap);`
    - `.card-events-title`: `font-size: 0.8125rem; font-weight: 600;`
    - `.card-event`: `padding-block-end: 0.5rem; border-block-end: thin solid var(--oc-border);`
    - `.card-event-time`, `.card-event-empty`: `color: var(--oc-muted); font-size: 0.75rem;`
    - `.card-events`, `.card-event`, `.card-event-summary`, `.card-event-time`, `.card-event-empty`: `min-width: 0; overflow-wrap: anywhere;`
  - Tracked `panel/main.js` and `panel/page.js` rebuilt via `bun run build`.

### 5. Test Support & Existing Suite Impacts (`tests/`)

- **`tests/support/host.ts`**:
  - `fakeHost`: implement real `store.delete(key)` in `storage.delete`, track `deletes: string[]` and `deleteCalls: number` (mirroring `setCalls`/`sets`: increment `deleteCalls` before awaiting the matched step, mutate `store.delete(key)` and push `deletes` only if the step resolves); support optional key filters `nextGet(step, key?)`, `nextSet(step, key?)`, and `nextDelete(step, key?)` using strict **head-of-queue FIFO matching** (inspect only `queue[0]`; shift and run only when `head.key === undefined || head.key === key`, leaving non-matching calls untouched without scanning ahead so queued pairs like `nextSet(boardFail, BOARD_STORAGE_KEY)` followed by `nextSet(rollbackFail, EVENT_LOG_STORAGE_KEY)` execute deterministically in order).
  - `rendererSpy`: add `eventLogs: Array<readonly BoardEvent[]>`, `setEvents(events)` method, `clearCalls: number`, and `retries: Array<() => void>` (recording `onRetry` when `renderError` runs).
  - Add `seedEvents(store, events)` and `eventsOf(fake)` helpers.
- **`tests/support/panel.ts`**: add `eventsSection(root)`, `eventsTitleText(root)`, `eventsEmptyText(root)`, `eventItems(root)`, `eventSummaries(root)`, `eventTimes(root)`.
- **Existing test suites updated deterministically**:
  - `tests/surface.test.ts`: key-gate every `hostFor` returning a board payload (lines ~266, ~285, ~301, ~317) so `EVENT_LOG_STORAGE_KEY` returns `undefined` instead of a board object; update `calls` assertions (lines ~251–252, ~296) to `[`get:${BOARD_STORAGE_KEY}`, `get:${EVENT_LOG_STORAGE_KEY}`]`.
  - `tests/commentPanel.test.ts` & `tests/assigneePanel.test.ts`: include `'card-events'` as the final child class in view-mode `section.card-detail` child array; update `commentPanel.test.ts` `setCalls`/`sets` where `onSetUserLabel` / `onAddComment` now persist 2 keys.
  - `tests/moveCommand.test.ts`: update line ~216 source assertion (`expect(ready).toContain('moveCard(board')`) to check `applyBoardCommand` / `type: 'moveCard'`, plus two-key `getKeys`/`setCalls` updates.
  - `tests/boardFiltersCommand.test.ts`: update line ~140 `fake.setCalls` (`3 -> 4`) for the follow-up `onCreateCard('todo', 'Follow-up')`, while keeping `onSetBoardFilters` strictly single-key (`BOARD_STORAGE_KEY` only).
  - `tests/assigneeCommand.test.ts`: update line ~78 (`getKeys` includes `EVENT_LOG_STORAGE_KEY` on changing assign/unassign) and line ~97 (`setCalls`: `3 -> 4`: 1 no-op set + 2 real clear + 1 no-op clear), keeping idempotent repeats single-key.
  - `tests/createCard.test.ts`: update lines ~152 (`first.getKeys` `[BOARD_STORAGE_KEY, EVENT_LOG_STORAGE_KEY]`), ~408 (`readsBefore + 2` while blocked on `nextSet`), ~852–853 (`sets` length `2`), plus `section.card-events` view/edit checks.
  - `tests/{editCommand,movePrompt,moveButtons,commentCommand,assigneePanelCommand,cardDependenciesCommand,cardDetail}.test.ts`: update `getKeys`/`sets`/`setCalls` expectations for logged commands reading/writing both keys (`+2` reads when gated on write 1 via unkeyed `nextSet`, `+2` writes per logged command, replacing slice-5 "only board key" checks in `commentCommand`), and verifying `onSetUserLabel` calls `deps.nowIso()`. (`tests/cardDependenciesPanel.test.ts` needs no modification because its relative `indexOf` and `overHost.setCalls === 0` assertions already hold.)
  - Add dedicated `board-persistence` suites covering `domain` events/commands, `store` deserialization/serialization/limits/rollback, `command` two-key/no-op/stale/rollback behavior, `panel` timeline across reloads & surfaces, `styles` CSS checks, and `source` purity checks.

### 6. Downstream Obligations

- **Slice 10 (`kanban-10-card-session-start`)**: Precedence of `queue.md` header (`Срезы 1–10`) and `goals/design.md` over the stray remark at `queue.md` line 83 ("последний срез, где писатель — страница") means slice 10 still writes from the page into `host.storage` using the slice 9 two-key contract, MUST route session start through `applyBoardCommand` (`card.moved` `ready -> running` + session-start event), and MUST extend `BoardEvent` / `deserializeEventLog` / `serializeEventLog` additively.
- **Slice 11 (`kanban-11-agent-board-tools`)**: Migrates both `kanban-flow.board` and `kanban-flow.events` to the host service JSON file; per updated `queue.md`, agent tools also include card creation and card move alongside show, comment, complete, block, and pulse — so slice 11 MUST route agent card creation and move transitions through `applyBoardCommand` (`card.created`, `card.moved` + cascaded `card.moved`), extend `BoardEvent` / `deserializeEventLog` / `serializeEventLog` and command handling for zero-board-mutation events (`heartbeat`) and `card.commented` `authorKind: 'agent'` (keeping `authorKind` optional/backward-compatible on slice-9 events).
- **Slices 12–14**: Extend `cascade` / `BoardEvent` validation if additional transitions emit `cascade: true` or new event kinds. Per updated `queue.md`, slice 14 also adds agent tools for blocking and unblocking (`block`/`unblock` commands should route through `applyBoardCommand` / shared event log).
- **Slices 15–20, 24, 26**: Slice 15 isolates `kanban-flow.events` per board. Because slice 9 omits `id`/`seq` under the 64 KiB cap, slice 16 (unread `done`/`blocked` badges) and slice 19 (event pruning on card deletion — removing events where `event.cardId === deletedId` AND `card.linked`/`card.unlinked` where `event.parentId === deletedId`) MUST either add monotonic `seq` / event id (after slice 11 removes the 64 KiB cap) or key cursors explicitly across pruning. Per updated `queue.md`, slice 17 adds agent tools for triage clarification and decomposition (which must compose cleanly over `applyBoardCommand` / multi-card event creation and parent-child link emission), and slice 20 adds agent tools for adding and reading card attachments alongside UI attachment commands. Slices 24 and 26 extend `BoardCommandResult`/`BoardEvent` for events persisted without a board status transition (pending goal judge, rejected PR checks).

## Risks / Trade-offs

- **[No multi-key transaction in `host.storage` before slice 11]** → Events-first write + compare-before-restore conditional rollback recovers cleanly from validation, 64 KiB overflow, and `storage.set` rejections, while a tab crash between the two `set` calls or concurrent `panel` + `page` writes remains last-write-wins (orphaned `cardId` entries are tolerated by `deserializeEventLog`, and rollback failure reports both error messages explicitly). Mitigated permanently at slice 11.
- **[Consecutive `get` calls in `ready` may observe adjacent cross-surface commits]** → Accepted until slice 11 single-writer host service; `token !== current` still prevents stale paints after newer loads or commands.
- **[64 KiB exhaustion on `kanban-flow.events` blocks logged commands without dropping events]** → At ~140–170 bytes/event, ~380–450 logged events fill `GUEST_STORAGE_VALUE_BYTES` (65,536 bytes), causing logged commands to reject (`Event log is too large for host storage: ...`) while `setBoardFilters` and no-op assign/unassign stay usable until slice 11/19 (no unapproved cap/rotation/warning installed per `no-unapproved-limits.mdc`).
- **[Corrupted `kanban-flow.events` blocks `ready` with `Retry`]** → `ready` surfaces `reason.message` (e.g., `Invalid event log in storage`, `Invalid event record: expected object`, or `Invalid event record: malformed fields`) with zero fallback to `[]` (`no-implicit-defaults-fallbacks.mdc`); manual cleanup or slice 19 is needed if storage is corrupted externally.
- **[Strict slice-9 validation rejects future/unknown `kind` and non-`todo<->ready` `cascade`]** → Matches slice 1–8 `board-columns` design (`deserializeBoardState`); future slices 10–14 update `BoardEvent` and both serializers alongside code rollback discipline.
- **[No event `id`/`seq` on `BoardEvent`]** → Maximizes event count under 64 KiB and avoids modifying `deps.newId()` sequences; slices 16 and 19 account for index shifts when introducing badges and event deletion.
- **[No-op `setUserLabel` / `updateCard` vs `assign`/`unassign` asymmetry]** → Explicit per `kanban-05` (`Setting the same label again still writes`) and `kanban-06` (idempotent repeats emit zero events); documented consistently in specs and timeline UX.

## Migration Plan

1. Zero migration needed for existing `kanban-flow.board` payloads: `deserializeBoardState` and `serializeBoardState` schemas do not change in slice 9.
2. When upgrading onto a board without `kanban-flow.events`, `loadEvents(EVENT_LOG_STORAGE_KEY)` receives `undefined`, returns `[]` without writing storage, and renders `'No events yet'`; the first logged command creates `kanban-flow.events`.
3. Rollback of slice 9 removes `EVENT_LOG_STORAGE_KEY` reads/writes cleanly while preserving `kanban-flow.board` intact for slices 1–8.

## Open Questions

Requires explicit human approval (existence AND exact number/threshold per `.cursor/rules/no-unapproved-limits.mdc` — **none** installed in slice 9):
1. **80% storage usage warning** (`52,429` bytes of `GUEST_STORAGE_VALUE_BYTES`) for `kanban-flow.board` and/or `kanban-flow.events` (carried over from `kanban-05`; warns before unannounced 64 KiB rejections).
2. **Event-log compaction/rotation cap (`N` events)** and/or **UI display count cap (`M` events in `section.card-events`)** (mitigates ~380–450 event exhaustion under 64 KiB before slice 11/19 and unbounded list growth in detail view).
