## ADDED Requirements

### Requirement: Domain comment and label functions

The domain MUST export `CommentAuthorKind`, `CardComment`, `AddCommentInput`, `SetUserLabelInput`, `addComment`, and `setUserLabel` from `src/domain/index.ts`. `CommentAuthorKind` MUST be `'human'`. `CardComment` MUST have `readonly` fields `author: string`, `authorKind: CommentAuthorKind`, `text: string`, and `createdAtIso: string`, and MUST have no `id` field. `TaskCard` MAY carry `readonly comments?: readonly CardComment[]`; the domain MUST never create a card with an empty `comments` array (`comments` is absent when empty or has at least one item). `BoardState` MAY carry `readonly userLabel?: string`. `addComment(board, input)` MUST take `input = { id, text, nowIso }` and MUST check, in this order: if `input.text.trim()` is empty it MUST throw `Comment text is required`; if no task has `input.id` it MUST throw `Card not found: <id>`; if `board.userLabel` is `undefined` or `board.userLabel.trim()` is empty it MUST throw `User label is not set`. Otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, tasks }`, where `tasks` has the same length and order as `board.tasks`, every other task is the same object reference, and only the matching task is replaced at the same index by `{ ...old, comments: [...(old.comments ?? []), { author: board.userLabel, authorKind: 'human', text: input.text, createdAtIso: input.nowIso }] }`. `addComment` MUST accept a card in any of the eight columns (`archived` included), MUST keep all other fields of the card (`updatedAtIso`, `columnId`, `priority`, `title`, and `description` included) unchanged, MUST store `input.text` as given without trimming (only the emptiness check trims), MUST read `author` exclusively from `board.userLabel` (never passed by the caller), and MUST preserve `board.userLabel`. `setUserLabel(board, input)` MUST take `input = { label }` and, when `input.label.trim()` is empty, MUST throw `User label is required`; otherwise it MUST return `{ ...board, columns: BOARD_COLUMNS, userLabel: input.label.trim() }` with the exact same `board.tasks` array reference. Setting an equal label again MUST succeed, and `setUserLabel` MUST NOT rewrite the `author` of existing comments. `addComment` and `setUserLabel` MUST NOT mutate their input board or input argument, also when they throw. `addComment` and `setUserLabel` MUST NOT impose a limit on label length, comment length, or number of comments per card.

#### Scenario: Add a comment

- **WHEN** `addComment` runs on a board with card `a` (no comments) and `userLabel` `'Ann'`, with `text: 'Hi'` and `nowIso: 'T'`
- **THEN** card `a` has `comments` equal to `[{ author: 'Ann', authorKind: 'human', text: 'Hi', createdAtIso: 'T' }]`, its `updatedAtIso`, `columnId`, `priority`, `title`, and `description` are unchanged, `board.userLabel` is kept as `'Ann'`, and `columns` equals `BOARD_COLUMNS`

#### Scenario: Second comment goes last

- **WHEN** card `a` already has one comment and `addComment` adds a second comment on index 1 of three tasks
- **THEN** the new comment is appended after the first, `tasks` keeps length 3 and the same index for `a`, and tasks 0 and 2 are the same objects as in the input board

#### Scenario: Check order of addComment

- **WHEN** `addComment` runs (1) with blank text, missing id, and unset `userLabel`, (2) with text `'x'`, missing id, and unset `userLabel`, (3) with text `'x'`, existing id `'a'`, and unset `userLabel`, and (4) with text `'x'`, existing id `'a'`, and `userLabel: '  '`
- **THEN** the thrown messages are `Comment text is required`, `Card not found: <id>`, `User label is not set`, and `User label is not set`

#### Scenario: Comment on any column

- **WHEN** `addComment` runs for a card in each of the eight columns, `archived` included
- **THEN** the comment is appended in each case and the card stays in its column

#### Scenario: Text is stored as given

- **WHEN** `addComment` runs with `'  a\nb  '` and then with `'   '`
- **THEN** the first stores `'  a\nb  '` verbatim and the second throws `Comment text is required`

#### Scenario: Set user label

- **WHEN** `setUserLabel` runs on a board with `label: '  Ann  '` and then runs again with `label: 'Ann'`
- **THEN** both succeed, `userLabel` is `'Ann'`, `tasks` is the exact same array reference, and `columns` equals `BOARD_COLUMNS`

#### Scenario: Setting an empty label rejects

- **WHEN** `setUserLabel` runs with `""`, `"   "`, or `"\t\n"`
- **THEN** it throws `User label is required`

#### Scenario: Existing comments keep their author

- **WHEN** card `a` has a comment with `author` `'Ann'` and `setUserLabel` sets `'Bob'`
- **THEN** the existing comment keeps `author` `'Ann'`

#### Scenario: Input board is not mutated

- **WHEN** `addComment` succeeds and throws for each error, and `setUserLabel` succeeds and throws
- **THEN** the input board and input objects are deep-equal to their copies taken before each call

#### Scenario: No domain limit

- **WHEN** `addComment` receives a 100000-character comment text and `setUserLabel` receives a long label
- **THEN** both succeed at the domain level without truncation (the only limit is the serialized board byte limit in `saveBoard`)

### Requirement: Comment and label commands

`BoardHandlers` MUST include `onAddComment(cardId: string, text: string): Promise<BoardState>` and `onSetUserLabel(label: string): Promise<BoardState>`. In `src/ui/boardReady.ts`, both commands MUST run through the same private `applyAndSave` function as create, edit, and move: on each call, wait behind the per-surface queue `tail`, read `loadBoard(BOARD_STORAGE_KEY)` on the host of the latest ready call (rejecting with `Host is not ready` if none, a guard unreachable through the public API because handlers reach the renderer only after a ready call), apply `addComment(board, { id: cardId, text, nowIso: deps.nowIso() })` or `setUserLabel(board, { label })`, save through the single `saveBoard(` call site in `src/ui/boardReady.ts`, increment the load token by one, and resolve `next` in the same synchronous step. Every throw (read error, domain error, size error, write error) MUST reject with that same error, MUST NOT call `storage.set` after a domain or size error, MUST NOT change the load token, and MUST NOT stop later queued commands. Both commands MUST re-read the stored board before writing (so `onAddComment` writes the `userLabel` stored at write time and detects cards deleted elsewhere), MUST NOT write any event log entry in this slice, and MUST NOT create any storage key other than `kanban-flow.board`. Both the panel and the page MUST expose both commands; neither surface refreshes the other, and if two commands read the same board, the later `storage.set` wins.

#### Scenario: Add comment command writes once

- **WHEN** storage holds a board with card `a` and `userLabel` `'Ann'` and `onAddComment('a', 'Hi')` runs with clock `'2026-12-04T05:00:00.000Z'`
- **THEN** `storage.set` is called once with key `kanban-flow.board` and the board holding the appended comment on `a`, and the promise resolves that board

#### Scenario: Set user label command writes once

- **WHEN** storage holds a board with card `a` and `onSetUserLabel('  Ann  ')` runs
- **THEN** `storage.set` is called once with key `kanban-flow.board` and the board holding `userLabel` `'Ann'`, and the promise resolves that board

#### Scenario: Command failures do not write

- **WHEN** the read rejects with `e`, or `text` is blank, or `cardId` is missing, or `userLabel` is unset on `onAddComment`, or `label` is blank on `onSetUserLabel`
- **THEN** the command rejects with that error, `storage.set` is not called, and the load token is unchanged

#### Scenario: Write failure

- **WHEN** `storage.set` rejects with `e` on `onAddComment` or `onSetUserLabel`
- **THEN** the command rejects with `e`, `storage.set` was called once, and the load token is unchanged

#### Scenario: Oversize comment is refused

- **WHEN** adding a comment or setting a label makes the serialized board exceed `GUEST_STORAGE_VALUE_BYTES` UTF-8 bytes
- **THEN** the command rejects with `Board is too large for host storage: <bytes> bytes, limit 65536` and `storage.set` is not called

#### Scenario: Earlier load does not overwrite a comment

- **WHEN** a load starts, then `onAddComment` succeeds, then the earlier load settles with the old board
- **THEN** the earlier load does not paint

#### Scenario: Comment and label commands share the queue

- **WHEN** `onSetUserLabel('Ann')` and `onAddComment('a', 'Hi')` are called before the first write settles
- **THEN** the second reads only after the first has saved, and the stored board holds `'Ann'` and the comment by `'Ann'`

#### Scenario: Rejection does not stop the queue

- **WHEN** `onAddComment('a', ' ')` rejects and `onSetUserLabel('Ann')` was queued right after
- **THEN** `onSetUserLabel('Ann')` still runs and saves

#### Scenario: One save site and no storage in renderers

- **WHEN** `src/ui/boardReady.ts`, `src/panel.ts`, `src/page.ts`, and `src/ui/surfaceRenderer.ts` are read
- **THEN** `src/ui/boardReady.ts` contains exactly one `saveBoard(` call and none of the other three files contains `saveBoard`, `.get(`, `.set(`, or `.delete(`

#### Scenario: Both surfaces share storage

- **WHEN** the panel and the page share one store and each sends one comment sequentially via `onAddComment`
- **THEN** two `storage.set` calls occur and the stored board holds both comments in order

#### Scenario: Only the board key

- **WHEN** `onAddComment` and `onSetUserLabel` complete
- **THEN** every `storage.get` and `storage.set` call uses only `kanban-flow.board`, and `storage.delete` is never called

#### Scenario: Setting the same label still writes

- **WHEN** storage holds `userLabel` `'Ann'` and `onSetUserLabel('Ann')` runs
- **THEN** `storage.set` is called once with `kanban-flow.board`

#### Scenario: Commenting on a card deleted elsewhere fails without writing

- **WHEN** `onAddComment('a', 'Hi')` runs after card `a` was removed from storage
- **THEN** the promise rejects with `Card not found: a` and `storage.set` is not called

#### Scenario: Comment uses the label currently in storage

- **WHEN** the panel painted `userLabel` `'A'`, storage was updated to `userLabel` `'B'`, and `onAddComment('a', 'Hi')` runs
- **THEN** the saved comment has `author` `'B'`

#### Scenario: Overlapping cross-surface commands follow last write

- **WHEN** the panel's `onAddComment` and the page's `onSetUserLabel` both read the initial board before either writes
- **THEN** the later `storage.set` determines the stored board

### Requirement: Comment feed and composer UI

`SurfaceRenderer` MUST define `COMMENT_ROWS = 3` (layout only, not an input limit). In view mode only of `section.card-detail`, the renderer MUST paint one `section.card-comments` immediately after `div.card-detail-move`. Edit mode MUST paint no `section.card-comments`. Inside `section.card-comments`, the renderer MUST mount in order:
1. `div.card-comments-title` with `textContent` equal to `Comments <n>` (base-10 count of the painted card's comments).
2. `div.card-comment-list`, always present: when the card has no comments, one `div.card-comment-empty` with `textContent` equal to `No comments yet`; otherwise for each comment in stored order, one `div.card-comment` containing `div.card-comment-author` (`comment.author`), `time.card-comment-time` (with both `datetime` attribute and `textContent` equal to `comment.createdAtIso` as stored, with no locale formatting), and `div.card-comment-text` (`comment.text`). All comment texts MUST be set via `textContent` (no `mountText`, no Markdown, no links, no `innerHTML`), and `authorKind` MUST NOT be rendered.
3. `isNameFormShown(label, detail)` MUST be `label === undefined || detail.nameEditing || detail.nameBusy`; both the feed's name-form condition and `holdsDrafts(state, detail)` MUST use this predicate. Either the name form when `isNameFormShown(board.userLabel, detail)` is `true`: one `div.card-comment-name` containing one `mountTextField` labeled `Your name` (value `detail.nameDraft`, disabled while `detail.nameBusy`), one `div.card-comment-name-error` (via `textContent`) only when `detail.nameError` is defined, and one `div.card-comment-name-actions` containing `mountButton` `Save name` (`loading: detail.nameBusy`) and, only when `board.userLabel` is defined, `mountButton` `Cancel` (`disabled: detail.nameBusy`).
4. Or the composer otherwise: one `div.card-comment-as` containing `span.card-comment-as-text` (`textContent` `Commenting as <userLabel>`) and `mountButton` `Change name` (`disabled: detail.commentBusy`), followed by one `div.card-comment-compose` containing one multiline `mountTextField` labeled `Comment` (`rows: COMMENT_ROWS`, value `detail.commentDraft`, disabled while `detail.commentBusy`), one `div.card-comment-error` (via `textContent`) only when `detail.commentError` is defined, and one `div.card-comment-actions` containing `mountButton` `Send` (`loading: detail.commentBusy`).

Field `onChange` handlers MUST update `detail.commentDraft` or `detail.nameDraft` without repainting. `Send` MUST do nothing while `detail.commentBusy` or when `detail.mode !== 'view'`; otherwise it MUST set `commentBusy = true`, clear `commentError`, repaint, and call `handlers.onAddComment(cardId, detail.commentDraft)` (not blocking blank drafts in the UI so domain errors show in `div.card-comment-error`). On `Send` resolve, when the open panel still has the same `detailId`, the renderer MUST set `commentBusy = false`, `commentDraft = ''`, and `commentError = undefined`; in every case (including when the panel closed, changed, or a load error ran) it MUST call `renderBoard(next, handlers)`. On `Send` reject with the same `detailId`, it MUST set `commentBusy = false`, set `commentError` to `error.message` (`String(reason)` for non-`Error`), keep `commentDraft`, and repaint; rejects for another `detailId` or no panel MUST be ignored. `Change name` (when not `commentBusy` and in view mode) MUST set `nameEditing = true`, `nameDraft` to the painted `userLabel`, clear `nameError`, and repaint. `Save name` MUST do nothing while `detail.nameBusy` or when `detail.mode !== 'view'`; otherwise it MUST set `nameBusy = true`, clear `nameError`, repaint, and call `handlers.onSetUserLabel(detail.nameDraft)`. On `Save name` resolve, when the open panel still has the same `detailId`, it MUST set `nameBusy = false`, `nameEditing = false`, `nameDraft = ''`, and `nameError = undefined`; in every case it MUST call `renderBoard(next, handlers)`. On `Save name` reject with the same `detailId`, it MUST set `nameBusy = false`, set `nameError` to `error.message` (`String(reason)` for non-`Error`), keep `nameDraft`, and repaint (if after this repaint the name form is not shown because a load already set `userLabel`, the paint-time reset clears `nameDraft` and `nameError` so `nameError` is not shown); otherwise ignored. `Cancel` in the name form (when not `nameBusy` and `board.userLabel` is defined) MUST set `nameEditing = false`, `nameDraft = ''`, clear `nameError`, and repaint.

A busy `Send` or `Save name`, or `nameEditing`, MUST NOT block `Edit`, `Close`, `Move to`, drag and drop, or the create form. `Edit` during a busy `Send` or `Save name` MUST switch to edit mode leaving comment/name flags and pending promises intact; returning via `Cancel` or `Save` MUST show the current comment/name state (including any error received while in edit mode). Comment and label results MUST keep an open create form and an open move prompt (subject to the prompt drop rules). The caption `Commenting as <userLabel>` MUST show the `userLabel` of the board painted last; it therefore differs from the label stored by the other surface until the next paint. `Send` MUST still write the label currently stored in storage and refresh the caption on resolve. `src/ui/surfaceRenderer.ts` MUST have no match for the case-sensitive regular expression `/blocked|done|archived/` anywhere in the file (comments, strings, and substrings of other words included) and MUST make no `focus(` or `scrollIntoView` call when painting the comment section or after a send/save.

#### Scenario: Comment section position and empty feed

- **WHEN** a card with no comments is opened in view mode
- **THEN** `section.card-comments` appears after `div.card-detail-move`, `div.card-comments-title` reads `Comments 0`, and `div.card-comment-list` contains `div.card-comment-empty` with text `No comments yet`
- **WHEN** the board has `userLabel` `'Ann'`
- **THEN** the `Comment` field is a `textarea` with `rows` equal to `3`

#### Scenario: Comment feed renders plain text and ISO timestamps

- **WHEN** a card with two comments (`<b>x</b>` at `T1` by `Ann`, `second` at `T2` by `<i>Bob</i>`) is opened in view mode
- **THEN** `div.card-comments-title` reads `Comments 2`, two `div.card-comment` nodes appear in stored order, the first contains `Ann`, `<time datetime="T1">T1</time>`, and literal text `<b>x</b>` with no `b` element, the second shows literal text `<i>Bob</i>` with no `i` element, and `authorKind` does not appear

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

- **WHEN** `Send` is busy while a create form has draft `'new'` and a move prompt is shown
- **THEN** `Create`, `Edit`, `Close`, `Move to`, and drag-and-drop remain enabled, and a resolved `Send` keeps the open create form and move prompt

#### Scenario: Comment source stays clean

- **WHEN** `src/ui/surfaceRenderer.ts` is read
- **THEN** it has no match for the case-sensitive regular expression `/blocked|done|archived/` anywhere in the file

#### Scenario: Comment UI makes no focus or scroll call

- **WHEN** painting the comment section, `Send`, and `Save name` run with spies on `focus` and `scrollIntoView`
- **THEN** neither method is called by comment painting or send/save

#### Scenario: Both surfaces paint comments

- **WHEN** the panel and page entry points wire `createBoardReady` with `SurfaceRenderer`, and two mounted surfaces each open card `a`, set `userLabel`, and send a comment
- **THEN** both surfaces render the name form, transition to `Commenting as ...`, paint the saved comment identically, and write `kanban-flow.board` twice each

### Requirement: Comment drafts and paint-time reset

`DetailState.busy` MUST track only the edit save (and implies `mode === 'edit'`), while `commentBusy` and `nameBusy` MUST track comment and name saves separately. A card press (`click`, `Enter`, or space) MUST also do nothing when `holdsDrafts(state, detail)` is true: `detail.commentDraft !== ''`, `detail.commentBusy`, `detail.nameBusy`, `detail.nameEditing`, or (`isNameFormShown(state.userLabel, detail)` and `detail.nameDraft !== ''`). `commentError` alone MUST NOT hold the panel, whereas a whitespace-only `commentDraft` or shown `nameDraft` MUST hold it. `Close` MUST still close the panel and drop all drafts, errors, and busy flags. When `section.card-detail` is painted in view mode and the name form is not shown (which implies `nameBusy` is `false` and `nameEditing` is `false`), the renderer MUST reset `detail.nameDraft = ''` and `detail.nameError = undefined` during that paint so an unpainted name draft cannot hold the panel. Edit mode MUST preserve `commentDraft`, `nameDraft`, `nameEditing`, `commentError`, `nameError`, `commentBusy`, and `nameBusy` across mode switches and repaints. A load whose board has no card with `detail.cardId`, or a load error (`Error` or non-`Error`), MUST drop `detail` along with all comment and name drafts, errors, and busy flags.

#### Scenario: Card press with drafts

- **WHEN** card `a` is open with a non-empty `commentDraft`, or `commentBusy`, or `nameBusy`, or `nameEditing`, or a shown name form with a non-empty `nameDraft`, and card `b` is clicked
- **THEN** the panel stays on card `a` with its draft
- **WHEN** `commentDraft` is `''` and the name form is not shown (or is shown with `nameDraft === ''` and not `nameEditing`), and card `b` is clicked
- **THEN** the panel switches to card `b`

#### Scenario: Whitespace draft holds the panel

- **WHEN** `commentDraft` is `'   '` on card `a` and card `b` is clicked
- **THEN** the panel stays on card `a` until `Close` or clearing the draft

#### Scenario: Hidden comment draft when label is unset

- **WHEN** `commentDraft` is `'Hi'` on card `a`, a load paints a board without `userLabel` (showing the name form), and card `b` is clicked
- **THEN** the panel stays on card `a`, and after `Save name` returns to the composer, `'Hi'` is still in `Comment`

#### Scenario: Name draft that is no longer painted

- **WHEN** card `a` shows the name form with draft `'Bo'` (`userLabel` unset) and a load paints the board with `userLabel: 'Ann'`
- **THEN** the composer is painted, `nameDraft` is reset, and clicking card `b` opens card `b`
- **WHEN** `Save name` is busy (`nameBusy` true) when such a load arrives
- **THEN** the name form stays painted until `Save name` settles
- **WHEN** `Save name` is busy (`nameBusy` true) when a load with `userLabel: 'Ann'` arrives, and `Save name` then rejects
- **THEN** the composer is painted with `Commenting as Ann`, no `div.card-comment-name-error` is shown, and `nameDraft` is reset so clicking card `b` opens card `b`

#### Scenario: Drafts survive edit mode

- **WHEN** `commentDraft` is `'Hi'`, `Edit` is pressed, and then `Cancel` is pressed
- **THEN** edit mode renders no `section.card-comments`, and returning to view mode keeps `'Hi'` in `Comment`

#### Scenario: Load removes the card with drafts

- **WHEN** card `a` has an unsent comment draft and a load paints a board without `a`
- **THEN** the panel closes and a later load bringing `a` back does not reopen it

#### Scenario: Load error drops drafts and resolve repaints

- **WHEN** card `a` has unsent drafts and a load error occurs (`Error` or non-`Error`)
- **THEN** the panel closes and a subsequent load does not restore the drafts
- **WHEN** a `Send` or `Save name` was in flight during a load error and then resolves
- **THEN** the resolved board replaces the error screen with no open panel

### Requirement: Comment styles

`panel/style.css` MUST define:
- `display: flex`, `flex-direction: column`, and `gap: var(--board-gap)` for `.card-comments`, `.card-comment-list`, `.card-comment`, `.card-comment-name`, and `.card-comment-compose`;
- `display: flex`, `flex-wrap: wrap`, and `gap: var(--board-gap)` for `.card-comment-as`, `.card-comment-name-actions`, and `.card-comment-actions`;
- `white-space: pre-wrap` for `.card-comment-text`;
- `min-width: 0` and `overflow-wrap: anywhere` for `.card-comments`, `.card-comment`, `.card-comment-author`, `.card-comment-time`, `.card-comment-text`, `.card-comment-as-text`, `.card-comment-error`, and `.card-comment-name-error`.

These rules MUST contain no custom-property definition (`--name:`) and MUST contain no `px` value; `var(--board-gap)` is allowed.

#### Scenario: Comment styles

- **WHEN** `panel/style.css` is read
- **THEN** it contains the required declarations for all listed selectors, and none of those rule blocks contains a `--` property definition or `px`
