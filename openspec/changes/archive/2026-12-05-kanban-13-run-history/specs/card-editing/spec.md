# card-editing Specification

## MODIFIED Requirements

### Requirement: Detail panel

A card node `div.board-card` MUST have `role="button"` and `tabindex="0"`. A click, the `Enter` key, or the space key on it MUST be the same action and the space key MUST call `preventDefault`. The key listener MUST act only when the event target is the card node itself, and it MUST compare `event.key` with `Enter` and with a single space. The action MUST do nothing when an open panel (whether for that card or another card) is in edit mode, when an already-open view-mode panel for that card has `holdsDrafts(state, detail)` true or `assigneeSessionId === undefined`, or when another card's open view-mode panel has `holdsDrafts(state, detail)` true (`detail.commentDraft !== ''`, `detail.commentBusy`, `detail.nameBusy`, `detail.nameEditing`, `detail.assigneeBusy !== null`, `detail.dependencyBusy !== null`, `detail.sessionBusy !== null`, `detail.reviewBusy !== null`, `detail.reviewPrompt !== undefined`, `detail.completePrompt !== undefined`, or `isNameFormShown(state.userLabel, detail)` and `detail.nameDraft !== ''`, per `Comment feed and composer UI`, item 3), so that unsaved drafts and in-flight operations are never dropped by a card press. When a view-mode detail panel for that exact `cardId` is already open (`open !== null && open.cardId === cardId && open.mode === 'view'`), `!holdsDrafts(state, open)`, and the painted card has `assigneeSessionId !== undefined`, the press MUST invoke `submitOpenSession()` (`handlers.onOpenCardSession(cardId)`). `detail.busy` MUST mean only that the edit save is in flight and implies edit mode; `commentBusy`, `nameBusy`, `assigneeBusy`, `dependencyBusy`, `sessionBusy`, and `reviewBusy` MUST be separate flags. Otherwise the action MUST replace the open panel by a new `section.card-detail` with `data-card-id` in view mode and a `detailId` from a renderer counter that rises by one for each new panel. The renderer MUST keep at most one panel and MUST append it as the last child of `#root` (after `.board-columns`, and after a root-level `section.card-move` when one is mounted). The panel MUST stay open as long as `detail.cardId` exists in `state.tasks`, even when active filters hide that card from `.board-columns` (including when `showArchived` is off and the card is in `archived`). Editing MUST NOT clear active board filters. The panel and the create form MUST be independent: opening one MUST NOT change the other, and a busy panel MUST NOT block the create form.

View mode MUST show a `div.card-detail-title` with the stored title, a `div.card-detail-priority` with `Priority: <n>` (`<n>` from `formatPriority`) or `Priority: none`, `section.card-assignee` after `div.card-detail-priority`, conditional `section.card-session` immediately after `section.card-assignee` (when `card.columnId === 'ready' || card.assigneeSessionId !== undefined || detail.sessionError !== undefined || detail.sessionWarning !== undefined`, omitted otherwise), a `div.card-detail-description` with `renderMarkdown` of the stored description of the card in the painted state after `section.card-session` (or `section.card-assignee` when `section.card-session` is omitted), `section.card-review` after `div.card-detail-description` (always mounted in view mode), `section.card-runs` after `section.card-review` and before `section.card-dependencies` (omitted in edit; lists `runAttempts` oldest→newest per `run-history`), `section.card-dependencies` after `section.card-runs`, a `div.card-detail-error` with the error text when there is an error, `div.card-detail-actions` with the buttons `Edit` and `Close`, `div.card-detail-move` with the `@openchamber/sdk/ui` `mountSelect` (`label: 'Move to'`, `placeholder: 'Choose column'`, options for all other columns in `BOARD_COLUMNS` including `'Archived'`), `section.card-comments` after `div.card-detail-move`, and `section.card-events` (per `board-persistence`) as the last child immediately after `section.card-comments`. Inside `section.card-review`: a `.card-review-row` with button label `Request review` when `columnId === 'running'`, or `Request changes` when `columnId === 'review'`, otherwise no button; when `reviewSummary` is set, a `.card-review-summary` with verbatim `textContent`; when `reviewReturnReason` is set, a `.card-review-return-reason` with verbatim `textContent`; when `detail.reviewPrompt` is set, a `div.card-review-prompt` with title `Request review` or `Request changes`, textarea `.card-review-prompt-text`, Confirm and Cancel, and `.card-review-prompt-error` for errors. When `detail.completePrompt` is set, `div.card-complete-prompt` MUST mount per `run-history` (title `Complete card`, summary textarea, three optional handoff fields, Confirm/Cancel, error node). Run and complete prompt controls MUST be excluded from generic base-control counts. Review controls MUST be excluded from generic base-control counts like session/deps/comments. The title, priority, and error elements MUST be filled with `textContent`, not with `mountText`, so that no link or image is mounted from them. A link in the description MUST open through `handlers.onOpenUrl(url)`: the renderer MUST clear the error (repainting when an error was shown), call the handler, and when the promise rejects and the open panel still has the same `detailId` and is in view mode set the error to `error.message` (`String(reason)` for a non-`Error`) and repaint; a result for another panel, no panel, or a panel in edit mode MUST be ignored.

`Edit` MUST do nothing when the mode is not view; otherwise it MUST fill the edit drafts from the stored card (the priority draft is the empty string when the card has no priority, else `formatPriority(priority)`), clear `detail.error` (leaving `commentError`, `nameError`, `assigneeError`, `dependencyError`, `sessionError`, `sessionWarning`, and review prompt state, and `completePrompt` intact), and switch to edit mode while preserving comment and name drafts and the comment, name, assignee, dependency, session, and review errors, warnings, and busy flags (assignee, dependencies, and session have no draft), and focusing the first input inside `section.card-detail`. Edit mode MUST show three fields labeled `Title`, `Description` (multiline, with `rows` equal to the named constant `DESCRIPTION_ROWS`, whose value is 8), and `Priority`, a `div.card-detail-error` with the error text when there is an error, and a `div.card-detail-actions` with the buttons `Save` and `Cancel`, and MUST paint neither `section.card-assignee`, `section.card-session`, `section.card-review`, `section.card-runs`, `section.card-dependencies`, `div.card-detail-move`, `section.card-comments`, nor `section.card-events`. The edit fields MUST be disabled and `Save` MUST be `loading` and `Cancel` disabled while `detail.busy` is true. Field `onChange` handlers MUST store the draft and MUST NOT repaint. `Save` MUST do nothing when `detail.busy` or when the mode is not edit; otherwise it MUST set `detail.busy`, clear the error, repaint, and call `handlers.onUpdateCard(cardId, drafts)`. When that promise resolves and the open panel still has the same `detailId`, the renderer MUST set `detail.busy` to false, the mode to view, and the error to none, and call `renderBoard(next, handlers)` (still preserving `sessionBusy`, `sessionError`, `sessionWarning`, and review prompt/busy). When it rejects and the open panel still has the same `detailId`, the renderer MUST set `detail.busy` to false and the error to `error.message` (`String(reason)` for a non-`Error`) and repaint in edit mode with the drafts kept. When the panel is gone or has another `detailId`, the result MUST be ignored: nothing is painted and the saved card stays in the service document. `Cancel` MUST do nothing when `detail.busy` or when the mode is not edit; otherwise it MUST drop the edit drafts and the edit error and return to view mode. `Close` MUST close the panel, drop all drafts, errors, warnings, and busy flags (`assigneeBusy`, `assigneeError`, `dependencyBusy`, `dependencyError`, `sessionBusy`, `sessionError`, `sessionWarning`, `reviewBusy`, `reviewPrompt`, and `completePrompt` included), and return focus to the card node when still mounted. Pressing `Escape` outside `section.board-filters` (when no `.oc-sdk-popup` is open) MUST close an open complete prompt first, then an open review prompt, otherwise an open move prompt, otherwise an open create form, otherwise an open detail panel—except when `detail.mode === 'edit'` or `holdsDrafts(state, detail)` is true (so `completePrompt`, `dependencyBusy !== null`, `sessionBusy !== null`, and `reviewBusy !== null` keep the panel open on `Escape`, whereas `dependencyError`, `sessionError`, or `sessionWarning` alone MUST NOT block `Escape` from closing the panel). Filter/card repaints (`paint()`) keep existing focus untouched on filter controls and card detail. Note that `onStartCardSession` runs `host.startSession` outside `tail` between its Phase-1 pre-flight and Phase-3 `applyAndSave` commit per `session-start`.

#### Scenario: Open and close

- **WHEN** the user clicks the card `a`
- **THEN** one `section.card-detail` with `data-card-id` `a` exists as the last child of `#root` after `.board-columns` (and after any root `section.card-move`), in view mode with `Edit`, `Close`, `section.card-review`, optional `section.card-runs`, and trailing `section.card-events`
- **WHEN** the user presses `Close`
- **THEN** no panel exists

#### Scenario: Keyboard opens the panel

- **WHEN** `Enter` or the space key is pressed on a focused card
- **THEN** the panel opens as for a click, and the space key calls `preventDefault`

#### Scenario: Keyboard acts only on the card

- **WHEN** a `keydown` with key `Enter` is dispatched on a descendant of the card node, and then a `keydown` with key `a` on the card node
- **THEN** no panel opens

#### Scenario: Open panel and edit-mode panel ignore card presses

- **WHEN** the panel of card `a` (without `assigneeSessionId`) is open in view mode and card `a` is clicked
- **THEN** the panel and its state are unchanged
- **WHEN** the panel of card `a` (with `assigneeSessionId: 'ses-1'`) is open in view mode without drafts/busy flags and card `a` is clicked or pressed via `Enter` / space
- **THEN** `onOpenCardSession('a')` is called once
- **WHEN** the panel of `a` is in edit mode with a draft, or has `detail.busy` true (edit save in flight), and either card `a` or card `b` is clicked
- **THEN** the panel stays on card `a` in edit mode with its draft

#### Scenario: Another card replaces a view panel

- **WHEN** the panel of `a` is open in view mode with no unsent drafts and card `b` is clicked
- **THEN** one panel exists for `b` in view mode

#### Scenario: View content

- **WHEN** a card has title `T`, description `**bold**`, and priority `2`
- **THEN** the view shows `T`, `Priority: 2`, and a `strong` element with `bold` inside `div.card-detail-description`
- **WHEN** the card has no priority
- **THEN** the view shows `Priority: none`

#### Scenario: Review section shows lifecycle text

- **WHEN** a card has `reviewSummary` and/or `reviewReturnReason` set
- **THEN** `.card-review-summary` / `.card-review-return-reason` show the verbatim values and absent keys omit those nodes

#### Scenario: Review buttons follow column

- **WHEN** a card is `running`, `review`, or another column
- **THEN** `section.card-review` shows `Request review`, `Request changes`, or no button respectively

#### Scenario: Review section does not alter allowed controls

- **WHEN** the detail panel is inspected in view and edit mode
- **THEN** review controls live only under `section.card-review`, edit mode omits `section.card-review`, and base Edit/Close/Move counts exclude review controls

#### Scenario: Edit fills the drafts

- **WHEN** `Edit` is pressed for a card with priority `2` and for a card without a priority
- **THEN** the title field holds the stored title, the description field holds the stored description, and the priority field holds `2` and the empty string

#### Scenario: Save succeeds

- **WHEN** the user edits title, description, and priority text and presses `Save`
- **THEN** the panel is in view mode with the new values, the board shows the new title and order, `section.card-events` displays the `card.updated` entry, and `POST /v1/apply` persisted board and events once

#### Scenario: Save fails

- **WHEN** the title is blank and `Save` is pressed
- **THEN** the panel stays in edit mode with the drafts, shows `Card title is required` in `div.card-detail-error`, and `Save` is not `loading`
- **WHEN** the priority text is `abc`
- **THEN** it shows `Priority must be an integer`
- **WHEN** `onUpdateCard` rejects with the string `boom`
- **THEN** it shows `boom`

#### Scenario: Cancel returns the old text

- **WHEN** the user changes the title in edit mode and presses `Cancel`
- **THEN** the view shows the previous stored title, no edit input exists inside `section.card-detail` outside `section.card-comments` (and `section.board-filters` keeps its filter Search input outside `section.card-detail`), and guest `storage.set` is not called for `kanban-flow.board` or `kanban-flow.events`

#### Scenario: Edit clears an old error

- **WHEN** a failed save showed an error, `Cancel` was pressed, and `Edit` was pressed again
- **THEN** no error text is shown

#### Scenario: Busy panel

- **WHEN** `Save` was pressed and `onUpdateCard` has not settled
- **THEN** the edit fields are disabled, `Save` is `loading`, `Cancel` is disabled, a second `Save` press does not call the handler again, and the create form `+` buttons still work

#### Scenario: Result after the panel is gone

- **WHEN** `Save` was pressed, a load error closed the panel, and `onUpdateCard` then resolves or rejects
- **THEN** nothing is painted by that result and the card stays saved in the service document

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
- **THEN** the priority field held `1000000000000000000000`, the save succeeds via `POST /v1/apply`, and the view shows `Priority: 1000000000000000000000`

#### Scenario: Both surfaces

- **WHEN** the panel entry and the page entry each paint a board and the user opens card `a`, presses `Edit`, changes the title, and presses `Save` on each
- **THEN** both surfaces behave identically and each persists the updated board and `card.updated` event through the service apply path
#### Scenario: Section mount order includes card-runs before dependencies

- **WHEN** a card with `runAttempts` opens in view mode
- **THEN** `section.card-runs` appears after `section.card-review` and immediately before `section.card-dependencies`, and edit mode omits `section.card-runs`

#### Scenario: Complete prompt in-flight disables competing drag and Move-to

- **WHEN** `detail.completePrompt` is open and Confirm was pressed while `onCompleteCard` is pending
- **THEN** Confirm is disabled, drag/Move-to for `done` do not start a second complete, and failure leaves the prompt with error text

#### Scenario: Escape closes complete prompt before review prompt

- **WHEN** `detail.completePrompt` is set and `Escape` is dispatched outside filters with no popup
- **THEN** `completePrompt` clears without closing the whole panel unless no other holds apply

