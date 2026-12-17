# board-persistence Specification

## MODIFIED Requirements

### Requirement: Pure domain event model and applyBoardCommand

The domain (`src/domain/events.ts`, re-exported through `src/domain/index.ts`) MUST export `CardUpdatedField`, `CARD_UPDATED_FIELDS`, `BoardEvent`, `CardEvent`, `SetUserLabelCommandInput`, `BoardCommand`, `BoardCommandResult`, `applyBoardCommand`, and `eventsForCard`. `src/domain/events.ts` MUST contain zero references to `document`, `window`, `Date`, `crypto`, `randomUUID`, `toISOString`, or `@openchamber/sdk`, MUST derive every event timestamp strictly from `command.input.nowIso`, and MUST preserve existing `BoardState`-returning functions in `src/domain/board.ts` except where this change extends `blockCard`, `unblockCard`, and block-aware `completeCard` behavior.

`CardUpdatedField` MUST be `'title' | 'description' | 'priority'` and `CARD_UPDATED_FIELDS` MUST equal `['title', 'description', 'priority']`. `BoardEvent` MUST remain the living discriminated union extended additively (not replaced) with `card.run_started`, `card.run_ended`, review variants, `card.blocked`, and `card.unblocked`:

- `card.blocked` `{ readonly kind: 'card.blocked'; readonly cardId: string; readonly reason: string; readonly blockType: 'needs_input' | 'dependency' | 'capability'; readonly timestamp: string; readonly destination: 'blocked' | 'triage' }`
- `card.unblocked` `{ readonly kind: 'card.unblocked'; readonly cardId: string; readonly columnId: ColumnId; readonly timestamp: string }`

`card.run_ended` MUST NOT carry a `handoff` field. Malformed `card.run_*`, `card.blocked`, or `card.unblocked` records MUST reject deserialization with `Invalid event record: malformed fields`.

`CardEvent` MUST be `Exclude<BoardEvent, { readonly kind: 'board.user_label_set' }>`. `SetUserLabelCommandInput` MUST be `SetUserLabelInput & { readonly nowIso: string }`. `BoardCommand` MUST discriminate by `type` over all eighteen commands (`createCard`, `updateCard`, `moveCard`, `addComment`, `addAgentComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`, `linkCardParent`, `unlinkCardParent`, `startCardSession`, `setBoardFilters`, `completeCard`, `heartbeatCard`, `requestReview`, `returnFromReview`, `blockCard`, `unblockCard`), and `BoardCommandResult` MUST be `{ readonly board: BoardState; readonly events: readonly BoardEvent[] }`.

`applyBoardCommand(board, command)` MUST never mutate `board` or `command`, MUST preserve existing validation precedence and event semantics for every prior command except the locked append orders below, and MUST validate `nowIso` after the underlying domain function. `returnFromReview` MUST still emit `card.review_returned` then primary `card.moved` with no cascades.

Locked append orders:
- `startCardSession`: `[card.session_started, card.run_started, card.moved]`.
- `completeCard`: `[card.completed, ...(card.run_ended when the run-history algorithm emits it), primary card.moved, ...cascades]`.
- `requestReview`: when an open attempt was closed, `[card.run_ended, card.review_requested, card.moved]`; otherwise `[card.review_requested, card.moved]`.
- `moveCard` leaving `running` when an open attempt was closed: `[card.run_ended, primary card.moved, ...cascades]`.
- `blockCard` typed path (not dependency→todo): `[card.run_ended?`, `card.blocked`, primary `card.moved`, ...cascades]`.
- `blockCard` dependency→todo: `[card.run_ended?`, primary `card.moved`, ...cascades]` without `card.blocked`.
- `unblockCard`: `[card.unblocked`, primary `card.moved`, ...cascades]`.

`eventsForCard(events, cardId)` MUST return `readonly CardEvent[]` strictly in journal array append order, including review, run, and block event kinds when `event.cardId === cardId`.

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

---

### Requirement: Two-key store persistence, strict validation, 64 KiB guard, and rollback

The store MUST implement two-key persistence, validation, graph checks, the existing guest size guard, rollback, migration, and no-limit behavior. Task parsing and serialization MUST support optional block fields per `block-unblock`: `blockType` MUST be one of three literals when present and MUST be rejected when `columnId !== 'blocked'`; `blockReason` when present MUST be a non-empty string after trim check stored verbatim with paired `blockRetryCount` finite integer `>= 1`; `blockRetryCount` alone MUST be finite integer `>= 0` with `>= 1` requiring `blockReason`; `blockedFromReview` when present MUST be literal `true`. Optional `reviewSummary`, `reviewReturnReason`, and `runAttempts` rules remain as in prior slices. Unknown task keys MUST be stripped. Canonical task key order MUST be `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `completionSummary`, `reviewSummary`, `reviewReturnReason`, `runAttempts`, `blockType`, `blockReason`, `blockRetryCount`, `blockedFromReview`, `parentIds`.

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
- **THEN** deserialize/serialize preserves attempts verbatim and emits keys in order `…, reviewReturnReason, runAttempts, blockType, blockReason, blockRetryCount, blockedFromReview, parentIds` when block keys are set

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

### Requirement: Card event timeline UI, shared time formatter, styles, and source purity

The timeline MUST implement the existing read-only and source-purity requirements, MUST render `card.review_requested` and `card.review_returned` as today, MUST render `card.run_started` and `card.run_ended` as today, and MUST additionally render:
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

#### Scenario: Open parents block complete with Done wording

- **WHEN** card `c` has an open direct parent and `completeCard` runs
- **THEN** it throws `Cannot move card to Done while direct parents are open: …` without modifying any task

#### Scenario: Complete from blocked clears block memory

- **WHEN** `completeCard` runs with non-blank `summary` on a card in `blocked` with block fields set
- **THEN** the returned card is in `done` with `completionSummary` set and all block keys omitted