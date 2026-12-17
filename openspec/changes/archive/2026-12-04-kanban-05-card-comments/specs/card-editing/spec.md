## MODIFIED Requirements

### Requirement: Domain function updateCard

The domain MUST export `updateCard(board, input)` with `input = { id, title, description, priorityText, nowIso }`, all strings. The checks MUST run in this order: if `title.trim()` is empty it MUST throw `Card title is required`; if no task has `id` it MUST throw `Card not found: <id>`; if `parsePriority(priorityText)` throws it MUST throw `Priority must be an integer`. It MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }` (preserving `board.userLabel` when defined, and omitting it when absent) where in `tasks` only the task with `id` is replaced, at the same index, by `{ ...old, title: title.trim(), description, updatedAtIso: nowIso }` with `priority` replaced by the parsed value when defined or removed from the copy when empty, keeping every other key of `old` (`comments` as the same array reference, and any unknown or future slice keys). The `description` MUST be stored as given. `columnId` and `createdAtIso` MUST be kept from the old card. A card that had a priority and gets an empty priority text MUST lose only the `priority` key. Every other task MUST be the same object. The input board MUST NOT be mutated, also when it throws.

#### Scenario: Card is replaced in place

- **WHEN** a board holds cards `a`, `b`, `c` and `b` is updated with title `  New  `, description `Text `, priority text `7`, and `nowIso` `2026-12-04T05:00:00.000Z`
- **THEN** the ids are still `a`, `b`, `c`, `a` and `c` are the same objects, and `b` has `title` `New`, `description` `Text `, `priority` `7`, `updatedAtIso` `2026-12-04T05:00:00.000Z`, and the old `columnId`, `createdAtIso`, and `id`

#### Scenario: Priority is removed

- **WHEN** a card with priority `4` is updated with priority text `""`
- **THEN** the new card has no `priority` key

#### Scenario: Blank title

- **WHEN** the title is blank
- **THEN** `updateCard` throws `Card title is required`

#### Scenario: Missing card

- **WHEN** no task has the id
- **THEN** `updateCard` throws `Card not found: <id>`

#### Scenario: Bad priority

- **WHEN** the priority text is `abc`
- **THEN** `updateCard` throws `Priority must be an integer`

#### Scenario: Check order

- **WHEN** the title is blank, the id is missing, and the priority text is `abc`
- **THEN** `updateCard` throws `Card title is required`
- **WHEN** the title is not blank, the id is missing, and the priority text is `abc`
- **THEN** `updateCard` throws `Card not found: <id>`

#### Scenario: Input is not mutated

- **WHEN** `updateCard` returns or throws
- **THEN** the input board and its tasks are unchanged

#### Scenario: Existing comments and unknown keys survive

- **WHEN** a card has `comments`, an unknown extra key, and `priority: 4`, and `updateCard` runs with `priorityText: ''`
- **THEN** `priority` is removed, `comments` is the exact same array reference, and the unknown extra key survives with its value
- **WHEN** a card without a `comments` key is updated
- **THEN** the returned card has no `comments` key

#### Scenario: Board user label is preserved

- **WHEN** `updateCard` runs on a board with `userLabel` `'Ann'`
- **THEN** the returned board has `userLabel` `'Ann'`

### Requirement: Detail panel

A card node `div.board-card` MUST have `role="button"` and `tabindex="0"`. A click, the `Enter` key, or the space key on it MUST be the same action and the space key MUST call `preventDefault`. The key listener MUST act only when the event target is the card node itself, and it MUST compare `event.key` with `Enter` and with a single space. The action MUST do nothing when a panel for that card is already open, when the open panel is in edit mode, or when `holdsDrafts(state, detail)` is true (`detail.commentDraft !== ''`, `detail.commentBusy`, `detail.nameBusy`, `detail.nameEditing`, or `isNameFormShown(state.userLabel, detail)` and `detail.nameDraft !== ''`, per `Comment feed and composer UI`, item 3), so that unsaved drafts are never dropped by a card press. `detail.busy` MUST mean only that the edit save is in flight and implies edit mode; `commentBusy` and `nameBusy` MUST be separate flags. Otherwise the action MUST replace the open panel by a new `section.card-detail` with `data-card-id` in view mode and a `detailId` from a renderer counter that rises by one for each new panel. The renderer MUST keep at most one panel and MUST append it after `.board-columns`. The panel and the create form MUST be independent: opening one MUST NOT change the other, and a busy panel MUST NOT block the create form. View mode MUST show a `div.card-detail-title` with the stored title, a `div.card-detail-priority` with `Priority: <n>` (`<n>` from `formatPriority`) or `Priority: none`, a `div.card-detail-description` with `renderMarkdown` of the stored description of the card in the painted state, a `div.card-detail-error` with the error text when there is an error, `div.card-detail-actions` with the buttons `Edit` and `Close`, `div.card-detail-move` with the move buttons, and `section.card-comments` after `div.card-detail-move`. The title, priority, and error elements MUST be filled with `textContent`, not with `mountText`, so that no link or image is mounted from them. A link in the description MUST open through `handlers.onOpenUrl(url)`: the renderer MUST clear the error (repainting when an error was shown), call the handler, and when the promise rejects and the open panel still has the same `detailId` and is in view mode set the error to `error.message` (`String(reason)` for a non-`Error`) and repaint; a result for another panel, no panel, or a panel in edit mode MUST be ignored. `Edit` MUST do nothing when the mode is not view; otherwise it MUST fill the edit drafts from the stored card (the priority draft is the empty string when the card has no priority, else `formatPriority(priority)`), clear `detail.error` (leaving `commentError` and `nameError` intact), and switch to edit mode while preserving comment and name drafts, errors, and busy flags. Edit mode MUST show three fields labeled `Title`, `Description` (multiline, with `rows` equal to the named constant `DESCRIPTION_ROWS`, whose value is 8), and `Priority`, a `div.card-detail-error` with the error text when there is an error, and a `div.card-detail-actions` with the buttons `Save` and `Cancel`, and MUST paint no `section.card-comments`. The edit fields MUST be disabled and `Save` MUST be `loading` and `Cancel` disabled while `detail.busy` is true. Field `onChange` handlers MUST store the draft and MUST NOT repaint. `Save` MUST do nothing when `detail.busy` or when the mode is not edit; otherwise it MUST set `detail.busy`, clear the error, repaint, and call `handlers.onUpdateCard(cardId, drafts)`. When that promise resolves and the open panel still has the same `detailId`, the renderer MUST set `detail.busy` to false, the mode to view, and the error to none, and call `renderBoard(next, handlers)`. When it rejects and the open panel still has the same `detailId`, the renderer MUST set `detail.busy` to false and the error to `error.message` (`String(reason)` for a non-`Error`) and repaint in edit mode with the drafts kept. When the panel is gone or has another `detailId`, the result MUST be ignored: nothing is painted and the saved card stays in storage. `Cancel` MUST do nothing when `detail.busy` or when the mode is not edit; otherwise it MUST drop the edit drafts and the edit error and return to view mode. `Close` MUST close the panel and drop all drafts, errors, and busy flags. Keyboard focus is not managed by this slice: a repaint may drop the focus.

#### Scenario: Open and close

- **WHEN** the user clicks the card `a`
- **THEN** one `section.card-detail` with `data-card-id` `a` exists after `.board-columns`, in view mode with `Edit` and `Close`
- **WHEN** the user presses `Close`
- **THEN** no panel exists

#### Scenario: Keyboard opens the panel

- **WHEN** `Enter` or the space key is pressed on a focused card
- **THEN** the panel opens as for a click, and the space key calls `preventDefault`

#### Scenario: Keyboard acts only on the card

- **WHEN** a `keydown` with key `Enter` is dispatched on a descendant of the card node, and then a `keydown` with key `a` on the card node
- **THEN** no panel opens

#### Scenario: Open panel and edit-mode panel ignore card presses

- **WHEN** the panel of card `a` is open in view mode and card `a` is clicked
- **THEN** the panel and its state are unchanged
- **WHEN** the panel of `a` is in edit mode with a draft, or has `detail.busy` true (edit save in flight), and card `b` is clicked
- **THEN** the panel stays on card `a` in edit mode with its draft

#### Scenario: Another card replaces a view panel

- **WHEN** the panel of `a` is open in view mode with no unsent drafts and card `b` is clicked
- **THEN** one panel exists for `b` in view mode

#### Scenario: View content

- **WHEN** a card has title `T`, description `**bold**`, and priority `2`
- **THEN** the view shows `T`, `Priority: 2`, and a `strong` element with `bold` inside `div.card-detail-description`
- **WHEN** the card has no priority
- **THEN** the view shows `Priority: none`

#### Scenario: Edit fills the drafts

- **WHEN** `Edit` is pressed for a card with priority `2` and for a card without a priority
- **THEN** the title field holds the stored title, the description field holds the stored description, and the priority field holds `2` and the empty string

#### Scenario: Save succeeds

- **WHEN** the user edits title, description, and priority text and presses `Save`
- **THEN** the panel is in view mode with the new values, the board shows the new title and order, and `storage.set` was called once

#### Scenario: Save fails

- **WHEN** the title is blank and `Save` is pressed
- **THEN** the panel stays in edit mode with the drafts, shows `Card title is required` in `div.card-detail-error`, and `Save` is not `loading`
- **WHEN** the priority text is `abc`
- **THEN** it shows `Priority must be an integer`
- **WHEN** `onUpdateCard` rejects with the string `boom`
- **THEN** it shows `boom`

#### Scenario: Cancel returns the old text

- **WHEN** the user changes the title in edit mode and presses `Cancel`
- **THEN** the view shows the previous stored title, no edit input exists outside `section.card-comments`, and `storage.set` is not called

#### Scenario: Edit clears an old error

- **WHEN** a failed save showed an error, `Cancel` was pressed, and `Edit` was pressed again
- **THEN** no error text is shown

#### Scenario: Busy panel

- **WHEN** `Save` was pressed and `onUpdateCard` has not settled
- **THEN** the edit fields are disabled, `Save` is `loading`, `Cancel` is disabled, a second `Save` press does not call the handler again, and the create form `+` buttons still work

#### Scenario: Result after the panel is gone

- **WHEN** `Save` was pressed, a load error closed the panel, and `onUpdateCard` then resolves or rejects
- **THEN** nothing is painted by that result and the card stays saved in storage

#### Scenario: New panel ignores an old result

- **WHEN** `Save` was pressed, a load error closed the panel, another panel was opened, and the old `onUpdateCard` then rejects
- **THEN** the new panel shows no error from the old result

#### Scenario: Independent from the create form

- **WHEN** the create form is open with a draft and a card is clicked
- **THEN** the create form and its draft are unchanged and the panel is open
- **WHEN** the panel is busy and `+` is pressed
- **THEN** the create form opens

#### Scenario: Markdown description

- **WHEN** a card description is a heading, a list, and a link
- **THEN** the panel shows `h1`, `ul > li`, and `a` with the link attributes

#### Scenario: Link opens through the host

- **WHEN** the link `a` in the description is clicked
- **THEN** `handlers.onOpenUrl` is called once with the URL and the panel stays in view mode
- **WHEN** `onOpenUrl` rejects with `Error("denied")`
- **THEN** the view shows `denied` in `div.card-detail-error`
- **WHEN** `Edit` is pressed
- **THEN** no error text is shown
- **WHEN** a failure was shown and the link is clicked again and `onOpenUrl` resolves
- **THEN** the error text is gone
- **WHEN** `onOpenUrl` rejects with the string `boom` while the panel is in view mode
- **THEN** the view shows `boom`
- **WHEN** `onOpenUrl` rejects only after `Edit` was pressed, or after the panel was closed
- **THEN** no error text is shown in the edit mode, and nothing is painted for the closed panel

#### Scenario: Title and priority are plain text

- **WHEN** a card has title `[a](https://x.y)` and the panel is open in view mode
- **THEN** `div.card-detail-title` has the text `[a](https://x.y)` and contains no `a` and no `img` element

#### Scenario: Large priority survives edit and save

- **WHEN** a card has priority `1e21`, the panel is opened, `Edit` and then `Save` are pressed
- **THEN** the priority field held `1000000000000000000000`, the save succeeds, and the view shows `Priority: 1000000000000000000000`

#### Scenario: Both surfaces

- **WHEN** the panel entry and the page entry each paint a board and the user opens card `a`, presses `Edit`, changes the title, and presses `Save` on each
- **THEN** both surfaces behave identically and each wrote the stored board once

### Requirement: Panel follows loads

Every `renderBoard` call, whether it comes from a load or from the result of a create, edit, move, comment, or user-label command, MUST keep the open panel with its mode, edit drafts, comment and name drafts, errors, and busy flags (`busy`, `commentBusy`, `nameBusy`), except for four rules:
1. the success path of `Save` sets the panel to view mode as described in `Detail panel`;
2. the success path of `Send` (same `detailId`) resets `commentBusy`, `commentDraft`, and `commentError`;
3. the success path of `Save name` (same `detailId`) resets `nameBusy`, `nameEditing`, `nameDraft`, and `nameError`;
4. painting view mode when the name form is not shown (which implies `nameBusy` is false) resets `nameDraft` to `''` and `nameError` to `undefined`.

View mode MUST show the values, comments, and `userLabel` of the board painted last. When the loaded board has no card with the panel's `cardId`, the panel MUST close. A load error, whether an `Error` or another value, MUST close the panel and drop all of its drafts, errors, and busy flags.

#### Scenario: Load keeps the edit

- **WHEN** the panel is in edit mode with a draft title and a load paints the same board
- **THEN** the panel is still in edit mode with that draft

#### Scenario: Create result keeps the edit

- **WHEN** the panel is in edit mode with a draft title and the create form creates a card
- **THEN** the panel is still in edit mode with that draft, and the new card is on the board

#### Scenario: Edit result keeps the create form

- **WHEN** the create form is open with a draft and the panel save succeeds
- **THEN** the create form is still open with its draft

#### Scenario: Load refreshes the view

- **WHEN** the panel is in view mode and a load paints a board in which that card has another title
- **THEN** the view shows the new title

#### Scenario: Load removes the card

- **WHEN** a load paints a board without the card of the open panel
- **THEN** no panel exists

#### Scenario: Load error closes the panel

- **WHEN** the panel is open and a load rejects with an `Error`, and in another run with a non-`Error`
- **THEN** no panel exists after each, and a later successful load does not bring it back
