# card-move Specification

## MODIFIED Requirements

### Requirement: Domain function moveCard

`moveCard` MUST export and preserve the living eight-column validation in this requirement: unknown column, missing card, same-column, direct-parent Done/Review gates, immutable same-index task replacement, timestamp and assignee preservation, completion-summary lifecycle, direct-child close/reopen cascades, dangling-parent validation before mutation, cards-in-column ordering, board user-label/filter preservation, and raw human apply semantics. When a move leaves `running`, MUST close any open run attempt per `run-history` (`blocked` → outcome `blocked` summary omitted; other destination columns → outcome `abandoned` summary omitted), without appending synthetic rows when no open attempt exists. Moving out of `running` MUST preserve `assigneeProjectId`, `assigneeSessionId`, and other non-run fields as today while rewriting `runAttempts` only by closing the open attempt. Raw `moveCard` to `done` from `running` with an open attempt MUST close as `abandoned` and MUST NOT set `completionSummary`. `CONFIRMED_MOVE_COLUMNS` MUST remain `['blocked', 'done', 'archived']`; `moveNeedsConfirmation` MAY return true for `done` for consistency, but the human UI Done path MUST bypass move confirmation per `run-history`. Unaffected tasks MUST retain object identity and no input may be mutated, including on errors. When a move leaves `review`, it MUST omit `reviewSummary`; it MUST preserve `reviewReturnReason`. A raw move entering `review` MUST not create `reviewSummary` and MUST preserve `reviewReturnReason`. Moves to `review` MUST remain gated by open direct parents with `Cannot move card to Review while direct parents are open: …`. No move may create or mutate a block-retry counter.

#### Scenario: Move changes the column and the time

- **WHEN** `moveCard` runs on a board with card `a` in `todo` and `input = { id: 'a', columnId: 'ready', nowIso: '2026-12-04T05:00:00.000Z' }`
- **THEN** card `a` has `columnId` `ready` and `updatedAtIso` `2026-12-04T05:00:00.000Z`, its `id`, `title`, `description`, and `createdAtIso` are unchanged, and `columns` equals `BOARD_COLUMNS`

#### Scenario: Position in tasks and other cards stay

- **WHEN** the middle card of three unlinked tasks is moved
- **THEN** `tasks` has the same length and the moved card keeps its index, and the other two elements are the same objects as in the input board

#### Scenario: Priority key stays or stays absent

- **WHEN** a card with `priority` `3` is moved, and then a card without a priority is moved
- **THEN** the first moved card has `priority` equal to `3` and the second has no `priority` key

#### Scenario: Move out of running

- **WHEN** a card in `running` with an open run attempt and `assigneeSessionId: 'ses-1'` is moved to `todo`
- **THEN** the open attempt closes with `outcome: 'abandoned'`, `endedAtIso` updated, `assigneeSessionId` stays `'ses-1'`, and `columnId` becomes `todo`

#### Scenario: Move out of running to blocked closes as blocked

- **WHEN** a card in `running` with an open attempt is moved to `blocked`
- **THEN** the attempt closes with `outcome: 'blocked'` and no `summary` key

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

- **WHEN** `moveCard` runs (1) with column `backlog` and id `nope`, (2) with column `ready` and id `nope`, (3) with card `a`, which is in `todo`, and column `todo`, and (4) with card `c` in `todo` having open parent `p` titled `Parent` and column `done`
- **THEN** the errors are `Unknown column: backlog`, `Card not found: nope`, `Card already in column: todo`, and `Cannot move card to Done while direct parents are open: "Parent" (p)`

#### Scenario: Input is not mutated

- **WHEN** `moveCard` succeeds, and then throws for each of the four errors (including open direct parents)
- **THEN** the input board and its tasks are deep equal to their copies taken before the call

#### Scenario: Confirmation columns

- **WHEN** `CONFIRMED_MOVE_COLUMNS` is read and `moveNeedsConfirmation` runs for each of the eight column ids and for `nope`
- **THEN** the list deep-equals `['blocked', 'done', 'archived']` and the function returns `true` for those three ids and `false` for the other five ids and for `nope`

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
- **THEN** it has no match for `/blocked|done|archived/` and it contains imports of `moveNeedsConfirmation` and `columnTitle`

#### Scenario: Board user label is preserved

- **WHEN** `moveCard` runs on a board with `userLabel` `'Ann'` and `filters` `{ search: 'x' }`
- **THEN** the returned board keeps `userLabel` `'Ann'` and `filters` `{ search: 'x' }`

#### Scenario: Direct open parents reject moves to done and review

- **WHEN** card `c` has open direct parents `p1` and `p2` and moves to `done` or `review`, while a grandparent alone is open
- **THEN** the exact Done and Review gate errors are thrown for direct parents, and the grandparent-only case succeeds

#### Scenario: Moves to archived and open columns stay ungated

- **WHEN** card `c` has an open direct parent and `moveCard` targets `archived`, `ready`, `running`, `blocked`, or `triage`
- **THEN** every move succeeds

#### Scenario: Closing parent promotes eligible todo children and reopening demotes ready children

- **WHEN** a parent closes or reopens with direct children in the living status matrix
- **THEN** only eligible direct children transition with the same timestamps and dangling references reject before mutation

#### Scenario: Leaving done or archived omits completionSummary

- **WHEN** a closed card with `completionSummary` moves to `todo` or `ready`
- **THEN** the returned card omits `completionSummary`

#### Scenario: Moves within done and archived preserve completionSummary

- **WHEN** a card moves between `done` and `archived`
- **THEN** its `completionSummary` remains unchanged

#### Scenario: Review moves preserve raw parity and lifecycle

- **WHEN** raw `moveCard` enters `review` without a summary
- **THEN** it succeeds under the existing parent gate without creating a summary
- **WHEN** raw `moveCard` leaves `review`
- **THEN** the summary is omitted and the return reason is preserved


### Requirement: Move command

`onMoveCard` MUST have the living queued service apply contract: it MUST post `{ type: 'moveCard', input: { id: cardId, columnId } }` without guest `nowIso`, share the create/edit queue, preserve host and load-token guards, update events only for the latest host, repaint successful results, reject domain/service errors without mutation, and continue the queue after rejection. It MUST remain reachable on panel and page and MUST add no guest storage writes. A request to move a `running` card to `review` MUST be intercepted by the renderer and routed to `onRequestReview` after the review summary prompt is confirmed. The command itself MUST continue to support raw `moveCard` for other source columns.

#### Scenario: Running Move-to review is intercepted

- **WHEN** a running card selects `Review` from `Move to`
- **THEN** no `moveCard` apply is sent and the shared request-review prompt opens

#### Scenario: Non-running Move-to review remains raw

- **WHEN** a non-running card selects `Review`
- **THEN** the existing `onMoveCard` path applies raw `moveCard` and surfaces domain errors in the existing move prompt

#### Scenario: Move writes once

- **WHEN** a valid move command runs
- **THEN** one apply persists the move and events

#### Scenario: Move failures do not write

- **WHEN** apply or domain validation fails
- **THEN** no successful apply mutation occurs

#### Scenario: Open-parent gate rejection never writes

- **WHEN** a move to `done` or `review` has an open direct parent
- **THEN** the exact gate error is returned without a write

#### Scenario: Close cascade persists in one write

- **WHEN** closing a parent promotes a direct child
- **THEN** one apply persists the parent and cascade events

#### Scenario: Write failure

- **WHEN** the service write fails
- **THEN** the command rejects and the load token is unchanged

#### Scenario: Oversize move

- **WHEN** the service rejects an oversized moved board
- **THEN** no document mutation occurs

#### Scenario: Event log oversize

- **WHEN** the service rejects the appended move events
- **THEN** the document stays unchanged

#### Scenario: Earlier load does not overwrite a move

- **WHEN** an earlier load settles after a successful move
- **THEN** it cannot repaint over the saved board

#### Scenario: Move shares the queue

- **WHEN** create and move are queued on one surface
- **THEN** they apply in call order

#### Scenario: Rejection does not stop the queue

- **WHEN** one queued move rejects
- **THEN** the following move still executes

#### Scenario: Both surfaces

- **WHEN** panel and page issue moves against the same service
- **THEN** the service mutex preserves serialized results

#### Scenario: Move after a create on the other surface

- **WHEN** one surface creates and the other later moves
- **THEN** both results remain in the service document

#### Scenario: Overlapping move and edit

- **WHEN** move and edit overlap across surfaces
- **THEN** serialized apply order preserves both operations


### Requirement: Drag and drop

Drag and drop MUST use the living `DRAG_DATA_TYPE = 'application/x-kanban-card'` and `DRAG_EFFECT = 'move'` contract, preserve drag identity through repaint, reject invalid/foreign/own/busy/stale drops without preventing default, and preserve panel drafts, focus, and no-scroll behavior. A drop from `running` onto `review` MUST be intercepted into the request-review prompt; confirmation MUST call `requestReview`, cancellation MUST be a no-op. A drop targeting `done` from **any** source column MUST be intercepted into `div.card-complete-prompt` and MUST NOT open `section.card-move` confirmation; confirmation MUST call `onCompleteCard` / `completeCard`. Other source columns targeting `review` MUST use raw `moveCard` unless intercepted by the running→review rule.

#### Scenario: Running drop to review asks for summary

- **WHEN** a running card is dropped on the Review column
- **THEN** the card stays in running until the review prompt is confirmed and no raw move is requested

#### Scenario: Cards are draggable

- **WHEN** a board with cards is painted
- **THEN** every `div.board-card` has `draggable` equal to `true`

#### Scenario: Named drag constants

- **WHEN** the renderer source is read
- **THEN** it defines `DRAG_DATA_TYPE` and `DRAG_EFFECT` with the living values

#### Scenario: Drag start

- **WHEN** a drag starts on a card
- **THEN** the card id and move effect are recorded

#### Scenario: Drag over a valid column

- **WHEN** a valid drag enters another mounted column
- **THEN** the event is default-prevented with the move effect

#### Scenario: Drag over is refused

- **WHEN** the drag is invalid, foreign, busy, stale, or targets its own column
- **THEN** the event is not default-prevented

#### Scenario: Drop moves the card

- **WHEN** a valid card is dropped on another column
- **THEN** the move is requested once

#### Scenario: Foreign drop does nothing

- **WHEN** the drop data belongs to another card
- **THEN** no move is requested

#### Scenario: Drop on the own column or while busy

- **WHEN** a card is dropped on its own column or while busy
- **THEN** no move is requested

#### Scenario: Drag end

- **WHEN** a drag ends
- **THEN** only the matching active drag is cleared

#### Scenario: Repaint keeps the drag

- **WHEN** a repaint occurs during a drag
- **THEN** the active drag remains usable

#### Scenario: Clear drops the drag

- **WHEN** the renderer clears after a load failure
- **THEN** a later drop does nothing

#### Scenario: Drop leaves the panel alone

- **WHEN** a card is dropped while another card is edited
- **THEN** the open panel and draft remain unchanged
#### Scenario: Drop to done opens complete prompt not move confirm

- **WHEN** a card in `todo` is dropped on the Done column
- **THEN** `div.card-complete-prompt` is shown, no `section.card-move` confirmation is mounted, and confirming with summary calls `onCompleteCard`


### Requirement: Move prompt

The move prompt MUST keep one `{ moveId, cardId, columnId, shown, error, busy }` state, the living confirmation columns and placement rules, current-title repaint behavior, retry/error behavior, queue independence, and clear/renderError cleanup. Direct moves submit immediately; confirmed moves show `Move "<title>" to <Column title>?` for `blocked` and `archived`; targeting `done` from the human UI MUST NOT use this prompt (complete prompt instead). failures show the exact error and retain the retry prompt; successful results repaint the saved board. It MUST not be used for a running-to-review request: that transition uses `card-review-prompt` from `review-handoff`. A raw move to review from another source column continues to use the normal move prompt and displays domain errors there.

#### Scenario: Review prompt replaces only the running path

- **WHEN** a running card targets review by drag or Move-to
- **THEN** the move prompt is absent and the review prompt is present

#### Scenario: Raw review errors stay in move prompt

- **WHEN** another source column attempts a raw review move with an open parent
- **THEN** the normal move prompt displays the exact Review gate error

#### Scenario: Direct move is submitted at once

- **WHEN** a direct move is requested
- **THEN** it is submitted immediately and the prompt remains hidden while busy

#### Scenario: Confirmed columns ask first

- **WHEN** a confirmed column is selected
- **THEN** the confirmation prompt is shown before apply

#### Scenario: Root prompt when target column is hidden and migration on archive toggle

- **WHEN** a prompt targets a hidden column and visibility changes
- **THEN** one prompt moves between its valid mount locations

#### Scenario: Cancel keeps the card

- **WHEN** Cancel is pressed
- **THEN** no apply occurs and the card is unchanged

#### Scenario: Move confirms

- **WHEN** Move is pressed
- **THEN** one request runs and buttons reflect in-flight state

#### Scenario: Failed confirmed move

- **WHEN** a confirmed move rejects
- **THEN** the prompt keeps the exact error and draft

#### Scenario: Failed direct move

- **WHEN** a direct move rejects
- **THEN** a retry prompt is shown with the exact error

#### Scenario: Prompt is replaced

- **WHEN** another move is requested
- **THEN** the old prompt is replaced by the new one

#### Scenario: Busy move blocks others

- **WHEN** a move is busy
- **THEN** another move is not requested

#### Scenario: Second move after a load error

- **WHEN** a load fails during a busy move and another drop follows
- **THEN** the second move can be requested and the first result still paints

#### Scenario: Prompt shows the current title

- **WHEN** the card title changes before paint
- **THEN** the prompt uses the current title

#### Scenario: Load removes a stale prompt

- **WHEN** the card disappears or already reaches the target column
- **THEN** the stale prompt is dropped

#### Scenario: Moved on the other surface

- **WHEN** another surface already moved the card
- **THEN** the service error is shown in the prompt

#### Scenario: Prompt and the other panes are independent

- **WHEN** a prompt is shown beside create/edit drafts
- **THEN** those drafts remain unchanged

#### Scenario: Move during edit mode

- **WHEN** a card moves while its detail panel is edited
- **THEN** the edit draft and mode remain intact

#### Scenario: No scroll and no focus

- **WHEN** a prompt is painted
- **THEN** focus and scroll position are unchanged

#### Scenario: Open-parent gate errors display in move prompt and cascaded children repaint

- **WHEN** a move hits an open-parent gate or a parent close/reopen cascades
- **THEN** the exact error is shown and cascaded children repaint

#### Scenario: Dangling parent on child blocks move or cascade

- **WHEN** a moved card or direct child has a dangling parent
- **THEN** the exact missing-parent error is returned without mutation

#### Scenario: Start in flight disables Move and blocks requestMove and submitMove

- **WHEN** session start is in flight
- **THEN** move submission is blocked while unrelated cards remain movable
#### Scenario: Done Move-to bypasses move prompt

- **WHEN** `Done` is picked from `Move to` for any card in view mode
- **THEN** `onMoveCard` is not called and `div.card-complete-prompt` is shown instead of `section.card-move`

#### Scenario: Blocked still uses move confirmation

- **WHEN** `Blocked` is picked from `Move to`
- **THEN** `section.card-move` confirmation appears before apply


### Requirement: Move buttons

In the view mode of the card detail panel, the renderer MUST paint one `div.card-detail-move` after `div.card-detail-actions` and before `section.card-comments`. It MUST hold one `@openchamber/sdk/ui` `mountSelect` (`label: 'Move to'`, `value: null`, `placeholder: 'Choose column'`, options for every column of `BOARD_COLUMNS` other than the `columnId` of the painted card in column order, and `disabled: this.move?.busy === true || detail.sessionBusy === 'start'`). Picking an option MUST request the move of that card to that column as in `Move prompt`, except targeting `done` MUST open `div.card-complete-prompt` / `onCompleteCard` per `run-history` instead of `onMoveCard` or `section.card-move` confirmation. Edit mode MUST paint no `div.card-detail-move`. The `Move to` select MUST be mounted at every width and MUST NOT depend on a width. In view mode, `div.card-detail-actions` MUST hold only `Edit` and `Close`, `div.card-detail-move` MUST hold only the `Move to` trigger `'Choose column'`, and all buttons of `section.card-detail` outside `section.card-assignee`, `section.card-session`, `section.card-dependencies`, and `section.card-comments` MUST be those three (`['Edit', 'Close', 'Choose column']`).

#### Scenario: Buttons for the other seven columns

- **WHEN** the panel for a card in `todo` is open in view mode
- **THEN** `div.card-detail-move` holds the `Move to` select trigger `'Choose column'` whose options list `Triage`, `Ready`, `Running`, `Blocked`, `Review`, `Done`, and `Archived` in order, `div.card-detail-actions` holds only `Edit` and `Close`, and all buttons of `section.card-detail` outside `section.card-assignee`, `section.card-session`, `section.card-dependencies`, and `section.card-comments` are `['Edit', 'Close', 'Choose column']`

#### Scenario: Direct button press

- **WHEN** `Ready` is picked from the `Move to` select
- **THEN** `onMoveCard(<card id>, 'ready')` is called once and no prompt is painted

#### Scenario: Confirmed button press

- **WHEN** `Done` is picked from the `Move to` select
- **THEN** `onMoveCard` is not called and `div.card-complete-prompt` is shown instead of `section.card-move`

#### Scenario: Buttons follow the card

- **WHEN** the card moves to `ready` and the board is repainted
- **THEN** the panel is still open in view mode, the `Move to` options list the seven columns other than `ready`, and the panel stays after `.board-columns`

#### Scenario: No buttons in edit mode

- **WHEN** the panel is in edit mode
- **THEN** no `div.card-detail-move` exists

#### Scenario: Buttons are disabled while busy

- **WHEN** a move is busy or `detail.sessionBusy === 'start'`
- **THEN** the `Move to` trigger inside `div.card-detail-move` is disabled

