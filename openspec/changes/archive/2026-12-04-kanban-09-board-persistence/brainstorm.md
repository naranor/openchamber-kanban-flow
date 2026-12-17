## Design Summary

The ninth slice adds persistent append-only event logging alongside board persistence across reloads for both `panel` and `page`, per `openspec/goals/hermes-kanban-board/queue.md` entry 9, `brainstorm.md`, and `design.md`.

`kanban-flow.board` (`BOARD_STORAGE_KEY`) continues holding the serialized `BoardState` document, while a second instance-scoped `host.storage` key `kanban-flow.events` (`EVENT_LOG_STORAGE_KEY`) stores the event journal `{ events: [...] }`. Per `queue.md` header ("Срезы 1–10 пишет открытая страница в `host.storage`"), slice 9 completes the two-key `host.storage` persistence contract (`kanban-flow.board` + `kanban-flow.events`); slice 10 (`kanban-10-card-session-start`) still writes from the page into `host.storage` using this format, and slice 11 (`kanban-11-agent-board-tools`) migrates persistence out of `host.storage` to the host service.

Every mutating board command across slices 2–8 emits structured events through a pure domain entry point `applyBoardCommand(board, command)` returning `{ board, events }` in `src/domain/events.ts` (exported via `src/domain/index.ts`), with zero DOM, `Date`, `crypto`, or `@openchamber/sdk` imports:
- `createCard` -> `card.created` (`cardId`, `columnId`, `timestamp`)
- `updateCard` -> `card.updated` (`cardId`, optional `changedFields?: readonly CardUpdatedField[]` recording changed subset of `['title', 'description', 'priority']`, omitted when unchanged, `timestamp`)
- `moveCard` -> primary `card.moved` (`cardId`, `fromColumnId`, `toColumnId`, `timestamp`) plus one separate `card.moved` (`cascade: true`) per direct child whose `columnId` cascaded (`todo <-> ready`), in `next.tasks` order (satisfying `kanban-08` downstream obligation)
- `addComment` -> `card.commented` (`cardId`, `author`, `timestamp`; full comment text stays in `kanban-flow.board` and is never duplicated into `kanban-flow.events`, satisfying `kanban-05` obligation 5a)
- `setUserLabel` -> board-scoped `board.user_label_set` (`userLabel`, `timestamp`; omits `cardId`, persisted in `kanban-flow.events` and excluded from per-card timelines, satisfying `kanban-05` obligation 5b)
- `setCardAssignee` / `clearCardAssignee` -> `card.assigned` (`cardId`, `projectId`, optional `previousProjectId`, `timestamp`) / `card.unassigned` (`cardId`, `previousProjectId`, `timestamp`) **only when `card.assigneeProjectId` actually changed** relative to the pre-command stored board; idempotent repeats still update `updatedAtIso` on `kanban-flow.board` and append zero events without reading/writing `kanban-flow.events` (satisfying `kanban-06` downstream obligation)
- `setBoardFilters` -> appends **zero events**, writes only `kanban-flow.board` (satisfying `kanban-07` / `board-filters` obligation)
- `linkCardParent` / `unlinkCardParent` -> `card.linked` / `card.unlinked` (`cardId: childId`, `parentId`, `timestamp`), plus one separate `card.moved` (`cascade: true`) if the child transitioned `ready -> todo` or `todo -> ready` (satisfying `kanban-08` downstream obligation).

In `src/store/boardRepository.ts`, `saveBoard(storageKey, state, eventsOptions?)` enforces `GUEST_STORAGE_VALUE_BYTES` (64 KiB) across both serialized JSON payloads **before** writing either storage key (`Board is too large for host storage: ...` first, then `Event log is too large for host storage: ...`), rejects corrupted stored logs (`Invalid event log in storage` / `Invalid event record: ...`) without silent fallback, writes `EVENT_LOG_STORAGE_KEY` first and `BOARD_STORAGE_KEY` second when `appendedEvents.length > 0`, and rolls back `EVENT_LOG_STORAGE_KEY` (only if storage still holds the entry just written) if the second write rejects.

In `src/ui/cardEvents.ts`, `src/ui/formatTime.ts`, and `src/ui/surfaceRenderer.ts`, `section.card-detail` view mode displays read-only `section.card-events` as its last child immediately after `section.card-comments` (omitted in edit mode), showing `Events <n>` and all events matching that card in reverse append order (`[...eventsForCard(events, card.id)].reverse()`, matching `event.cardId === card.id` plus `card.linked`/`card.unlinked` where `event.parentId === card.id`), styled without custom-property declarations, `px`, or `/blocked|done|archived/`.

### Capabilities, Spec Amendments & Build

- **New capability**: `board-persistence`
- **Modified capabilities**: `board-columns`, `card-creation`, `card-editing`, `card-move`, `card-comments`, `card-assignee`, `card-dependencies`, `board-filters`.
- **Explicit Spec Amendments (`openspec/specs/` updates without modifying `openspec/goals/*`)**:
  - `board-columns`: remove "This slice MUST NOT create an event-log key" and narrow "No code MUST call `storage.delete`" so ONLY `src/store/boardRepository.ts` may call `storage.delete(eventsKey)` during rollback of a newly created `EVENT_LOG_STORAGE_KEY` when writing `BOARD_STORAGE_KEY` fails (`boardReady.ts`, `panel.ts`, `page.ts`, `SurfaceRenderer`, `boardFilters.ts`, `cardDependencies.ts`, and new `cardEvents.ts` MUST still never call `saveBoard` or `.get(`/`.set(`/`.delete(`); update `Column headings` (`ready` loads both `BOARD_STORAGE_KEY` and `EVENT_LOG_STORAGE_KEY`), `Load error` (`loadEvents` rejection uses the same `renderError` handler), and `All columns stay on one row` (read-only `section.card-events` in view mode with 0 new buttons, keeping `27/28/28/29/29/28` totals intact).
  - `card-move` (`Domain function moveCard` stays unchanged—pure `BoardState` without writing events itself—while `Move command` updates persistence to `applyBoardCommand` + two-key `applyAndSave`, and `Move buttons` needs no delta because `section.card-events` adds 0 buttons).
  - `card-creation`, `card-editing`, `card-comments`, `card-assignee`, `card-dependencies`: update shared `applyAndSave` / single `saveBoard(` persistence requirements to persist both `kanban-flow.board` and `kanban-flow.events` via `applyBoardCommand` (removing slice-5/6/8 "must not write event log / only key" sentences—specifically removing `"This slice writes no event log"` from `card-assignee` / `Domain card assignee functions`—keeping slice-6 no-op assign/unassign unlogged and single-key, adding `section.card-events` to `Detail panel` / `Panel follows loads`, and syncing `formatDisplayTime` in `card-comments`).
  - `board-filters` (`Board filter command`): routes through `applyBoardCommand` returning `events: []` so `saveBoard` still reads and writes ONLY `BOARD_STORAGE_KEY` and never touches `kanban-flow.events` or `storage.delete`.
  - `queue.md` entry 9 clarifications (recorded in design/specs without editing `queue.md`): `board.user_label_set` omits `cardId`; `setBoardFilters` and no-op assign/unassign append no events; "последние события этой карточки" renders all events for the card in reverse append order (newest first) without an unapproved display cap; slice 9 establishes the two-key `host.storage` format that slice 10 still uses before slice 11 moves writes to the host service.
- **Manifest & Build**: `package.json` `openchamber.contributes.capabilities` stays `['sessions']` (unchanged for slice 9). Tracked bundles `panel/main.js` and `panel/page.js` MUST be rebuilt via `bun run build` and verified with `bun run check`.

### Contract

**Domain (`src/domain/events.ts`, re-exported from `src/domain/index.ts`):**

- Zero DOM, `Date`, `crypto`, or `@openchamber/sdk` imports. All timestamps come strictly from `command.input.nowIso`.
- `CardUpdatedField = 'title' | 'description' | 'priority'` (`CARD_UPDATED_FIELDS = ['title', 'description', 'priority'] as const` canonical order).
- `BoardEvent` discriminated union (no event `id` UUID so `deps.newId()` sequences and 64 KiB budgets stay untouched; full user text bodies such as `title`/`description`/`comment.text` are not duplicated):
  - `{ readonly kind: 'card.created'; readonly cardId: string; readonly columnId: ColumnId; readonly timestamp: string }`
  - `{ readonly kind: 'card.updated'; readonly cardId: string; readonly changedFields?: readonly CardUpdatedField[]; readonly timestamp: string }`
  - `{ readonly kind: 'card.moved'; readonly cardId: string; readonly fromColumnId: ColumnId; readonly toColumnId: ColumnId; readonly cascade?: true; readonly timestamp: string }`
  - `{ readonly kind: 'card.commented'; readonly cardId: string; readonly author: string; readonly timestamp: string }`
  - `{ readonly kind: 'board.user_label_set'; readonly userLabel: string; readonly timestamp: string }`
  - `{ readonly kind: 'card.assigned'; readonly cardId: string; readonly projectId: string; readonly previousProjectId?: string; readonly timestamp: string }`
  - `{ readonly kind: 'card.unassigned'; readonly cardId: string; readonly previousProjectId: string; readonly timestamp: string }`
  - `{ readonly kind: 'card.linked'; readonly cardId: string; readonly parentId: string; readonly timestamp: string }`
  - `{ readonly kind: 'card.unlinked'; readonly cardId: string; readonly parentId: string; readonly timestamp: string }`
- `SetUserLabelCommandInput = SetUserLabelInput & { readonly nowIso: string }`
- `BoardCommand` union (discriminant `type`, payload `input`):
  - `{ readonly type: 'createCard'; readonly input: CreateCardInput }`
  - `{ readonly type: 'updateCard'; readonly input: UpdateCardInput }`
  - `{ readonly type: 'moveCard'; readonly input: MoveCardInput }`
  - `{ readonly type: 'addComment'; readonly input: AddCommentInput }`
  - `{ readonly type: 'setUserLabel'; readonly input: SetUserLabelCommandInput }`
  - `{ readonly type: 'setCardAssignee'; readonly input: SetCardAssigneeInput }`
  - `{ readonly type: 'clearCardAssignee'; readonly input: ClearCardAssigneeInput }`
  - `{ readonly type: 'linkCardParent'; readonly input: LinkCardParentInput }`
  - `{ readonly type: 'unlinkCardParent'; readonly input: UnlinkCardParentInput }`
  - `{ readonly type: 'setBoardFilters'; readonly input: SetBoardFiltersInput }`
- `BoardCommandResult = { readonly board: BoardState; readonly events: readonly BoardEvent[] }`
- `applyBoardCommand(board: BoardState, command: BoardCommand): BoardCommandResult`:
  - Never mutates `board`, including on throw.
  - Validates `nowIso.trim() !== ''` (`throw new Error('Timestamp is required')`) on every logged command (all commands except `setBoardFilters`), and validates `input.id.trim() !== ''` (`throw new Error('Card id is required')`) in `createCard`. Precedence: run existing domain checks first (so blank title -> `'Card title is required'`, unknown column -> `'Unknown column: ...'`, missing card -> `'Card not found: ...'`, etc.), then validate `id.trim() !== ''` -> `'Card id is required'` on `createCard` and `nowIso.trim() !== ''` -> `'Timestamp is required'` on every logged command before applying any mutation (so blank `nowIso` throws even on no-op assign/unassign).
  - Each branch delegates to the matching pure domain function (`createCard`, `updateCard`, etc.) and constructs `events` explicitly from `command.input`, pre-board card(s), and post-board result (in order `[primary, ...cascades]`):
    - `createCard`: `[{ kind: 'card.created', cardId: input.id, columnId: input.columnId, timestamp: input.nowIso }]`
    - `updateCard`: compares `before.title !== after.title`, `before.description !== after.description`, `before.priority !== after.priority` (with `Object.is` avoided cleanly since `-0` already normalizes to `0` via `parsePriority`); emits `changedFields` in canonical order `['title', 'description', 'priority']` when non-empty, omitting `changedFields` when all three match (`Edit without a change still saves`).
    - `moveCard`: primary `{ kind: 'card.moved', cardId: input.id, fromColumnId: before.columnId, toColumnId: after.columnId, timestamp: input.nowIso }`, followed in `next.tasks` order by `{ kind: 'card.moved', cardId: child.id, fromColumnId: prevChild.columnId, toColumnId: child.columnId, cascade: true, timestamp: input.nowIso }` for every direct child whose `columnId` changed.
    - `addComment`: `[{ kind: 'card.commented', cardId: input.id, author: board.userLabel, timestamp: input.nowIso }]` (using `board.userLabel` verbatim, matching the appended `CardComment.author`).
    - `setUserLabel`: `[{ kind: 'board.user_label_set', userLabel: next.userLabel, timestamp: input.nowIso }]` (using trimmed `next.userLabel`).
    - `setCardAssignee`: if `after.assigneeProjectId !== before.assigneeProjectId`, `[{ kind: 'card.assigned', cardId: input.id, projectId: after.assigneeProjectId, ...(before.assigneeProjectId === undefined ? {} : { previousProjectId: before.assigneeProjectId }), timestamp: input.nowIso }]`; else `[]`.
    - `clearCardAssignee`: if `before.assigneeProjectId !== undefined`, `[{ kind: 'card.unassigned', cardId: input.id, previousProjectId: before.assigneeProjectId, timestamp: input.nowIso }]`; else `[]`.
    - `linkCardParent`: `[{ kind: 'card.linked', cardId: input.childId, parentId: input.parentId, timestamp: input.nowIso }]`, plus `{ kind: 'card.moved', cardId: input.childId, fromColumnId: beforeChild.columnId, toColumnId: afterChild.columnId, cascade: true, timestamp: input.nowIso }` if `beforeChild.columnId !== afterChild.columnId`.
    - `unlinkCardParent`: `[{ kind: 'card.unlinked', cardId: input.childId, parentId: input.parentId, timestamp: input.nowIso }]`, plus `{ kind: 'card.moved', cardId: input.childId, fromColumnId: beforeChild.columnId, toColumnId: afterChild.columnId, cascade: true, timestamp: input.nowIso }` if `beforeChild.columnId !== afterChild.columnId`.
    - `setBoardFilters`: `[]`.
- `eventsForCard(events: readonly BoardEvent[], cardId: string): readonly CardEvent[]` (`CardEvent = Exclude<BoardEvent, { readonly kind: 'board.user_label_set' }>`) — returns events strictly in journal array order (**append order, never re-sorted by `timestamp`**) where `event.kind !== 'board.user_label_set' && event.cardId === cardId` OR `((event.kind === 'card.linked' || event.kind === 'card.unlinked') && event.parentId === cardId)`, excluding board-scoped events (`board.user_label_set`).

**Store (`src/store/boardRepository.ts`, exported from `src/store/index.ts`):**

- `EVENT_LOG_STORAGE_KEY = 'kanban-flow.events'`
- `SaveBoardEventsOptions = { readonly eventsKey: string; readonly appendedEvents: readonly BoardEvent[] }`
- `BoardRepository` adds `loadEvents(storageKey: string): Promise<readonly BoardEvent[]>` and updates `saveBoard(storageKey: string, state: BoardState, eventsOptions?: SaveBoardEventsOptions): Promise<readonly BoardEvent[] | undefined>`.
- `deserializeEventLog(raw: JsonValue | undefined): readonly BoardEvent[]`:
  - `undefined` -> `[]` (never writes storage).
  - Non-record or non-array `raw.events` -> throws `'Invalid event log in storage'`. Ignores unknown top-level keys on `{ events: [...], ... }` (matching `deserializeBoardState`). Accepts `{ events: [] }` -> `[]`.
  - Per-element validation (`parseBoardEvent`):
    - Non-record -> throws `'Invalid event record: expected object'`.
    - Invalid `kind`, missing/wrong-type/blank string fields (`typeof s === 'string' && s.trim() !== ''`), invalid `ColumnId`, `fromColumnId === toColumnId` on `card.moved`, `cascade` other than strictly `true` or `cascade: true` outside `'todo' <-> 'ready'` transitions, `previousProjectId === projectId` on `card.assigned`, missing `previousProjectId` on `card.unassigned`, `parentId === cardId` on `card.linked`/`card.unlinked`, `'cardId' in raw` on `board.user_label_set`, or `changedFields` when present not a non-empty unique array of `'title' | 'description' | 'priority'` in canonical order (`['title', 'description', 'priority']` subsequence) -> throws `'Invalid event record: malformed fields'`.
    - All string fields are returned verbatim without re-trimming (`' p '` stays `' p '`). Extra unknown per-event keys are ignored/stripped as intentional normalization matching `parseTaskCard`/`parseCardComment`.
    - Does NOT validate `cardId`/`parentId` against `board.tasks` (orphaned events from concurrent surface overwrites stay valid) and NEVER rejects by byte size on load.
- `serializeEventLog(events: readonly BoardEvent[]): JsonValue`:
  - Fully symmetric with `deserializeEventLog`: validates `Array.isArray(events)` and every element (including rejecting `changedFields: []`, `fromColumnId === toColumnId`, `cascade: true` outside `'todo' <-> 'ready'`, `previousProjectId === projectId`, `parentId === cardId`, blank strings, bad `ColumnId`, unknown `kind`), throwing `'Invalid event log in storage'` on any malformed input!
  - Returns `{ events: [...] }` with canonical key order per kind:
    - `card.created`: `kind, cardId, columnId, timestamp`
    - `card.updated`: `kind, cardId, changedFields?, timestamp` (omits `changedFields` when `undefined`, rejects `[]`)
    - `card.moved`: `kind, cardId, fromColumnId, toColumnId, cascade?, timestamp` (omits `cascade` when `undefined`)
    - `card.commented`: `kind, cardId, author, timestamp`
    - `board.user_label_set`: `kind, userLabel, timestamp`
    - `card.assigned`: `kind, cardId, projectId, previousProjectId?, timestamp`
    - `card.unassigned`: `kind, cardId, previousProjectId, timestamp`
    - `card.linked`: `kind, cardId, parentId, timestamp`
    - `card.unlinked`: `kind, cardId, parentId, timestamp`
- Atomic two-key `saveBoard(storageKey, state, eventsOptions?)`:
  - When `eventsOptions === undefined` or `eventsOptions.appendedEvents.length === 0`:
    - If `eventsOptions !== undefined`, still check `eventsOptions.eventsKey.trim() !== '' && eventsOptions.eventsKey !== storageKey` (`throw new Error('Invalid event log storage key')`) and `Array.isArray(eventsOptions.appendedEvents)` (`serializeEventLog` validation).
    - Serialize/validate `state` via `serializeBoardState(state)` (structural/graph checks first, then `<= GUEST_STORAGE_VALUE_BYTES`), write `storage.set(storageKey, boardValue)`, return `undefined`.
  - When `eventsOptions !== undefined && eventsOptions.appendedEvents.length > 0`:
    0. Pre-storage validation: check `eventsOptions.eventsKey.trim() !== '' && eventsOptions.eventsKey !== storageKey` (`throw new Error('Invalid event log storage key')`) and validate `eventsOptions.appendedEvents` via `serializeEventLog(eventsOptions.appendedEvents)` (`0` storage reads/writes on bad key or malformed event).
    1. Validate and serialize `state` via `serializeBoardState(state)` (`Invalid board payload in storage` before size check) and check `bytes <= GUEST_STORAGE_VALUE_BYTES` (`Board is too large for host storage: <bytes> bytes, limit <limit>`) — `0` reads of `eventsKey`, `0` writes.
    2. Read `priorEventsRaw = await storage.get(eventsOptions.eventsKey)` and parse `priorEvents = deserializeEventLog(priorEventsRaw)` (corrupted stored log rejects before any write).
    3. Build `nextEvents = [...priorEvents, ...eventsOptions.appendedEvents]`, serialize via `serializeEventLog(nextEvents)`, check `bytes <= GUEST_STORAGE_VALUE_BYTES` (`Event log is too large for host storage: <bytes> bytes, limit <limit>`) — `0` writes.
    4. Write `eventsKey` first: `await storage.set(eventsOptions.eventsKey, eventsValue)` (if throws -> `0` keys modified, rethrows directly).
    5. Write `boardKey` second: `await storage.set(storageKey, boardValue)`. If it rejects with `boardErr`:
       - Perform conditional rollback inside `catch`: read `currentEventsRaw = await storage.get(eventsOptions.eventsKey)`; ONLY if `JSON.stringify(currentEventsRaw) === JSON.stringify(eventsValue)` (i.e., another surface has not already appended to `eventsKey`), restore `priorEventsRaw !== undefined ? await storage.set(eventsOptions.eventsKey, priorEventsRaw) : await storage.delete(eventsOptions.eventsKey)`.
       - If rollback succeeds, rethrow `boardErr`. If rollback (read/set/delete) itself throws `rollbackErr`, throw `new Error(\`Board write failed: \${messageOf(boardErr)}; event log rollback failed: \${messageOf(rollbackErr)}\`)`.
    6. Return `nextEvents`.

**Command & Surface Wiring (`src/ui/boardReady.ts`):**

- `ready(host)` loads `BOARD_STORAGE_KEY` first, checks `if (token !== current) { return; }`, loads `EVENT_LOG_STORAGE_KEY` second, checks `if (token !== current) { return; }`, calls `renderer.setEvents(events)` and then `renderer.renderBoard(state, handlers)`.
  - Intentional policy: a corrupted `EVENT_LOG_STORAGE_KEY` rejects `ready` with `renderError('Invalid event log in storage', retry)` (blocking display until `Retry` succeeds; zero silent fallback to `[]`). Between two surfaces, `board` and `events` are loaded in consecutive reads and may observe adjacent commits (accepted until slice 11).
- `applyAndSave(toCommand)` in `src/ui/boardReady.ts` reads `BOARD_STORAGE_KEY` on `host = latestHost`, executes `applyBoardCommand(board, toCommand())`, calls the **single** `saveBoard(` call site in `src/ui/boardReady.ts` (passing `EVENT_LOG_STORAGE_KEY` when `outcome.events.length > 0`, else `undefined`), and ONLY when `host === latestHost` increments `current += 1` and calls `renderer.setEvents(nextEvents)` when `nextEvents !== undefined`, then returns `outcome.board`.
  - When a command appends `0` events (`onSetBoardFilters`, or no-op `onSetCardAssignee`/`onClearCardAssignee`), `EVENT_LOG_STORAGE_KEY` is neither read nor written (accepted until slice 16: events appended on the other surface appear on next logged command or `ready(host)`).

**UI & CSS (`src/ui/formatTime.ts`, `src/ui/cardEvents.ts`, `src/ui/surfaceRenderer.ts`, `panel/style.css`):**

- Shared helper `src/ui/formatTime.ts` exports `formatDisplayTime(iso: string): string` (`Number.isNaN(new Date(iso).getTime()) ? iso : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })`), used by both `surfaceRenderer.ts` (comments) and `cardEvents.ts` (events) without importing `surfaceRenderer.ts`.
- `SurfaceRenderer` holds `private events: readonly BoardEvent[] = []` (deeply cloned on `setEvents`, preserved across `clear()` and `renderError()` just like `this.projects`, and overwritten on each `ready` load). `setEvents(events)` ONLY stores the defensive clone and triggers zero DOM mutations (`paint()` always renders `this.events` on the next `renderBoard` call, avoiding double renders or stale-board mismatches).
- `src/ui/cardEvents.ts` exports `mountCardEvents(parent: HTMLElement, board: BoardState, card: TaskCard, events: readonly BoardEvent[]): void`. It MUST NOT import `surfaceRenderer.ts` and MUST contain zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, `scrollIntoView`, `startSession`, `openSession`, `listProjects`, `listWorktrees`, or `listSessions`.
- In `section.card-detail` view mode only, `section.card-events` mounts as the last child immediately after `section.card-comments` (9th child when `detail.error === undefined`, 10th child when `div.card-detail-error` is present; omitted in edit mode; tests inspect class sequences or `commentSection(root).nextElementSibling`). Contains zero `<button>`, `<input>`, `<select>`, or `[role="menu"]` controls (`27/28/28/29/29/28` totals unchanged).
- Direct children of `section.card-events` (`textContent` only):
  1. `div.card-events-title`: `Events ${String(cardEvents.length)}` (using `cardEvents = eventsForCard(events, card.id)`).
  2. `div.card-event-list`: either `div.card-event-empty` (`'No events yet'`), or one `div.card-event` per item in `[...cardEvents].reverse()` (reverse append order so latest event is first; within a single command `[primary, cascade]`, the cascaded transition appears immediately above the trigger event), containing:
     - `div.card-event-summary` with exact template strings:
       - `card.created`: `` `Created in ${columnTitle(event.columnId)}` ``
       - `card.updated` (`changedFields !== undefined`): `` `Edited ${event.changedFields.join(', ')}` ``
       - `card.updated` (`changedFields === undefined`): `'Edited card'`
       - `card.moved` (`cascade !== true`): `` `Moved from ${columnTitle(event.fromColumnId)} to ${columnTitle(event.toColumnId)}` ``
       - `card.moved` (`cascade === true`): `` `Auto-moved from ${columnTitle(event.fromColumnId)} to ${columnTitle(event.toColumnId)}` ``
       - `card.commented`: `` `Commented by ${event.author}` ``
       - `card.assigned` (`previousProjectId === undefined`): `` `Assigned to ${event.projectId}` ``
       - `card.assigned` (`previousProjectId !== undefined`): `` `Reassigned from ${event.previousProjectId} to ${event.projectId}` ``
       - `card.unassigned`: `` `Unassigned from ${event.previousProjectId}` ``
       - `card.linked` (`event.cardId === card.id`): `` `Linked parent ${cardLabel(board, event.parentId)}` ``
       - `card.linked` (`event.parentId === card.id`): `` `Linked child ${cardLabel(board, event.cardId)}` ``
       - `card.unlinked` (`event.cardId === card.id`): `` `Unlinked parent ${cardLabel(board, event.parentId)}` ``
       - `card.unlinked` (`event.parentId === card.id`): `` `Unlinked child ${cardLabel(board, event.cardId)}` ``
       where `cardLabel(board, id)` formats `` `"${found.title}" (${id})` `` if `board.tasks` contains `id` and raw `id` otherwise (honest display of historical/orphaned IDs without placeholder text; `projectId`/`previousProjectId` render verbatim without `ProjectsState`).
     - `time.card-event-time` with `datetime={event.timestamp}`, `title={event.timestamp}`, and `textContent={formatDisplayTime(event.timestamp)}`.
- CSS in `panel/style.css` (zero custom-property declarations `--*: ...`, zero `px` tokens, `var(--oc-*)`/`var(--board-gap)` permitted, zero CSS comments directly before selector blocks so `declarationsOf` parses cleanly):
  - `.card-events`, `.card-event-list`, `.card-event`: `display: flex; flex-direction: column; gap: var(--board-gap);`
  - `.card-events-title`: `font-size: 0.8125rem; font-weight: 600;`
  - `.card-event`: `padding-block-end: 0.5rem; border-block-end: thin solid var(--oc-border);`
  - `.card-event-time`, `.card-event-empty`: `color: var(--oc-muted); font-size: 0.75rem;`
  - `.card-events`, `.card-event`, `.card-event-summary`, `.card-event-time`, `.card-event-empty`: `min-width: 0; overflow-wrap: anywhere;`

**Test Support & Existing Test Updates (`tests/`):**

- `tests/support/host.ts`:
  - `fakeHost`: implement real `store.delete(key)` in `storage.delete`, track `deletes: string[]` / `deleteCalls: number`, add `nextDelete(step)` hook, and allow optional key-filtered `nextSet(step, key?)` (default `undefined` matches any key as before, while scoped `nextSet(step, BOARD_STORAGE_KEY)` lets tests target the second write of a two-key save deterministically!).
  - `rendererSpy`: add `eventLogs: Array<readonly BoardEvent[]>` and `setEvents(events)` mock method.
  - Add `seedEvents(store, events)` and `eventsOf(fake)` helpers.
- `tests/support/panel.ts`: add `eventsSection(root)`, `eventsTitleText(root)`, `eventItems(root)`, `eventSummaries(root)`, `eventTimes(root)`.
- Existing test files requiring explicit updates:
  - `tests/surface.test.ts` (line ~301 `hostFor` branches on `key === BOARD_STORAGE_KEY` vs `EVENT_LOG_STORAGE_KEY`, plus check `getKeys` / non-error behavior).
  - `tests/commentPanel.test.ts` and `tests/assigneePanel.test.ts` (append `'card-events'` to view-mode `section.card-detail` child class array; update `commentPanel.test.ts` line ~257/`977`–`980` `setCalls`/`sets` for two-key persistence).
  - `tests/createCard.test.ts`, `tests/editCommand.test.ts`, `tests/moveCommand.test.ts`, `tests/movePrompt.test.ts`, `tests/moveButtons.test.ts`, `tests/commentCommand.test.ts`, `tests/assigneeCommand.test.ts`, `tests/assigneePanelCommand.test.ts`, `tests/cardDependenciesCommand.test.ts`, `tests/cardDependenciesPanel.test.ts`, `tests/boardFiltersCommand.test.ts`, `tests/cardDetail.test.ts`: update `getKeys`/`sets`/`setCalls` expectations where logged commands write/read both `EVENT_LOG_STORAGE_KEY` and `BOARD_STORAGE_KEY` (replacing slice-5/6 temporary "never writes an event key" assertions with two-key persistence assertions, while preserving single-key `setCalls === 1` on `setBoardFilters` and no-op `assign`/`unassign`, and adding `section.card-events` view/edit presence check in `createCard.test.ts`).

## Alternatives Considered

### Alternative A: Explicit `applyBoardCommand` + two-key `saveBoard` (events-first with conditional rollback) + `renderer.setEvents` + read-only `section.card-events` (chosen)

- **Approach**: Keep existing `BoardState`-returning domain commands intact; add `src/domain/events.ts` (`applyBoardCommand`, `eventsForCard`, `BoardEvent`, `BoardCommand`); store `{ events: [...] }` in `kanban-flow.events` with atomic pre-validation & conditional rollback inside `saveBoard`; store events in `SurfaceRenderer` via `setEvents` (rendered on next `paint()`); mount read-only `section.card-events` in `section.card-detail` after `section.card-comments`.
- **Pros**: Aligns with `openspec/goals/.../design.md` (`src/domain` accepts `(board, command) -> { board, events }`) for slice 11/18 reuse; keeps 30+ existing `BoardState` domain tests intact; conditional compare-before-rollback avoids clobbering concurrent surface appends while recovering clean on partial write failures; read-only `section.card-events` preserves all `allowed controls` counts; zero wasted event `id` UUID bytes against 64 KiB; `card.created`/`card.updated`/`card.commented` never duplicate arbitrarily large titles/descriptions/comment bodies.
- **Cons**: Logged commands read/write 2 keys (`getKeys` `+1`, `sets` `1 -> 2` per logged command) requiring explicit updates in command/panel tests; last-write-wins between two open surfaces before slice 11 can orphan events or lose one concurrent append (documented accepted risk).
- **Why chosen**: Cleanest boundary across domain, store, command queue, and UI, satisfying every slice 5–8 obligation without unapproved limits or implicit fallbacks.

### Alternative B: Return `{ board, events }` directly from `BoardHandlers` and `createCard`/`updateCard`/etc., or store events inside `kanban-flow.board`

- **Approach**: Refactor every `src/domain/board.ts` function and `BoardHandlers` method to return `{ board, events }`, or embed an `events` array inside `kanban-flow.board`.
- **Pros**: Explicit tuple return on every handler.
- **Cons**: Storing events inside `kanban-flow.board` violates `queue.md` / `design.md` two-key storage and slashes the 64 KiB board budget; refactoring every domain function and `BoardHandlers` breaks dozens of tests unnecessarily when `applyBoardCommand` + `renderer.setEvents` achieves identical architecture cleanly.
- **Why not chosen**: Unnecessary churn and spec conflict with two-key storage.

### Alternative C: Board-first write order (`BOARD_STORAGE_KEY` then `EVENT_LOG_STORAGE_KEY`) or unconditional/missing rollback

- **Approach**: Write `kanban-flow.board` before `kanban-flow.events`, skip rollback, or unconditionally overwrite `eventsKey` on rollback.
- **Pros**: Slightly less code if rollback is omitted.
- **Cons**: Omitting rollback violates `queue.md` entry 9 ("Документ и журнал остаются на прежней версии"); unconditional overwrite could clobber a concurrent surface write; writing `kanban-flow.board` first would require an extra `storage.get(BOARD_STORAGE_KEY)` inside `saveBoard`, whereas writing `EVENT_LOG_STORAGE_KEY` first reuses `priorEventsRaw` just fetched and leaves `BOARD_STORAGE_KEY` untouched if `EVENT_LOG_STORAGE_KEY` fails.
- **Why not chosen**: Events-first with conditional compare-before-rollback gives safe atomic failure recovery with zero happy-path overhead.

## Agreed Approach

Alternative A: explicit pure `applyBoardCommand` + `eventsForCard` in `src/domain/events.ts`, `EVENT_LOG_STORAGE_KEY = 'kanban-flow.events'` with pre-write 64 KiB validation on both keys and events-first conditional rollback in `src/store/boardRepository.ts`, `setEvents` + single `saveBoard(` in `src/ui/boardReady.ts`, and read-only reverse-append `section.card-events` in `src/ui/cardEvents.ts` / `src/ui/formatTime.ts` / `src/ui/surfaceRenderer.ts` across both `panel` and `page`.

## Key Decisions

- **D1 (`BoardEvent` schema without UUID `id` & without duplicating large payloads)**: Each event records `{ kind, cardId?, ..., timestamp }` from `command.input.nowIso` (no `Date` or `crypto` in `src/domain/events.ts`). Omitting redundant `id` saves ~44 bytes per event under the 64 KiB `GUEST_STORAGE_VALUE_BYTES` cap (~140–170 bytes/event vs ~190–220) and keeps `deps.newId()` sequences deterministic; omitting huge `title`/`description`/`comment.text` avoids premature event-log overflow.
- **D2 (No-op logging matrix across slices 2–8 — resolves `kanban-05/06/07` obligations)**:
  - `updateCard` without changed fields: still logs `{ kind: 'card.updated', cardId, timestamp }` (without `changedFields`), matching `Edit without a change still saves` (`updatedAtIso` mutated).
  - `setUserLabel` with same label: still logs `{ kind: 'board.user_label_set', userLabel, timestamp }` (board-scoped, `cardId` omitted, excluded from `eventsForCard`), matching `Setting the same label again still writes` and `kanban-05` obligation 5b.
  - `setCardAssignee` / `clearCardAssignee` with unchanged `assigneeProjectId`: appends **zero events** (`[]`), writes only `kanban-flow.board` (`updatedAtIso` mutated), never reads/writes `kanban-flow.events` — explicit exception per `kanban-06` downstream obligation.
  - `setBoardFilters`: appends **zero events** (`[]`), writes only `kanban-flow.board` — explicit exception per `board-filters` / `kanban-07`.
- **D3 (`addComment` logged, `linkCardParent`/`unlinkCardParent`/`moveCard` cascades logged — resolves `kanban-05` 5a & `kanban-08` obligations)**:
  - `addComment` logs `card.commented` (`author: board.userLabel`).
  - `moveCard` logs primary `card.moved` plus one separate `card.moved` (`cascade: true`) per cascaded direct child (`todo <-> ready`) in `next.tasks` order.
  - `linkCardParent` / `unlinkCardParent` log `card.linked` / `card.unlinked` (`cardId: childId`, `parentId`) followed by `card.moved` (`cascade: true`) if `child.columnId` transitioned (`ready <-> todo`).
  - `eventsForCard(events, cardId)` matches `event.cardId === cardId` plus `card.linked`/`card.unlinked` where `event.parentId === cardId`, preserving append order strictly without re-sorting by `timestamp`.
- **D4 (Two-key persistence, strict validation, conditional rollback, accepted cross-surface risks, & append-only meaning)**:
  - Both keys are structurally validated (`Invalid event log storage key`, `Invalid board payload in storage`, `Invalid event log in storage`, `Invalid event record: ...`) and UTF-8 byte-checked against `GUEST_STORAGE_VALUE_BYTES` (`65536`) before either `storage.set` executes.
  - Corrupted `kanban-flow.events` fails loudly on both `ready` load and command save (never falls back to `[]`).
  - **Append-only scope**: commands in slices 2–10 only append entries (never edit/delete entries); rollback is failure-recovery within one failed command; event deletion arrives only in slice 19.
  - **Accepted risks before slice 11**: (1) `host.storage` lacks multi-key transactions, so concurrent `panel` + `page` writes follow last-write-wins (a concurrent surface append can be missed, or a tab crash between the two `set` calls can leave an uncommitted event ahead of the board, and orphaned `cardId` entries are tolerated on read); (2) an event log reaching 64 KiB (~380–450 events at ~140–170 B/event) rejects every subsequent logged command until slice 11 migrates persistence or slice 19 deletes events (only `setBoardFilters` and no-op `assign`/`unassign` remain usable).
  - **No unapproved limits (`no-unapproved-limits.mdc`)**: NO event-log cap/rotation, NO display count limit, and NO 80% storage warning are installed in code, config, or specs.
- **D5 (`section.card-events` placement, reverse-append display, shared time formatter, CSS & purity)**:
  - Mounted in view mode of `section.card-detail` as its last child immediately after `section.card-comments` (omitted in edit mode; 0 interactive buttons).
  - Displays `Events <count>` and `[...cardEvents].reverse()` (reverse append order without sorting by `timestamp`, so cascaded `card.moved` appears immediately above its triggering `card.linked`/`card.unlinked` inside the same command).
  - Shares `formatDisplayTime` (`src/ui/formatTime.ts`) with comment timestamps; CSS uses `rem`/`var(--*)` without `--*` declarations, `px` tokens, or pre-selector comments, and `cardEvents.ts`/`surfaceRenderer.ts` keep zero `/blocked|done|archived/`, storage calls, `saveBoard`, `focus(`, or `scrollIntoView`.

## Downstream Obligations

- **Slice 10 (`kanban-10-card-session-start`)**: Still writes from the page into `host.storage` using the slice 9 two-key contract (`queue.md` header) and MUST route session start through `applyBoardCommand` (emitting `card.moved` `ready -> running` + session-start event).
- **Slice 11 (`kanban-11-agent-board-tools`)**: Migrates both `kanban-flow.board` and `kanban-flow.events` from `host.storage` to the host service JSON file; extends `applyBoardCommand`/`BoardEvent`/`deserializeEventLog`/`saveBoard` (or service equivalent) for zero-board-mutation events such as `heartbeat` and extends `card.commented` with optional/backward-compatible `authorKind` (`'human' | 'agent'`).
- **Slice 15 (`kanban-15-multi-board`)**: Isolates `kanban-flow.events` per board so `eventsForCard` stays strictly board-scoped.
- **Slice 16 (`kanban-16-live-board`)**: Consumes terminal `card.moved` (`toColumnId: 'done' | 'blocked'`) events for badge counts; pushes fresh events alongside board updates.
- **Slice 19 (`kanban-19-bulk-card-actions`)**: Implements card deletion stripping matching events (`event.cardId === deletedId` and any `card.linked`/`card.unlinked` referencing `deletedId`).
- **Slices 24 & 26 (`kanban-24-goal-loop`, `kanban-26-pr-completion-contract`)**: Extend `BoardCommandResult`/`BoardEvent` for events appended without changing board status (pending goal judge) and events persisted even when `done` transition is rejected (failed PR check reason & URLs).

## Open Questions

Requires explicit human decision before installing any cap, rotation, or warning (`no-unapproved-limits.mdc` — NONE installed in slice 9 specs, plans, or code):
1. Whether to display a warning at 80% of `GUEST_STORAGE_VALUE_BYTES` for `kanban-flow.board` and/or `kanban-flow.events` (carried over from `kanban-05`; requires human approval of existence and exact threshold).
2. Whether to install an event-log compaction/rotation cap (~140–170 B/event yields ~380–450 events under 64 KiB before logged commands block until slice 11/19) or a UI display count cap in `section.card-events` (requires human approval of existence and exact number).
