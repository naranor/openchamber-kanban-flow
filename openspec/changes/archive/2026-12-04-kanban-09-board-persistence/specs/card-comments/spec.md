## MODIFIED Requirements

### Requirement: Comment and label commands

`BoardHandlers` MUST include `onAddComment(cardId: string, text: string): Promise<BoardState>` and `onSetUserLabel(label: string): Promise<BoardState>`. In `src/ui/boardReady.ts`, both commands MUST run through the same private `applyAndSave` function as create, edit, and move: on each call, wait behind the per-surface queue `tail`, read `loadBoard(BOARD_STORAGE_KEY)` on the host of the latest ready call (rejecting with `Host is not ready` if none, a guard unreachable through the public API because handlers reach the renderer only after a ready call), apply `applyBoardCommand(board, { type: 'addComment', input: { id: cardId, text, nowIso: deps.nowIso() } })` or `applyBoardCommand(board, { type: 'setUserLabel', input: { label, nowIso: deps.nowIso() } })`, persist through the single `saveBoard(BOARD_STORAGE_KEY, outcome.board, outcome.events.length === 0 ? undefined : { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: outcome.events })` call site in `src/ui/boardReady.ts`, and after `saveBoard` resolves, when `host === latestHost` increase the load token by one and call `renderer.setEvents(nextEvents)` (when `nextEvents !== undefined`); in every case `applyAndSave` MUST resolve `outcome.board`. Every throw (read error, domain error, size error, write/rollback error) MUST reject with that same error (or the composite rollback error defined in `board-persistence` if rollback itself fails), MUST NOT call `storage.set` after a domain or size error, MUST NOT change the load token or update `renderer.setEvents`, and MUST NOT stop later queued commands. Both commands MUST re-read the stored board before writing (so `onAddComment` writes the `userLabel` stored at write time and detects cards deleted elsewhere), MUST persist `card.commented` (`onAddComment`) or `board.user_label_set` (`onSetUserLabel`, calling `deps.nowIso()`) to `kanban-flow.events` alongside `kanban-flow.board` per `board-persistence`, and MUST NOT create any storage key other than `kanban-flow.board` and `kanban-flow.events` (calling `storage.delete` only inside `saveBoard` rollback when `kanban-flow.events` did not previously exist and the `kanban-flow.board` write rejected). Both the panel and the page MUST expose both commands; neither surface refreshes the other, and if two commands read the same board, the later `BOARD_STORAGE_KEY` write wins for `kanban-flow.board` and the later `EVENT_LOG_STORAGE_KEY` write wins for `kanban-flow.events`.

#### Scenario: Add comment command writes once

- **WHEN** storage holds a board with card `a` and `userLabel` `'Ann'` and `onAddComment('a', 'Hi')` runs with clock `'2026-12-04T05:00:00.000Z'`
- **THEN** `saveBoard` runs once, appending `{ kind: 'card.commented', cardId: 'a', author: 'Ann', timestamp: '2026-12-04T05:00:00.000Z' }` to `kanban-flow.events` and writing `kanban-flow.board` with the appended comment on `a`, updates `renderer.setEvents`, and resolves that board

#### Scenario: Set user label command writes once

- **WHEN** storage holds a board with card `a` and `onSetUserLabel('  Ann  ')` runs with clock `'2026-12-04T05:00:00.000Z'`
- **THEN** `saveBoard` runs once, appending `{ kind: 'board.user_label_set', userLabel: 'Ann', timestamp: '2026-12-04T05:00:00.000Z' }` to `kanban-flow.events` and writing `kanban-flow.board` with `userLabel` `'Ann'`, updates `renderer.setEvents`, and resolves that board

#### Scenario: Command failures do not write

- **WHEN** the read rejects with `e`, or `text` is blank, or `cardId` is missing, or `userLabel` is unset on `onAddComment`, or `label` is blank on `onSetUserLabel`
- **THEN** the command rejects with that error, `storage.set` is not called, and the load token is unchanged

#### Scenario: Write failure

- **WHEN** `storage.set` rejects with `e` on `kanban-flow.events` or on `kanban-flow.board` (rolling back `kanban-flow.events`) on `onAddComment` or `onSetUserLabel`
- **THEN** the command rejects with `e`, `kanban-flow.events` returns to its prior state, and the load token is unchanged

#### Scenario: Oversize comment is refused

- **WHEN** adding a comment or setting a label makes the serialized board exceed `GUEST_STORAGE_VALUE_BYTES` UTF-8 bytes
- **THEN** the command rejects with `Board is too large for host storage: <bytes> bytes, limit 65536` and `storage.set` is not called

#### Scenario: Event log oversize

- **WHEN** `kanban-flow.events` plus the appended `card.commented` or `board.user_label_set` event exceeds `GUEST_STORAGE_VALUE_BYTES` UTF-8 bytes
- **THEN** the command rejects with `Event log is too large for host storage: <bytes> bytes, limit 65536`, `storage.set` is not called on either key, and the load token is unchanged

#### Scenario: Earlier load does not overwrite a comment

- **WHEN** a load starts, then `onAddComment` succeeds, then the earlier load settles with the old board
- **THEN** the earlier load does not paint

#### Scenario: Comment and label commands share the queue

- **WHEN** `onSetUserLabel('Ann')` and `onAddComment('a', 'Hi')` are called before the first write settles
- **THEN** the second reads only after the first has saved, and the stored board and event log hold `'Ann'`, the comment by `'Ann'`, `board.user_label_set`, and `card.commented`

#### Scenario: Rejection does not stop the queue

- **WHEN** `onAddComment('a', ' ')` rejects and `onSetUserLabel('Ann')` was queued right after
- **THEN** `onSetUserLabel('Ann')` still runs and saves

#### Scenario: One save site and no storage in renderers

- **WHEN** `src/ui/boardReady.ts`, `src/panel.ts`, `src/page.ts`, `src/ui/surfaceRenderer.ts`, `src/ui/cardEvents.ts`, and `src/ui/formatTime.ts` are read
- **THEN** `src/ui/boardReady.ts` contains exactly one `saveBoard(` call and none of the other five files contains `saveBoard`, `.get(`, `.set(`, or `.delete(`

#### Scenario: Both surfaces share storage

- **WHEN** the panel and the page share one store and each sends one comment sequentially via `onAddComment`
- **THEN** each surface writes `kanban-flow.events` and `kanban-flow.board`, and the stored board and event log hold both comments and `card.commented` events in order

#### Scenario: Only the board key

- **WHEN** `onAddComment` and `onSetUserLabel` complete (and separately when rollback recovers a failed second write)
- **THEN** every `storage.get` and `storage.set` call uses only `kanban-flow.board` and `kanban-flow.events`, no other storage key is created, and `storage.delete` is never called during successful writes (only during rollback when `kanban-flow.events` was absent prior to a failed `kanban-flow.board` write)

#### Scenario: Setting the same label still writes

- **WHEN** storage holds `userLabel` `'Ann'` and `onSetUserLabel('Ann')` runs
- **THEN** `saveBoard` writes `kanban-flow.events` with `board.user_label_set` and writes `kanban-flow.board`

#### Scenario: Commenting on a card deleted elsewhere fails without writing

- **WHEN** `onAddComment('a', 'Hi')` runs after card `a` was removed from storage
- **THEN** the promise rejects with `Card not found: a` and `storage.set` is not called

#### Scenario: Comment uses the label currently in storage

- **WHEN** the panel painted `userLabel` `'A'`, storage was updated to `userLabel` `'B'`, and `onAddComment('a', 'Hi')` runs
- **THEN** the saved comment has `author` `'B'` and the appended `card.commented` event has `author` `'B'`

#### Scenario: Overlapping cross-surface commands follow last write

- **WHEN** the panel's `onAddComment` and the page's `onSetUserLabel` both read the initial board before either writes
- **THEN** the later `BOARD_STORAGE_KEY` write determines the stored board and the later `EVENT_LOG_STORAGE_KEY` write determines the stored event log

### Requirement: Comment feed and composer UI

`SurfaceRenderer` MUST define `COMMENT_ROWS = 3` (layout only, not an input limit). In view mode only of `section.card-detail`, the renderer MUST paint one `section.card-comments` immediately after `div.card-detail-move` and immediately before `section.card-events` (the last child of `section.card-detail`, while `section.card-assignee` appears between `div.card-detail-priority` and `div.card-detail-description`, and `section.card-dependencies` appears between `div.card-detail-description` and `div.card-detail-error`/`div.card-detail-actions`). Edit mode MUST paint neither `section.card-comments` nor `section.card-events`. Inside `section.card-comments`, the renderer MUST mount in order:
1. `div.card-comments-title` with `textContent` equal to `Comments <n>` (base-10 count of the painted card's comments).
2. `div.card-comment-list`, always present: when the card has no comments, one `div.card-comment-empty` with `textContent` equal to `No comments yet`; otherwise for each comment in stored order, one `div.card-comment` containing `div.card-comment-author` (`comment.author`), `time.card-comment-time` (with `datetime` and `title` attributes equal to `comment.createdAtIso` as stored, and `textContent` formatted by shared `formatDisplayTime(comment.createdAtIso)` from `src/ui/formatTime.ts`: `new Date(comment.createdAtIso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })` using the host environment locale intentionally when `!Number.isNaN(new Date(comment.createdAtIso).getTime())`, and raw `comment.createdAtIso` otherwise), and `div.card-comment-text` (`comment.text`). All comment texts MUST be set via `textContent` (no `mountText`, no Markdown, no links, no `innerHTML`), and `authorKind` MUST NOT be rendered.
3. `isNameFormShown(label, detail)` MUST be `label === undefined || detail.nameEditing || detail.nameBusy`; both the feed's name-form condition and `holdsDrafts(state, detail)` MUST use this predicate. Either the name form when `isNameFormShown(board.userLabel, detail)` is `true`: one `div.card-comment-name` containing one `mountTextField` labeled `Your name` (value `detail.nameDraft`, disabled while `detail.nameBusy`), one `div.card-comment-name-error` (via `textContent`) only when `detail.nameError` is defined, and one `div.card-comment-name-actions` containing `mountButton` `Save name` (`loading: detail.nameBusy`) and, only when `board.userLabel` is defined, `mountButton` `Cancel` (`disabled: detail.nameBusy`).
4. Or the composer otherwise: one `div.card-comment-as` containing `span.card-comment-as-text` (`textContent` `Commenting as <userLabel>`) and `mountButton` `Change name` (`disabled: detail.commentBusy`), followed by one `div.card-comment-compose` containing one multiline `mountTextField` labeled `Comment` (`rows: COMMENT_ROWS`, value `detail.commentDraft`, disabled while `detail.commentBusy`), one `div.card-comment-error` (via `textContent`) only when `detail.commentError` is defined, and one `div.card-comment-actions` containing `mountButton` `Send` (`loading: detail.commentBusy`).

Field `onChange` handlers MUST update `detail.commentDraft` or `detail.nameDraft` without repainting. `Send` MUST do nothing while `detail.commentBusy` or when `detail.mode !== 'view'`; otherwise it MUST set `commentBusy = true`, clear `commentError`, repaint, and call `handlers.onAddComment(cardId, detail.commentDraft)` (not blocking blank drafts in the UI so domain errors show in `div.card-comment-error`). On `Send` resolve, when the open panel still has the same `detailId`, the renderer MUST set `commentBusy = false`, `commentDraft = ''`, and `commentError = undefined`; in every case (including when the panel closed, changed, or a load error ran) it MUST call `renderBoard(next, handlers)`. On `Send` reject with the same `detailId`, it MUST set `commentBusy = false`, set `commentError` to `error.message` (`String(reason)` for non-`Error`), keep `commentDraft`, and repaint; rejects for another `detailId` or no panel MUST be ignored. `Change name` (when not `commentBusy` and in view mode) MUST set `nameEditing = true`, `nameDraft` to the painted `userLabel`, clear `nameError`, and repaint. `Save name` MUST do nothing while `detail.nameBusy` or when `detail.mode !== 'view'`; otherwise it MUST set `nameBusy = true`, clear `nameError`, repaint, and call `handlers.onSetUserLabel(detail.nameDraft)`. On `Save name` resolve, when the open panel still has the same `detailId`, the renderer MUST set `nameBusy = false`, `nameEditing = false`, `nameDraft = ''`, and `nameError = undefined`; in every case it MUST call `renderBoard(next, handlers)`. On `Save name` reject with the same `detailId`, it MUST set `nameBusy = false`, set `nameError` to `error.message` (`String(reason)` for non-`Error`), keep `nameDraft`, and repaint (if after this repaint the name form is not shown because a load already set `userLabel`, the paint-time reset clears `nameDraft` and `nameError` so `nameError` is not shown); otherwise ignored. `Cancel` in the name form (when not `nameBusy` and `board.userLabel` is defined) MUST set `nameEditing = false`, `nameDraft = ''`, clear `nameError`, and repaint.

A busy `Send` or `Save name`, or `nameEditing`, MUST NOT block `Edit`, `Close`, `Move to`, `Assignee`, `Unassign`, `Add parent`, `Remove`, drag and drop, or the create form. `Edit` during a busy `Send` or `Save name` MUST switch to edit mode leaving comment/name/assignee/dependency flags and pending promises intact; returning via `Cancel` or `Save` MUST show the current comment/name/assignee/dependency state (including any error received while in edit mode). Comment and label results MUST keep an open create form and an open move prompt (subject to the prompt drop rules). The caption `Commenting as <userLabel>` MUST show the `userLabel` of the board painted last; it therefore differs from the label stored by the other surface until the next paint. `Send` MUST still write the label currently stored in storage and refresh the caption on resolve. `src/ui/surfaceRenderer.ts` MUST have no match for the case-sensitive regular expression `/blocked|done|archived/` anywhere in the file (comments, strings, and substrings of other words included) and MUST make no `focus(` or `scrollIntoView` call when painting the comment section or after a send/save.

#### Scenario: Comment section position and empty feed

- **WHEN** a card with no comments is opened in view mode
- **THEN** `section.card-comments` appears after `div.card-detail-move` and immediately before trailing `section.card-events` (while `section.card-assignee` sits between `div.card-detail-priority` and `div.card-detail-description`, and `section.card-dependencies` sits after `div.card-detail-description`), `div.card-comments-title` reads `Comments 0`, and `div.card-comment-list` contains `div.card-comment-empty` with text `No comments yet`
- **WHEN** the board has `userLabel` `'Ann'`
- **THEN** the `Comment` field is a `textarea` with `rows` equal to `3`

#### Scenario: Comment feed renders plain text and ISO timestamps

- **WHEN** a card with two non-date comments (`<b>x</b>` at `T1` by `Ann`, `second` at `T2` by `<i>Bob</i>`) is opened in view mode, and in another card a comment has valid ISO timestamp `'2026-12-04T10:30:00.000Z'`
- **THEN** the first card shows `div.card-comments-title` equal to `Comments 2`, its first comment shows `Ann`, `<time datetime="T1" title="T1">T1</time>`, and literal text `<b>x</b>` with no `b` element, its second shows literal text `<i>Bob</i>` with no `i` element, `authorKind` does not appear, and the ISO-timestamp comment shows `Comments 1` and `<time>` with `datetime="2026-12-04T10:30:00.000Z"`, `title="2026-12-04T10:30:00.000Z"`, and `textContent` equal to `new Date('2026-12-04T10:30:00.000Z').toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })`

#### Scenario: No label shows name form without Cancel

- **WHEN** a card is opened on a board without `userLabel`
- **THEN** `section.card-comments` renders `Your name` and `Save name` with no `Cancel`, no `Comment` field, and no `Send`
- **WHEN** `Save name` is pressed with `"   "`
- **THEN** `div.card-comment-name-error` shows `User label is required`
- **WHEN** `'Ann'` is entered and `Save name` is pressed
- **THEN** `section.card-comments` renders `Commenting as Ann`, `Change name`, `Comment`, and `Send`

#### Scenario: Name save busy and failure

- **WHEN** `onSetUserLabel` is pending
- **THEN** the `Your name` field is disabled, `Save name` is `loading`, and `Cancel` (when shown) is disabled
- **WHEN** `onSetUserLabel` rejects with `Error('boom')` and in another run with `'7'`
- **THEN** `div.card-comment-name-error` shows `boom` and `7`, `nameDraft` stays in `Your name`, and `Save name` is not `loading`

#### Scenario: Send comment succeeds and handles errors

- **WHEN** draft `'Hi'` is typed in `Comment` and `Send` is pressed
- **THEN** `onAddComment('a', 'Hi')` is called once, `Send` is `loading`, `Comment` and `Change name` are disabled, and on resolve the feed shows the comment and the draft is `''`
- **WHEN** `onAddComment` rejects with `Error('boom')` and in another run with `'7'`
- **THEN** `div.card-comment-error` shows `boom` and `7`, the draft is kept, and `Send` is not loading

#### Scenario: Blank comment draft shows domain error

- **WHEN** `Send` is pressed with draft `"   "`
- **THEN** `div.card-comment-error` shows `Comment text is required` and `storage.set` is not called

#### Scenario: Stale board errors show in comment error

- **WHEN** card `a` was removed or `userLabel` was cleared in storage by the other surface and `Send` is pressed
- **THEN** `div.card-comment-error` shows `Card not found: a` (or `User label is not set`), `commentDraft` is kept, and `Send` is not loading

#### Scenario: Oversize comment shows error in UI

- **WHEN** saving a comment causes `saveBoard` to reject because serialized bytes exceed `GUEST_STORAGE_VALUE_BYTES`
- **THEN** `div.card-comment-error` shows `Board is too large for host storage: <bytes> bytes, limit 65536`, `commentDraft` is kept, `Send` is not loading, and `storage.set` is not called

#### Scenario: Result for a gone panel still repaints

- **WHEN** `Send` is pressed, `Close` is pressed while it is pending, the send resolves, and the card is reopened
- **THEN** the reopened feed shows the new comment with no error and an empty draft

#### Scenario: Reopened panel is not busy

- **WHEN** `Send` is pending, `Close` is pressed, and the same card is opened again before the first send settles
- **THEN** the reopened `Send` button is not `loading` (allowing another send while writes remain serialized by the surface queue)

#### Scenario: Stale caption writes stored label and refreshes

- **WHEN** the panel paints `Commenting as A`, storage is updated to `userLabel` `'B'` by the other surface, and `Send` writes `'Hi'`
- **THEN** the saved comment has `author` `'B'` and after the result the caption reads `Commenting as B`

#### Scenario: Change name and Cancel

- **WHEN** `Change name` is pressed while `userLabel` is `'Ann'`
- **THEN** the name form opens with `Your name` prefilled with `'Ann'` and a `Cancel` button
- **WHEN** `Cancel` is pressed
- **THEN** the composer returns with `Commenting as Ann` and no error
- **WHEN** `Change name` is pressed, `'Bob'` is saved with `Save name`, and a previous comment existed
- **THEN** the composer shows `Commenting as Bob` and the previous comment keeps author `'Ann'`

#### Scenario: Edit during busy send or name save

- **WHEN** `Send` is pending and `Edit` is pressed
- **THEN** edit mode opens without blocking
- **WHEN** the pending `Send` rejects while in edit mode and `Cancel` returns to view mode
- **THEN** `div.card-comment-error` shows the error
- **WHEN** the pending `Send` resolves while in edit mode with edit draft `'Draft'`
- **THEN** the board updates and the edit draft `'Draft'` stays intact
- **WHEN** `Save name` is pending and `Edit` is pressed, then rejects while in edit mode, and `Cancel` returns to view mode
- **THEN** edit mode opened without blocking and `div.card-comment-name-error` shows the error

#### Scenario: Independent from create form and move prompt

- **WHEN** card `a` has at least one parent link and another candidate card on the board while no dependency command is busy, and `Send` is busy while a create form has draft `'new'` and a move prompt is shown
- **THEN** `Create`, `Edit`, `Close`, `Move to`, `Add parent`, `Remove`, and drag-and-drop remain enabled, and a resolved `Send` keeps the open create form and move prompt

#### Scenario: Comment source stays clean

- **WHEN** `src/ui/surfaceRenderer.ts` is read
- **THEN** it has no match for the case-sensitive regular expression `/blocked|done|archived/` anywhere in the file

#### Scenario: Comment UI makes no focus or scroll call

- **WHEN** painting the comment section, `Send`, and `Save name` run with spies on `focus` and `scrollIntoView`
- **THEN** neither method is called by comment painting or send/save

#### Scenario: Both surfaces paint comments

- **WHEN** the panel and page entry points wire `createBoardReady` with `SurfaceRenderer`, and two mounted surfaces each open card `a`, set `userLabel`, and send a comment
- **THEN** both surfaces render the name form, transition to `Commenting as ...`, paint the saved comment identically, and persist the board and event log to storage
