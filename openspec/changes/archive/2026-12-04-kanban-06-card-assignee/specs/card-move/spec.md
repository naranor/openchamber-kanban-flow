## MODIFIED Requirements

### Requirement: Move buttons

In the view mode of the card detail panel, the renderer MUST paint one `div.card-detail-move` after `div.card-detail-actions` and before `section.card-comments`. It MUST hold one button for each column of `BOARD_COLUMNS` other than the `columnId` of the painted card, in column order, labelled exactly `Move to <Column title>`. A press MUST request the move of that card to that column as in `Move prompt`, so a confirmed column asks first. Each button MUST be disabled while a move is busy. Edit mode MUST paint no `div.card-detail-move`. The buttons MUST be mounted at every width and MUST NOT depend on a width. In view mode, `div.card-detail-actions` MUST hold only `Edit` and `Close`, `div.card-detail-move` MUST hold only the seven `Move to` buttons, and all buttons of `section.card-detail` outside `section.card-assignee` and `section.card-comments` MUST be those nine (while `section.card-assignee` holds the assignee trigger and optional `Unassign`, and `section.card-comments` holds the comment and name buttons).

#### Scenario: Buttons for the other seven columns

- **WHEN** the panel for a card in `todo` is open in view mode
- **THEN** `div.card-detail-move` holds seven buttons, `Move to Triage`, `Move to Ready`, `Move to Running`, `Move to Blocked`, `Move to Review`, `Move to Done`, and `Move to Archived`, in that order, `div.card-detail-actions` holds only `Edit` and `Close`, and all buttons of `section.card-detail` outside `section.card-assignee` and `section.card-comments` are those nine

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

Every `renderBoard` call (a load, or the result of a create, edit, move, comment, user-label, assign, or unassign command) MUST keep the move state, subject to the drop rule of `Move prompt`. `clear()` and `renderError()` MUST set the move state to `null`, so a load error (`Error` or not) drops an open prompt and a later successful load MUST NOT bring it back. Unlike a create or an edit result, a move, comment, user-label, assign, or unassign result MUST be painted even when no form, panel, or prompt matches it, and it MUST replace the text or the empty surface left by a load error with the saved board, which has no form, no panel, and no prompt. A create, edit, comment, user-label, assign, or unassign result MUST keep an open prompt.

#### Scenario: Load error drops the prompt

- **WHEN** a prompt is shown and a load then rejects with an `Error`, or with a non-`Error` value
- **THEN** no `section.card-move` exists after each, and a later successful load does not bring it back

#### Scenario: Move result after a load error

- **WHEN** a move is busy, a load rejects with an `Error` (and in a second run with a non-`Error` value), and the move then resolves
- **THEN** the board is painted with the card in its new column, replacing the error text or the empty surface, with no form, panel, or prompt

#### Scenario: Assign result after a load error

- **WHEN** `onSetCardAssignee` or `onClearCardAssignee` is pending, a load rejects with an `Error` (and in another run with a non-`Error` value), and the command then resolves
- **THEN** the saved board replaces the error screen or empty surface, with no form, no `section.card-detail`, and no `section.card-move`

#### Scenario: Create and edit results keep the prompt

- **WHEN** a prompt is shown and a create or an edit result is painted
- **THEN** the prompt is still there

#### Scenario: Second paint keeps one prompt

- **WHEN** a prompt is shown and the board is painted three more times
- **THEN** exactly one `section.card-move` exists and no `.board-columns` row is duplicated

#### Scenario: Comment and label results keep the prompt

- **WHEN** a prompt is shown and a comment, user-label, assign, or unassign result is painted (or an assign/unassign command rejects while the prompt is open)
- **THEN** the prompt is still there
