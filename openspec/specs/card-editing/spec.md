# card-editing Specification

## Purpose

A person edits title, description, priority, tenant, and optional runtime pin (skills / model / modelProvider) in detail; absent pin keys preserve prior values; clear model clears provider.

## Requirements

### Requirement: Priority parsing

The domain MUST export `parsePriority(text)`. It MUST trim `text`. An empty result MUST give `undefined`. A trimmed text that does not match `^-?\d+$` MUST throw `Priority must be an integer`. A text that matches and whose `Number(trimmed)` is not an integer MUST throw the same message. Every other text MUST give that number, with `-0` turned into `0`. The function MUST NOT impose a range limit. The domain MUST also export `formatPriority(priority)` that returns the decimal digits of an integer number without exponent notation (`BigInt(priority).toString()`), so that `parsePriority(formatPriority(n))` returns `n` for every stored priority.

#### Scenario: Empty means no priority

- **WHEN** the text is `""`, `"   "`, or a tab
- **THEN** `parsePriority` returns `undefined`

#### Scenario: Integers

- **WHEN** the text is `"3"`, `" -2 "`, `"0"`, `"-0"`, or `"007"`
- **THEN** `parsePriority` returns `3`, `-2`, `0`, `0` (and `Object.is(result, 0)` holds for `"-0"`), and `7`

#### Scenario: Large priority round trip

- **WHEN** the text is `"1000000000000000000000"`
- **THEN** `parsePriority` returns `1e21`, `formatPriority(1e21)` is `"1000000000000000000000"`, and `parsePriority(formatPriority(1e21))` returns `1e21`

#### Scenario: Not an integer

- **WHEN** the text is `"+1"`, `"1.0"`, `"1e3"`, `"abc"`, `"1 2"`, or `"0x10"`
- **THEN** `parsePriority` throws `Priority must be an integer`

#### Scenario: Digits that cannot convert

- **WHEN** the text is `"9"` repeated 400 times
- **THEN** `parsePriority` throws `Priority must be an integer`

### Requirement: Domain function updateCard

The domain MUST export `updateCard(board, input)` with `input = { id, title, description, priorityText, nowIso }`, all strings. The checks MUST run in this order: if `title.trim()` is empty it MUST throw `Card title is required`; if no task has `id` it MUST throw `Card not found: <id>`; if `parsePriority(priorityText)` throws it MUST throw `Priority must be an integer`. It MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }` (preserving `board.userLabel` and `board.filters` when defined, and omitting them when absent) where in `tasks` only the task with `id` is replaced, at the same index, by `{ ...old, title: title.trim(), description, updatedAtIso: nowIso }` with `priority` replaced by the parsed value when defined or removed from the copy when empty, keeping every other key of `old` (`comments` as the same array reference, and any unknown or future slice keys). The `description` MUST be stored as given. `columnId` and `createdAtIso` MUST be kept from the old card. A card that had a priority and gets an empty priority text MUST lose only the `priority` key. Every other task MUST be the same object. The input board MUST NOT be mutated, also when it throws.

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

- **WHEN** `updateCard` runs on a board with `userLabel` `'Ann'` and `filters` `{ search: 'x' }`
- **THEN** the returned board has `userLabel` `'Ann'` and `filters` `{ search: 'x' }`

### Requirement: Edit command

`handlers.onUpdateCard(cardId, input)` with `input = { title, description, priorityText }` MUST return a promise of `BoardState`. It MUST run, in order behind `applyAndSave`: `POST /v1/apply` with wire `{ type: 'updateCard', input: { id: cardId, title, description, priorityText } }` (no guest `nowIso`; service injects `nowIso`), applying `applyBoardCommand` semantics (emitting `card.updated` with canonical `changedFields` when changed, or omitting `changedFields` when unchanged). After apply resolves, when `host === latestHost` it MUST increase the load token by one and call `renderer.setEvents(nextEvents)` when the response supplies events; in every case it MUST resolve `outcome.board`. Every throw MUST reject with that same error and MUST NOT change the load token or update `renderer.setEvents`. All commands MUST share `applyAndSave` with **zero** `saveBoard(` call sites in `src/ui/boardReady.ts`. Both commands MUST reject with `Host is not ready` when no ready call has set the host at the moment they start (a guard that the public API cannot reach, because handlers reach the renderer only after a ready call; it has no scenario). Within one surface the commands MUST run one at a time in call order: a command MUST start only after every earlier command has resolved or rejected, and a rejection MUST NOT stop later commands. `handlers.onOpenUrl(url)` MUST return a promise that calls `host.openUrl(url)` on the host stored by the latest ready call, and MUST reject with `Host is not ready` when there is none. It MUST NOT use the command queue and MUST NOT write storage or service board state.

#### Scenario: Edit writes once

- **WHEN** the service document holds a board with card `a` and `onUpdateCard('a', { title: 'New', description: 'D', priorityText: '2' })` runs with service-injected clock `2026-12-04T05:00:00.000Z`
- **THEN** `POST /v1/apply` runs once, the document events gain `{ kind: 'card.updated', cardId: 'a', changedFields: ['title', 'description', 'priority'], timestamp: '2026-12-04T05:00:00.000Z' }` and board state with the updated card `a`, updates `renderer.setEvents`, and resolves that board

#### Scenario: Edit failures do not write

- **WHEN** the apply path rejects with an error `e`, or the title is blank, or the card id is missing, or the priority text is `x`
- **THEN** `onUpdateCard` rejects with that error, no successful apply mutation occurs, and the load token is unchanged

#### Scenario: Write failure

- **WHEN** `POST /v1/apply` rejects with an error `e`
- **THEN** `onUpdateCard` rejects with `e` and the load token is unchanged

#### Scenario: Oversize edit

- **WHEN** the service rejects apply for the updated board
- **THEN** `onUpdateCard` rejects with the service error and no document mutation occurs

#### Scenario: Event log oversize

- **WHEN** `POST /v1/apply` rejects with a write failure while appending `card.updated`
- **THEN** `onUpdateCard` rejects with that service error, the document stays unchanged, and the load token is unchanged

#### Scenario: Earlier load does not overwrite an edit

- **WHEN** a load starts, then `onUpdateCard` succeeds, then the earlier load settles with the old board
- **THEN** the painted board still shows the edited card

#### Scenario: Commands run one at a time

- **WHEN** `onCreateCard('todo', 'c')` and then `onUpdateCard('a', ...)` are called before either settles
- **THEN** the second runs only after the first apply completes, and the service document contains both commands' results

#### Scenario: Card deleted elsewhere

- **WHEN** card `a` is not in the service document any more and `onUpdateCard('a', ...)` runs
- **THEN** it rejects with `Card not found: a` and no apply mutation occurs

#### Scenario: Edit without a change still saves

- **WHEN** `onUpdateCard` runs with the stored title, description, and priority text of a card
- **THEN** apply appends `{ kind: 'card.updated', cardId, timestamp }` (without `changedFields`) and persists board state with `updatedAtIso` equal to the service-injected clock value

#### Scenario: Open URL goes to the host

- **WHEN** a ready call set host `h` and `onOpenUrl('https://x.y')` runs
- **THEN** `h.openUrl` is called once with `https://x.y` and no storage or service board mutation is called

#### Scenario: Open URL is not queued

- **WHEN** a create command is waiting on a slow apply, host `h2` is set by a second ready call, and `onOpenUrl('https://x.y')` runs
- **THEN** `h2.openUrl` is called at once with `https://x.y` and the create is still pending

#### Scenario: One save site

- **WHEN** `src/ui/boardReady.ts` is read
- **THEN** it contains exactly zero `saveBoard(`

---

### Requirement: Detail panel

A card node `div.board-card` MUST have `role="button"` and `tabindex="0"`. A click, the `Enter` key, or the space key on it MUST be the same action and the space key MUST call `preventDefault`. The key listener MUST act only when the event target is the card node itself, and it MUST compare `event.key` with `Enter` and with a single space. The action MUST do nothing when an open panel (whether for that card or another card) is in edit mode, when an already-open view-mode panel for that card has `holdsDrafts(state, detail)` true or `assigneeSessionId === undefined`, or when another card's open view-mode panel has `holdsDrafts(state, detail)` true (`detail.commentDraft !== ''`, `detail.commentBusy`, `detail.nameBusy`, `detail.nameEditing`, `detail.assigneeBusy !== null`, `detail.dependencyBusy !== null`, `detail.sessionBusy !== null`, `detail.reviewBusy !== null`, `detail.reviewPrompt !== undefined`, `detail.completePrompt !== undefined`, `detail.blockPrompt !== undefined`, `detail.blockBusy`, or `isNameFormShown(state.userLabel, detail)` and `detail.nameDraft !== ''`, per `Comment feed and composer UI`, item 3), so that unsaved drafts and in-flight operations are never dropped by a card press. When a view-mode detail panel for that exact `cardId` is already open (`open !== null && open.cardId === cardId && open.mode === 'view'`), `!holdsDrafts(state, open)`, and the painted card has `assigneeSessionId !== undefined`, the press MUST invoke `submitOpenSession()` (`handlers.onOpenCardSession(cardId)`). `detail.busy` MUST mean only that the edit save is in flight and implies edit mode; `commentBusy`, `nameBusy`, `assigneeBusy`, `dependencyBusy`, `sessionBusy`, `reviewBusy`, and `blockBusy` MUST be separate flags. Otherwise the action MUST replace the open panel by a new `section.card-detail` with `data-card-id` in view mode and a `detailId` from a renderer counter that rises by one for each new panel. The renderer MUST keep at most one panel and MUST append it as the last child of `#root` (after `.board-columns`, and after a root-level `section.card-move` when one is mounted). The panel MUST stay open as long as `detail.cardId` exists in `state.tasks`, even when active filters hide that card from `.board-columns` (including when `showArchived` is off and the card is in `archived`). Editing MUST NOT clear active board filters. The panel and the create form MUST be independent: opening one MUST NOT change the other, and a busy panel MUST NOT block the create form.

View mode MUST show, in order: `div.card-detail-title` with the stored title; `div.card-detail-priority` with `Priority: <n>` (`<n>` from `formatPriority`) or `Priority: none`; `div.card-detail-description` with `renderMarkdown` of the stored description; `div.card-detail-error` when there is an error; primary `div.card-detail-actions` with `Edit`, Unblock when `columnId === 'blocked'` (immediate `onUnblockCard`, disable while in-flight; including raw-blocked cards with no memory keys), and `Close`; then `div.card-detail-move` with the `@openchamber/sdk/ui` `mountSelect` (`label: 'Move to'`, `placeholder: 'Choose column'`, options for all other columns in `BOARD_COLUMNS` including `'Archived'`). When `detail.completePrompt` is set, `div.card-complete-prompt` MUST mount inside the detail drawer per `run-history`. When `detail.blockPrompt` is set, `div.card-block-prompt` MUST mount inside the detail drawer with title for block, select `.card-block-prompt-type` (options `needs_input`, `dependency`, `capability`; default selection `needs_input`), textarea `.card-block-prompt-reason`, Confirm and Cancel, and `.card-block-prompt-error` for errors; Confirm MUST call `onBlockCard` with the selected `blockType` literal always sent on the wire. Review prompt mounts the same way when open. After prompts: `section.card-assignee`; conditional `section.card-session` (when `card.columnId === 'ready' || card.assigneeSessionId !== undefined || detail.sessionError !== undefined || detail.sessionWarning !== undefined`, omitted otherwise); `section.card-schedule`; triage controls when `columnId === 'triage'`; `details.card-agent-settings` (summary «Agent settings») when agent/goal/PR fields exist; `section.card-review` when applicable; `section.card-runs` before `section.card-block` when any of `blockReason`, `blockType`, `blockRetryCount`, or `blockedFromReview` is set; `section.card-dependencies`; attachments; `section.card-comments`; and `section.card-events` (per `board-persistence`) as the last child. Run, complete, and block prompt controls MUST be excluded from generic base-control counts. Review controls MUST be excluded from generic base-control counts like session/deps/comments. The title, priority, and error elements MUST be filled with `textContent`, not with `mountText`, so that no link or image is mounted from them. A link in the description MUST open through `handlers.onOpenUrl(url)`: the renderer MUST clear the error (repainting when an error was shown), call the handler, and when the promise rejects and the open panel still has the same `detailId` and is in view mode set the error to `error.message` (`String(reason)` for a non-`Error`) and repaint; a result for another panel, no panel, or a panel in edit mode MUST be ignored.

`Edit` MUST do nothing when the mode is not view; otherwise it MUST fill the edit drafts from the stored card (the priority draft is the empty string when the card has no priority, else `formatPriority(priority)`), clear `detail.error` (leaving `commentError`, `nameError`, `assigneeError`, `dependencyError`, `sessionError`, `sessionWarning`, and review, complete, and block prompt state intact), and switch to edit mode while preserving comment and name drafts and the comment, name, assignee, dependency, session, review, complete, and block errors, warnings, and busy flags, and focusing the first input inside `section.card-detail`. Edit mode MUST show three fields labeled `Title`, `Description` (multiline, with `rows` equal to the named constant `DESCRIPTION_ROWS`, whose value is 8), and `Priority`, then a collapsed `details.card-agent-settings` (summary «Agent settings»; NOT open by default) hosting progressive agent fields (Tenant, Skills, Model, Model provider, Goal, Goal move limit, and related pin drafts), a `div.card-detail-error` with the error text when there is an error, and a `div.card-detail-actions` with the buttons `Save` and `Cancel`, and MUST paint neither `section.card-assignee`, `section.card-session`, `section.card-review`, `section.card-runs`, `section.card-block`, `section.card-dependencies`, `div.card-detail-move`, `div.card-block-prompt`, `section.card-comments`, nor `section.card-events`. The edit fields MUST be disabled and `Save` MUST be `loading` and `Cancel` disabled while `detail.busy` is true. Field `onChange` handlers MUST store the draft and MUST NOT repaint. `Save` and `Cancel` behavior remain as in the living spec. `Close` MUST close the panel, drop all drafts, errors, warnings, and busy flags (`assigneeBusy`, `assigneeError`, `dependencyBusy`, `dependencyError`, `sessionBusy`, `sessionError`, `sessionWarning`, `reviewBusy`, `reviewPrompt`, `completePrompt`, `blockBusy`, and `blockPrompt` included), and return focus to the card node when still mounted. Pressing `Escape` outside `section.board-filters` (when no `.oc-sdk-popup` is open) MUST close an open complete prompt first, then an open review prompt, then an open block prompt, then an open move prompt, then an open create form, then an open detail panel—except when `detail.mode === 'edit'` or `holdsDrafts(state, detail)` is true (so `completePrompt`, `blockPrompt`, `blockBusy`, `dependencyBusy !== null`, `sessionBusy !== null`, and `reviewBusy !== null` keep the panel open on `Escape`, whereas `dependencyError`, `sessionError`, or `sessionWarning` alone MUST NOT block `Escape` from closing the panel). `canMove` / `requestMove` / drag MUST refuse while `blockPrompt` is open or `blockBusy` is true (including in-flight `onUnblockCard`). `holdsDrafts` MUST treat open `blockPrompt` and `blockBusy` (block or unblock in-flight) as holds. Filter/card repaints (`paint()`) keep existing focus untouched on filter controls and card detail.

`BoardHandlers` MUST expose `onBlockCard(cardId: string, reason: string, blockType: BlockType): Promise<BoardState>` and `onUnblockCard(cardId: string): Promise<BoardState>` using `applyAndSave` only.

#### Scenario: Open and close

- **WHEN** the user clicks the card `a`
- **THEN** one `section.card-detail` with `data-card-id` `a` exists as the last child of `#root` after `.board-columns` (and after any root `section.card-move`), in view mode with `Edit`, `Close`, `section.card-review`, optional `section.card-runs`, optional `section.card-block`, and trailing `section.card-events`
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

- **WHEN** a card has `reviewSummary` and/or `workReport` set
- **THEN** `.card-review-summary` / `.card-review-work-report` show the verbatim values and absent keys omit those nodes

#### Scenario: Review buttons follow column

- **WHEN** a card is `running`, `review`, or another column
- **THEN** `section.card-review` shows `Request review` for `running`, `Approve`, `Send to Triage`, `Send to To Do`, and `Send to Ready` for `review`, or no review action button otherwise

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
- **THEN** `section.card-runs` appears after `section.card-review` and immediately before `section.card-block` or `section.card-dependencies` when block section is omitted, and edit mode omits `section.card-runs`

#### Scenario: Complete prompt in-flight disables competing drag and Move-to

- **WHEN** `detail.completePrompt` is open and Confirm was pressed while `onCompleteCard` is pending
- **THEN** Confirm is disabled, drag/Move-to for `done` do not start a second complete, and failure leaves the prompt with error text

#### Scenario: Escape closes complete prompt before review prompt

- **WHEN** `detail.completePrompt` is set and `Escape` is dispatched outside filters with no popup
- **THEN** `completePrompt` clears without closing the whole panel unless no other holds apply

#### Scenario: Section mount order includes card-block after runs

- **WHEN** a card with `runAttempts` and `blockReason` opens in view mode
- **THEN** `section.card-runs` appears after `section.card-review`, `section.card-block` appears immediately after `section.card-runs`, and edit mode omits both runs and block sections

#### Scenario: Block prompt in-flight disables competing moves

- **WHEN** `detail.blockPrompt` is open and Confirm was pressed while `onBlockCard` is pending
- **THEN** Confirm is disabled, drag/Move-to for `blocked` do not start a second block, and failure leaves the prompt with error text

#### Scenario: Escape closes block prompt before move prompt

- **WHEN** `detail.blockPrompt` and an open move prompt would both be closable and `Escape` is dispatched outside filters with no popup
- **THEN** `blockPrompt` clears first without closing the whole panel unless no other holds apply

#### Scenario: Close clears block prompt

- **WHEN** `detail.blockPrompt` is set and the user presses `Close`
- **THEN** no `div.card-block-prompt` remains and no block apply occurs

#### Scenario: Block memory visible outside blocked column

- **WHEN** a card in `ready` has `blockReason` and `blockRetryCount` after unblock
- **THEN** `section.card-block` shows the reason and count and does not show Unblock

#### Scenario: Unblock visible on raw-blocked card without memory keys

- **WHEN** a card is in `blocked` after raw `moveCard` with no `blockReason`/`blockRetryCount`
- **THEN** an Unblock control is visible in the detail panel and generic Move-to other columns does not call `onMoveCard`

#### Scenario: Unblock in-flight refuses competing drag

- **WHEN** `onUnblockCard` is pending (`blockBusy` true) on a blocked card
- **THEN** drag and Move-to are refused until the apply settles

### Requirement: Panel follows loads

Every `renderBoard` call, whether it comes from a load or from the result of a create, edit, move, comment, user-label, assign, unassign, board-filter, link-parent, unlink-parent, or session-start command, MUST keep the open panel with its mode, edit drafts, comment and name drafts, errors (`assigneeError`, `dependencyError`, and `sessionError` included), warnings (`sessionWarning`), and busy flags (`busy`, `commentBusy`, `nameBusy`, `assigneeBusy`, `dependencyBusy`, `sessionBusy`), except for seven rules:
1. the success path of `Save` sets the panel to view mode as described in `Detail panel`;
2. the success path of `Send` (same `detailId`) resets `commentBusy`, `commentDraft`, and `commentError`;
3. the success path of `Save name` (same `detailId`) resets `nameBusy`, `nameEditing`, `nameDraft`, and `nameError`;
4. painting view mode when the name form is not shown (which implies `nameBusy` is false) resets `nameDraft` to `''` and `nameError` to `undefined`;
5. the success path of picking a project (same `detailId`) resets `assigneeBusy` to `null` and `assigneeError` to `undefined`; the success path of pressing `Unassign` (same `detailId`) additionally resets `sessionError` and `sessionWarning` to `undefined`;
6. the success path of linking a parent or pressing `Remove` (same `detailId`) resets `dependencyBusy` to `null` and `dependencyError` to `undefined`;
7. the success path of `Start` (same `detailId`) resets `sessionBusy` to `null`, `sessionError` to `undefined`, and sets `sessionWarning` to `outcome.warning`.

View mode MUST show the values, `assigneeProjectId`, `assigneeSessionId`, `parentIds`, children, comments, `userLabel`, and `section.card-events` (from `this.events`, updated via `setEvents` on ready loads and logged commands) of the state painted last. When `detail.cardId` exists in `state.tasks` (even if hidden by active filters or moved to `archived` while `showArchived` is off), the panel MUST remain open. When the loaded board has no card with `detail.cardId` in `state.tasks`, the panel MUST close. A load error, whether an `Error` or another value, MUST close the panel and drop all of its drafts, errors, warnings, and busy flags while keeping `this.events` preserved until the next load replaces it.

#### Scenario: Load keeps the edit

- **WHEN** the panel is in edit mode with a draft title and a load (or board-filter / dependency / session-start command result) paints the board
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

#### Scenario: Load keeps session busy, error, and warning

- **WHEN** `sessionBusy` is non-null and a load paints the same board, or `sessionError` / `sessionWarning` is shown and a create result is painted
- **THEN** the panel keeps `sessionBusy` (session controls disabled), `div.card-session-error`, and `div.card-session-note`, and card removal or load error drops them

#### Scenario: Escape holds panel on dependencyBusy and closes on dependencyError alone

- **WHEN** `dependencyBusy` is non-null and `Escape` is dispatched outside `section.board-filters` with no open `.oc-sdk-popup`
- **THEN** `section.card-detail` stays open
- **WHEN** `dependencyBusy` is `null`, `dependencyError` is shown (with no other held drafts/busy flags), and `Escape` is dispatched outside `section.board-filters`
- **THEN** `section.card-detail` closes

#### Scenario: Escape holds panel on sessionBusy and closes on sessionError or sessionWarning alone

- **WHEN** `sessionBusy` is non-null and `Escape` is dispatched outside `section.board-filters` with no open `.oc-sdk-popup`
- **THEN** `section.card-detail` stays open
- **WHEN** `sessionBusy` is `null`, `sessionError` or `sessionWarning` is shown (with no other held drafts/busy flags), and `Escape` is dispatched outside `section.board-filters`
- **THEN** `section.card-detail` closes

### Requirement: Block prompt styles

`panel/style.css` MUST define minimal layout rules for block UI (zero `px` tokens, zero `--*:` property definitions, and zero pre-selector comments in these rule blocks): `.card-block-prompt` with `display: flex`, `flex-direction: column`, `gap: var(--board-gap)`, `min-width: 0`, and `overflow-wrap: anywhere`; `.card-block-prompt-type` and `.card-block-prompt-reason` with `min-width: 0`; `.card-block-prompt-error` with `color: var(--oc-error-text)`, `min-width: 0`, and `overflow-wrap: anywhere`. `@media (pointer: coarse)` MUST include `min-height: 2.75rem` for primary actions inside `.card-block-prompt` using existing `.oc-sdk-btn` selectors in the same coarse block as other board controls.

#### Scenario: Block prompt styles stay minimal

- **WHEN** `panel/style.css` is inspected
- **THEN** `.card-block-prompt`, `.card-block-prompt-reason`, and `.card-block-prompt-error` declare the required properties with no `px`, no `--*:`, and no pre-selector comments in those blocks

### Requirement: Edit and detail commands use boardSlug

`updateCard` and related detail-panel applies MUST `POST /v1/apply` with required top-level `boardSlug` for the selected board per `board-service`. Detail panel state MUST bind to the selected board’s card only.

#### Scenario: Update sends boardSlug

- **WHEN** the user saves a title edit on selected board `ops`
- **THEN** apply includes `boardSlug: "ops"` and only that board’s card changes

### Requirement: DetailState triageBusy in holdsDrafts and detail DOM order

`DetailState` MUST track `triageBusy: boolean` (initially `false`) and optional `triageError: string | undefined` and `triageNotice: string | undefined` for the open detail card. `holdsDrafts(state, detail)` MUST include `detail.triageBusy === true` alongside existing busy and prompt guards (`triageError` and `triageNotice` alone MUST NOT hold navigation or `Escape`). Card press MUST do nothing when another card’s open view-mode panel has `holdsDrafts` true including `triageBusy`. In view mode, `div.card-detail-description` MUST mount early in detail; `section.card-triage` MUST mount after description and after `section.card-session` when present (or after `section.card-assignee` / schedule when session is omitted). `Close`, switching `detailId`, `clear()`, and `renderError()` MUST set `triageBusy = false` and clear `triageError` and `triageNotice`. Root `handleEscape` MUST NOT close detail while `triageBusy` is true (same precedence as other `holdsDrafts` busy flags). `Edit` MUST be blocked while `triageBusy` is true.

#### Scenario: triageBusy holds card press and Escape

- **WHEN** detail is open with `triageBusy: true` on card `a`
- **THEN** pressing another card does not open a second detail, `Escape` does not close detail, and both triage buttons stay disabled

#### Scenario: Close clears triage busy

- **WHEN** «Decompose» is in flight and the user clicks `Close`
- **THEN** `triageBusy` becomes false, triage section unmounts, and any late generate result is ignored for apply

#### Scenario: DOM order description then session then triage

- **WHEN** detail opens a `triage` card in `ready` with session strip shown
- **THEN** DOM order inside `section.card-detail` includes description early, then assignee → session → card-triage

---

### Requirement: Triage composites update card title and description via updateCard in chain

`specifyTriageCard` MUST expand to `updateCard` with `{ id, title, description, priorityText }` where `priorityText` is `String(card.priority)` when priority is set else `''` (same encoding as living single-card update apply). `decomposeTriageCard` `kind: 'specify'` MUST use the same expand. `decomposeTriageCard` `kind: 'decompose'` MAY include an initial parent `updateCard` when optional `parent.title` and/or `parent.description` are provided, always passing full `priorityText` from the current parent card; when only description is provided, title MUST remain the current card title. Each created child MUST use `createCard` with description `''` and, when model/agent supplied a non-empty trimmed child description, a subsequent `updateCard` on that child with `priorityText: ''`. These updates MUST occur inside the composite chain only (one service write).

#### Scenario: Specify updates title and description atomically

- **WHEN** `specifyTriageCard` applies with title `T` and description `D` on a triage card with priority `2`
- **THEN** one write persists title `T`, description `D`, unchanged priority `2`, and a `card.updated` event with canonical `changedFields` before move events

#### Scenario: Decompose child description uses post-create updateCard

- **WHEN** decompose creates child with title `C` and non-empty description `Desc`
- **THEN** events include `card.created` then `card.updated` for that child id with description `Desc` before link events

### Requirement: Card schedule field and settings busy holdsDrafts

Card detail on panel and page MUST expose a clearable schedule control that applies `setCardSchedule` (MUST NOT extend `updateCard`). `DetailState` MUST include `scheduleBusy` in `holdsDrafts` while schedule apply is in flight (settings busy lives on the filters strip, not detail). `updateCard` that changes priority on a `ready` card MUST enqueue a claim+stale wake.

#### Scenario: Schedule save uses setCardSchedule

- **WHEN** the user sets a future ISO schedule on a card and saves
- **THEN** the guest applies `setCardSchedule` with that ISO and required `boardSlug`

### Requirement: Selection checkbox stops propagation

Card selection checkbox activation on `click` and `keydown` MUST `stopPropagation` so card detail does not open. Card `role="button"` keyboard activation MUST ignore events whose target is the selection checkbox.

#### Scenario: Checkbox toggle without detail

- **WHEN** the user activates the selection checkbox on a painted card
- **THEN** selection toggles and the detail panel does not open

---

### Requirement: Detail closes when deleted card removed

After each successful bulk or single apply that removes a card from `board.tasks`, the surface MUST re-render the board so open detail for a missing card closes.

#### Scenario: Detail closes after deleteCard

- **WHEN** card detail is open for id `x` and `deleteCard` for `x` succeeds
- **THEN** detail is not shown for the removed card after render

---

### Requirement: Interactive control inventory includes selection checkbox

View-mode interactive control inventory for card tiles MUST count each painted card's selection checkbox as a distinct control alongside living detail/drag controls. Checkbox activation MUST NOT count as opening detail.

#### Scenario: Painted card exposes selection checkbox control

- **WHEN** a board with one visible card is painted in view mode
- **THEN** that card node includes a selection checkbox control that does not open detail when activated

### Requirement: Detail section card-attachments in view mode

Card detail view mode MUST mount `section.card-attachments` after living detail sections that precede comments/events (immediately before `section.card-comments` when present, else before `section.card-events`) listing each attachment’s name, byteLength, and id. The section MUST offer Add (file picker → base64 → `POST /v1/attachments` via `host.serviceRequest` with `boardSlug`), Remove (confirm → `removeCardAttachment` apply), and download/open via GET as specified by `card-attachments`. Edit mode MUST omit `section.card-attachments`. `DetailState` MUST track attachment busy/error fields; `holdsDrafts` MUST treat attachment busy like other detail busies. Success MUST re-render from the returned board without storing content bytes in detail state.

#### Scenario: View mode shows attachments before comments

- **WHEN** a card with attachments is opened in view mode
- **THEN** `section.card-attachments` is mounted and lists name, byteLength, and id for each record

#### Scenario: Edit mode omits attachments

- **WHEN** the detail panel enters description edit mode
- **THEN** `section.card-attachments` is not present

#### Scenario: Attachment busy holds drafts

- **WHEN** an attachment Add or Remove is in flight (`attachmentBusy`)
- **THEN** `holdsDrafts` is true and card press / Escape follow living busy rules

### Requirement: UpdateCard optional tenant

`UpdateCardInput` MUST allow optional `tenant?: string | null`. When the `tenant` key is absent, `updateCard` MUST leave `card.tenant` unchanged. When present, the value MUST be `null` or a `string` at the service boundary (otherwise `Invalid apply wire`); domain then: `null` / `''` / whitespace-only → omit `tenant`; value equal to `NO_TENANT_FILTER_OPTION_ID` → throw `Tenant label is reserved`; other string → store verbatim. Title/description/priority edits that omit `tenant` MUST preserve an existing tenant.

`CardUpdatedField` MUST become `'title' | 'description' | 'priority' | 'tenant'` with canonical order `title`, `description`, `priority`, `tenant`. A tenant-only change MUST append `card.updated` with `changedFields` including `tenant`.

Both surfaces' detail panel MUST expose a tenant text field. On save after the user edited that field, empty input MUST send `tenant: null` (or `''`); non-empty MUST send the string verbatim. The key MUST NOT be omitted when the tenant field was part of the edit payload.

#### Scenario: Absent tenant key preserves label

- **WHEN** a card has `tenant: 'acme'` and `updateCard` runs with a new title and no `tenant` key
- **THEN** the card still has `tenant: 'acme'`

#### Scenario: Clear tenant via null

- **WHEN** a card has `tenant: 'acme'` and `updateCard` runs with `tenant: null`
- **THEN** the card has no `tenant` key and `card.updated` lists `tenant` in `changedFields`

#### Scenario: Detail empty field clears tenant

- **WHEN** the user clears the detail tenant field and saves on panel and on page
- **THEN** each surface applies update with `tenant: null` or `tenant: ''` and the card omits `tenant`

#### Scenario: Unchanged tenant does not grow changedFields

- **WHEN** a card has `tenant: 'acme'` and `updateCard` runs with `tenant: 'acme'` and the same title/description/priority
- **THEN** either no `card.updated` is appended or `changedFields` omits `tenant` and the journal does not record a tenant change

#### Scenario: Reserved tenant label rejected on update

- **WHEN** `updateCard` runs with `tenant` equal to `NO_TENANT_FILTER_OPTION_ID`
- **THEN** it throws `Tenant label is reserved` and the board is unchanged

Guest/plugin `updateCard` wire MUST allow optional `tenant` beside living `id`, `title`, `description`, and `priorityText`.

### Requirement: UpdateCard optional runtime pin

`UpdateCardInput` MUST allow optional `skills?: readonly string[] | null`, `model?: string | null`, and `modelProvider?: string | null`. When a pin key is absent, `updateCard` MUST leave that field unchanged (and MUST preserve `tenant`, `assigneeSessionId`, and every other existing key). When present, service wire values MUST be `null` or the typed shape (otherwise `Invalid apply wire`). Domain then: `null` / empty / whitespace-only string / empty skills array → omit that field; skills entries MUST each be non-whitespace and MUST NOT contain `\n` or `\r` (else `Skill name must be a single line`); `modelProvider` without a non-empty `model` after the same clear → `Model provider requires model`; when `modelProvider` is set, `model` MUST NOT contain `/` (else `Model must not contain '/' when provider is set`). Clearing `model` (null/empty) MUST also omit `modelProvider` even if that key is absent from the patch.

`CardUpdatedField` MUST be `'title' | 'description' | 'priority' | 'tenant' | 'skills' | 'model' | 'modelProvider'` with canonical order `title`, `description`, `priority`, `tenant`, `skills`, `model`, `modelProvider`. `changedCardFields` MUST treat `skills` as changed when length, order, or any positional element (`===`) differs. A pin-only change MUST append `card.updated` with the corresponding `changedFields`.

Both surfaces' detail panel MUST expose skills (one name per line; blank lines dropped; order preserved), model, and optional provider text fields for every card status. On save after editing those fields, empty input MUST send null/empty for that key; non-empty MUST send the value. Editing the pin on a `running` card MUST NOT call host session APIs.

#### Scenario: Absent pin keys preserve fields and tenant

- **WHEN** a card has `tenant: 'acme'`, `skills: ['a']`, `model: 'm1'` and `updateCard` runs with a new title and no pin keys
- **THEN** the card still has the same `tenant`, `skills`, and `model`

#### Scenario: Clear model also clears provider

- **WHEN** a card has `model: 'm1'` and `modelProvider: 'p1'` and `updateCard` runs with `model: null` without `modelProvider`
- **THEN** the card omits both `model` and `modelProvider` and `card.updated` lists `model` and `modelProvider` in `changedFields`

#### Scenario: Newline skill name rejected

- **WHEN** `updateCard` runs with `skills: ['ok', 'bad\nname']`
- **THEN** it throws `Skill name must be a single line` and the board is unchanged

#### Scenario: Detail pin fields on both surfaces

- **WHEN** the user sets skills lines `alpha` and `beta`, model `gpt`, provider `openai`, and saves on panel and on page
- **THEN** each surface applies update with those values and the card stores them verbatim

#### Scenario: Running card pin edit does not touch host sessions

- **WHEN** a `running` card’s pin fields are saved
- **THEN** no `startSession` / `sessions.start` / `openSession` call is made for that edit

#### Scenario: Provider without model rejected on update

- **WHEN** `updateCard` runs with `modelProvider: 'p1'` and `model: null` (or omitted model while clearing leaves no model)
- **THEN** it throws `Model provider requires model` and the board is unchanged when the resulting card would have provider without model

#### Scenario: Model slash with provider rejected on update

- **WHEN** `updateCard` runs with `model: 'a/b'` and `modelProvider: 'p1'`
- **THEN** it throws `Model must not contain '/' when provider is set` and the board is unchanged

### Requirement: UpdateCard optional goal fields

`UpdateCardInput` MUST allow optional `goal?: boolean | null` and `goalMoveLimit?: number | null`. When a key is absent, that field MUST be unchanged. When present, `null`/`false`/empty clears; `goal: true` stores `goal: true`; `goalMoveLimit` MUST be an integer ≥ 1 or clear. Clearing `goal` MUST omit all goal_* runtime fields and `goalMoveLimit` and MUST preserve `tenant` and pin fields. Human update MUST NOT set `goalMoveCount`, `goalJudgeStatus`, or hash fields. Both surfaces' detail MUST expose goal checkbox and optional move-limit for every status.

On successful `updateCard` that first sets `goal: true` for an already-`running` card with `assigneeSessionId`, the service MUST fetch `sessions.lastReply` and stamp `goalLastJudgedReplyHash` from a non-empty reply without generate; lastReply failure or empty reply MUST keep `goal: true` and omit hash.

#### Scenario: Absent goal keys preserve pin and tenant

- **WHEN** a card has `tenant`, pin, and `goal: true` and `updateCard` changes only title
- **THEN** tenant, pin, and goal fields remain unchanged

#### Scenario: Clear goal clears runtime

- **WHEN** `updateCard` sets `goal: null` on a card with count/status/hashes
- **THEN** all goal fields are omitted and tenant/pin remain

### Requirement: Swarm root note via updateCard

Swarm expand MUST set the root shared note through a chained `updateCard` after root `createCard`, with `title` equal to the trimmed root title, `description` equal to the submitted `rootDescription` (empty string allowed), and `priorityText: ''`. Living `CreateCardInput` MUST NOT gain a `description` field in this change.

#### Scenario: Root description equals shared note

- **WHEN** `applySwarmTemplate` succeeds with `rootDescription: "Shared plan"`
- **THEN** the root card description is `Shared plan`

### Requirement: Edit PR completion contract via updateCard

Human `updateCard` MUST support optional `prCompletionContract: string | null` with the shape and clear/bind rules of capability `pr-completion-contract`. `CardUpdatedField` MUST include `prCompletionContract` when that field changes. Updates MUST preserve `tenant`, `skills`, `model`, `modelProvider`, and `goal*` keys unless those keys are explicitly edited by existing rules. `updateCard` MUST NOT accept guest-supplied `prBoundUrl`. Detail save on panel and page MUST post living `title`, `description`, and `priorityText` plus `prCompletionContract` when the contract control was touched. Guest `boardReady` / apply path MUST spread `prCompletionContract` into the apply input only when the key is present on the edit payload; key-absent MUST leave both PR fields unchanged.

#### Scenario: Setting contract records changed field

- **WHEN** `updateCard` sets a valid `prCompletionContract` on a card that had none
- **THEN** the card stores that contract and changed fields include `prCompletionContract`

#### Scenario: Lineage preserved on contract edit

- **WHEN** a card has tenant, skills, model, and goal fields and only the PR contract is updated
- **THEN** those lineage fields remain unchanged

#### Scenario: Key-absent leaves PR fields

- **WHEN** `updateCard` is posted without a `prCompletionContract` key for a card that already has a contract
- **THEN** the stored contract and bind remain unchanged

### Requirement: Hotspot file card description update in expand

The second step of `ensureHotspotFileCard` expand MUST call domain `updateCard` on the created or mapped id with `title` equal to `path`, `description` equal to `path`, and `priorityText` equal to `''`. No other card fields are set by this expand.

#### Scenario: Description matches title

- **WHEN** expand completes for `path: 'lib/x.ts'`
- **THEN** the resulting task has `title` and `description` both `lib/x.ts`

### Requirement: Detail section groups on both surfaces

View-mode `section.card-detail` MUST follow `surface-form-chrome` section groups (`card-detail-primary`, `card-detail-work`, `card-detail-relations`, `card-detail-discussion`). Edit mode MUST keep Title, Description, Priority, Agent settings disclosure, Save (primary), and Cancel (secondary).

#### Scenario: Groups present in view mode

- **WHEN** a card detail opens in view mode
- **THEN** the four group containers exist in primary → work → relations → discussion order

### Requirement: Gate prompts leave the detail drawer body

When complete, block, or review prompts are open, their prompt roots MUST mount per `surface-form-chrome` gate-dialog rules and MUST NOT be descendants of `section.card-detail`. Escape ordering and `holdsDrafts` semantics for those prompts MUST remain as in the living Detail panel requirement.

#### Scenario: No complete prompt under detail

- **WHEN** complete prompt state is set for the open card
- **THEN** `section.card-detail` contains no `div.card-complete-prompt` child

### Requirement: Card detail has an accessible name

`section.card-detail` MUST have an accessible name that includes the open card title. The name MUST come from `aria-labelledby` pointing at the visible title, or from `aria-label` that includes that title. View and edit modes MUST both expose the name.

#### Scenario: View detail names the card

- **WHEN** detail is open in view mode for a card titled `Ship notes`
- **THEN** the detail section accessible name includes `Ship notes`

---

### Requirement: Repeat activation closes the same card

When view-mode detail for a card is already open and `holdsDrafts` is false, a second click, Enter, or Space on that card MUST close the detail and MUST NOT call `submitOpenSession` or `onOpenCardSession`. Opening a session MUST stay on the existing `Open session` button. This requirement MUST replace the living second-press clauses that call `submitOpenSession`.

#### Scenario: Second click closes detail

- **WHEN** detail for card `a` is open in view mode with no drafts and the user clicks card `a` again
- **THEN** detail is closed and `onOpenCardSession` is not called

#### Scenario: Session id does not reopen on second click

- **WHEN** card `a` has `assigneeSessionId` set, detail is open without drafts, and the user presses Enter on card `a`
- **THEN** detail closes and `onOpenCardSession` is not called

#### Scenario: Open session button still opens

- **WHEN** the user activates `Open session` in detail
- **THEN** `onOpenCardSession` runs once

#### Scenario: Drafts block the second click

- **WHEN** detail is open with a non-empty comment draft and the user clicks the same card
- **THEN** detail stays open and the draft remains

---

### Requirement: Repeat press keeps draft and replacement rules

Edit mode and `holdsDrafts` MUST still ignore a card press so drafts are not dropped. A press on a different card with no drafts MUST still replace the panel.

#### Scenario: Another card still replaces a clean detail

- **WHEN** detail for card `a` is open in view mode with no drafts and the user clicks card `b`
- **THEN** one panel exists for `b`

### Requirement: Agent skills hint is one per line

The Skills field in agent settings MUST show a visible hint that skills are entered one per line. An empty skills field MUST NOT invent a skill list. Other agent fields MUST NOT gain numeric defaults. Priority MUST stay a free integer field.

#### Scenario: Skills hint is visible in edit mode

- **WHEN** the user opens Agent settings in edit mode
- **THEN** the Skills field shows a visible hint that each skill is one line

#### Scenario: Empty skills save omits a list

- **WHEN** the user saves with the skills field empty
- **THEN** the apply does not add a skill list that the card did not already have from that empty field

### Requirement: Agent settings start collapsed

In view mode and edit mode, the Agent settings disclosure MUST start closed (`open` MUST NOT be forced true on paint). The user MAY open it; a later unrelated paint MUST NOT force it open again while the same detail session remains active unless the user left it open.

#### Scenario: View mode agent settings closed by default

- **WHEN** the user opens a card in view mode
- **THEN** Agent settings is collapsed until the user expands it

#### Scenario: Edit mode agent settings closed by default

- **WHEN** the user enters Edit on a card with empty agent drafts
- **THEN** Agent settings is collapsed until the user expands it

---

### Requirement: Secondary work sections start collapsed

In view mode, Schedule, Dependencies, Attachments, and Events MUST each start inside a collapsed disclosure (or equivalent collapsed section) so they are not all expanded at once. The user MAY expand any section. Primary title, description, and primary actions MUST remain visible without expanding those sections.

#### Scenario: Schedule starts collapsed

- **WHEN** view-mode detail opens for a card with no schedule
- **THEN** Schedule controls are not all visible until the user expands Schedule

#### Scenario: Events start collapsed

- **WHEN** view-mode detail opens
- **THEN** the events list is behind a collapsed disclosure until expanded

---

### Requirement: Unblock is not a second primary

When Unblock is shown beside Edit, Edit MUST be the sole primary (`default`) action in that row and Unblock MUST use a quieter variant (`secondary`, `outline`, or `ghost`). Both MUST remain readable under the surface-form-chrome token rules.

#### Scenario: Unblock is quieter than Edit

- **WHEN** a Blocked card is open in view mode
- **THEN** Edit uses the primary variant and Unblock does not

---

### Requirement: Priority field explains empty and integer rules

The priority field MUST show a visible helper that empty means no priority and the value MUST be a positive integer when set. The helper MUST NOT invent a whitelist of allowed ranks.

#### Scenario: Priority helper visible in edit

- **WHEN** card edit mode is open
- **THEN** a helper near Priority states that empty means none and a set value must be a positive integer

### Requirement: Agent partial card edit

The domain module and the domain barrel MUST export `editCardFields(board, input)`. `input` MUST include `id` and `nowIso` and at least one of `title`, `description`, `priority`, or `assigneeProjectId`. If none of those four keys is present it MUST throw `Edit field is required` and MUST NOT mutate `board`. A missing card MUST throw `Card not found: <id>`. `title`, when present, MUST be trimmed and a blank trim MUST throw `Card title is required`. `description`, when present, MUST replace the stored description verbatim. `priority`, when present as `null`, MUST remove the key. `priority`, when present as an integer number, MUST be stored, with `-0` stored as `0`. Any other number MUST throw `Priority must be an integer`. Omitted keys MUST keep the previous title, description, priority, and project. `columnId` and `createdAtIso` MUST be kept. `assigneeProjectId` `null` MUST apply the living `clearCardAssignee` rules, including `Card has an open run attempt; leave running first` and clearing `assigneeSessionId`. A non-blank string MUST be stored as given, using the same blank check as `setCardAssignee` (`Project id is required`). The input board MUST NOT be mutated.

`editCardFields` MUST be an apply type. The service MUST inject `nowIso` and MUST reject a guest `nowIso` with `400` `Invalid apply wire`. Events MUST be `card.updated` when `title`, `description`, or `priority` is present (with `changedFields` when those values differ), then `card.assigned` when the stored project id changes to a new non-empty id, or `card.unassigned` when a project is cleared. A project id that does not change MUST NOT emit `card.assigned`.

#### Scenario: Description and priority patch leaves the title

- **WHEN** `editCardFields` sets `description` to `Next` and `priority` to `1` and omits `title` and `assigneeProjectId` on a card titled `Keep`
- **THEN** the title is still `Keep`, the description is `Next`, `priority` is `1`, and a `card.updated` event is recorded

#### Scenario: Null priority removes the key

- **WHEN** a card with `priority` `4` is edited with `priority: null` and no other field
- **THEN** the card omits `priority` and every other field except `updatedAtIso` is unchanged

#### Scenario: Clear project rejects an open run

- **WHEN** `editCardFields` sets `assigneeProjectId` to `null` on a card with an open run attempt
- **THEN** it throws `Card has an open run attempt; leave running first` and the board is unchanged

#### Scenario: Empty edit is rejected

- **WHEN** `editCardFields` is called with only `id` and `nowIso`
- **THEN** it throws `Edit field is required` and the board is unchanged
