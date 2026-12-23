# card-move Specification

## Purpose

A person moves a card to another column by drag and drop or by buttons in the detail panel, with a confirmation prompt for blocked, done, and archived, through one queued write path.

## Requirements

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

---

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

Drag and drop MUST use the living `DRAG_DATA_TYPE` and `DRAG_EFFECT` contract, preserve drag identity through repaint, reject invalid/foreign/own/busy/stale drops without preventing default, and preserve panel drafts, focus, and no-scroll behavior. A drop from `running` onto `review` MUST be intercepted into the request-review prompt. A drop targeting `done` from **any** source column MUST be intercepted into `div.card-complete-prompt`. A drop targeting `blocked` from any source column where the card is not already in `blocked` MUST be intercepted into `div.card-block-prompt` and MUST NOT open `section.card-move` confirmation; confirmation MUST call `onBlockCard` / `blockCard`. When the dragged card’s `columnId === 'blocked'`, a drop onto any other column MUST NOT request generic `moveCard`; the renderer MUST refuse the drop or surface Unblock (complete-to-done via complete prompt remains allowed). `canMove` / drag MUST refuse while `blockPrompt` is open or `blockBusy` / unblock apply is in-flight. Other source columns targeting `review` MUST use raw `moveCard` unless intercepted by the running→review rule.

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

#### Scenario: Drop to blocked opens block prompt not move confirm

- **WHEN** a card in `todo` is dropped on the Blocked column and the user confirms the block prompt with non-blank reason
- **THEN** `div.card-block-prompt` was shown, no `section.card-move` confirmation was mounted, and confirming calls `onBlockCard`

#### Scenario: Drop from blocked does not generic-move

- **WHEN** a card in `blocked` is dropped on the Ready column
- **THEN** no `moveCard` apply is requested

---

### Requirement: Move prompt

The move prompt MUST keep one `{ moveId, cardId, columnId, shown, error, busy }` state, the living placement rules, current-title repaint behavior, retry/error behavior, queue independence, and clear/renderError cleanup. Direct moves submit immediately; confirmed moves show `Move "<title>" to <Column title>?` for `archived` only; targeting `done` from the human UI MUST NOT use this prompt (complete prompt instead); targeting `blocked` MUST NOT use this prompt (block prompt instead). failures show the exact error and retain the retry prompt; successful results repaint the saved board. Running-to-review continues to use `card-review-prompt`.

#### Scenario: Review prompt replaces only the running path

- **WHEN** a running card targets review by drag or Move-to
- **THEN** the move prompt is absent and the review prompt is present

#### Scenario: Raw review errors stay in move prompt

- **WHEN** another source column attempts a raw review move that domain refuses
- **THEN** the normal move prompt displays the exact domain error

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

#### Scenario: Placement errors display in move prompt and decomposed join repaints

- **WHEN** a move hits a placement refusal or a decomposed-parent join cascade runs
- **THEN** the exact error is shown when thrown and joined parents repaint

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

- **WHEN** `Blocked` is picked from `Move to` for a non-blocked card
- **THEN** `section.card-move` confirmation does not appear and `div.card-block-prompt` opens instead

#### Scenario: Blocked no longer uses move confirmation

- **WHEN** `Blocked` is picked from `Move to` for a non-blocked card
- **THEN** `section.card-move` confirmation does not appear and `div.card-block-prompt` opens instead

#### Scenario: Archived still uses move confirmation

- **WHEN** `Archived` is picked from `Move to`
- **THEN** `section.card-move` confirmation appears before apply

---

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

### Requirement: Move follows renders and loads

Every `renderBoard` call (a load, or the result of a create, edit, move, comment, user-label, assign, unassign, board-filter, link-parent, unlink-parent, or session-start command) MUST keep the move state, subject to the drop rule of `Move prompt`. `clear()` and `renderError()` MUST set the move state to `null`, so a load error (`Error` or not) drops an open prompt and a later successful load MUST NOT bring it back. Unlike a create or an edit result, a move, comment, user-label, assign, unassign, board-filter, link-parent, unlink-parent, or session-start result MUST be painted even when no form, panel, or prompt matches it, and it MUST replace the text or the empty surface left by a load error with the saved board, which has no form, no panel, and no prompt. A create, edit, comment, user-label, assign, unassign, board-filter, link-parent, unlink-parent, or session-start result MUST keep an open prompt, subject to the drop rule of `Move prompt` (so if a link-parent or unlink-parent cascade moves the prompt's card into the prompt's target column, or a session-start moves the prompt's card into `running`, `paint()` drops a matching non-busy prompt without error).

#### Scenario: Load error drops the prompt

- **WHEN** a prompt is shown and a load then rejects with an `Error`, or with a non-`Error` value
- **THEN** no `section.card-move` exists after each, and a later successful load does not bring it back

#### Scenario: Move result after a load error

- **WHEN** a move is busy, a load rejects with an `Error` (and in a second run with a non-`Error` value), and the move then resolves
- **THEN** the board is painted with the card in its new column, replacing the error text or the empty surface, with no form, panel, or prompt

#### Scenario: Assign result after a load error

- **WHEN** `onSetCardAssignee`, `onClearCardAssignee`, or `onStartCardSession` is pending, a load rejects with an `Error` (and in another run with a non-`Error` value), and the command then resolves
- **THEN** the saved board replaces the error screen or empty surface, with no form, no `section.card-detail`, and no `section.card-move`

#### Scenario: Create and edit results keep the prompt

- **WHEN** a prompt is shown and a create or an edit result is painted
- **THEN** the prompt is still there

#### Scenario: Second paint keeps one prompt

- **WHEN** a prompt is shown and the board is painted three more times
- **THEN** exactly one `section.card-move` exists and no `.board-columns` row is duplicated

#### Scenario: Comment and label results keep the prompt

- **WHEN** a prompt is shown and a comment, user-label, assign, unassign, board-filter, link-parent, unlink-parent, or session-start result is painted (or an assign/unassign/filter/dependency/session command rejects while the prompt is open)
- **THEN** the prompt is still there

#### Scenario: Dependency command results keep open prompt and paint over load error

- **WHEN** `onLinkCardParent` or `onUnlinkCardParent` resolves after a load error while no panel matches, while a move prompt for an unrelated card/column is open, or while a move prompt targets `todo` / `ready` and the link/unlink cascade already transitions that card into the prompt's target column
- **THEN** the load-error case paints the saved board without form/panel/prompt, the unrelated open-prompt case preserves `section.card-move`, and the cascaded-match case drops `section.card-move` with no error

### Requirement: Move styles

`panel/style.css` MUST define `.card-move` as a flex container with `flex-direction: column` and `gap: var(--board-gap)`, `.card-move-actions` and `.card-detail-move` as flex containers with `flex-wrap: wrap` and `gap: var(--board-gap)`, and `min-width: 0` with `overflow-wrap: anywhere` for `.card-move`, `.card-move-text`, and `.card-move-error`. These rules MUST NOT define a new custom property and MUST contain no `px` value.

#### Scenario: Move styles

- **WHEN** `panel/style.css` is read
- **THEN** it holds those rules, and the rules for `.card-move`, `.card-move-actions`, `.card-detail-move`, `.card-move-text`, and `.card-move-error` contain no `--` definition and no `px`

### Requirement: Move commands use boardSlug

Drag/drop and move-button applies MUST `POST /v1/apply` with required top-level `boardSlug` for the selected board. Moves MUST affect only that board’s tasks.

#### Scenario: Move sends boardSlug

- **WHEN** the user moves a card on selected board `ops`
- **THEN** apply includes `boardSlug: "ops"` and the card’s column changes only on `ops`

### Requirement: Triage decompose moves parent to todo inside composite chain

Mutating `decomposeTriageCard` kind `decompose` MUST leave the parent from `triage` inside the same `applyBoardCommandChain` before `recordTriageDecomposed`. After that chain the parent and every created child MUST be in `ready` when that card has no unfinished direct child and no `resourceWait`, and MUST be in `todo` otherwise. `specifyTriageCard` and decompose `kind: 'specify'` MUST NOT move the parent out of `triage`. Idempotent re-decompose when `triageDecomposedChildIds` is already set MUST NOT move the parent and MUST NOT append move/triage events. After mutating decompose success the parent card `columnId` MUST be `todo` while it has unfinished direct children.

#### Scenario: Specify chain stays in triage

- **WHEN** `specifyTriageCard` succeeds on card `p` in `triage`
- **THEN** the persisted card `p` has `columnId: 'triage'` and `triageSpecified: true`, with no parent `card.moved` for leaving triage

#### Scenario: Idempotent decompose leaves column unchanged

- **WHEN** `decomposeTriageCard` kind decompose hits the marker no-op path
- **THEN** parent `columnId` is unchanged and no `card.moved` for the parent is appended

### Requirement: Raw leave-running still preserves session id

Raw `moveCard` leaving `running` MUST continue to preserve `assigneeSessionId` as today when placement allows the target. Stale dispatch release is a separate command that omits session id and MUST NOT change raw move semantics. Moves that change readiness or running capacity MUST enqueue claim+stale wakes per `board-dispatcher`.

#### Scenario: Drag running to ready preserves session id

- **WHEN** a human moves a specified running leaf with session `s1` to `ready` via `moveCard`
- **THEN** `assigneeSessionId` remains `s1` and differs from `releaseStaleDispatchClaim` omit behavior

### Requirement: Bulk move parent-first ordering

Bulk status moves to `triage`, `todo`, or `ready` MUST apply `moveCard` sequentially in parent-first order among frozen visible targets; ties among siblings MUST use `board.tasks` array order.

#### Scenario: Parent applied before child

- **WHEN** selected parent `p` and child `c` are bulk-moved to `todo`
- **THEN** `moveCard` for `p` runs before `moveCard` for `c`

---

### Requirement: Bulk archive uses living move confirm

Bulk target `archived` MUST show one move-confirmation for the batch (living archive intercept), then sequential `moveCard` to `archived` in parent-first order among frozen targets.

#### Scenario: Single archive confirm then sequential moves

- **WHEN** the user confirms bulk archive for two frozen targets
- **THEN** one confirm precedes two `moveCard` applies in parent-first order

---

### Requirement: Bulk done uses completeCard not move

Bulk target `done` MUST NOT use silent `moveCard` into `done`. It MUST use sequential per-card complete prompts and `completeCard` for each frozen target (with bulk shared-summary refuse per run-history delta).

#### Scenario: Done path uses completeCard

- **WHEN** bulk status targets `done` for a visible selected card
- **THEN** the apply is `completeCard` after that card's prompt, not `moveCard` to `done`

### Requirement: Move preserves runtime pin

`moveCard` MUST preserve `skills`, `model`, and `modelProvider` when present on the moved card.

#### Scenario: Move keeps pin

- **WHEN** a card with `model: 'm1'` and `skills: ['a']` moves from `todo` to `ready`
- **THEN** the card still has the same `model` and `skills`

### Requirement: Preserve goal fields and gate done review moves

`moveCard` MUST preserve goal, tenant, and pin fields via spread. Moves into `done` or `review` when `goal === true` and status is not `match` MUST fail with `Goal judge match required`.

#### Scenario: Move to done without match refused

- **WHEN** a goal card without match is moved to `done`
- **THEN** the command fails with `Goal judge match required` and the card is unchanged

### Requirement: Move into done subject to PR gate

When `moveCard` targets `columnId: 'done'` and the card has `prCompletionContract` and/or `prBoundUrl`, the service MUST apply the PR completion gate before writing the move. Failed checks MUST leave the card in its previous column and record `card.pr_completion_rejected`. Moves into other columns MUST NOT call the checks port for this reason. A `moveCard` into `done` when the card is already in `done` MUST keep the existing domain error and MUST NOT call the port.

#### Scenario: Failed checks block move to done

- **WHEN** a contracted card in `review` is moved to `done` and the port returns rejected
- **THEN** the card remains in `review` and a rejection event is recorded

#### Scenario: Move to todo skips port

- **WHEN** a contracted card is moved to `todo`
- **THEN** the checks port is not called

#### Scenario: Already in done move skips port

- **WHEN** a contracted card already in `done` receives `moveCard` to `done`
- **THEN** the living already-in-column domain error is returned, the checks port is not called, and no `card.pr_completion_rejected` event is written

### Requirement: Move interception opens gate dialogs

Drag and Move-to interception for Done, Blocked, and running→Review MUST continue to open complete, block, and review prompts respectively, and MUST NOT open `section.card-move` for those targets. Those prompts MUST appear in chrome dialogs per `surface-form-chrome`. Archived confirmation MAY remain `section.card-move` or an equivalent focused confirm with primary Move and secondary Cancel.

#### Scenario: Done still bypasses move confirm

- **WHEN** Move to Done is chosen on a card
- **THEN** `section.card-move` is not used for that target and the complete prompt dialog opens

### Requirement: Gate dialogs follow shared chrome accessibility

Done, Blocked, and running-to-Review interceptions MUST keep opening the complete, block, and review prompts and MUST NOT open `section.card-move` for those targets. Those prompts MUST follow `surface-form-chrome` for dialog name, card title in the heading, alert errors, invalid fields, and Cancel while busy. Archived confirmation MUST stay on the living move-confirm path. Domain intercept rules MUST stay unchanged.

#### Scenario: Done still opens the complete dialog

- **WHEN** Move to Done is chosen
- **THEN** the complete prompt dialog opens, `section.card-move` is not used, and the dialog heading includes the card title

#### Scenario: Archived still uses move confirmation

- **WHEN** Move to Archived is chosen
- **THEN** the living archived move confirmation appears before apply

#### Scenario: Running to review still opens review

- **WHEN** a running card is moved to Review
- **THEN** the review prompt dialog opens and no raw `moveCard` is sent before confirm

### Requirement: Move confirmation actions follow token rules

Inline move confirmation Move/Cancel buttons MUST remain readable under surface-form-chrome token pairing (no solid primary with `--oc-primary-text`). Move MUST be primary; Cancel MUST be ghost/secondary with a resting affordance.

#### Scenario: Move confirm Cancel is ghost

- **WHEN** a move confirmation strip is shown
- **THEN** Cancel uses a ghost or secondary variant and Move uses default/primary
