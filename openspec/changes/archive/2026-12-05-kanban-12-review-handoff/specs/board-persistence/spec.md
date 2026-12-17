# board-persistence Specification

## MODIFIED Requirements

### Requirement: Pure domain event model and applyBoardCommand

The domain (`src/domain/events.ts`, re-exported through `src/domain/index.ts`) MUST export `CardUpdatedField`, `CARD_UPDATED_FIELDS`, `BoardEvent`, `CardEvent`, `SetUserLabelCommandInput`, `BoardCommand`, `BoardCommandResult`, `applyBoardCommand`, and `eventsForCard`. `src/domain/events.ts` MUST contain zero references to `document`, `window`, `Date`, `crypto`, `randomUUID`, `toISOString`, or `@openchamber/sdk`, MUST derive every event timestamp strictly from `command.input.nowIso`, and MUST preserve existing `BoardState`-returning functions in `src/domain/board.ts` except where this change extends `moveCard` `completionSummary` behavior and adds `completeCard` and `heartbeatCard`.

`CardUpdatedField` MUST be `'title' | 'description' | 'priority'` and `CARD_UPDATED_FIELDS` MUST equal `['title', 'description', 'priority']`. `BoardEvent` MUST be the existing twelve-variant discriminated union extended with exactly these two variants:

- `{ readonly kind: 'card.review_requested'; readonly cardId: string; readonly summary: string; readonly timestamp: string }`
- `{ readonly kind: 'card.review_returned'; readonly cardId: string; readonly reason: string; readonly timestamp: string }`

`CardEvent` MUST be `Exclude<BoardEvent, { readonly kind: 'board.user_label_set' }>`. `SetUserLabelCommandInput` MUST be `SetUserLabelInput & { readonly nowIso: string }`. `BoardCommand` MUST discriminate by `type` over all sixteen commands (`createCard`, `updateCard`, `moveCard`, `addComment`, `addAgentComment`, `setUserLabel`, `setCardAssignee`, `clearCardAssignee`, `linkCardParent`, `unlinkCardParent`, `startCardSession`, `setBoardFilters`, `completeCard`, `heartbeatCard`, `requestReview`, `returnFromReview`), and `BoardCommandResult` MUST be `{ readonly board: BoardState; readonly events: readonly BoardEvent[] }`.

`applyBoardCommand(board, command)` MUST never mutate `board` or `command`, MUST preserve existing validation precedence and event semantics for every prior command, and MUST validate `nowIso` after the underlying domain function. The new commands MUST call the corresponding domain function, validate `nowIso` after domain validation, and emit the review event followed by the primary `card.moved` event. They MUST emit no cascades.

Event emission for the new commands MUST be:
- `requestReview`: `[{ kind: 'card.review_requested', cardId: input.id, summary: input.summary, timestamp: input.nowIso }, { kind: 'card.moved', cardId: input.id, fromColumnId: before.columnId, toColumnId: after.columnId, timestamp: input.nowIso }]`.
- `returnFromReview`: `[{ kind: 'card.review_returned', cardId: input.id, reason: input.reason, timestamp: input.nowIso }, { kind: 'card.moved', cardId: input.id, fromColumnId: before.columnId, toColumnId: after.columnId, timestamp: input.nowIso }]`.

`eventsForCard(events, cardId)` MUST return `readonly CardEvent[]` strictly in journal array append order, including both new event kinds when `event.cardId === cardId`, and MUST preserve the existing link-direction behavior while excluding `board.user_label_set`.

#### Scenario: Review commands append exact events

- **WHEN** `applyBoardCommand` succeeds for request review or return from review
- **THEN** events are respectively `[card.review_requested, card.moved]` or `[card.review_returned, card.moved]`, with verbatim text and the injected timestamp

#### Scenario: Existing command event scenarios remain unchanged

- **WHEN** any existing command, including complete, heartbeat, dependency, assignee, comment, filter, or move command, is applied
- **THEN** its existing event shape, validation precedence, cascade order, and immutability remain unchanged

#### Scenario: Barrel exports and domain purity

- **WHEN** `src/domain/index.ts` is imported and `src/domain/events.ts` is inspected
- **THEN** all event types and command helpers are exported, and the domain event module remains pure

#### Scenario: All ten commands emit exact events and resolve slice 5–8 obligations

- **WHEN** any existing command is applied
- **THEN** its living event shape and cascade order remain unchanged

#### Scenario: Start session command emits card.session_started and card.moved and unassign includes previousSessionId

- **WHEN** a session starts or an assignee is cleared
- **THEN** the living session and unassign events retain their existing fields

#### Scenario: Validation error precedence and blank id or timestamp checks

- **WHEN** a command has domain-invalid input and a blank id or timestamp
- **THEN** living domain validation precedes timestamp validation

#### Scenario: eventsForCard preserves append order without timestamp sort and maps link directions

- **WHEN** a journal contains out-of-order timestamps and link events
- **THEN** filtering preserves append order and link direction

### Requirement: Two-key store persistence, strict validation, 64 KiB guard, and rollback

The store MUST implement two-key persistence, validation, graph checks, the existing guest size guard, rollback, migration, and no-limit behavior. Task parsing and serialization MUST support optional `reviewSummary` and `reviewReturnReason` exactly like `completionSummary`: absent keys remain absent; present values MUST be strings with non-empty `trim()`, MUST be stored verbatim, and malformed values MUST throw `Invalid task record: malformed fields`. Unknown task keys MUST be stripped. Canonical task key order MUST be `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority`, `comments`, `assigneeProjectId`, `assigneeSessionId`, `completionSummary`, `reviewSummary`, `reviewReturnReason`, `parentIds`.

Event parse and serialize MUST accept the two review variants, preserve required strings verbatim, reject blank/non-string fields with the existing invalid event errors, strip unknown keys, and serialize keys as `kind`, `cardId`, `summary` or `reason`, `timestamp`. No event-log cap may be added.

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

### Requirement: Card event timeline UI, shared time formatter, styles, and source purity

The timeline MUST implement the existing read-only and source-purity requirements and MUST render `card.review_requested` as `Review requested: <summary>` and `card.review_returned` as `Returned for changes: <reason>` using text content only. Review events MUST appear in append-order filtering and reverse display just like other card events, without adding interactive controls.

#### Scenario: Timeline displays review events

- **WHEN** a card has review request and return events
- **THEN** the detail timeline shows both required labels and remains read-only

#### Scenario: Timeline mounts last in view mode across both surfaces and reloads

- **WHEN** a card is rendered in view and edit mode across panel and page
- **THEN** the living timeline placement, reverse display, and edit omission remain unchanged

#### Scenario: Styles and source purity stay clean

- **WHEN** timeline sources and styles are inspected
- **THEN** the living source-purity and style contracts remain unchanged

