## MODIFIED Requirements

### Requirement: Domain function moveCard

The domain MUST export `CONFIRMED_MOVE_COLUMNS`, `moveNeedsConfirmation`, `MoveCardInput`, and `moveCard` from `src/domain/index.ts`. `CONFIRMED_MOVE_COLUMNS` MUST be `['blocked', 'done', 'archived']`. `moveNeedsConfirmation(columnId)` MUST return `true` when `columnId` is in that list and `false` for every other value, an unknown id included. `moveCard(board, input)` MUST take `input = { id, columnId, nowIso }` and MUST check, in this order: `input.columnId` is not one of the eight column ids and then it MUST throw `Unknown column: <columnId>`; no task has `input.id` and then it MUST throw `Card not found: <id>`; the card already has that `columnId` and then it MUST throw `Card already in column: <columnId>`. Otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }` (preserving `board.userLabel` when defined, and omitting it when absent), where `tasks` has the same length and order as `board.tasks` and only the matching element is replaced by `{ ...old, columnId, updatedAtIso: nowIso }`. Every other key of the card, `priority` and `comments` included, MUST be kept, and a card without `priority` MUST stay without that key. Every other task MUST be the same object as in the input. `moveCard` MUST NOT mutate its input, also when it throws. It MUST write no reason, no block kind, no event, and no attempt, and it MUST accept every move between two different known columns, so a move out of `running` changes only `columnId` and `updatedAtIso`. The place of the card in its new column MUST come from `cardsInColumn` and not from the move. `src/ui/surfaceRenderer.ts` MUST import `moveNeedsConfirmation` and MUST NOT contain the words `blocked`, `done`, or `archived` in any quote style or comment.

#### Scenario: Move changes the column and the time

- **WHEN** `moveCard` runs on a board with card `a` in `todo` and `input = { id: 'a', columnId: 'ready', nowIso: '2026-12-04T05:00:00.000Z' }`
- **THEN** card `a` has `columnId` `ready` and `updatedAtIso` `2026-12-04T05:00:00.000Z`, its `id`, `title`, `description`, and `createdAtIso` are unchanged, and `columns` equals `BOARD_COLUMNS`

#### Scenario: Position in tasks and other cards stay

- **WHEN** the middle card of three tasks is moved
- **THEN** `tasks` has the same length and the moved card keeps its index, and the other two elements are the same objects as in the input board

#### Scenario: Priority key stays or stays absent

- **WHEN** a card with `priority` `3` is moved, and then a card without a priority is moved
- **THEN** the first moved card has `priority` equal to `3` and the second has no `priority` key

#### Scenario: Move out of running

- **WHEN** a card in `running` is moved to `todo`
- **THEN** only `columnId` and `updatedAtIso` differ from the old card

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

- **WHEN** `moveCard` runs (1) with column `backlog` and id `nope`, (2) with column `ready` and id `nope`, and (3) with card `a`, which is in `todo`, and column `todo`
- **THEN** the errors are `Unknown column: backlog`, `Card not found: nope`, and `Card already in column: todo`

#### Scenario: Input is not mutated

- **WHEN** `moveCard` succeeds, and then throws for each of the three errors
- **THEN** the input board and its tasks are deep equal to their copies taken before the call

#### Scenario: Confirmation columns

- **WHEN** `CONFIRMED_MOVE_COLUMNS` is read and `moveNeedsConfirmation` runs for each of the eight column ids and for `nope`
- **THEN** the list deep-equals `['blocked', 'done', 'archived']` and the function returns `true` for those three ids and `false` for the other five ids and for `nope`

#### Scenario: Place by creation time

- **WHEN** `todo` holds three cards without a priority with `createdAtIso` `2026-12-04T01:00:00.000Z`, `2026-12-04T03:00:00.000Z`, and `2026-12-04T05:00:00.000Z`, and a card without a priority with `2026-12-04T02:00:00.000Z` is moved in from `ready`
- **THEN** `cardsInColumn` for `todo` lists the cards with times `01`, `02`, `03`, and `05` in that order

#### Scenario: Place by priority

- **WHEN** `todo` holds `x` (priority `1`, index 0 in `tasks`) and `z` (priority `1`, index 2) and card `m` (priority `1`, index 1) is moved in from `ready`
- **THEN** `cardsInColumn` for `todo` lists `x`, `m`, `z`
- **WHEN** a card with a priority is moved into a column of cards without a priority
- **THEN** it is listed before them

#### Scenario: Source stays clean

- **WHEN** `src/ui/surfaceRenderer.ts` is read
- **THEN** it has no match for `/blocked|done|archived/` and it contains the import of `moveNeedsConfirmation`

#### Scenario: Board user label is preserved

- **WHEN** `moveCard` runs on a board with `userLabel` `'Ann'`
- **THEN** the returned board keeps `userLabel` `'Ann'`

### Requirement: Move buttons

In the view mode of the card detail panel, the renderer MUST paint one `div.card-detail-move` after `div.card-detail-actions` and before `section.card-comments`. It MUST hold one button for each column of `BOARD_COLUMNS` other than the `columnId` of the painted card, in column order, labelled exactly `Move to <Column title>`. A press MUST request the move of that card to that column as in `Move prompt`, so a confirmed column asks first. Each button MUST be disabled while a move is busy. Edit mode MUST paint no `div.card-detail-move`. The buttons MUST be mounted at every width and MUST NOT depend on a width. In view mode, `div.card-detail-actions` MUST hold only `Edit` and `Close`, `div.card-detail-move` MUST hold only the seven `Move to` buttons, and all buttons of `section.card-detail` outside `section.card-comments` MUST be those nine (while `section.card-comments` holds the comment and name buttons).

#### Scenario: Buttons for the other seven columns

- **WHEN** the panel for a card in `todo` is open in view mode
- **THEN** `div.card-detail-move` holds seven buttons, `Move to Triage`, `Move to Ready`, `Move to Running`, `Move to Blocked`, `Move to Review`, `Move to Done`, and `Move to Archived`, in that order, `div.card-detail-actions` holds only `Edit` and `Close`, and all buttons of `section.card-detail` outside `section.card-comments` are those nine

#### Scenario: Direct button press

- **WHEN** `Move to Ready` is pressed
- **THEN** `onMoveCard(<card id>, 'ready')` is called once and no prompt is painted

#### Scenario: Confirmed button press

- **WHEN** `Move to Done` is pressed
- **THEN** `onMoveCard` is not called and the prompt of `Move prompt` is painted in the `done` column

#### Scenario: Buttons follow the card

- **WHEN** the card moves to `ready` and the board is repainted
- **THEN** the panel is still open in view mode, the buttons list the seven columns other than `ready`, and the panel stays after `.board-columns`

#### Scenario: No buttons in edit mode

- **WHEN** the panel is in edit mode
- **THEN** no `div.card-detail-move` exists

#### Scenario: Buttons are disabled while busy

- **WHEN** a move is busy
- **THEN** every `Move to` button is disabled

### Requirement: Move follows renders and loads

Every `renderBoard` call (a load, or the result of a create, edit, move, comment, or user-label command) MUST keep the move state, subject to the drop rule of `Move prompt`. `clear()` and `renderError()` MUST set the move state to `null`, so a load error (`Error` or not) drops an open prompt and a later successful load MUST NOT bring it back. Unlike a create or an edit result, a move, comment, or user-label result MUST be painted even when no form, panel, or prompt matches it, and it MUST replace the text or the empty surface left by a load error with the saved board, which has no form, no panel, and no prompt. A create, edit, comment, or user-label result MUST keep an open prompt.

#### Scenario: Load error drops the prompt

- **WHEN** a prompt is shown and a load then rejects with an `Error`, or with a non-`Error` value
- **THEN** no `section.card-move` exists after each, and a later successful load does not bring it back

#### Scenario: Move result after a load error

- **WHEN** a move is busy, a load rejects with an `Error` (and in a second run with a non-`Error` value), and the move then resolves
- **THEN** the board is painted with the card in its new column, replacing the error text or the empty surface, with no form, panel, or prompt

#### Scenario: Create and edit results keep the prompt

- **WHEN** a prompt is shown and a create or an edit result is painted
- **THEN** the prompt is still there

#### Scenario: Second paint keeps one prompt

- **WHEN** a prompt is shown and the board is painted three more times
- **THEN** exactly one `section.card-move` exists and no `.board-columns` row is duplicated

#### Scenario: Comment and label results keep the prompt

- **WHEN** a prompt is shown and a comment or user-label result is painted
- **THEN** the prompt is still there
