## MODIFIED Requirements

### Requirement: Domain function moveCard

Public `moveCard` MUST keep the checks named by this requirement's scenarios and MUST run the `column-placement` gate after the same-column check and before review-leave interception. `moveCardInternal` MUST NOT run that gate. A placement-allowed move MUST keep the scenario outcomes for runs, summaries, block memory, ordering, and confirmation columns.

Unless a scenario states otherwise, every card it moves has no direct children. `triageSpecified` MUST NOT change a placement-allowed move.

#### Scenario: Move changes the column and the time

- **WHEN** `moveCard` runs on a board with card `a` in `todo` and `input = { id: 'a', columnId: 'ready', nowIso: '2026-12-04T05:00:00.000Z' }`
- **THEN** card `a` has `columnId` `ready` and `updatedAtIso` `2026-12-04T05:00:00.000Z`, its `id`, `title`, `description`, and `createdAtIso` are unchanged, and `columns` equals `BOARD_COLUMNS`

#### Scenario: Position in tasks and other cards stay

- **WHEN** the middle card of three unlinked tasks is moved to a placement-allowed column
- **THEN** `tasks` has the same length and the moved card keeps its index, and the other two elements are the same objects as in the input board

#### Scenario: Priority key stays or stays absent

- **WHEN** a card with `priority` `3` is moved, and then a card without a priority is moved
- **THEN** the first moved card has `priority` equal to `3` and the second has no `priority` key

#### Scenario: Move out of running

- **WHEN** a card in `running` with an open run attempt and `assigneeSessionId: 'ses-1'` is moved to `todo`
- **THEN** the open attempt closes with `outcome: 'abandoned'`, `endedAtIso` updated, `assigneeSessionId` stays `'ses-1'`, and `columnId` becomes `todo`

#### Scenario: Move out of running without open attempt unchanged

- **WHEN** a card in `running` with no open attempt is moved to `ready`
- **THEN** `columnId` and `updatedAtIso` change, `assigneeSessionId` stays preserved when set, and `runAttempts` stays absent or unchanged

#### Scenario: Unknown column

- **WHEN** `moveCard` runs with `columnId` `backlog`
- **THEN** it throws `Unknown column: backlog`

#### Scenario: Card not found

- **WHEN** `moveCard` runs with an id that no task has
- **THEN** it throws `Card not found: <id>`

#### Scenario: Same column

- **WHEN** `moveCard` runs for a card that is already in the target column
- **THEN** it throws `Card already in column: <columnId>`

#### Scenario: Check order

- **WHEN** `moveCard` runs (1) with column `backlog` and id `nope`, (2) with column `ready` and id `nope`, (3) with card `a`, which is in `todo`, and column `todo`, and (4) with specified parent card `p` in `todo` having direct child `c` still in `todo` and column `ready`
- **THEN** the errors are `Unknown column: backlog`, `Card not found: nope`, `Card already in column: todo`, and `Cannot move card to Ready while direct children are not Done: …` naming `c`

#### Scenario: Input is not mutated

- **WHEN** `moveCard` succeeds, and then throws for each of the four errors (including unfinished direct children) and for a placement refusal
- **THEN** the input board and its tasks are deep equal to their copies taken before the call

#### Scenario: Confirmation columns

- **WHEN** `CONFIRMED_MOVE_COLUMNS` is read and `moveNeedsConfirmation` runs for each of the eight column ids and for `nope`
- **THEN** the list deep-equals `['done', 'archived']`, `moveNeedsConfirmation('blocked')` is `false`, `moveNeedsConfirmation('archived')` is `true`, and the function returns `false` for the other open columns and for `nope`

#### Scenario: Place by creation time

- **WHEN** `todo` holds three cards without a priority with creation times `01`, `03`, and `05`, and a card without a priority with creation time `02` is moved in from `ready`
- **THEN** `cardsInColumn` for `todo` lists the cards in creation-time order

#### Scenario: Place by priority

- **WHEN** `todo` holds `x` (priority `1`, index 0) and `z` (priority `1`, index 2) and card `m` (priority `1`, index 1) is moved in from `ready`
- **THEN** `cardsInColumn` for `todo` lists `x`, `m`, `z`
- **WHEN** a card with a priority is moved into a column of cards without a priority
- **THEN** it is listed before them

#### Scenario: Source stays clean

- **WHEN** `src/ui/surfaceRenderer.ts` is read
- **THEN** it imports `columnPlacementTargets` and does not reimplement the placement matrix

#### Scenario: Board user label is preserved

- **WHEN** `moveCard` runs on a board with `userLabel` `'Ann'` and `filters` `{ search: 'x' }`
- **THEN** the returned board keeps `userLabel` `'Ann'` and `filters` `{ search: 'x' }`

#### Scenario: Moves to done and review do not consult parent openness

- **WHEN** card `c` has open direct parents and moves to `done` or `review`
- **THEN** the moves succeed when placement and review-leave rules allow

#### Scenario: Moves to archived and open columns stay ungated

- **WHEN** a leaf `c` has an open direct parent and `moveCard` targets `archived`, `ready`, `running`, `blocked`, or `triage`
- **THEN** every move succeeds
- **WHEN** the same card has no `triageSpecified` and targets `ready`
- **THEN** the move succeeds and `columnId` is `ready`

#### Scenario: Parent close join promotes decomposed parent only

- **WHEN** a child listed in a parent's `triageDecomposedChildIds` moves to `done` or `archived` and every other direct child of that parent is then closed
- **THEN** the parent in `todo` moves to `ready` in the same command and non-decomposed parents or children do not change column from parent status alone

#### Scenario: Leaving done or archived omits completionSummary

- **WHEN** a closed card with `completionSummary` moves to `todo` or `ready`
- **THEN** the returned card omits `completionSummary`

#### Scenario: Moves within done and archived preserve completionSummary

- **WHEN** a card moves from `done` to `archived`
- **THEN** its `completionSummary` remains unchanged
- **WHEN** a card moves from `archived` to `done`
- **THEN** it throws `Card belongs in To Do` and the summary is unchanged

#### Scenario: Review moves preserve raw parity and lifecycle

- **WHEN** raw `moveCard` enters `review` without a summary
- **THEN** it succeeds without creating a summary
- **WHEN** raw `moveCard` leaves `review` for `triage`, `todo`, `ready`, or `done`
- **THEN** it throws `Use approveReview or rejectReview to leave Review`

#### Scenario: Confirmation columns exclude blocked

- **WHEN** `CONFIRMED_MOVE_COLUMNS` is read and `moveNeedsConfirmation` runs for each of the eight column ids
- **THEN** the list deep-equals `['done', 'archived']`, `moveNeedsConfirmation('blocked')` is `false`, and `moveNeedsConfirmation('archived')` is `true`

#### Scenario: Raw move to blocked does not set retry fields

- **WHEN** raw `moveCard` moves a card from `ready` to `blocked`
- **THEN** the card has no `blockReason`, `blockType`, `blockRetryCount`, or `blockedFromReview` keys

#### Scenario: Raw move out of blocked preserves retry memory

- **WHEN** a card in `blocked` with `blockReason: "r"` and `blockRetryCount: 1` is moved to `todo` via raw `moveCard`
- **THEN** it throws `Cannot move card out of Blocked until the error is resolved` and the card is unchanged
- **WHEN** that card is moved to `triage`
- **THEN** the card keeps `blockReason` and `blockRetryCount`, omits `blockType`, and apply events omit `card.unblocked`

#### Scenario: Move out of running to blocked closes as blocked

- **WHEN** a card in `running` with an open attempt is moved to `blocked` via `moveCard`
- **THEN** the attempt closes with `outcome: 'blocked'` and no `summary` key

### Requirement: Triage decompose moves parent to todo inside composite chain

Mutating `decomposeTriageCard` kind `decompose` MUST leave the parent from `triage` inside the same `applyBoardCommandChain` before `recordTriageDecomposed`. After that chain the parent and every created child MUST be in `ready` when that card has no unfinished direct child and no `resourceWait`, and MUST be in `todo` otherwise. `specifyTriageCard` and decompose `kind: 'specify'` MUST NOT move the parent out of `triage`. Idempotent re-decompose when `triageDecomposedChildIds` is already set MUST NOT move the parent and MUST NOT append move/triage events. After mutating decompose success the parent card `columnId` MUST be `todo` while it has unfinished direct children.

#### Scenario: Specify chain stays in triage

- **WHEN** `specifyTriageCard` succeeds on card `p` in `triage`
- **THEN** the persisted card `p` has `columnId: 'triage'` and `triageSpecified: true`, with no parent `card.moved` for leaving triage

#### Scenario: Idempotent decompose leaves column unchanged

- **WHEN** `decomposeTriageCard` kind decompose hits the marker no-op path
- **THEN** parent `columnId` is unchanged and no `card.moved` for the parent is appended
