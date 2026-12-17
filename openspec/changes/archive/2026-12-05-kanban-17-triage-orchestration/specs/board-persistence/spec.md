## MODIFIED Requirements

### Requirement: Pure domain event model and applyBoardCommand

The domain (`src/domain/events.ts`, re-exported through `src/domain/index.ts`) MUST export `CardUpdatedField`, `CARD_UPDATED_FIELDS`, `BoardEvent`, `CardEvent`, `SetUserLabelCommandInput`, `BoardCommand`, `BoardCommandResult`, `applyBoardCommand`, `applyBoardCommandChain`, and `eventsForCard`. `src/domain/events.ts` MUST contain zero references to `document`, `window`, `Date`, `crypto`, `randomUUID`, `toISOString`, or `@openchamber/sdk`, MUST derive every event timestamp strictly from `command.input.nowIso`, and MUST preserve existing `BoardState`-returning functions in `src/domain/board.ts` except where this change extends triage marker, board auto-decompose, and existing block/complete behavior.

`CardUpdatedField` MUST be `'title' | 'description' | 'priority'` and `CARD_UPDATED_FIELDS` MUST equal `['title', 'description', 'priority']`. `BoardEvent` MUST remain the living discriminated union extended additively (not replaced) with `card.run_started`, `card.run_ended`, review variants, `card.blocked`, `card.unblocked`, triage, and board-setting events:

- `card.blocked` `{ readonly kind: 'card.blocked'; readonly cardId: string; readonly reason: string; readonly blockType: 'needs_input' | 'dependency' | 'capability'; readonly timestamp: string; readonly destination: 'blocked' | 'triage' }`
- `card.unblocked` `{ readonly kind: 'card.unblocked'; readonly cardId: string; readonly columnId: ColumnId; readonly timestamp: string }`
- `card.triage_specified` `{ readonly kind: 'card.triage_specified'; readonly cardId: string; readonly timestamp: string }`
- `card.triage_decomposed` `{ readonly kind: 'card.triage_decomposed'; readonly cardId: string; readonly childIds: readonly string[]; readonly timestamp: string }`
- `board.auto_decompose_set` `{ readonly kind: 'board.auto_decompose_set'; readonly enabled: boolean; readonly timestamp: string }`

`card.run_ended` MUST NOT carry a `handoff` field. Malformed `card.run_*`, `card.blocked`, `card.unblocked`, triage, or `board.auto_decompose_set` records MUST reject deserialization with `Invalid event record: malformed fields`.

`CardEvent` MUST be `Exclude<BoardEvent, { readonly kind: 'board.user_label_set' } | { readonly kind: 'board.auto_decompose_set' }>`. `SetUserLabelCommandInput` MUST be `SetUserLabelInput & { readonly nowIso: string }`. `BoardCommand` MUST discriminate by `type` over all twenty-two primitives (`createCard`, `updateCard`, `moveCard`, `addComment`, `addAgentComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`, `linkCardParent`, `unlinkCardParent`, `startCardSession`, `setBoardFilters`, `completeCard`, `heartbeatCard`, `requestReview`, `returnFromReview`, `blockCard`, `unblockCard`, `setTriageDecomposedMarker`, `recordTriageSpecified`, `recordTriageDecomposed`, `setBoardAutoDecompose`), and `BoardCommandResult` MUST be `{ readonly board: BoardState; readonly events: readonly BoardEvent[] }`. Wire-only composites `specifyTriageCard` and `decomposeTriageCard` MUST NOT be `BoardCommand` variants.

`applyBoardCommand(board, command, priorEventCount?)` MUST never mutate `board` or `command`, MUST preserve existing validation precedence and event semantics for every prior command except the locked append orders below, and MUST validate `nowIso` after the underlying domain function. `returnFromReview` MUST still emit `card.review_returned` then primary `card.moved` with no cascades. `applyBoardCommandChain(board, commands, priorEventCount)` MUST apply each command in order, concatenate events with contiguous `seq` using `priorEventCount + eventsSoFar.length` stamping, and MUST throw a named error when `commands` is empty.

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

- **WHEN** `applyBoardCommand` succeeds for return from review
- **THEN** events are `[card.review_returned, card.moved]` with verbatim text and the injected timestamp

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

#### Scenario: Card applyBoardCommand stays twenty-two primitives

- **WHEN** the `BoardCommand` type union and `applyBoardCommand` dispatch table are inspected
- **THEN** they include exactly the twenty-two primitive commands listed above and do not include wire composites

---

### Requirement: Catalog parse, serialize, and board lifecycle events

The store MUST parse and serialize the root catalog `{ boards: BoardCatalogEntry[] }` with invariants from `multi-board` / `board-service` (unique slugs, exactly one non-archived `default`, `archived` only as `true` or omitted, nested board/events via living parsers). Legacy `{ board, events }` MUST be recognized as upgrade input (service performs the write). `BoardEvent` MUST include `board.created`, `board.archived`, `board.restored`, `board.renamed`, `board.auto_decompose_set`, `card.triage_specified`, and `card.triage_decomposed` with the locked payloads. Card `BoardCommand` / `applyBoardCommand` MUST continue to cover exactly the twenty-two primitive card commands on one board’s state. `BoardState` MAY include `autoDecompose?: true` (omit when off; reject `false`). `TaskCard` MAY include non-empty `triageDecomposedChildIds?: readonly string[]` (omit when unset; reject empty arrays). Catalog lifecycle MUST be applied by an exported `applyBoardCatalogCommand(catalog, command)` (or equivalent exported name) that handles exactly `createBoard`, `archiveBoard`, `restoreBoard`, and `renameBoard` and returns the next catalog. The service apply route MUST dispatch primitive card types to `applyBoardCommand` or `applyBoardCommandChain`, composite wires to expand-then-chain, and lifecycle types to `applyBoardCatalogCommand`. Timeline labels MUST include `Board created`, `Board archived`, `Board restored`, `Board renamed: <name>`, and triage event labels per `triage-orchestration` when shown in `section.card-events`. Guest keys `kanban-flow.board` / `kanban-flow.events` MUST remain migrate-courier only and MUST NOT be live SoT after the catalog exists.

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
- **THEN** they include exactly the twenty-two living primitive card commands and do not dispatch `createBoard` / `archiveBoard` / `restoreBoard` / `renameBoard` (count supersedes the prior eighteen)

#### Scenario: Marker round-trips on task

- **WHEN** serialize/deserialize runs on a task with `triageDecomposedChildIds: ['a','b']`
- **THEN** the ids are preserved verbatim and empty arrays are rejected

#### Scenario: autoDecompose round-trips on board

- **WHEN** serialize/deserialize runs on a board with `autoDecompose: true`
- **THEN** the key is present; when omitted, deserialize omits it; `autoDecompose: false` rejects