## MODIFIED Requirements

### Requirement: Comment feed and composer UI

`SurfaceRenderer` MUST define `COMMENT_ROWS = 3` (layout only, not an input limit). In view mode only of `section.card-detail`, the renderer MUST paint one `section.card-comments` immediately after `div.card-detail-move` and immediately before `section.card-events` (the last child of `section.card-detail`, while `section.card-assignee` appears between `div.card-detail-priority` and conditional `section.card-session` / `div.card-detail-description`, `section.card-session` appears between `section.card-assignee` and `div.card-detail-description` when shown, and `section.card-dependencies` appears between `div.card-detail-description` and `div.card-detail-error`/`div.card-detail-actions`). Edit mode MUST paint neither `section.card-comments` nor `section.card-events`. Inside `section.card-comments`, the renderer MUST mount in order:
1. `div.card-comments-title` with `textContent` equal to `Comments <n>` (base-10 count of the painted card's comments).
2. `div.card-comment-list`, always present: when the card has no comments, one `div.card-comment-empty` with `textContent` equal to `No comments yet`; otherwise for each comment in stored order, one `div.card-comment` containing `div.card-comment-author` (`comment.author`), `time.card-comment-time` (with `datetime` and `title` attributes equal to `comment.createdAtIso` as stored, and `textContent` formatted by shared `formatDisplayTime(comment.createdAtIso)` from `src/ui/formatTime.ts`: `new Date(comment.createdAtIso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })` using the host environment locale intentionally when `!Number.isNaN(new Date(comment.createdAtIso).getTime())`, and raw `comment.createdAtIso` otherwise), and `div.card-comment-text` (`comment.text`). All comment texts MUST be set via `textContent` (no `mountText`, no Markdown, no links, no `innerHTML`), and `authorKind` MUST NOT be rendered.
3. `isNameFormShown(label, detail)` MUST be `label === undefined || detail.nameEditing || detail.nameBusy`; both the feed's name-form condition and `holdsDrafts(state, detail)` MUST use this predicate. Either the name form when `isNameFormShown(board.userLabel, detail)` is `true`: one `div.card-comment-name` containing one `mountTextField` labeled `Your name` (value `detail.nameDraft`, disabled while `detail.nameBusy`), one `div.card-comment-name-error` (via `textContent`) only when `detail.nameError` is defined, and one `div.card-comment-name-actions` containing `mountButton` `Save name` (`loading: detail.nameBusy`) and, only when `board.userLabel` is defined, `mountButton` `Cancel` (`disabled: detail.nameBusy`).
4. Or the composer otherwise: one `div.card-comment-as` containing `span.card-comment-as-text` (`textContent` `Commenting as <userLabel>`) and `mountButton` `Change name` (`disabled: detail.commentBusy`), followed by one `div.card-comment-compose` containing one multiline `mountTextField` labeled `Comment` (`rows: COMMENT_ROWS`, value `detail.commentDraft`, disabled while `detail.commentBusy`), one `div.card-comment-error` (via `textContent`) only when `detail.commentError` is defined, and one `div.card-comment-actions` containing `mountButton` `Send` (`loading: detail.commentBusy`).

Field `onChange` handlers MUST update `detail.commentDraft` or `detail.nameDraft` without repainting. `Send` MUST do nothing while `detail.commentBusy` or when `detail.mode !== 'view'`; otherwise it MUST set `commentBusy = true`, clear `commentError`, repaint, and call `handlers.onAddComment(cardId, detail.commentDraft)` (not blocking blank drafts in the UI so domain errors show in `div.card-comment-error`). On `Send` resolve, when the open panel still has the same `detailId`, the renderer MUST set `commentBusy = false`, `commentDraft = ''`, and `commentError = undefined`; in every case (including when the panel closed, changed, or a load error ran) it MUST call `renderBoard(next, handlers)`. On `Send` reject with the same `detailId`, it MUST set `commentBusy = false`, set `commentError` to `error.message` (`String(reason)` for non-`Error`), keep `commentDraft`, and repaint; rejects for another `detailId` or no panel MUST be ignored. `Change name` (when not `commentBusy` and in view mode) MUST set `nameEditing = true`, `nameDraft` to the painted `userLabel`, clear `nameError`, and repaint. `Save name` MUST do nothing while `detail.nameBusy` or when `detail.mode !== 'view'`; otherwise it MUST set `nameBusy = true`, clear `nameError`, repaint, and call `handlers.onSetUserLabel(detail.nameDraft)`. On `Save name` resolve, when the open panel still has the same `detailId`, the renderer MUST set `nameBusy = false`, `nameEditing = false`, `nameDraft = ''`, and `nameError = undefined`; in every case it MUST call `renderBoard(next, handlers)`. On `Save name` reject with the same `detailId`, it MUST set `nameBusy = false`, set `nameError` to `error.message` (`String(reason)` for non-`Error`), keep `nameDraft`, and repaint (if after this repaint the name form is not shown because a load already set `userLabel`, the paint-time reset clears `nameDraft` and `nameError` so `nameError` is not shown); otherwise ignored. `Cancel` in the name form (when not `nameBusy` and `board.userLabel` is defined) MUST set `nameEditing = false`, `nameDraft = ''`, clear `nameError`, and repaint.

A busy `Send` or `Save name`, or `nameEditing`, MUST NOT block `Edit`, `Close`, `Move to`, `Assignee`, `Unassign`, `Start`, `Open session`, `Add parent`, `Remove`, drag and drop, or the create form. `Edit` during a busy `Send` or `Save name` MUST switch to edit mode leaving comment/name/assignee/dependency/session flags and pending promises intact; returning via `Cancel` or `Save` MUST show the current comment/name/assignee/dependency/session state (including any error received while in edit mode). Comment and label results MUST keep an open create form and an open move prompt (subject to the prompt drop rules). The caption `Commenting as <userLabel>` MUST show the `userLabel` of the board painted last; it therefore differs from the label stored by the other surface until the next paint. `Send` MUST still write the label currently stored in storage and refresh the caption on resolve. `src/ui/surfaceRenderer.ts` MUST have no match for the case-sensitive regular expression `/blocked|done|archived/` anywhere in the file (comments, strings, and substrings of other words included) and MUST make no `focus(` or `scrollIntoView` call when painting the comment section or after a send/save.

#### Scenario: Comment section position and empty feed

- **WHEN** a card with no comments is opened in view mode
- **THEN** `section.card-comments` appears after `div.card-detail-move` and immediately before trailing `section.card-events` (while `section.card-assignee` sits between `div.card-detail-priority` and conditional `section.card-session` / `div.card-detail-description`, and `section.card-dependencies` sits after `div.card-detail-description`), `div.card-comments-title` reads `Comments 0`, and `div.card-comment-list` contains `div.card-comment-empty` with text `No comments yet`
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

---

### Requirement: Comment drafts and paint-time reset

`DetailState.busy` MUST track only the edit save (and implies `mode === 'edit'`), while `commentBusy`, `nameBusy`, `assigneeBusy`, `dependencyBusy`, and `sessionBusy` MUST track comment, name, assignee, dependency, and session actions separately. A card press (`click`, `Enter`, or space) MUST also do nothing when `holdsDrafts(state, detail)` is true: `detail.commentDraft !== ''`, `detail.commentBusy`, `detail.nameBusy`, `detail.nameEditing`, `detail.assigneeBusy !== null`, `detail.dependencyBusy !== null`, `detail.sessionBusy !== null`, or (`isNameFormShown(state.userLabel, detail)` and `detail.nameDraft !== ''`). `commentError`, `assigneeError`, `dependencyError`, `sessionError`, and `sessionWarning` alone MUST NOT hold the panel, whereas a whitespace-only `commentDraft` or shown `nameDraft` MUST hold it. `Close` MUST still close the panel and drop all drafts, errors, warnings, and busy flags. When `section.card-detail` is painted in view mode and the name form is not shown (which implies `nameBusy` is `false` and `nameEditing` is `false`), the renderer MUST reset `detail.nameDraft = ''` and `detail.nameError = undefined` during that paint so an unpainted name draft cannot hold the panel. Edit mode MUST preserve `commentDraft`, `nameDraft`, `nameEditing`, `commentError`, `nameError`, `commentBusy`, `nameBusy`, `assigneeError`, `assigneeBusy`, `dependencyError`, `dependencyBusy`, `sessionError`, `sessionWarning`, and `sessionBusy` across mode switches and repaints. A load whose board has no card with `detail.cardId`, or a load error (`Error` or non-`Error`), MUST drop `detail` along with all comment, name, assignee, dependency, and session errors, warnings, busy flags, and drafts.

#### Scenario: Card press with drafts

- **WHEN** card `a` is open with a non-empty `commentDraft`, or `commentBusy`, or `nameBusy`, or `nameEditing`, or `assigneeBusy`, or `dependencyBusy`, or `sessionBusy`, or a shown name form with a non-empty `nameDraft`, and card `b` is clicked
- **THEN** the panel stays on card `a` with its draft
- **WHEN** `commentDraft` is `''`, `assigneeBusy` is `null`, `dependencyBusy` is `null`, `sessionBusy` is `null`, and the name form is not shown (or is shown with `nameDraft === ''` and not `nameEditing`), and card `b` is clicked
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
