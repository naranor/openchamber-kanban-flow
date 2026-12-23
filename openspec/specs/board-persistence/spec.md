# board-persistence Specification

## Purpose

Two-key board persistence combining `kanban-flow.board` with an append-only `kanban-flow.events` journal, pure `applyBoardCommand` and `eventsForCard` domain rules, strict event validation, 64 KiB guards with compare-before-restore rollback, two-key `boardReady` hydration, and a read-only card event timeline in `section.card-detail`.

## Requirements

### Requirement: Pure domain event model and applyBoardCommand

The domain (`src/domain/events.ts`, re-exported through `src/domain/index.ts`) MUST export `CardUpdatedField`, `CARD_UPDATED_FIELDS`, `BoardEvent`, `CardEvent`, `SetUserLabelCommandInput`, `BoardCommand`, `BoardCommandResult`, `applyBoardCommand`, `applyBoardCommandChain`, and `eventsForCard`. `src/domain/events.ts` MUST contain zero references to `document`, `window`, `Date`, `crypto`, `randomUUID`, `toISOString`, or `@openchamber/sdk`, MUST derive every event timestamp strictly from `command.input.nowIso`, and MUST preserve existing `BoardState`-returning functions in `src/domain/board.ts` except where this change extends triage marker, board auto-decompose, and existing block/complete behavior.

`CardUpdatedField` MUST be `'title' | 'description' | 'priority'` and `CARD_UPDATED_FIELDS` MUST equal `['title', 'description', 'priority']`. `BoardEvent` MUST remain the living discriminated union extended additively (not replaced) with `card.run_started`, `card.run_ended`, review variants, `card.blocked`, `card.unblocked`, triage, and board-setting events:

- `card.blocked` `{ readonly kind: 'card.blocked'; readonly cardId: string; readonly reason: string; readonly blockType: 'needs_input' | 'dependency' | 'capability'; readonly timestamp: string; readonly destination: 'blocked' | 'triage' }`
- `card.unblocked` `{ readonly kind: 'card.unblocked'; readonly cardId: string; readonly columnId: ColumnId; readonly timestamp: string }`
- `card.triage_specified` `{ readonly kind: 'card.triage_specified'; readonly cardId: string; readonly timestamp: string }`
- `card.triage_decomposed` `{ readonly kind: 'card.triage_decomposed'; readonly cardId: string; readonly childIds: readonly string[]; readonly timestamp: string }`
- `board.auto_decompose_set` `{ readonly kind: 'board.auto_decompose_set'; readonly enabled: boolean; readonly timestamp: string }`

`card.run_ended` MUST NOT carry a `handoff` field. Malformed `card.run_*`, `card.blocked`, `card.unblocked`, triage, or `board.auto_decompose_set` records MUST reject deserialization with `Invalid event record: malformed fields`.

`CardEvent` MUST be `Exclude<BoardEvent, { readonly kind: 'board.user_label_set' } | { readonly kind: 'board.auto_decompose_set' }>`. `SetUserLabelCommandInput` MUST be `SetUserLabelInput & { readonly nowIso: string }`. `BoardCommand` MUST discriminate by `type` over all twenty-three primitives (`createCard`, `updateCard`, `moveCard`, `addComment`, `addAgentComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`, `linkCardParent`, `unlinkCardParent`, `startCardSession`, `setBoardFilters`, `completeCard`, `heartbeatCard`, `requestReview`, `approveReview`, `rejectReview`, `blockCard`, `unblockCard`, `setTriageDecomposedMarker`, `recordTriageSpecified`, `recordTriageDecomposed`, `setBoardAutoDecompose`), and `BoardCommandResult` MUST be `{ readonly board: BoardState; readonly events: readonly BoardEvent[] }`. Wire-only composites `specifyTriageCard` and `decomposeTriageCard` MUST NOT be `BoardCommand` variants.

`applyBoardCommand(board, command, priorEventCount?)` MUST never mutate `board` or `command`, MUST preserve existing validation precedence and event semantics for every prior command except the locked append orders below, and MUST validate `nowIso` after the underlying domain function. `approveReview` MUST emit `card.review_approved` then primary `card.moved`, and `rejectReview` MUST emit `card.review_rejected` then primary `card.moved`. `applyBoardCommandChain(board, commands, priorEventCount)` MUST apply each command in order, concatenate events with contiguous `seq` using `priorEventCount + eventsSoFar.length` stamping, and MUST throw a named error when `commands` is empty.

Locked append orders:
- `startCardSession`: `[card.session_started, card.run_started, card.moved]`.
- `completeCard`: `[card.completed, ...(card.run_ended when the run-history algorithm emits it), primary card.moved, ...cascades]`.
- `requestReview`: when an open attempt was closed, `[card.run_ended, card.review_requested, card.moved]`; otherwise `[card.review_requested, card.moved]`.
- `moveCard` leaving `running` when an open attempt was closed: `[card.run_ended, primary card.moved, ...cascades]`.
- `blockCard` typed path (not dependency→todo): `[card.run_ended?`, `card.blocked`, primary `card.moved`, ...cascades]`.
- `blockCard` dependency→todo: `[card.run_ended?`, primary `card.moved`, ...cascades]` without `card.blocked`.
- `unblockCard`: `[card.unblocked`, primary `card.moved`, ...cascades]`.
- `recordTriageSpecified`: `[card.triage_specified]` only (board unchanged except via prior steps in chain).
- `recordTriageDecomposed`: `[card.triage_decomposed]` only.
- `setBoardAutoDecompose`: append `[board.auto_decompose_set]` and set or omit `board.autoDecompose`.
- `setTriageDecomposedMarker`: set non-empty `triageDecomposedChildIds` on the target card; no events.

`eventsForCard(events, cardId)` MUST return `readonly CardEvent[]` strictly in journal array append order, including review, run, block, `card.triage_specified`, and `card.triage_decomposed` event kinds when `event.cardId === cardId`, and MUST exclude `board.auto_decompose_set`.

#### Scenario: Review commands append exact events

- **WHEN** `applyBoardCommand` succeeds for `approveReview` and for `rejectReview`
- **THEN** approve events start with `[card.review_approved, card.moved]` and reject events are `[card.review_rejected, card.moved]`

#### Scenario: Request review prepends run_ended only when attempt closes

- **WHEN** `applyBoardCommand` succeeds for `requestReview` on a running card with an open attempt, and when it succeeds with no open attempt
- **THEN** the first case appends `[card.run_ended, card.review_requested, card.moved]` and the second appends `[card.review_requested, card.moved]` only

#### Scenario: Start session emits session_started run_started and moved

- **WHEN** a session starts via `startCardSession`
- **THEN** events are `[card.session_started, card.run_started, card.moved]` with verbatim `sessionId` on `run_started`

#### Scenario: Existing command event scenarios remain unchanged

- **WHEN** any existing command other than the locked run-history writers, including heartbeat, dependency, assignee, comment, filter, or move commands that do not close a run attempt, is applied
- **THEN** its existing event shape, validation precedence, cascade order, and immutability remain unchanged

#### Scenario: Barrel exports and domain purity

- **WHEN** `src/domain/index.ts` is imported and `src/domain/events.ts` is inspected
- **THEN** all event types and command helpers are exported, and the domain event module remains pure

#### Scenario: All ten commands emit exact events and resolve slice 5–8 obligations

- **WHEN** any existing command is applied
- **THEN** its living event shape and cascade order remain unchanged except where run-history append orders explicitly override

#### Scenario: Start session command emits card.session_started and card.moved and unassign includes previousSessionId

- **WHEN** an assignee is cleared
- **THEN** the living unassign events retain their existing fields including `previousSessionId` when applicable

#### Scenario: Validation error precedence and blank id or timestamp checks

- **WHEN** a command has domain-invalid input and a blank id or timestamp
- **THEN** living domain validation precedes timestamp validation

#### Scenario: eventsForCard preserves append order without timestamp sort and maps link directions

- **WHEN** a journal contains out-of-order timestamps and link events
- **THEN** filtering preserves append order and link direction

#### Scenario: Start session emits three events in locked order

- **WHEN** `applyBoardCommand` succeeds for `startCardSession`
- **THEN** events are `[card.session_started, card.run_started, card.moved]` with `run_started.sessionId` verbatim

#### Scenario: Complete with close emits run_ended before moved

- **WHEN** `applyBoardCommand` succeeds for `completeCard` closing an open attempt or appending a closed completed row
- **THEN** events start `[card.completed, card.run_ended, card.moved, …]`

#### Scenario: blockCard appends blocked before moved

- **WHEN** `applyBoardCommand` succeeds for typed `blockCard` into `blocked`
- **THEN** appended events match `[card.run_ended?, card.blocked, card.moved, …]` in that order

#### Scenario: unblockCard appends unblocked before moved

- **WHEN** `applyBoardCommand` succeeds for `unblockCard`
- **THEN** appended events begin `[card.unblocked, card.moved]`

#### Scenario: Dependency branch emits no card.blocked

- **WHEN** `applyBoardCommand` succeeds for `blockCard` with `blockType: 'dependency'` while a direct parent is open
- **THEN** appended events contain no `card.blocked` kind

#### Scenario: Chain rejects empty command list

- **WHEN** `applyBoardCommandChain` is called with `commands: []`
- **THEN** it throws a named error and returns no mutation

#### Scenario: recordTriageSpecified appends only triage specified event

- **WHEN** `applyBoardCommand` runs `recordTriageSpecified` after a successful move in a chain
- **THEN** the appended event is exactly one `card.triage_specified` for that card id

#### Scenario: setBoardAutoDecompose toggles board field and event

- **WHEN** `setBoardAutoDecompose` runs with `enabled: true` then `enabled: false`
- **THEN** the board has `autoDecompose: true` then omits `autoDecompose`, and each step appends `board.auto_decompose_set` with matching `enabled`

#### Scenario: Card applyBoardCommand stays twenty-three primitives

- **WHEN** the `BoardCommand` type union and `applyBoardCommand` dispatch table are inspected
- **THEN** they include exactly the twenty-three primitive commands listed above and do not include wire composites

---

### Requirement: Two-key store persistence, strict validation, 64 KiB guard, and rollback

The store MUST implement two-key persistence, validation, graph checks, the existing guest size guard, rollback, migration, and no-limit behavior. Task parsing and serialization MUST support optional block fields per `block-unblock`: `blockType` MUST be one of three literals when present and MUST be rejected when `columnId !== 'blocked'`; `blockReason` when present MUST be a non-empty string after trim check stored verbatim with paired `blockRetryCount` finite integer `>= 1`; `blockRetryCount` alone MUST be finite integer `>= 0` with `>= 1` requiring `blockReason`; `blockedFromReview` when present MUST be literal `true`. Optional `reviewSummary`, `workReport`, and `runAttempts` rules remain as in prior slices. Unknown task keys MUST be stripped. Canonical task key order MUST be `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `completionSummary`, `reviewSummary`, `workReport`, `runAttempts`, `blockType`, `blockReason`, `blockRetryCount`, `blockedFromReview`, `parentIds`.

Event parse and serialize MUST accept `card.blocked` and `card.unblocked` with required fields verbatim, strip unknown keys, and serialize canonical keys per variant. No event-log cap may be added.

#### Scenario: Review fields round-trip canonically

- **WHEN** a task has either or both review fields
- **THEN** deserialize/serialize preserves verbatim values and emits them in the specified order; absent fields remain omitted

#### Scenario: Malformed review fields fail loudly

- **WHEN** review fields are null, non-string, empty, or whitespace-only
- **THEN** deserialization and serialization reject them with the existing malformed board/task errors without storage writes

#### Scenario: Review events round-trip

- **WHEN** an event log contains valid review events and unknown extra keys
- **THEN** parsing preserves required values, strips extras, and serialization emits canonical review event keys

#### Scenario: Deserialization round trip, missing log, verbatim strings, orphaned ids, and oversize reads

- **WHEN** the event log is absent or contains valid, orphaned, verbatim, or oversized entries
- **THEN** the living parser preserves valid values, strips unknown keys, and does not impose a new event-log cap

#### Scenario: Corrupted event logs and invalid serialization inputs reject loudly

- **WHEN** event-log structure or required fields are malformed
- **THEN** the living deserializer and serializer reject them with their existing errors

#### Scenario: Two-key pre-validation, 64 KiB guards, zero-event pass-through, and rollback paths

- **WHEN** two-key save validation, size guards, or rollback paths execute
- **THEN** the living zero-write and compare-before-restore behavior remains unchanged

#### Scenario: runAttempts round-trip in canonical order before parentIds

- **WHEN** a task has `runAttempts` with one closed `completed` attempt and `parentIds: ['p1']`
- **THEN** deserialize/serialize preserves attempts verbatim and emits keys in order `…, workReport, runAttempts, blockType, blockReason, blockRetryCount, blockedFromReview, parentIds` when block keys are set

#### Scenario: Malformed runAttempts fail at task parse

- **WHEN** `runAttempts` contains two open attempts or `handoff` on `abandoned`
- **THEN** deserialization throws `Invalid task record: malformed fields`

#### Scenario: Run events round-trip without handoff

- **WHEN** an event log contains valid `card.run_ended` with `summary` and unknown extra keys
- **THEN** parsing preserves outcome and summary, strips extras, and rejects any `handoff` key on that kind

#### Scenario: Block fields round-trip in canonical order

- **WHEN** a task in `blocked` has all four block keys and `parentIds: ['p1']`
- **THEN** deserialize/serialize preserves values verbatim with keys `…, runAttempts, blockType, blockReason, blockRetryCount, blockedFromReview, parentIds`

#### Scenario: Malformed block pairing fails loudly

- **WHEN** a task has `blockReason: "x"` without `blockRetryCount`
- **THEN** deserialization throws `Invalid task record: malformed fields`

---

### Requirement: Command queue and two-key load readiness

In `src/ui/boardReady.ts`, `ready(host)` MUST mount nothing new (no headings, `nav.board-switcher`, `section.board-filters`, `mountEmpty`, or error) until the service-backed board and events load for the current ready cycle has settled (checking `token !== current`), leaving any previously painted board in place until settled. On each ready cycle `ready` MUST `GET /v1/document` via `host.serviceRequest`; on HTTP **404** only it MAY read both `kanban-flow.board` and `kanban-flow.events` once from `host.storage` and `POST /v1/migrate` once, then `GET /v1/document` again. Migrate failure MUST surface `renderer.renderError` with `Retry` (re-entering `ready`) and MUST NOT use live `host.storage` as SoT. After the document exists, `ready` MUST NOT `storage.get` or `storage.set` board/events keys for SoT (including session-start preflight paths). When load succeeds and `token === current`, `ready` MUST call `renderer.setEvents(events)` before `renderer.renderBoard(state, handlers)`. When `token === current`, any `Error` from load MUST invoke `renderer.renderError(reason.message, retry)` with zero silent fallback to `[]`, and non-`Error` rejections MUST invoke `renderer.clear()`. When `token !== current`, stale loads (fulfilled OR rejected) MUST call none of `setEvents`, `renderBoard`, `renderError`, or `clear`. The guest MUST subscribe to `host.onServiceEvent` for topic `kanban-flow.board-changed` and reload board+events when `token === current`.

Private `applyAndSave(toCommand, expectedHost?)` MUST remain the single command queue runner containing **zero `saveBoard(` call sites**, verify `host !== undefined` and `expectedHost === undefined || host === expectedHost` (`'Host changed during session start'`) before building the wire command, `POST /v1/apply` with commands that omit guest-injected `id` and `nowIso` (except `startCardSession` wire includes `id`/`projectId`/`sessionId` from Phase 2 only), and **only when `host === latestHost`** increment `current += 1` and invoke `renderer.setEvents(nextEvents)` when the apply response supplies appended events; in every case `applyAndSave` MUST resolve `outcome.board`. Service deps MUST inject create `id` and `nowIso` before `applyBoardCommand`.

#### Scenario: Ready loads both keys, suppresses stale loads, and rejects loud on corrupted events

- **WHEN** `ready(host)` loads the service document (after optional one-shot migrate from both storage keys), while reload is still pending, when a newer load/command settles during pending reload, when a stale reload rejects after a newer load or command succeeded, and when active reload rejects with `Error('Invalid event log in storage')` or `'Invalid board payload in storage'`
- **THEN** nothing new mounts until load settles, stale loads (fulfilled or rejected) call none of `setEvents`, `renderBoard`, `renderError`, or `clear`, active `Error` shows `div.board-error` with `Retry` (re-running ready with service migrate/document load on click), and active non-`Error` clears `#root`

#### Scenario: Logged vs unlogged commands and host switch isolation

- **WHEN** a logged command runs via `applyAndSave`, when `onSetBoardFilters` or no-op `onSetCardAssignee`/`onClearCardAssignee` runs, and when an apply started on superseded `hostA` settles while `ready(hostB)` is in flight
- **THEN** logged commands persist only through `POST /v1/apply`, unlogged `setBoardFilters` uses the same apply path with `events: []` and does not call `renderer.setEvents` when no events append, and superseded `hostA` resolves `outcome.board` while neither bumping `current` nor calling `renderer.setEvents` when `host !== latestHost`

---

### Requirement: Card event timeline UI, shared time formatter, styles, and source purity

The timeline MUST implement the existing read-only and source-purity requirements, MUST render `card.review_requested`, `card.review_approved`, and `card.review_rejected`, MUST render `card.run_started` and `card.run_ended` as today, and MUST additionally render:
- `card.blocked` with destination `blocked` as `Blocked (<blockType>): <reason>`
- `card.blocked` with destination `triage` as `Blocked → triage: <reason>`
- `card.unblocked` as `Unblocked → <Column label>` using `columnTitle(columnId)`

`card.run_ended` with `outcome: 'blocked'` and present `summary` MUST label as `Run ended (blocked): <summary>`. Run and block events MUST appear in append-order filtering and reverse display like other card events.

#### Scenario: Timeline displays review events

- **WHEN** a card has review request and return events
- **THEN** the detail timeline shows both required labels and remains read-only

#### Scenario: Timeline mounts last in view mode across both surfaces and reloads

- **WHEN** a card is rendered in view and edit mode across panel and page
- **THEN** the living timeline placement, reverse display, and edit omission remain unchanged

#### Scenario: Styles and source purity stay clean

- **WHEN** timeline sources and styles are inspected
- **THEN** the living source-purity and style contracts remain unchanged

#### Scenario: Timeline displays run started and run ended labels

- **WHEN** a card has `card.run_started` and `card.run_ended` with `outcome: 'abandoned'` and summary `"Review"`
- **THEN** the detail timeline shows `Run started` and `Run ended (abandoned): Review`

#### Scenario: Timeline displays block and unblock labels

- **WHEN** a card has `card.blocked` to `blocked` with `blockType: 'capability'` and reason `"API"`, then `card.unblocked` to `ready`
- **THEN** the detail timeline shows `Blocked (capability): API` and `Unblocked → Ready`

---

### Requirement: Domain function completeCard

The domain MUST export `CompleteCardInput` and `completeCard` from `src/domain/index.ts`. `CompleteCardInput` MUST be `{ readonly id: string; readonly summary: string; readonly nowIso: string; readonly handoff?: CompletionHandoff }`. `completeCard(board, input)` MUST implement the locked complete/re-complete algorithm in `run-history` and MUST omit `blockRetryCount`, `blockReason`, `blockType`, and `blockedFromReview` from the resulting card on every successful completion (including from `blocked`). `completeCard` MUST NOT mutate its inputs when throwing and MUST NOT write events (callers use `applyBoardCommand`).

#### Scenario: Complete requires summary and moves to done with cascades

- **WHEN** `completeCard` runs with non-blank `summary` on a board whose close promotes child `c1` from `todo` to `ready`
- **THEN** the card is in `done` with `completionSummary` equal to the verbatim summary, a `completed` attempt row exists per the algorithm, child `c1` is `ready`, and validation matches `moveCard` to `done`

#### Scenario: Blank summary rejects before move

- **WHEN** `completeCard` runs with blank or whitespace-only `summary`
- **THEN** it throws `Completion summary is required` without modifying `board.tasks`

#### Scenario: Re-complete replaces completionSummary

- **WHEN** card `a` in `done` already has `completionSummary` `'Old'` and a closed `completed` attempt and `completeCard` runs with summary `'New'` omitting `handoff`
- **THEN** card `a` stays in `done` with `completionSummary` `'New'`, the last `completed` attempt summary becomes `'New'` with `handoff` omitted on that attempt, and `applyBoardCommand` emits no `card.run_ended` for this path

#### Scenario: Complete from blocked clears block memory

- **WHEN** `completeCard` runs with non-blank `summary` on a card in `blocked` with block fields set
- **THEN** the returned card is in `done` with `completionSummary` set and all block keys omitted

### Requirement: Domain function heartbeatCard

The domain MUST export `HeartbeatCardInput` and `heartbeatCard` from `src/domain/index.ts`. `HeartbeatCardInput` MUST be `{ readonly id: string; readonly nowIso: string; readonly note?: string }`. `heartbeatCard(board, input)` MUST check, in this order:
1. no task has `input.id` → throw `Card not found: <id>`;
2. `input.nowIso.trim()` is empty → throw `Timestamp is required`.

A present `note` that trims to empty MUST be treated as omitted (MUST NOT throw). Otherwise it MUST return a `BoardState` deep-equal to the input board in every field, MUST NOT mutate the input board or input argument, and MUST NOT write events (callers use `applyBoardCommand`). `applyBoardCommand` for `heartbeatCard` MUST append `card.heartbeat` with optional `note` when a non-blank trimmed note was supplied.

#### Scenario: Heartbeat leaves board unchanged

- **WHEN** `heartbeatCard` runs on a board with card `a` in `running`
- **THEN** the returned board is deep-equal to the input and every task is unchanged

#### Scenario: Heartbeat rejects missing card and blank timestamp

- **WHEN** `heartbeatCard` runs with unknown `id`, or with valid `id` and blank `nowIso`
- **THEN** it throws `Card not found: <id>` or `Timestamp is required` respectively without mutating the input board

#### Scenario: Whitespace note does not error

- **WHEN** `heartbeatCard` runs with `note: '  '`
- **THEN** it succeeds and the apply path omits `note` on the event
### Requirement: Catalog parse, serialize, and board lifecycle events

The store MUST parse and serialize the root catalog `{ boards: BoardCatalogEntry[] }` with invariants from `multi-board` / `board-service` (unique slugs, exactly one non-archived `default`, `archived` only as `true` or omitted, nested board/events via living parsers). Legacy `{ board, events }` MUST be recognized as upgrade input (service performs the write). `BoardEvent` MUST include `board.created`, `board.archived`, `board.restored`, `board.renamed`, `board.auto_decompose_set`, `card.triage_specified`, and `card.triage_decomposed` with the locked payloads. Card `BoardCommand` / `applyBoardCommand` MUST continue to cover exactly the twenty-three primitive card commands on one board’s state. `BoardState` MAY include `autoDecompose?: true` (omit when off; reject `false`). `TaskCard` MAY include non-empty `triageDecomposedChildIds?: readonly string[]` (omit when unset; reject empty arrays). Catalog lifecycle MUST be applied by an exported `applyBoardCatalogCommand(catalog, command)` (or equivalent exported name) that handles exactly `createBoard`, `archiveBoard`, `restoreBoard`, and `renameBoard` and returns the next catalog. The service apply route MUST dispatch primitive card types to `applyBoardCommand` or `applyBoardCommandChain`, composite wires to expand-then-chain, and lifecycle types to `applyBoardCatalogCommand`. Timeline labels MUST include `Board created`, `Board archived`, `Board restored`, `Board renamed: <name>`, and triage event labels per `triage-orchestration` when shown in `section.card-events`. Guest keys `kanban-flow.board` / `kanban-flow.events` MUST remain migrate-courier only and MUST NOT be live SoT after the catalog exists.

#### Scenario: Catalog rejects duplicate slug

- **WHEN** deserialize receives two entries with the same slug
- **THEN** it throws an explicit invalid-catalog error and does not invent a repaired catalog

#### Scenario: Lifecycle events round-trip

- **WHEN** serialize/deserialize runs on a board whose events include `board.created` and `board.renamed`
- **THEN** both events round-trip with slug/name/description/timestamp fields intact

#### Scenario: applyBoardCatalogCommand createBoard

- **WHEN** `applyBoardCatalogCommand` runs `createBoard` with a valid slug on a catalog that already has `default`
- **THEN** the result catalog contains both boards and the new board’s events start with `board.created`

#### Scenario: Card applyBoardCommand stays eighteen

- **WHEN** the card `BoardCommand` type union and `applyBoardCommand` dispatch table are inspected
- **THEN** they include exactly the twenty-three living primitive card commands and do not dispatch `createBoard` / `archiveBoard` / `restoreBoard` / `renameBoard` (count supersedes the prior eighteen)

#### Scenario: Marker round-trips on task

- **WHEN** serialize/deserialize runs on a task with `triageDecomposedChildIds: ['a','b']`
- **THEN** the ids are preserved verbatim and empty arrays are rejected

#### Scenario: autoDecompose round-trips on board

- **WHEN** serialize/deserialize runs on a board with `autoDecompose: true`
- **THEN** the key is present; when omitted, deserialize omits it; `autoDecompose: false` rejects

### Requirement: Contiguous event seq on every BoardEvent

Every `BoardEvent` variant (card events and board lifecycle events) MUST include required `seq: number`. A board’s `events` array MUST satisfy `events[i].seq === i + 1` for every index `i` (integer `≥ 1`, unique, contiguous). Domain and catalog append paths MUST assign `seq` through one shared helper that stamps each newly appended event as `priorLength + 1` in append order. `deserializeEventLog` / event parsers MUST reject missing, non-integer, non-positive, duplicate, or non-contiguous `seq` with `Invalid event record: malformed fields` (or the living malformed-event error). Serializers MUST emit `seq` on every event. Timeline formatting (`section.card-events`) MUST ignore `seq` for display text. This slice MUST NOT add an event UUID `id` field.

#### Scenario: New append gets next seq

- **WHEN** a board with three valid events (`seq` 1..3) applies a command that appends two events
- **THEN** the appended events have `seq` 4 and 5 and the log remains contiguous

#### Scenario: Missing seq rejected by guest parser

- **WHEN** `deserializeEventLog` receives an otherwise valid `card.moved` without `seq`
- **THEN** parsing throws a malformed event error and does not accept the log

#### Scenario: Timeline ignores seq

- **WHEN** `section.card-events` renders a `card.moved` from `todo` to `done` with `seq: 3`
- **THEN** the visible label does not contain the characters `seq` or the digit sequence as a standalone seq marker (formatter output matches living move labels and omits the numeric `seq` field)

### Requirement: Dispatcher board and card fields round-trip

`BoardState` MUST support optional positive-integer fields `maxConcurrentRunning`, `maxConcurrentRunningPerProject`, `dispatchFailureLimit`, `waitingInputPollSeconds`, `idleTicksBeforeReview`, `hostCallTimeoutMs`, and `nudgeMaxAttempts` at the top level (never inside `BoardFilters`). `nudgeMaxAttempts` MUST default to `5` for newly created boards. `claimTtlMs` MUST NOT be written. On deserialize, a legacy `claimTtlMs` key MUST be accepted and dropped (omit on serialize) without failing the document. `TaskCard` MUST support optional `scheduledAtIso` and optional `dispatchFailureCount` (positive integer; omit when 0). Serialize/deserialize MUST reject non-positive or non-integer numeric settings, and invalid `scheduledAtIso`, with the living invalid-board error style. Unset optional keys (except the nudge default on create) MUST be omitted.

#### Scenario: Board settings round-trip

- **WHEN** a board document with concurrency limits, `waitingInputPollSeconds`, `idleTicksBeforeReview`, `hostCallTimeoutMs`, and `nudgeMaxAttempts` is serialized then deserialized
- **THEN** those positive integers round-trip, invalid zero/negative values are rejected, and `claimTtlMs` is absent

#### Scenario: Board settings round-trip without claim TTL

- **WHEN** a board document with concurrency limits, `waitingInputPollSeconds`, `idleTicksBeforeReview`, `hostCallTimeoutMs`, and `nudgeMaxAttempts` is serialized then deserialized
- **THEN** those positive integers round-trip and `claimTtlMs` is absent

#### Scenario: Legacy claimTtlMs dropped on load

- **WHEN** deserialize receives a board JSON that includes `claimTtlMs: 60000`
- **THEN** parsing succeeds and the in-memory board omits `claimTtlMs`

#### Scenario: Card schedule and failure count omit when unset

- **WHEN** a card has neither `scheduledAtIso` nor `dispatchFailureCount`
- **THEN** serialized JSON omits both keys

---

### Requirement: Dispatcher domain commands and events

`BoardCommand` primitives MUST include `setBoardDispatcherSettings` and `setCardSchedule` and MUST NOT include `releaseStaleDispatchClaim`. `setBoardDispatcherSettings` MUST accept a partial patch of the living optional numbers including `waitingInputPollSeconds`, `idleTicksBeforeReview`, `hostCallTimeoutMs`, and `nudgeMaxAttempts` (null/empty clears or restores defaults per `board-dispatcher`), and MUST accept optional `defaultProjectId` (`string | null`) per `board-dispatcher`. The command MUST append `board.dispatcher_settings_set` and require `nowIso`. `setCardSchedule` MUST accept `{ id, scheduledAtIso: string | null, nowIso }`, set or omit `scheduledAtIso`, and append `card.schedule_set`. `CardEvent` MUST exclude board-only `board.dispatcher_settings_set`. Timeline labels MUST render living kinds. `startCardSession` / session attach MUST omit `dispatchFailureCount` on success. Heartbeat events MUST round-trip optional `note`.

#### Scenario: setCardSchedule clears with null

- **WHEN** `setCardSchedule` runs with `scheduledAtIso: null` on a card that had a schedule
- **THEN** the key is omitted and `card.schedule_set` is appended

#### Scenario: releaseStaleDispatchClaim omits session id

- **WHEN** the `BoardCommand` union is inspected
- **THEN** it does not include `releaseStaleDispatchClaim` and no domain helper reclaims running cards by lease age

#### Scenario: releaseStaleDispatchClaim is not a command

- **WHEN** the `BoardCommand` union is inspected
- **THEN** it does not include `releaseStaleDispatchClaim`

#### Scenario: Settings patch can set the default project

- **WHEN** `setBoardDispatcherSettings` runs with `defaultProjectId` `p1` and `nowIso`
- **THEN** the board stores `defaultProjectId` `p1` and the appended event kind is `board.dispatcher_settings_set`

### Requirement: Board default project round-trips

Serialize and deserialize MUST support optional top-level `defaultProjectId` as a string whose trim is non-empty, stored verbatim, never inside `BoardFilters`. The key MUST be omitted when unset. A present value that is not a non-blank string MUST throw `Invalid board payload in storage`. Canonical board key order MUST place `defaultProjectId` after `nudgeMaxAttempts` and before `maxAttachmentBytes` when both neighbors are present. `createEmptyBoard` documents MUST omit `defaultProjectId`.

#### Scenario: Default project round-trips

- **WHEN** a board with `defaultProjectId` `p1` is serialized and deserialized
- **THEN** the loaded board has `defaultProjectId` `p1` and the JSON includes that key

#### Scenario: Unset default project is omitted

- **WHEN** a board without `defaultProjectId` is serialized
- **THEN** the JSON omits `defaultProjectId`

#### Scenario: Blank default project is invalid

- **WHEN** deserialize receives `defaultProjectId` `   `
- **THEN** it throws `Invalid board payload in storage`

### Requirement: deleteCard primitive and applyBoardCommand priorEvents

`BoardCommand` primitives MUST include `deleteCard` (twenty-six primitives total with the prior twenty-five). `applyBoardCommand(board, command, priorEventCount = 0, priorEvents?)` when `command.type === 'deleteCard'` MUST require `priorEvents` and MUST return `deleteCard(board, priorEvents, input)` with `outcome.events` as the full journal. When `priorEvents` is absent for `deleteCard`, the function MUST throw `Error('deleteCard requires priorEvents')`. All non-`deleteCard` commands MUST keep append-only stamping via `priorEventCount` without requiring `priorEvents`.

#### Scenario: deleteCard without priorEvents throws

- **WHEN** `applyBoardCommand` is called with `type: 'deleteCard'` and no `priorEvents`
- **THEN** it throws with message `deleteCard requires priorEvents`

#### Scenario: deleteCard with priorEvents returns full journal

- **WHEN** `applyBoardCommand` runs `deleteCard` with the board's current events array
- **THEN** `outcome.events` is the complete pruned and renumbered journal, not append deltas alone

---

### Requirement: deleteCard forbidden in command chains

`applyBoardCommandChain` MUST throw `Error('deleteCard is not allowed in command chains')` if any step has `type === 'deleteCard'`.

#### Scenario: Chain containing deleteCard throws

- **WHEN** a command chain includes `deleteCard` as any step
- **THEN** the chain throws with message `deleteCard is not allowed in command chains`

---

### Requirement: deleteCard algorithm prune promote and renumber

`deleteCard(board, events, { id, nowIso })` MUST: reject missing id with `Card not found: <id>`; if the card is `running` or has an open run attempt, close the open attempt as `abandoned` without `summary`, omit `assigneeSessionId`, and MUST NOT call `sessions.stop`; remove the task from `tasks` (embedded `comments` and `runAttempts` removed with the task); strip `id` from survivor `parentIds` and `triageDecomposedChildIds` omitting empty keys; remove every `idempotencyKeys` entry on that board whose value equals the deleted id and omit `idempotencyKeys` when the map becomes empty; MUST NOT change survivor column ids based on remaining parent openness; prune events by dropping any event with `cardId === id`, dropping `card.linked` / `card.unlinked` when `parentId === id`, and patching `card.triage_decomposed` `childIds` (drop event when empty); `renumberEventSeqs` so `seq` is contiguous `1..n`; MUST NOT call `unlinkCardParent`; MUST NOT emit `card.deleted`.

#### Scenario: Deleted parent closed leaves todo child in todo

- **WHEN** parent `p` was already closed and child `c` is `todo` with only `p` as parent and `deleteCard` removes `p`
- **THEN** `c` stays `todo` with `parentIds` omitted

#### Scenario: No tombstone or unlink primitive

- **WHEN** `deleteCard` completes
- **THEN** no `card.deleted` event exists and `unlinkCardParent` was not invoked

#### Scenario: Missing id rejected

- **WHEN** `deleteCard` runs for an id absent from `board.tasks`
- **THEN** it throws `Card not found: <id>` and the journal is unchanged

#### Scenario: Survivor parentIds stripped

- **WHEN** child `c` lists deleted id `p` in `parentIds` and `deleteCard` removes `p`
- **THEN** surviving `c.parentIds` omits `p` (and omits the key when empty)

#### Scenario: Delete frees the key for a new card and keeps other keys

- **WHEN** the map has `k1 → c1` and `k2 → c2` and `deleteCard` removes `c1`
- **THEN** the board map no longer contains `k1`, still contains `k2 → c2`, and a later create with `k1` creates a new card id distinct from `c1`

### Requirement: deleteCard journal invariant

After `deleteCard`, no remaining event MUST reference the deleted id in `cardId`, `parentId`, or triage `childIds`.

#### Scenario: Pruned journal has no deleted id references

- **WHEN** `deleteCard` succeeds for id `x`
- **THEN** every event in `outcome.events` omits `x` from `cardId`, `parentId`, and `childIds`

### Requirement: deleteCards domain batch

The domain MUST export `deleteCards(board, events, { ids, nowIso })` that removes every listed id in one result. Among selected ids, order MUST be descendants-before-ancestors. Blank `nowIso` → `Timestamp is required`. Missing id → `Card not found: <id>` with no mutation. Survivors follow the same cascade as single `deleteCard`. Returned `events` are the full pruned journal. Domain MUST NOT call host session APIs.

#### Scenario: Child removed before parent when both selected

- **WHEN** `deleteCards` runs with ids `[parent, child]` where `child.parentIds` includes `parent`
- **THEN** both are absent afterward and the domain processed `child` before `parent`

#### Scenario: Missing id is atomic

- **WHEN** `ids` is `['a', 'missing']` and only `a` exists
- **THEN** the call throws `Card not found: missing` and the board is unchanged

### Requirement: Attachment and maxAttachmentBytes fields round-trip

`BoardState` MUST parse/serialize optional `maxAttachmentBytes` as a positive integer (omit when unset). `TaskCard` MUST parse/serialize optional `attachments` as a non-empty array of objects with exactly keys `id`, `name`, `relativePath`, `byteLength` (string, string, string, non-negative integer). Canonical task key order MUST place `attachments` after living card fields when present. Empty arrays MUST be rejected on parse (callers omit the key). Unknown attachment keys MUST be rejected. Content bytes MUST never appear in serialize output. `relativePath` MUST equal `attachments/<id>`.

#### Scenario: maxAttachmentBytes round-trips

- **WHEN** a board with `maxAttachmentBytes: 4096` is serialized then parsed
- **THEN** the value is preserved and omitted boards lack the key

#### Scenario: Malformed attachment rejected

- **WHEN** parse receives an attachment object with an unknown key or empty `attachments: []`
- **THEN** parse fails and does not return a board

---

### Requirement: Attachment BoardCommand primitives

`BoardCommand` primitives MUST include `setMaxAttachmentBytes`, `addCardAttachment`, and `removeCardAttachment` (twenty-nine primitives total with the prior twenty-six). `addCardAttachment` MUST be domain/service-internal only (not an `APPLY_TYPES` guest wire), accepting `{ id, attachmentId, name, relativePath, byteLength, nowIso }`. `setMaxAttachmentBytes` MUST accept `{ maxAttachmentBytes: number | null, nowIso }`, set or omit the board field, and append `board.max_attachment_bytes_set`. `removeCardAttachment` MUST accept `{ id, attachmentId, nowIso }` and behave per `card-attachments`. These commands MUST stamp events with contiguous `seq` via living append helpers. `CardEvent` MUST exclude board-only `board.max_attachment_bytes_set`.

#### Scenario: Primitives count is twenty-nine

- **WHEN** `BoardCommand` discriminant variants are counted
- **THEN** there are exactly twenty-nine including the three attachment-related commands

#### Scenario: setMaxAttachmentBytes clears with null

- **WHEN** `setMaxAttachmentBytes` runs with `maxAttachmentBytes: null`
- **THEN** the board omits `maxAttachmentBytes` and a `board.max_attachment_bytes_set` event records `null`

#### Scenario: Non-positive maxAttachmentBytes rejected

- **WHEN** `setMaxAttachmentBytes` runs with `0`, a negative number, a non-integer, `NaN`, or `Infinity`
- **THEN** the command fails with `maxAttachmentBytes must be a positive integer or null` and the board is unchanged

---

### Requirement: Attachment events parse serialize and delete prune

Event parse/serialize MUST accept `card.attachment_added` and `card.attachment_removed` with required fields `cardId`, `attachmentId`, `name`, `relativePath`, `byteLength`, plus living contiguous `seq` and `timestamp` (service-injected `nowIso`). This slice MUST NOT add an event UUID `id` field. Parse MUST strip unknown keys. `deleteCard` prune MUST drop these kinds when `cardId` matches the deleted id (covered by living cardId prune). Timeline labels MUST render the new kinds.

#### Scenario: Attachment events round-trip

- **WHEN** `card.attachment_added` and `card.attachment_removed` are serialized then parsed
- **THEN** required fields are preserved and extras are stripped

#### Scenario: deleteCard prunes attachment events

- **WHEN** `deleteCard` runs for a card that had attachment events
- **THEN** no remaining event cites that card id in `cardId`

### Requirement: idempotencyKeys board field round-trip

`BoardState` MUST parse and serialize optional `idempotencyKeys` as a null-prototype own-key map of non-empty trimmed string keys to non-empty trimmed string card ids. Serialize MUST omit the property when absent or empty. Deserialize MUST load a valid object into a null-prototype map (own keys only). Deserialize MUST reject arrays, non-objects, non-string values, and string keys or values that are empty after `trim()` or not equal to their own `trim()`, with the living error `Invalid board payload in storage`. The map MUST live on the board document for that slug, never on `TaskCard`. Unkeyed creates and every non-create command MUST preserve existing map entries through serialize/deserialize unless that command intentionally clears entries (`deleteCard` reclaim).

#### Scenario: Round-trip preserves map including proto-like key name

- **WHEN** a board with an own-key map entry `__proto__ → card-1` is serialized then deserialized
- **THEN** `Object.getPrototypeOf(map)` is `null`, and reading own property `__proto__` yields `card-1`

#### Scenario: Empty map omitted

- **WHEN** a board has no keys or an empty map
- **THEN** serialized JSON omits `idempotencyKeys`

#### Scenario: Invalid map shape rejected

- **WHEN** `idempotencyKeys` is an array, contains a non-string value, or contains a key or value that is `""` or `"  "`
- **THEN** deserialize fails with `Invalid board payload in storage`

#### Scenario: Unkeyed create preserves map

- **WHEN** an unkeyed create succeeds on a board that already has `idempotencyKeys`
- **THEN** the persisted board still contains the prior map entries

---

### Requirement: Tenant card and filter field round-trip

`serializeBoardState` / `deserializeBoardState` MUST round-trip optional task `tenant` and optional `filters.tenant` (including `filters.tenant === ''`). Canonical task key order MUST place `tenant` after `attachments`. When `'tenant' in` a raw task, the value MUST be a string with at least one non-whitespace character (stored verbatim); `''`, whitespace-only, or non-string MUST throw `Invalid task record: malformed fields`. Filter `tenant` MUST accept `''` or any string; non-string MUST throw `Invalid board payload in storage`. Every other command's serialize path MUST preserve card `tenant` when present.

#### Scenario: Round-trip card tenant and empty filter

- **WHEN** a board has a card with `tenant: 'acme'` and `filters: { search: 'x', tenant: '' }`
- **THEN** serialize then deserialize yields the same tenant on the card, `filters.tenant === ''`, serialized task key `tenant` appears immediately after `attachments` when both are present, and filter keys appear in order `search` then `tenant`

#### Scenario: Empty card tenant rejected on load

- **WHEN** raw JSON has a task with `tenant: ''`
- **THEN** deserialize throws `Invalid task record: malformed fields`

### Requirement: Runtime pin card field round-trip

`serializeBoardState` / `deserializeBoardState` MUST round-trip optional task `skills`, `model`, and `modelProvider`. Canonical task key order MUST place them immediately after `tenant` (`…, attachments, tenant, skills, model, modelProvider`). When `'skills' in` a raw task, the value MUST be a non-empty array of strings each with at least one non-whitespace character and no `\n`/`\r`; otherwise `Invalid task record: malformed fields`. When `'model'` or `'modelProvider' in` raw, each MUST be a non-whitespace string; otherwise the same malformed error. If `modelProvider` is present, `model` MUST also be a non-whitespace string; if both are present, `model` MUST NOT contain `/`; otherwise `Invalid task record: malformed fields`. Empty arrays / empty strings MUST NOT be accepted. Every command’s serialize path MUST preserve pin keys when present on existing cards.

`CardUpdatedField` / `CARD_UPDATED_FIELDS` MUST include `tenant`, `skills`, `model`, and `modelProvider` after `priority` in that order so journal parse/serialize accepts pin `changedFields`.

#### Scenario: Round-trip pin after tenant

- **WHEN** a board has a card with `tenant: 'acme'`, `skills: ['a']`, `model: 'm'`, `modelProvider: 'p'`
- **THEN** serialize then deserialize yields the same fields and serialized keys appear in order `tenant`, `skills`, `model`, `modelProvider` after `attachments` when present

#### Scenario: Empty skills array rejected on load

- **WHEN** raw JSON has a task with `skills: []`
- **THEN** deserialize throws `Invalid task record: malformed fields`

#### Scenario: Provider without model rejected on load

- **WHEN** raw JSON has a task with `modelProvider: 'p1'` and no `model`
- **THEN** deserialize throws `Invalid task record: malformed fields`

#### Scenario: Model slash with provider rejected on load

- **WHEN** raw JSON has a task with `model: 'a/b'` and `modelProvider: 'p1'`
- **THEN** deserialize throws `Invalid task record: malformed fields`

### Requirement: Persist goal fields and goal events

Parse/serialize MUST round-trip goal fields after pin in canonical order and MUST reject malformed goal types with `Invalid task record: malformed fields`. Event kinds MUST include:

- `card.goal_judged` with `cardId`, `verdict`, `reason`, and `replyHash`
- `card.goal_judge_pending` with `cardId`
- `card.goal_continue_failed` with `cardId` and `replyHash`

Those events MUST be append-only with contiguous `seq`. Card timeline labels MUST name the goal judge / pending / continue-failed events. `CardUpdatedField` MUST include `goal` and `goalMoveLimit`.

#### Scenario: Round-trip goal fields

- **WHEN** a board document with `goal: true`, `goalMoveLimit: 3`, and a lowercase reply hash is serialized and parsed
- **THEN** those fields are present unchanged

### Requirement: Swarm template journal event

The domain MUST add primitive `BoardCommand` `recordSwarmTemplateApplied` with input `{ rootId, workerIds, verifierId, assemblerId, nowIso }` where `workerIds.length >= 1`. Applying it MUST leave tasks unchanged and append exactly one `card.swarm_template_applied` event with payload `{ cardId: rootId, workerIds, verifierId, assemblerId, timestamp }` (`timestamp` = `nowIso`). Store serialize/deserialize MUST round-trip the event and MUST reject malformed payloads with the existing invalid-board error style. `eventsForCard(rootId)` MUST include the event.

#### Scenario: Record appends swarm event on root

- **WHEN** `recordSwarmTemplateApplied` runs with two worker ids
- **THEN** board tasks are unchanged and events include `card.swarm_template_applied` with those worker ids on `cardId` equal to `rootId`

#### Scenario: Empty workerIds rejected

- **WHEN** `recordSwarmTemplateApplied` is called with `workerIds: []`
- **THEN** it throws a named error and appends no event

---

### Requirement: deleteCard prunes swarm template events

When deleting a card, `deleteCard` MUST prune `card.swarm_template_applied` as follows: if `cardId` equals the deleted id, drop the event; else if `verifierId` or `assemblerId` equals the deleted id, drop the event; else filter the deleted id from `workerIds` and drop the event when `workerIds` becomes empty. `eventReferencesDeletedId` MUST treat worker, verifier, and assembler id references as references to the deleted id.

#### Scenario: Deleting a worker prunes workerIds

- **WHEN** a worker id listed in `card.swarm_template_applied.workerIds` is deleted and other workers remain
- **THEN** the event remains with that id removed from `workerIds`

#### Scenario: Deleting verifier drops swarm event

- **WHEN** the verifier id of a `card.swarm_template_applied` event is deleted
- **THEN** that event is removed from the journal

#### Scenario: Deleting root drops swarm event

- **WHEN** the root `cardId` of a `card.swarm_template_applied` event is deleted
- **THEN** that event is removed from the journal

#### Scenario: Deleting last listed worker drops swarm event

- **WHEN** the only remaining id in `workerIds` of a `card.swarm_template_applied` event is deleted
- **THEN** that event is removed from the journal

#### Scenario: Malformed swarm event rejected on deserialize

- **WHEN** a board document event has `kind: 'card.swarm_template_applied'` with empty `workerIds` or missing `verifierId`
- **THEN** deserialize fails with the existing invalid-board error style

### Requirement: Persist PR completion fields

Board document serialize and parse MUST round-trip omit-when-unset `prCompletionContract` and `prBoundUrl` on tasks. Malformed types for those keys MUST fail validation with the existing board validation style. Parse MUST preserve `tenant`, `skills`, `model`, `modelProvider`, and all `goal*` keys alongside PR fields.

#### Scenario: Round-trip contract and bind

- **WHEN** a card with both PR fields is saved and loaded
- **THEN** both string values are unchanged

#### Scenario: Omit when unset

- **WHEN** a card has no PR fields
- **THEN** serialized JSON for that task omits `prCompletionContract` and `prBoundUrl`

---

### Requirement: Persist pr_completion_rejected events

Event log serialize and parse MUST accept `card.pr_completion_rejected` with payload `{ cardId, reason, checkLinks, timestamp }` where `reason` is a non-empty string and `checkLinks` is an array of `{ name, url, state }` objects. Malformed payloads MUST be rejected. Domain MUST expose an internal `BoardCommand` type `recordPrCompletionRejected` (not in guest `APPLY_TYPES`) applied via `applyBoardCommand`, returning `BoardCommandResult` with exactly one such event and contiguous seq. It MUST NOT change card column or PR bind fields.

#### Scenario: Reject helper does not move card

- **WHEN** `recordPrCompletionRejected` is applied to a `review` card
- **THEN** the card remains in `review` and events gain one `card.pr_completion_rejected`

#### Scenario: Malformed rejection event rejected

- **WHEN** an event payload omits `reason` or uses a non-array `checkLinks`
- **THEN** parse fails validation

### Requirement: Hotspot file idempotency keys in document

When `ensureHotspotFileCard` creates a card, the persisted board document MUST record the living `idempotencyKeys` map entry mapping trimmed key `hotspot-file:<path>` to the created card id. Repeat apply that hits title+description match MUST leave the map unchanged when no write occurs.

#### Scenario: Map records hotspot key on create

- **WHEN** a new file card is created for `path: 'a/b.ts'`
- **THEN** `idempotencyKeys['hotspot-file:a/b.ts']` equals the new card id after round-trip serialize

### Requirement: TaskCard triageSpecified marker

`TaskCard` MAY include `triageSpecified?: true` and MUST omit it otherwise. Any stored value other than `true` MUST throw `Invalid task record: malformed fields`. Serialize MUST write `true` only, immediately after `triageDecomposedChildIds` or in that slot. `recordTriageSpecified` MUST set the marker and `updatedAtIso` and MUST NOT change `columnId`. `createCard` and journal load MUST NOT set or infer the marker.

#### Scenario: Marker round-trips only as true

- **WHEN** a task with `triageSpecified: true` is serialized and deserialized
- **THEN** the key is `true` and a task without the key stays without the key

#### Scenario: False marker is rejected

- **WHEN** stored JSON has `triageSpecified: false`
- **THEN** deserialization throws `Invalid task record: malformed fields`

#### Scenario: recordTriageSpecified sets the marker

- **WHEN** `recordTriageSpecified` runs for card `a` in `triage`
- **THEN** the card still has `columnId` `triage`, `triageSpecified` is `true`, `updatedAtIso` is the command timestamp, and the appended event is `card.triage_specified`

### Requirement: Atomic catalog document write

The service catalog writer MUST write the full catalog JSON to a temporary file in the same directory as the destination, then replace the destination via atomic rename (same-volume). It MUST NOT truncate the live file in place before the new bytes are durable. Partial failure before rename MUST leave the previous catalog readable.

#### Scenario: Successful save replaces via rename

- **WHEN** an apply persists a catalog change
- **THEN** the writer creates a temp file and renames it onto the catalog path

#### Scenario: Failed write before rename keeps prior catalog

- **WHEN** writing the temp file fails mid-way
- **THEN** a subsequent open still parses the previous catalog document

### Requirement: graphIdempotencyKeys board field round-trip

`BoardState` MUST parse and serialize optional `graphIdempotencyKeys` as a null-prototype own-key map of non-empty trimmed string keys to a non-empty array of `{ tempId: string, cardId: string }`. Serialize MUST omit the property when absent or empty. Deserialize MUST load a valid object into a null-prototype map. Deserialize MUST reject arrays, non-objects, empty arrays, missing `tempId` or `cardId`, non-strings, and strings that are empty after trim or not equal to their own trim, with `Invalid board payload in storage`. The map MUST live on the board document, never on `TaskCard`. Commands other than `createCardGraph` and `deleteCard` MUST preserve the map. `deleteCard` MUST remove every graph key whose any `cardId` equals the deleted id, and MUST omit `graphIdempotencyKeys` when the map becomes empty. Single-card `idempotencyKeys` cleanup is unchanged.

#### Scenario: Round trip keeps the layout

- **WHEN** a board with `graphIdempotencyKeys['graph-k']` equal to `[{ tempId: 'root', cardId: 'c1' }]` is serialized and parsed
- **THEN** the loaded map own entry `graph-k` is that one pair and the card has no graph key field

#### Scenario: Invalid graph map is rejected

- **WHEN** `graphIdempotencyKeys` is an array, or a key maps to `[]`, or a pair has `tempId` `""`
- **THEN** parse throws `Invalid board payload in storage`

#### Scenario: deleteCard drops a graph key that names the card

- **WHEN** `deleteCard` removes `c1` and `graph-k` contains `c1` while `other` does not
- **THEN** the saved board omits `graph-k` and still has `other`

#### Scenario: Empty graph map is omitted

- **WHEN** the only graph key is removed by `deleteCard`
- **THEN** the serialized board omits `graphIdempotencyKeys`

### Requirement: Triage agent fields round-trip on the task

`TaskCard` MAY include `triageAgentError?: string` and `triageAgentPending?: true`. Both MUST be omitted when unset. Serialize and deserialize MUST preserve a non-blank `triageAgentError` verbatim and MUST preserve `triageAgentPending: true`. Deserialize MUST reject `triageAgentError` when it is present and not a non-blank string, and MUST reject `triageAgentPending` when it is present and not `true`, with `Invalid task record: malformed fields`. Commands other than the triage claim, triage attach, triage failure, and the specify/decompose chain MUST preserve either key when set and MUST omit it when absent.

#### Scenario: Error and pending round-trip

- **WHEN** serialize/deserialize runs on a task with `triageAgentError: 'start failed'` and `triageAgentPending: true`
- **THEN** both keys are preserved

#### Scenario: Blank error and false pending reject

- **WHEN** deserialize runs on a task with `triageAgentError: ''` or `triageAgentPending: false`
- **THEN** it throws `Invalid task record: malformed fields`

#### Scenario: Omitted keys stay omitted

- **WHEN** serialize/deserialize runs on a task that omits both keys
- **THEN** the loaded task omits `triageAgentError` and `triageAgentPending`

### Requirement: Origin subscription fields round-trip

`TaskCard` MAY carry optional non-blank `originSessionId`. `BoardState` MAY carry optional non-empty `originSubscriptions`, each `{ originSessionId: string, rootCardId: string }` with non-blank strings, and optional non-empty `originDeliveredSeqs` of positive integers. Serialize MUST omit each key when unset or empty. Deserialize MUST accept documents that omit them. A blank `originSessionId`, an empty subscription array, a blank subscription field, a non-integer seq, or a seq less than 1 MUST throw `Invalid board payload in storage` from serialize and `Invalid task record: malformed fields` or `Invalid board payload in storage` from deserialize, using the task error for a malformed card field and the board error for a malformed board field.

#### Scenario: New keys survive a save

- **WHEN** a board with one card `originSessionId` `origin-1`, one subscription for root `c1`, and `originDeliveredSeqs` `[4]` is serialized and parsed
- **THEN** those values come back unchanged and no extra keys are invented

#### Scenario: Absent keys stay absent

- **WHEN** a document written before this change is parsed and serialized
- **THEN** the payload omits `originSessionId`, `originSubscriptions`, and `originDeliveredSeqs`

#### Scenario: Blank origin is rejected

- **WHEN** a task has `originSessionId` ` ` or a subscription has an empty `rootCardId`
- **THEN** deserialize throws and does not return a board

### Requirement: applyAutonomyProfile board command

`BoardCommand` primitives MUST include `applyAutonomyProfile` with input `{ nowIso: string }`. Applying that command MUST call the domain `applyAutonomyProfile` helper, append `board.dispatcher_settings_set`, and MUST NOT include `releaseStaleDispatchClaim`. `CardEvent` MUST continue to exclude board-only `board.dispatcher_settings_set`.

#### Scenario: applyAutonomyProfile is a board command

- **WHEN** the `BoardCommand` union is inspected and `applyAutonomyProfile` runs with `nowIso`
- **THEN** the union includes `applyAutonomyProfile`, the board receives the autonomy profile fields, and the appended event kind is `board.dispatcher_settings_set`

### Requirement: Optional execution state in the catalog

Catalog storage MUST round-trip stable block occurrence and repair identities, committed repair receipts, claim disposition, outstanding resource owners and waits, verified root worktree bindings, and machine diagnostics. Missing optional data MUST remain absent when reading old documents. Loading alone MUST NOT provision worktrees, assign locks, migrate card graphs, change attempts or synthesize recovery work.

#### Scenario: Old document

- **WHEN** a document with existing parent links and decomposition markers but no execution metadata is read and serialized
- **THEN** its cards, links, historical results and events survive without invented locks, bindings or operations

#### Scenario: Restart while waiting

- **WHEN** the catalog is reopened with a lock owner, a waiting competitor and a committed repair
- **THEN** ownership and the wait are restored before claims and the receipt still identifies the exact original result

### Requirement: Consistent execution references

Validate typed fields and references before accepting a document or committing a mutation. Invalid resource ownership, missing wait targets, impossible attempt associations, conflicting operation identities and malformed required references MUST produce explicit errors, not silent removal of state. A rejected write MUST preserve the previous document.

#### Scenario: Invalid reference

- **WHEN** a proposed persisted wait names a nonexistent owner
- **THEN** validation fails and the prior catalog remains intact

### Requirement: Recovery identities survive journal maintenance

Persist state changes and their ordered events in the same catalog transaction. Sequence numbers MUST remain contiguous. Pruning or renumbering unrelated journal entries MUST NOT reassign a receipt, change the identity of a block or trigger an old origin notification. A destructive operation that would orphan an active lock or working-copy binding MUST NOT silently discard ownership.

#### Scenario: History is pruned

- **WHEN** deleting an unrelated card renumbers the journal
- **THEN** a previously delivered block stays delivered and a repeated repair still resolves to its prior result
