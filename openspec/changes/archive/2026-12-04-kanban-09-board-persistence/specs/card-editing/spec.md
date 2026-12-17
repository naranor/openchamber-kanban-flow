## MODIFIED Requirements

### Requirement: Edit command

`handlers.onUpdateCard(cardId, input)` with `input = { title, description, priorityText }` MUST return a promise of `BoardState`. It MUST run, in order: `loadBoard(BOARD_STORAGE_KEY)` on the host stored by the latest ready call; `applyBoardCommand(board, { type: 'updateCard', input: { id: cardId, title, description, priorityText, nowIso: deps.nowIso() } })` (emitting `card.updated` with canonical `changedFields` when changed, or omitting `changedFields` when unchanged); the shared persist step, which calls `saveBoard(BOARD_STORAGE_KEY, outcome.board, outcome.events.length === 0 ? undefined : { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: outcome.events })`. After `saveBoard` resolves, when `host === latestHost` it MUST increase the load token by one and call `renderer.setEvents(nextEvents)` (when `nextEvents !== undefined`); in every case it MUST resolve `outcome.board`. Every throw MUST reject with that same error (or the composite rollback error defined in `board-persistence` if rollback itself fails) and MUST NOT change the load token or update `renderer.setEvents`. All commands MUST share one function that reads, applies, saves, bumps the token, and refreshes renderer events, and `src/ui/boardReady.ts` MUST contain exactly one `saveBoard(` call. Both commands MUST reject with `Host is not ready` when no ready call has set the host at the moment they start reading (a guard that the public API cannot reach, because handlers reach the renderer only after a ready call; it has no scenario). Within one surface the commands MUST run one at a time in call order: a command MUST start reading only after every earlier command has resolved or rejected, and a rejection MUST NOT stop later commands. `handlers.onOpenUrl(url)` MUST return a promise that calls `host.openUrl(url)` on the host stored by the latest ready call, and MUST reject with `Host is not ready` when there is none. It MUST NOT use the command queue and MUST NOT write storage.

#### Scenario: Edit writes once

- **WHEN** storage holds a board with card `a` and `onUpdateCard('a', { title: 'New', description: 'D', priorityText: '2' })` runs with a clock returning `2026-12-04T05:00:00.000Z`
- **THEN** `saveBoard` runs once, writing `kanban-flow.events` with `{ kind: 'card.updated', cardId: 'a', changedFields: ['title', 'description', 'priority'], timestamp: '2026-12-04T05:00:00.000Z' }` and `kanban-flow.board` with the updated card `a`, updates `renderer.setEvents`, and resolves that board

#### Scenario: Edit failures do not write

- **WHEN** the read rejects with an error `e`, or the title is blank, or the card id is missing, or the priority text is `x`
- **THEN** `onUpdateCard` rejects with that error, `storage.set` is not called, and the load token is unchanged

#### Scenario: Write failure

- **WHEN** `storage.set` rejects with an error `e` on `kanban-flow.events` or on `kanban-flow.board` (rolling back `kanban-flow.events`)
- **THEN** `onUpdateCard` rejects with `e`, `kanban-flow.events` returns to its prior state, and the load token is unchanged

#### Scenario: Oversize edit

- **WHEN** the updated board serializes to more than 65536 UTF-8 bytes
- **THEN** `onUpdateCard` rejects with `Board is too large for host storage: <bytes> bytes, limit 65536` and `storage.set` is not called

#### Scenario: Event log oversize

- **WHEN** `kanban-flow.events` plus the appended `card.updated` event exceeds 65536 UTF-8 bytes
- **THEN** `onUpdateCard` rejects with `Event log is too large for host storage: <bytes> bytes, limit 65536`, `storage.set` is not called on either key, and the load token is unchanged

#### Scenario: Earlier load does not overwrite an edit

- **WHEN** a load starts, then `onUpdateCard` succeeds, then the earlier load settles with the old board
- **THEN** the painted board still shows the edited card

#### Scenario: Commands run one at a time

- **WHEN** `onCreateCard('todo', 'c')` and then `onUpdateCard('a', ...)` are called before either settles
- **THEN** the second reads only after the first has saved, and the stored board and event log contain both commands' results
- **WHEN** the first of two such commands rejects
- **THEN** the second still runs

#### Scenario: Card deleted elsewhere

- **WHEN** card `a` is not in storage any more and `onUpdateCard('a', ...)` runs
- **THEN** it rejects with `Card not found: a` and `storage.set` is not called

#### Scenario: Edit without a change still saves

- **WHEN** `onUpdateCard` runs with the stored title, description, and priority text of a card
- **THEN** `saveBoard` appends `{ kind: 'card.updated', cardId, timestamp }` (without `changedFields`) to `kanban-flow.events` and saves `kanban-flow.board` with `updatedAtIso` equal to the clock value

#### Scenario: Open URL goes to the host

- **WHEN** a ready call set host `h` and `onOpenUrl('https://x.y')` runs
- **THEN** `h.openUrl` is called once with `https://x.y` and no storage method is called

#### Scenario: Open URL is not queued

- **WHEN** a create command is waiting on a slow `storage.set`, host `h2` is set by a second ready call, and `onOpenUrl('https://x.y')` runs
- **THEN** `h2.openUrl` is called at once with `https://x.y` and the create is still pending

#### Scenario: One save site

- **WHEN** `src/ui/boardReady.ts` is read
- **THEN** it contains exactly one `saveBoard(`

### Requirement: Detail panel

A card node `div.board-card` MUST have `role="button"` and `tabindex="0"`. A click, the `Enter` key, or the space key on it MUST be the same action and the space key MUST call `preventDefault`. The key listener MUST act only when the event target is the card node itself, and it MUST compare `event.key` with `Enter` and with a single space. The action MUST do nothing when a panel for that card is already open, when the open panel is in edit mode, or when `holdsDrafts(state, detail)` is true (`detail.commentDraft !== ''`, `detail.commentBusy`, `detail.nameBusy`, `detail.nameEditing`, `detail.assigneeBusy !== null`, `detail.dependencyBusy !== null`, or `isNameFormShown(state.userLabel, detail)` and `detail.nameDraft !== ''`, per `Comment feed and composer UI`, item 3), so that unsaved drafts and in-flight operations are never dropped by a card press. `detail.busy` MUST mean only that the edit save is in flight and implies edit mode; `commentBusy`, `nameBusy`, `assigneeBusy`, and `dependencyBusy` MUST be separate flags. Otherwise the action MUST replace the open panel by a new `section.card-detail` with `data-card-id` in view mode and a `detailId` from a renderer counter that rises by one for each new panel. The renderer MUST keep at most one panel and MUST append it as the last child of `#root` (after `.board-columns`, and after a root-level `section.card-move` when one is mounted). The panel MUST stay open as long as `detail.cardId` exists in `state.tasks`, even when active filters hide that card from `.board-columns` (including when `showArchived` is off and the card is in `archived`). Editing MUST NOT clear active board filters. The panel and the create form MUST be independent: opening one MUST NOT change the other, and a busy panel MUST NOT block the create form. View mode MUST show a `div.card-detail-title` with the stored title, a `div.card-detail-priority` with `Priority: <n>` (`<n>` from `formatPriority`) or `Priority: none`, `section.card-assignee` after `div.card-detail-priority`, a `div.card-detail-description` with `renderMarkdown` of the stored description of the card in the painted state after `section.card-assignee`, `section.card-dependencies` after `div.card-detail-description`, a `div.card-detail-error` with the error text when there is an error, `div.card-detail-actions` with the buttons `Edit` and `Close`, `div.card-detail-move` with the `@openchamber/sdk/ui` `mountSelect` (`label: 'Move to'`, `placeholder: 'Choose column'`, options for all other columns in `BOARD_COLUMNS` including `'Archived'`), `section.card-comments` after `div.card-detail-move`, and `section.card-events` (per `board-persistence`) as the last child immediately after `section.card-comments`. The title, priority, and error elements MUST be filled with `textContent`, not with `mountText`, so that no link or image is mounted from them. A link in the description MUST open through `handlers.onOpenUrl(url)`: the renderer MUST clear the error (repainting when an error was shown), call the handler, and when the promise rejects and the open panel still has the same `detailId` and is in view mode set the error to `error.message` (`String(reason)` for a non-`Error`) and repaint; a result for another panel, no panel, or a panel in edit mode MUST be ignored. `Edit` MUST do nothing when the mode is not view; otherwise it MUST fill the edit drafts from the stored card (the priority draft is the empty string when the card has no priority, else `formatPriority(priority)`), clear `detail.error` (leaving `commentError`, `nameError`, `assigneeError`, and `dependencyError` intact), and switch to edit mode while preserving comment and name drafts and the comment, name, assignee, and dependency errors and busy flags (assignee and dependencies have no draft), and focusing the first input inside `section.card-detail`. Edit mode MUST show three fields labeled `Title`, `Description` (multiline, with `rows` equal to the named constant `DESCRIPTION_ROWS`, whose value is 8), and `Priority`, a `div.card-detail-error` with the error text when there is an error, and a `div.card-detail-actions` with the buttons `Save` and `Cancel`, and MUST paint neither `section.card-assignee`, `section.card-dependencies`, `div.card-detail-move`, `section.card-comments`, nor `section.card-events`. The edit fields MUST be disabled and `Save` MUST be `loading` and `Cancel` disabled while `detail.busy` is true. Field `onChange` handlers MUST store the draft and MUST NOT repaint. `Save` MUST do nothing when `detail.busy` or when the mode is not edit; otherwise it MUST set `detail.busy`, clear the error, repaint, and call `handlers.onUpdateCard(cardId, drafts)`. When that promise resolves and the open panel still has the same `detailId`, the renderer MUST set `detail.busy` to false, the mode to view, and the error to none, and call `renderBoard(next, handlers)`. When it rejects and the open panel still has the same `detailId`, the renderer MUST set `detail.busy` to false and the error to `error.message` (`String(reason)` for a non-`Error`) and repaint in edit mode with the drafts kept. When the panel is gone or has another `detailId`, the result MUST be ignored: nothing is painted and the saved card stays in storage. `Cancel` MUST do nothing when `detail.busy` or when the mode is not edit; otherwise it MUST drop the edit drafts and the edit error and return to view mode. `Close` MUST close the panel, drop all drafts, errors, and busy flags (`assigneeBusy`, `assigneeError`, `dependencyBusy`, and `dependencyError` included), and return focus to the card node when still mounted. Pressing `Escape` outside `section.board-filters` (when no `.oc-sdk-popup` is open) MUST close an open move prompt first, otherwise an open create form, otherwise an open detail panel—except when `detail.mode === 'edit'` or `holdsDrafts(state, detail)` is true (so `dependencyBusy !== null` keeps the panel open on `Escape`, whereas `dependencyError` alone MUST NOT block `Escape` from closing the panel). Filter/card repaints (`paint()`) keep existing focus untouched on filter controls and card detail.

#### Scenario: Open and close

- **WHEN** the user clicks the card `a`
- **THEN** one `section.card-detail` with `data-card-id` `a` exists as the last child of `#root` after `.board-columns` (and after any root `section.card-move`), in view mode with `Edit`, `Close`, and trailing `section.card-events`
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
- **THEN** the panel is in view mode with the new values, the board shows the new title and order, `section.card-events` displays the `card.updated` entry, and `saveBoard` wrote both keys

#### Scenario: Save fails

- **WHEN** the title is blank and `Save` is pressed
- **THEN** the panel stays in edit mode with the drafts, shows `Card title is required` in `div.card-detail-error`, and `Save` is not `loading`
- **WHEN** the priority text is `abc`
- **THEN** it shows `Priority must be an integer`
- **WHEN** `onUpdateCard` rejects with the string `boom`
- **THEN** it shows `boom`

#### Scenario: Cancel returns the old text

- **WHEN** the user changes the title in edit mode and presses `Cancel`
- **THEN** the view shows the previous stored title, no edit input exists inside `section.card-detail` outside `section.card-comments` (and `section.board-filters` keeps its filter Search input outside `section.card-detail`), and `storage.set` is not called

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
- **THEN** both surfaces behave identically and each writes the updated board and `card.updated` event

### Requirement: Panel follows loads

Every `renderBoard` call, whether it comes from a load or from the result of a create, edit, move, comment, user-label, assign, unassign, board-filter, link-parent, or unlink-parent command, MUST keep the open panel with its mode, edit drafts, comment and name drafts, errors (`assigneeError` and `dependencyError` included), and busy flags (`busy`, `commentBusy`, `nameBusy`, `assigneeBusy`, `dependencyBusy`), except for six rules:
1. the success path of `Save` sets the panel to view mode as described in `Detail panel`;
2. the success path of `Send` (same `detailId`) resets `commentBusy`, `commentDraft`, and `commentError`;
3. the success path of `Save name` (same `detailId`) resets `nameBusy`, `nameEditing`, `nameDraft`, and `nameError`;
4. painting view mode when the name form is not shown (which implies `nameBusy` is false) resets `nameDraft` to `''` and `nameError` to `undefined`;
5. the success path of picking a project or pressing `Unassign` (same `detailId`) resets `assigneeBusy` to `null` and `assigneeError` to `undefined`;
6. the success path of linking a parent or pressing `Remove` (same `detailId`) resets `dependencyBusy` to `null` and `dependencyError` to `undefined`.

View mode MUST show the values, `assigneeProjectId`, `parentIds`, children, comments, `userLabel`, and `section.card-events` (from `this.events`, updated via `setEvents` on ready loads and logged commands) of the state painted last. When `detail.cardId` exists in `state.tasks` (even if hidden by active filters or moved to `archived` while `showArchived` is off), the panel MUST remain open. When the loaded board has no card with `detail.cardId` in `state.tasks`, the panel MUST close. A load error, whether an `Error` or another value, MUST close the panel and drop all of its drafts, errors, and busy flags while keeping `this.events` preserved until the next load replaces it.

#### Scenario: Load keeps the edit

- **WHEN** the panel is in edit mode with a draft title and a load (or board-filter / dependency command result) paints the board
- **THEN** the panel is still in edit mode with that draft

#### Scenario: Create result keeps the edit

- **WHEN** the panel is in edit mode with a draft title and the create form creates a card
- **THEN** the panel is still in edit mode with that draft, and the new card is on the board

#### Scenario: Edit result keeps the create form

- **WHEN** the create form is open with a draft and the panel save succeeds
- **THEN** the create form is still open with its draft

#### Scenario: Load refreshes the view

- **WHEN** the panel is in view mode and a load paints a board in which that card has another title (and updated events via `setEvents`)
- **THEN** the view shows the new title and the refreshed `section.card-events`

#### Scenario: Load removes the card

- **WHEN** a load paints a board without the card of the open panel in `state.tasks`
- **THEN** no panel exists
- **WHEN** a filter or `onMoveCard(..., 'archived')` hides the open card from `.board-columns` while `cardId` stays in `state.tasks`
- **THEN** `section.card-detail` stays open

#### Scenario: Load error closes the panel

- **WHEN** the panel is open and a load rejects with an `Error`, and in another run with a non-`Error`
- **THEN** no panel exists after each, and a later successful load does not bring it back

#### Scenario: Load keeps assignee busy and error

- **WHEN** `assigneeBusy` is `'assign'` and a load paints the same board
- **THEN** the panel keeps `assigneeBusy` and the trigger stays disabled
- **WHEN** `assigneeError` is shown and a create result is painted
- **THEN** `div.card-assignee-error` is still shown
- **WHEN** a load paints a board without the card, or a load error occurs
- **THEN** the panel closes and reopening the card shows neither `assigneeBusy` nor `assigneeError`

#### Scenario: Load keeps dependency busy and error

- **WHEN** `dependencyBusy` is non-null and a load paints the same board, or `dependencyError` is shown and a create result is painted
- **THEN** the panel keeps `dependencyBusy` (trigger/Remove disabled) and `div.card-dependencies-error`, and card removal or load error drops both

#### Scenario: Escape holds panel on dependencyBusy and closes on dependencyError alone

- **WHEN** `dependencyBusy` is non-null and `Escape` is dispatched outside `section.board-filters` with no open `.oc-sdk-popup`
- **THEN** `section.card-detail` stays open
- **WHEN** `dependencyBusy` is `null`, `dependencyError` is shown (with no other held drafts/busy flags), and `Escape` is dispatched outside `section.board-filters`
- **THEN** `section.card-detail` closes
