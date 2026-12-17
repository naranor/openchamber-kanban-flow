## MODIFIED Requirements

### Requirement: Domain function moveCard

Public `moveCard` MUST keep the checks named by this requirement's scenarios and MUST run the `column-placement` gate after the same-column check and before the open-parent gate. `moveCardInternal` MUST NOT run that gate. A placement-allowed move MUST keep the scenario outcomes for runs, summaries, block memory, ordering, and confirmation columns.

Unless a scenario states otherwise, every card it moves has `triageSpecified: true` and no direct children.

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

- **WHEN** `moveCard` runs (1) with column `backlog` and id `nope`, (2) with column `ready` and id `nope`, (3) with card `a`, which is in `todo`, and column `todo`, and (4) with specified leaf card `c` in `todo` having open parent `p` titled `Parent` and column `done`
- **THEN** the errors are `Unknown column: backlog`, `Card not found: nope`, `Card already in column: todo`, and `Cannot move card to Done while direct parents are open: "Parent" (p)`

#### Scenario: Input is not mutated

- **WHEN** `moveCard` succeeds, and then throws for each of the four errors (including open direct parents) and for a placement refusal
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

#### Scenario: Direct open parents reject moves to done and review

- **WHEN** card `c` has open direct parents `p1` and `p2` and moves to `done` or `review`, while a grandparent alone is open
- **THEN** the exact Done and Review gate errors are thrown for direct parents, and the grandparent-only case succeeds

#### Scenario: Moves to archived and open columns stay ungated

- **WHEN** a specified leaf `c` has an open direct parent and `moveCard` targets `archived`, `ready`, `running`, `blocked`, or `triage`
- **THEN** every move succeeds
- **WHEN** the same card has no `triageSpecified` and targets `ready`
- **THEN** it throws `Card requires triage` and does not mutate

#### Scenario: Closing parent promotes eligible todo children and reopening demotes ready children

- **WHEN** a parent closes or reopens with direct children in the living status matrix
- **THEN** only eligible direct children transition with the same timestamps, dangling references reject before mutation, and a To Do child is eligible for Ready only when `column-placement` would allow that child to be in `ready`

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
- **THEN** it succeeds under the existing parent gate without creating a summary
- **WHEN** raw `moveCard` leaves `review` for `triage`
- **THEN** the summary is omitted and the return reason is preserved
- **WHEN** raw `moveCard` leaves `review` for `todo`
- **THEN** it throws `Card requires review`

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

### Requirement: Move buttons

View mode MUST paint `div.card-detail-move` only when `column-placement` offers a column, with those options in order. Done MUST open the complete prompt, Blocked MUST open the block prompt, and Triage on a blocked card MUST call `onMoveCard` to `triage`. Edit mode MUST paint no move control.

#### Scenario: Buttons for the other seven columns

- **WHEN** the panel for a specified leaf card in `todo` is open in view mode
- **THEN** `div.card-detail-move` holds the `Move to` select trigger `'Choose column'` whose options list `Triage`, `Ready`, `Running`, `Blocked`, `Review`, `Done`, and `Archived` in order, `div.card-detail-actions` holds only `Edit` and `Close`, and all buttons of `section.card-detail` outside assignee, session, dependencies, and comments are `['Edit', 'Close', 'Choose column']`

#### Scenario: Direct button press

- **WHEN** `Ready` is picked from the `Move to` select of a specified leaf in `todo`
- **THEN** `onMoveCard(<card id>, 'ready')` is called once and no prompt is painted

#### Scenario: Confirmed button press

- **WHEN** `Done` is picked from the `Move to` select
- **THEN** `onMoveCard` is not called and `div.card-complete-prompt` is shown instead of `section.card-move`

#### Scenario: Buttons follow the card

- **WHEN** a specified leaf moves to `ready` and the board is repainted
- **THEN** the panel is still open in view mode, the `Move to` options list the placement targets other than `ready`, and the panel stays after `.board-columns`

#### Scenario: No buttons in edit mode

- **WHEN** the panel is in edit mode
- **THEN** no `div.card-detail-move` exists

#### Scenario: Buttons are disabled while busy

- **WHEN** a move is busy or `detail.sessionBusy === 'start'`
- **THEN** the `Move to` trigger inside `div.card-detail-move` is disabled

#### Scenario: Blocked pick opens block prompt

- **WHEN** `Blocked` is picked from the `Move to` select for a card in `todo`
- **THEN** `onMoveCard` is not called and `div.card-block-prompt` is shown

#### Scenario: Triage from Blocked calls moveCard

- **WHEN** `Triage` is picked for a card in `blocked` with `blockReason` set
- **THEN** `onMoveCard` is called with `triage` and the block prompt is not opened

### Requirement: Raw leave-running still preserves session id

Raw `moveCard` leaving `running` MUST continue to preserve `assigneeSessionId` as today when placement allows the target. Stale dispatch release is a separate command that omits session id and MUST NOT change raw move semantics. Moves that change readiness or running capacity MUST enqueue claim+stale wakes per `board-dispatcher`.

#### Scenario: Drag running to ready preserves session id

- **WHEN** a human moves a specified running leaf with session `s1` to `ready` via `moveCard`
- **THEN** `assigneeSessionId` remains `s1` and differs from `releaseStaleDispatchClaim` omit behavior
