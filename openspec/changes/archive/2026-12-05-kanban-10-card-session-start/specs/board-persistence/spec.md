## MODIFIED Requirements

### Requirement: Pure domain event model and applyBoardCommand

The domain (`src/domain/events.ts`, re-exported through `src/domain/index.ts`) MUST export `CardUpdatedField`, `CARD_UPDATED_FIELDS`, `BoardEvent`, `CardEvent`, `SetUserLabelCommandInput`, `BoardCommand`, `BoardCommandResult`, `applyBoardCommand`, and `eventsForCard`. `src/domain/events.ts` MUST contain zero references to `document`, `window`, `Date`, `crypto`, `randomUUID`, `toISOString`, or `@openchamber/sdk`, MUST derive every event timestamp strictly from `command.input.nowIso`, and MUST leave existing `BoardState`-returning functions in `src/domain/board.ts` intact with unchanged signatures.

`CardUpdatedField` MUST be `'title' | 'description' | 'priority'` and `CARD_UPDATED_FIELDS` MUST equal `['title', 'description', 'priority']`. `BoardEvent` MUST be the ten-variant discriminated union (carrying no `id` or `seq` field and duplicating neither `title`, `description`, nor `comment.text`):
- `{ readonly kind: 'card.created'; readonly cardId: string; readonly columnId: ColumnId; readonly timestamp: string }`
- `{ readonly kind: 'card.updated'; readonly cardId: string; readonly changedFields?: readonly CardUpdatedField[]; readonly timestamp: string }`
- `{ readonly kind: 'card.moved'; readonly cardId: string; readonly fromColumnId: ColumnId; readonly toColumnId: ColumnId; readonly cascade?: true; readonly timestamp: string }`
- `{ readonly kind: 'card.commented'; readonly cardId: string; readonly author: string; readonly timestamp: string }`
- `{ readonly kind: 'board.user_label_set'; readonly userLabel: string; readonly timestamp: string }`
- `{ readonly kind: 'card.assigned'; readonly cardId: string; readonly projectId: string; readonly previousProjectId?: string; readonly timestamp: string }`
- `{ readonly kind: 'card.unassigned'; readonly cardId: string; readonly previousProjectId: string; readonly previousSessionId?: string; readonly timestamp: string }`
- `{ readonly kind: 'card.session_started'; readonly cardId: string; readonly sessionId: string; readonly projectId: string; readonly timestamp: string }`
- `{ readonly kind: 'card.linked'; readonly cardId: string; readonly parentId: string; readonly timestamp: string }`
- `{ readonly kind: 'card.unlinked'; readonly cardId: string; readonly parentId: string; readonly timestamp: string }`

`CardEvent` MUST be `Exclude<BoardEvent, { readonly kind: 'board.user_label_set' }>`. `SetUserLabelCommandInput` MUST be `SetUserLabelInput & { readonly nowIso: string }`. `BoardCommand` MUST discriminate by `type` over all eleven commands (`createCard`, `updateCard`, `moveCard`, `addComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`, `linkCardParent`, `unlinkCardParent`, `startCardSession`, `setBoardFilters`), and `BoardCommandResult` MUST be `{ readonly board: BoardState; readonly events: readonly BoardEvent[] }`.

`applyBoardCommand(board, command)` MUST never mutate `board` or `command` (including when throwing). On every logged command (all ten except `setBoardFilters`), it MUST run the underlying domain function first (preserving exact domain error precedence), then on `createCard` verify `input.id.trim() !== ''` (throwing `Card id is required` — yielding `createCard` error precedence `Card title is required` -> `Unknown column: <columnId>` -> `Card id already exists: <id>` -> `Card id is required` -> `Timestamp is required`), and then verify `input.nowIso.trim() !== ''` (throwing `Timestamp is required`, including on no-op assignee commands). `setBoardFilters` takes no `nowIso` and MUST return `{ board: setBoardFilters(board, command.input), events: [] }`.

Event emission per command MUST obey:
1. `createCard`: `[{ kind: 'card.created', cardId: input.id, columnId: input.columnId, timestamp: input.nowIso }]`.
2. `updateCard`: compare `before` and `after` using strict inequality (`before.title !== after.title`, `before.description !== after.description`, `before.priority !== after.priority` — NOT `Object.is`, so `priority: -0` normalized to `0` by `parsePriority` does not add `'priority'`) in canonical `CARD_UPDATED_FIELDS` order; emit `[{ kind: 'card.updated', cardId: input.id, ...(changedFields.length === 0 ? {} : { changedFields }), timestamp: input.nowIso }]`.
3. `moveCard`: emit primary `{ kind: 'card.moved', cardId: input.id, fromColumnId: before.columnId, toColumnId: after.columnId, timestamp: input.nowIso }`, followed in `next.tasks` order by `{ kind: 'card.moved', cardId: child.id, fromColumnId: prevChild.columnId, toColumnId: child.columnId, cascade: true, timestamp: input.nowIso }` for every direct child (`task.id !== input.id && (task.parentIds?.includes(input.id) ?? false)`) whose `columnId` transitioned.
4. `addComment`: `[{ kind: 'card.commented', cardId: input.id, author: board.userLabel, timestamp: input.nowIso }]` (verbatim stored `board.userLabel`).
5. `setUserLabel`: `[{ kind: 'board.user_label_set', userLabel: next.userLabel, timestamp: input.nowIso }]` (trimmed `next.userLabel`, `cardId` omitted, emitted on every call including unchanged label repeats).
6. `setCardAssignee`: if `after.assigneeProjectId !== before.assigneeProjectId`, `[{ kind: 'card.assigned', cardId: input.id, projectId: after.assigneeProjectId, ...(before.assigneeProjectId === undefined ? {} : { previousProjectId: before.assigneeProjectId }), timestamp: input.nowIso }]`; otherwise `[]`.
7. `clearCardAssignee`: if `before.assigneeProjectId !== undefined`, `[{ kind: 'card.unassigned', cardId: input.id, previousProjectId: before.assigneeProjectId, ...(before.assigneeSessionId === undefined ? {} : { previousSessionId: before.assigneeSessionId }), timestamp: input.nowIso }]`; otherwise `[]`.
8. `linkCardParent` / `unlinkCardParent`: primary `{ kind: 'card.linked' | 'card.unlinked', cardId: input.childId, parentId: input.parentId, timestamp: input.nowIso }`, followed by `{ kind: 'card.moved', cardId: input.childId, fromColumnId: beforeChild.columnId, toColumnId: afterChild.columnId, cascade: true, timestamp: input.nowIso }` when `beforeChild.columnId !== afterChild.columnId`.
9. `startCardSession`: `[{ kind: 'card.session_started', cardId: input.id, sessionId: input.sessionId, projectId: input.projectId, timestamp: input.nowIso }, { kind: 'card.moved', cardId: input.id, fromColumnId: before.columnId, toColumnId: after.columnId, timestamp: input.nowIso }]` (`fromColumnId: 'ready'`, `toColumnId: 'running'`).

`eventsForCard(events, cardId)` MUST return `readonly CardEvent[]` strictly in journal array append order (never re-sorting by `timestamp`), including events where `(event.kind !== 'board.user_label_set' && event.cardId === cardId)` OR `((event.kind === 'card.linked' || event.kind === 'card.unlinked') && event.parentId === cardId)`, and excluding `board.user_label_set`.

#### Scenario: Barrel exports and domain purity

- **WHEN** `src/domain/index.ts` is imported and `src/domain/events.ts` is inspected
- **THEN** all new event types, `CARD_UPDATED_FIELDS`, `applyBoardCommand`, and `eventsForCard` are exported, existing `BoardState`-returning functions remain unchanged, and `src/domain/events.ts` contains no `document`, `window`, `Date`, `crypto`, `randomUUID`, `toISOString`, or `@openchamber/sdk`

#### Scenario: All ten commands emit exact events and resolve slice 5–8 obligations

- **WHEN** `applyBoardCommand` executes `createCard`, `updateCard` (with changed fields, unchanged fields, and in-memory `priority: -0` updated with `'0'`), `moveCard` (with direct `todo <-> ready` child cascades in `next.tasks` order), `addComment`, `setUserLabel` (initial and unchanged repeat), `setCardAssignee` (unset -> `p1`, `p1` -> `p2`, `p2` -> `p2`), `clearCardAssignee` (`p2` -> unassigned, unassigned -> unassigned), `linkCardParent` (with and without `ready -> todo` cascade), `unlinkCardParent` (with and without `todo -> ready` cascade), and `setBoardFilters`
- **THEN** each returns the matching `BoardState` and exact `events` list without mutating inputs, `card.commented` carries verbatim `board.userLabel` without `text`, `board.user_label_set` omits `cardId`, `updateCard` with `-0` -> `'0'` omits `changedFields`, no-op `updateCard` emits `{ kind: 'card.updated', cardId, timestamp }`, no-op assign/unassign and `setBoardFilters` emit `[]`, and cascades emit `[primary, ...cascades]` with `cascade: true`

#### Scenario: Start session command emits card.session_started and card.moved and unassign includes previousSessionId

- **WHEN** `applyBoardCommand` executes `startCardSession` (`ready` + `p1` -> `running` + `ses-1`) and `clearCardAssignee` (`p1` + `ses-1` -> unassigned)
- **THEN** `startCardSession` returns `running` + `assigneeSessionId: 'ses-1'` and emits `[card.session_started, card.moved (ready -> running)]`, and `clearCardAssignee` emits `[card.unassigned]` carrying `previousProjectId: 'p1'` and `previousSessionId: 'ses-1'`

#### Scenario: Validation error precedence and blank id or timestamp checks

- **WHEN** `applyBoardCommand` runs `createCard` with blank title + blank id + blank `nowIso`, valid title + valid column + blank `id` + blank `nowIso`, valid card + blank `nowIso`, no-op `setCardAssignee` with blank `nowIso`, `startCardSession` with domain error + blank `nowIso` vs valid + blank `nowIso`, or any other logged command with domain error + blank `nowIso`
- **THEN** errors fire in order (`Card title is required`, `Unknown column: ...`, `Card id already exists: ...`, `Card id is required`, `Timestamp is required` for `createCard`; domain error before `Timestamp is required` for other logged commands; blank `nowIso` fails even on no-op assignee), and `board` and `command` remain untouched

#### Scenario: eventsForCard preserves append order without timestamp sort and maps link directions

- **WHEN** `eventsForCard` filters a log containing out-of-order timestamps, `board.user_label_set`, `card.session_started`, and `card.linked` / `card.unlinked` connecting child `c` and parent `p`
- **THEN** `board.user_label_set` is excluded, `eventsForCard(events, 'p')` includes both `card.linked` and `card.unlinked` where `parentId === 'p'`, and both `eventsForCard(events, 'c')` and `eventsForCard(events, 'p')` preserve the exact append order of the input array

---

### Requirement: Two-key store persistence, strict validation, 64 KiB guard, and rollback

`src/store/boardRepository.ts` (re-exported through `src/store/index.ts`) MUST export `EVENT_LOG_STORAGE_KEY = 'kanban-flow.events'`, `SaveBoardEventsOptions = { readonly eventsKey: string; readonly appendedEvents: readonly BoardEvent[] }`, `deserializeEventLog(raw: JsonValue | undefined): readonly BoardEvent[]`, and `serializeEventLog(events: readonly BoardEvent[]): JsonValue`, and extend `BoardRepository` with `loadEvents(storageKey: string): Promise<readonly BoardEvent[]>` and `saveBoard(storageKey: string, state: BoardState, eventsOptions?: SaveBoardEventsOptions): Promise<readonly BoardEvent[] | undefined>`.

`deserializeEventLog` MUST handle:
- `undefined` -> `[]` without writing storage;
- `!isRecord(raw) || !Array.isArray(raw.events)` -> throw `Error('Invalid event log in storage')` (ignoring extra top-level keys, accepting `{ events: [] }`);
- each element of `raw.events`: non-plain-object (`null`, array, primitive) -> throw `Error('Invalid event record: expected object')`; any malformed required field, invalid `kind`, or invalid optional field throws `Error('Invalid event record: malformed fields')`: unknown `kind`; missing, non-string, or whitespace-only (`trim() === ''`) required strings (`cardId`, `timestamp`, `author`, `userLabel`, `projectId`, `previousProjectId`, `sessionId`, `parentId`); invalid `ColumnId`; `fromColumnId === toColumnId` on `card.moved`; `'cascade' in raw` on `card.moved` where value is not strictly `true` or `cascade: true` outside `((fromColumnId === 'todo' && toColumnId === 'ready') || (fromColumnId === 'ready' && toColumnId === 'todo'))`; `'previousProjectId' in raw` on `card.assigned` non-string, blank, or `=== projectId`; `'previousSessionId' in raw` on `card.unassigned` non-string or blank (`trim() === ''`); `parentId === cardId` on `card.linked`/`card.unlinked`; `'cardId' in raw` on `board.user_label_set`; `'changedFields' in raw` on `card.updated` not a non-empty strict canonical subsequence of `CARD_UPDATED_FIELDS`. Optional-key checks (`cascade`, `previousProjectId`, `previousSessionId`, `changedFields`, and `'cardId' in raw` on `board.user_label_set`) apply ONLY to the variant(s) that declare (or, for `board.user_label_set`, forbid) that key; on any other variant, those properties are unknown per-event keys and stripped cleanly.

`deserializeEventLog` MUST preserve all validated string fields verbatim without trimming, MUST strip unknown per-event keys, MUST NOT validate `cardId`/`parentId` against `board.tasks` (tolerating orphaned events across concurrent surfaces), and MUST NOT reject any log by UTF-8 byte length.

`serializeEventLog(events)` MUST validate `Array.isArray(events)` and every element with symmetric invariants—treating `undefined` optional fields (`changedFields`, `cascade`, `previousProjectId`, `previousSessionId`) on the variants declaring them as absent/omitted while rejecting `'cardId' in event` on `board.user_label_set` and any non-`undefined` malformed value (including `changedFields: []`, `cascade: false`, invalid `cascade` endpoints, or blank strings) with `Error('Invalid event log in storage')`—and emit `{ events: [...] }` with canonical key order per variant (`kind`, `cardId`?, variant-specific fields, `timestamp`; specifically `['kind', 'cardId', 'previousProjectId', 'previousSessionId'?, 'timestamp']` for `card.unassigned` and `['kind', 'cardId', 'sessionId', 'projectId', 'timestamp']` for `card.session_started`). Re-serializing `nextEvents = [...priorEvents, ...appendedEvents]` drops any unknown per-event keys from parsed prior events.

`saveBoard(storageKey, state, eventsOptions?)` MUST execute strictly in order:
0. When `eventsOptions !== undefined` (before checking `.length`, executing zero storage reads/writes on failure): verify `typeof eventsOptions.eventsKey === 'string' && eventsOptions.eventsKey.trim() !== '' && eventsOptions.eventsKey !== storageKey` (else throw `Error('Invalid event log storage key')`) and validate `eventsOptions.appendedEvents` via `serializeEventLog(eventsOptions.appendedEvents)`.
1. Serialize `state` via `serializeBoardState(state)` (`Invalid board payload in storage`) and verify UTF-8 JSON byte length `<= GUEST_STORAGE_VALUE_BYTES` (else reject with `Board is too large for host storage: <bytes> bytes, limit <limit>` with zero `eventsKey` reads and zero writes).
2. If `eventsOptions === undefined || eventsOptions.appendedEvents.length === 0`: write `await storage.set(storageKey, boardValue)` and return `undefined` without reading or writing `eventsKey`.
3. Otherwise (`appendedEvents.length > 0`): read `priorEventsRaw = await storage.get(eventsOptions.eventsKey)` and parse `priorEvents = deserializeEventLog(priorEventsRaw)` (rejecting corrupted logs with zero writes).
4. Compute `nextEvents = [...priorEvents, ...eventsOptions.appendedEvents]`, serialize via `serializeEventLog(nextEvents)`, and verify UTF-8 JSON byte length `<= GUEST_STORAGE_VALUE_BYTES` (else reject with `Event log is too large for host storage: <bytes> bytes, limit <limit>` without dropping/truncating events and with zero writes).
5. Write `eventsKey` first via `await storage.set(eventsOptions.eventsKey, eventsValue)` (failure leaves both keys unchanged).
6. Write `storageKey` second via `await storage.set(storageKey, boardValue)`. If that rejects with `boardError`, read `currentEventsRaw = await storage.get(eventsOptions.eventsKey)` and **only if** structural JSON deep equality `jsonValuesEqual(currentEventsRaw, eventsValue)` holds (key-order-independent comparison of parsed `JsonValue | undefined`), restore `priorEventsRaw !== undefined ? await storage.set(eventsOptions.eventsKey, priorEventsRaw) : await storage.delete(eventsOptions.eventsKey)`. If rollback succeeds, rethrow `boardError`; if rollback is skipped because `currentEventsRaw` differs (another write changed `eventsKey`), rethrow `boardError` leaving the appended events in `eventsKey` as orphan entries (accepted Risk 1 in `proposal.md`); if rollback read/write/delete fails with `rollbackError`, throw `Error(\`Board write failed: \${messageOf(boardError)}; event log rollback failed: \${messageOf(rollbackError)}\`)` (`messageOf(reason) = reason instanceof Error ? reason.message : String(reason)`). Return `nextEvents`.

No event-log cap, rotation, or 80% byte-limit warning MAY be installed without explicit human approval.

#### Scenario: Deserialization round trip, missing log, verbatim strings, orphaned ids, and oversize reads

- **WHEN** `deserializeEventLog` receives `undefined`, `{ events: [], extra: 1 }`, events of all ten kinds (including `card.session_started` and `card.unassigned` with optional `previousSessionId`) with verbatim whitespace strings, unknown per-event keys (including `{ kind: 'card.created', cardId: 'c1', columnId: 'todo', timestamp: 'T1', cascade: false }`), orphaned `cardId`/`parentId`, and a valid event log larger than `GUEST_STORAGE_VALUE_BYTES`
- **THEN** `undefined` yields `[]` without writing, valid logs preserve strings verbatim, strip extra keys (including `cascade: false` on `card.created`), keep canonical serialization byte-identical via `serializeEventLog`, tolerate orphaned card ids, and load cleanly regardless of byte size

#### Scenario: Corrupted event logs and invalid serialization inputs reject loudly

- **WHEN** `deserializeEventLog` receives `null`, `[]`, `{ events: null }`, non-object elements, unknown `kind`, blank required strings (`sessionId` / `projectId` on `card.session_started`), `fromColumnId === toColumnId`, `cascade: false` or `cascade: true` on non-`todo<->ready` in `card.moved`, `previousProjectId === projectId` on `card.assigned`, `card.unassigned` without `previousProjectId` or with blank/non-string `previousSessionId`, `parentId === cardId`, `board.user_label_set` with `'cardId' in raw`, or `changedFields` empty/out-of-order/duplicated on `card.updated`, and `serializeEventLog` receives invalid arrays or malformed events
- **THEN** `deserializeEventLog` throws `Invalid event log in storage`, `Invalid event record: expected object`, or `Invalid event record: malformed fields`, and `serializeEventLog` omits `undefined` optional fields cleanly while throwing `Invalid event log in storage` on any invalid value

#### Scenario: Two-key pre-validation, 64 KiB guards, zero-event pass-through, and rollback paths

- **WHEN** `saveBoard` runs with (1) bad `eventsKey` (`''`, `storageKey`, non-string) or invalid `appendedEvents`, (2) oversize `state`, (3) corrupted stored `eventsKey`, (4) `prior + appended` exceeding `GUEST_STORAGE_VALUE_BYTES` (multi-byte UTF-8 included), (5) `eventsKey` write rejecting, (6) `boardKey` write rejecting with absent prior `eventsKey`, existing prior `eventsKey` (including reordered keys on `currentEventsRaw`), or concurrent `eventsKey` update between writes, (7) rollback failure on `delete`/`set`/`get`, and (8) `eventsOptions` omitted or `appendedEvents: []`
- **THEN** (1)–(4) perform zero writes ((1)–(2) zero `eventsKey` reads; events never truncated), (5) leaves both keys unchanged, (6) rolls back via `storage.delete` or `storage.set(prior)` when `jsonValuesEqual(currentEventsRaw, eventsValue)` holds (independent of key order) and skips rollback leaving the concurrent writer's payload intact (and our appended events orphaned) when `currentEventsRaw` differs before rethrowing `boardError`, (7) throws `Board write failed: ...; event log rollback failed: ...`, and (8) skips `eventsKey` completely

---

### Requirement: Command queue and two-key load readiness

In `src/ui/boardReady.ts`, `ready(host)` MUST mount nothing new (no headings, `nav.board-switcher`, `section.board-filters`, `mountEmpty`, or error) until BOTH `loadBoard(BOARD_STORAGE_KEY)` (checking `token !== current`) and `loadEvents(EVENT_LOG_STORAGE_KEY)` (checking `token !== current`) have settled, leaving any previously painted board in place until settled. When both succeed and `token === current`, `ready` MUST call `renderer.setEvents(events)` before `renderer.renderBoard(state, handlers)`. When `token === current`, any `Error` from either `loadBoard` or `loadEvents` MUST invoke `renderer.renderError(reason.message, retry)` with zero silent fallback to `[]`, and non-`Error` rejections MUST invoke `renderer.clear()`. When `token !== current`, stale loads (fulfilled OR rejected) MUST call none of `setEvents`, `renderBoard`, `renderError`, or `clear`.

`onSetUserLabel` MUST invoke `deps.nowIso()`. Private `applyAndSave(toCommand, expectedHost?)` MUST remain the single command queue runner containing **exactly one `saveBoard(` call site**, verify `host !== undefined` and `expectedHost === undefined || host === expectedHost` (`'Host changed during session start'`) before `loadBoard`, invoke `toCommand()` strictly after `loadBoard` resolves, pass `eventsOptions` to `saveBoard` only when `outcome.events.length > 0`, and **only when `host === latestHost`** increment `current += 1` and invoke `renderer.setEvents(nextEvents)` when `nextEvents !== undefined`; in every case `applyAndSave` MUST resolve `outcome.board`.

#### Scenario: Ready loads both keys, suppresses stale loads, and rejects loud on corrupted events

- **WHEN** `ready(host)` loads `BOARD_STORAGE_KEY` then `EVENT_LOG_STORAGE_KEY`, while `loadEvents` is still pending, when a newer load/command settles during pending `loadEvents`, when a stale `loadEvents` rejects after a newer load or command succeeded, and when active `loadEvents` rejects with `Error('Invalid event log in storage')` or `'raw'`
- **THEN** nothing new mounts until both loads settle, stale loads (fulfilled or rejected) call none of `setEvents`, `renderBoard`, `renderError`, or `clear`, active `Error` shows `div.board-error` with `Retry` (reloading both keys on click), and active non-`Error` clears `#root`

#### Scenario: Logged vs unlogged commands and host switch isolation

- **WHEN** `onSetUserLabel` runs, when `onSetBoardFilters` or no-op `onSetCardAssignee`/`onClearCardAssignee` runs, and when a save started on superseded `hostA` settles while `ready(hostB)` is in flight
- **THEN** `onSetUserLabel` stamps `deps.nowIso()`, unlogged commands never read or write `kanban-flow.events` and do not call `renderer.setEvents`, and superseded `hostA` resolves `outcome.board` while neither bumping `current` nor calling `renderer.setEvents`

---

### Requirement: Card event timeline UI, shared time formatter, styles, and source purity

`src/ui/formatTime.ts` MUST export `formatDisplayTime(iso: string): string` formatting valid timestamps via `new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })` and leaving invalid strings verbatim; both `surfaceRenderer.ts` (`card-comment-time`) and `cardEvents.ts` (`card-event-time`) MUST share it.

`SurfaceRenderer` MUST hold `private events: readonly BoardEvent[] = []`, clone arrays/events defensively inside `setEvents(events)` with zero DOM mutations during `setEvents`, preserve `this.events` across `clear()` and `renderError()` (so if `loadEvents` rejects and an unlogged command subsequently calls `renderBoard`, `section.card-events` renders from the previously cached `this.events`, or `[]` when no prior `setEvents` ran), and in `section.card-detail` view mode ONLY mount `section.card-events` (`mountCardEvents(panel, state, card, this.events)`) as the last child immediately after `section.card-comments` (omitted in edit mode), containing zero `<button>`, `<input>`, `<select>`, or `[role="menu"]` elements so existing button counts (`27/28/28/29/29/28` for unstarted non-`ready` cards, plus `+1` for `section.card-session` on `ready`/session cards) stay unchanged.

`src/ui/cardEvents.ts` MUST render via `textContent` only:
1. `div.card-events-title`: `Events <n>` (`eventsForCard(events, card.id).length`).
2. `div.card-event-list`: `div.card-event-empty` (`'No events yet'`) when empty, or `[...cardEvents].reverse()` items as `div.card-event` containing:
   - `div.card-event-summary`:
     - `card.created`: `Created in <Column title>`
     - `card.updated` (`changedFields` defined): `Edited <field1>, ...`
     - `card.updated` (`changedFields` absent): `Edited card`
     - `card.moved` (`cascade !== true`): `Moved from <From> to <To>`
     - `card.moved` (`cascade === true`): `Auto-moved from <From> to <To>`
     - `card.commented`: `Commented by <author>`
     - `card.assigned` (initial): `Assigned to <projectId>`
     - `card.assigned` (with `previousProjectId`): `Reassigned from <previousProjectId> to <projectId>`
     - `card.unassigned` (`previousSessionId` absent): `Unassigned from <previousProjectId>`
     - `card.unassigned` (`previousSessionId` defined): `Unassigned from <previousProjectId> (session <previousSessionId>)`
     - `card.session_started`: `Started session <sessionId> on <projectId>`
     - `card.linked` (`cardId === card.id`): `Linked parent <cardLabel>`
     - `card.linked` (`parentId === card.id`): `Linked child <cardLabel>`
     - `card.unlinked` (`cardId === card.id`): `Unlinked parent <cardLabel>`
     - `card.unlinked` (`parentId === card.id`): `Unlinked child <cardLabel>`
     (where `cardLabel(board, id)` uses `board.tasks.find(...)`—never `Map.get(`—to format `"<title>" (<id>)` when present and raw `<id>` when orphaned).
   - `time.card-event-time` with `datetime={event.timestamp}`, `title={event.timestamp}`, and `textContent={formatDisplayTime(event.timestamp)}`.

`src/ui/cardEvents.ts` and `src/ui/formatTime.ts` MUST NOT import `surfaceRenderer.ts` and MUST contain zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, `scrollIntoView`, `startSession`, `openSession`, `listProjects`, `listWorktrees`, or `listSessions`.

`panel/style.css` MUST define the following `.card-event*` rule blocks, and those `.card-event*` rule blocks MUST contain no `--name:` custom-property definition, no `px` token, and no comment directly before them, while `#root { padding: 12px; }` stays intact: `.card-events`, `.card-event-list`, `.card-event` (`display: flex`, `flex-direction: column`, `gap: var(--board-gap)`), `.card-events-title` (`font-size: 0.8125rem`, `font-weight: 600`), `.card-event` (`padding-block-end: 0.5rem`, `border-block-end: thin solid var(--oc-border)`), `.card-event-time` & `.card-event-empty` (`color: var(--oc-muted)`, `font-size: 0.75rem`), and `.card-events`, `.card-event`, `.card-event-summary`, `.card-event-time`, `.card-event-empty` (`min-width: 0`, `overflow-wrap: anywhere`). Tracked `panel/main.js` and `panel/page.js` MUST be rebuilt.

#### Scenario: Timeline mounts last in view mode across both surfaces and reloads

- **WHEN** a card renders in view mode and in edit mode on both `panel` and `page`, across edits, moves, cascades, comments, assignments, session starts, unassign with session, links/unlinks, orphaned link ids, and page reloads
- **THEN** view mode mounts `section.card-events` last after `section.card-comments` with zero new buttons, edit mode omits it, empty history shows `Events 0` and `No events yet`, populated history shows `[...cardEvents].reverse()` summaries (`Started session <sessionId> on <projectId>` and `Unassigned from <previousProjectId> (session <previousSessionId>)` included) and `formatDisplayTime` timestamps persisted across reload, `board.user_label_set` is hidden from card timelines, and `setEvents` alone triggers zero DOM mutations

#### Scenario: Styles and source purity stay clean

- **WHEN** `panel/style.css`, `src/ui/cardEvents.ts`, `src/ui/formatTime.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/boardReady.ts`, and `src/domain/events.ts` are inspected
- **THEN** every `.card-event*` rule satisfies all layout/wrapping rules without `--name:` or `px` or pre-selector comments, `#root` keeps `padding: 12px`, and every module satisfies its respective purity rules
