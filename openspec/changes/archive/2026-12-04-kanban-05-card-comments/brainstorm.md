## Design Summary

The fifth slice lets a person write comments on a card. The detail panel gets a comment feed and a comment input. A send appends one comment at the end of the card's feed. A comment has an author, a text, and a time. The author of a person is the board user label. The slice has no edit and no delete of a comment, and a comment never changes the card's status.

The board user label has no source in the host (see "The board user label" below). This slice therefore adds one explicit, stored value, `userLabel`, that the person sets once in the comment section of the panel. No default name is invented: until the label is set, the panel offers the name form and no comment input.

### Contract

Domain (`src/domain/board.ts`, exported from `src/domain/index.ts`):

- `CardComment = { author: string, authorKind: 'human', text: string, createdAtIso: string }`, all `readonly`. A comment has no id: nothing in slices 5 to 10 addresses one comment, and edit and delete are out of scope. `authorKind` is a closed union with the one member `'human'` in this slice. Slice 11 (agent tools) extends it with `'agent'`; a stored comment must say who wrote it, so a missing kind would force an implicit default later.
- `TaskCard` gains `readonly comments?: readonly CardComment[]`. A card without the key has no comments, like `priority`. `createCard` still returns the six-key card, so its rule does not change. The domain never produces a card with an empty `comments` array: the key is absent or the array has at least one element.
- `BoardState` gains `readonly userLabel?: string`. Without the key the label is not set. `createEmptyBoard()` is unchanged and returns no `userLabel` key.
- `AddCommentInput = { id, text, nowIso }`, where `id` is the card id (same naming as `updateCard` and `moveCard`). `addComment(board, input)` checks, in this order: `input.text.trim()` is empty → `Comment text is required`; no task has `input.id` → `Card not found: <id>`; `board.userLabel` is `undefined` or `board.userLabel.trim()` is empty → `User label is not set`. Otherwise it returns `{ ...board, columns: BOARD_COLUMNS, tasks }` where only that task is replaced at the same index by `{ ...old, comments: [...(old.comments ?? []), { author: board.userLabel, authorKind: 'human', text: input.text, createdAtIso: input.nowIso }] }`. The card may be in any of the eight columns (`archived` included); the column plays no part in any check. The text is stored as given (not trimmed), like a description; only the emptiness check uses `trim()`. The comment goes last, so the feed is in send order. Every other key of the card is kept, `updatedAtIso` and `columnId` included: a comment is not a change of the card's own fields or status, and it carries its own time. Other tasks are the same objects, and the length and order of `tasks` do not change. The input is not mutated, also when it throws. The author is read from the board that is being changed (the stored board, see the command), never passed in by the caller.
- `SetUserLabelInput = { label }`. `setUserLabel(board, input)`: `input.label.trim()` is empty → `User label is required`. Otherwise it returns `{ ...board, columns: BOARD_COLUMNS, userLabel: <trimmed label> }` with the same `tasks` array. Setting the same label again is accepted and writes. Past comments keep the author they were written with: a new label never rewrites them.
- No limit is set on the label length, the comment length, or the number of comments per card. The only bound is the existing host storage size check of the whole board (below).
- `createCard`, `updateCard`, and `moveCard` return `{ ...board, columns: BOARD_COLUMNS, tasks }` instead of `{ columns: BOARD_COLUMNS, tasks }`, so a board with `userLabel` keeps it through every command. For a board without `userLabel` the results are identical to today.
- `updateCard` builds the new card as `{ ...old, title, description, updatedAtIso: nowIso }` with `priority` as the single named exception: the old `priority` key is dropped from the copy and the new one is added only when the parsed value is defined. Every other key of the old card survives, `comments` included (the same array object), and so do the keys that slices 6, 8, 13, and 23 will add to a card. The card that today is built from six named fields would lose them. `createCard` builds a new card and is unchanged; `moveCard` already spreads `old`.

Store (`src/store/boardRepository.ts`, storage key `kanban-flow.board` unchanged):

- Compatibility: every new key is optional. A board stored by slices 1 to 4 has neither `comments` nor `userLabel` and loads exactly as before. There is no version field, no migration, and load still never writes. `BOARD_STORAGE_KEY` and the single `saveBoard(` call site stay.
- `serializeBoardState` writes `comments` on a task only when `card.comments` is defined and has at least one element (a card with `comments: []` is written without the key), as `[{ author, authorKind, text, createdAtIso }]` in order, and writes `userLabel` at the top level only when it is defined. Otherwise the JSON is byte-identical to today's.
- `deserializeBoardState` checks in this order: `undefined` → `createEmptyBoard()`; not a plain object or `tasks` is not an array → `Invalid board payload in storage`; every task, in order (`Invalid task record: ...`, as today); then `userLabel`. A task error is therefore thrown before a `userLabel` error when both are present.
  - `comments`, when the key is present, must be a non-empty array of plain objects whose `author`, `text`, and `createdAtIso` are strings, whose `author` and `text` have a non-empty `trim()` (the domain never creates a blank one, and the label has the same rule), and whose `authorKind` is exactly `'human'`; anything else (`null`, an empty array, a non-array, a non-object element, a blank author or text, a missing or other `authorKind`) throws `Invalid task record: malformed fields`. Extra keys of a comment are ignored.
  - `userLabel`, when the key is present, must be a string with a non-empty `trim()`, otherwise `Invalid board payload in storage`. A stored non-blank label is returned as stored, not trimmed again. Absent means unset; `null` is malformed.
  - Result: `{ columns: BOARD_COLUMNS, tasks }` plus `userLabel` only when the key was present. In particular, an empty `tasks` array with a valid `userLabel` returns `{ columns: BOARD_COLUMNS, tasks: [], userLabel }`, not `createEmptyBoard()`; an empty `tasks` array without the key still returns `createEmptyBoard()`.
- Size: comments make the board grow without a bound of their own. `saveBoard` keeps rejecting with `Board is too large for host storage: <bytes> bytes, limit <limit>` (`<limit>` is `GUEST_STORAGE_VALUE_BYTES`) and no comment is truncated or dropped. A send that does not fit rejects with that error and shows in the comment error line.

Command (`src/ui/boardReady.ts`):

- `BoardHandlers` gains `onAddComment(cardId: string, text: string): Promise<BoardState>` and `onSetUserLabel(label: string): Promise<BoardState>`. Both go through the same private queued function as create, edit, and move: read `loadBoard(BOARD_STORAGE_KEY)` on the host of the latest ready call, apply `addComment(board, { id: cardId, text, nowIso: deps.nowIso() })` or `setUserLabel(board, { label })`, persist through the single `saveBoard(` call, bump the load token, and resolve `next` in the same synchronous step. Every throw rejects with that error, leaves the token, and writes nothing. They run one at a time with the other commands of the surface, and a rejection does not stop later commands.
- Both commands re-read the stored board, so the author written is the label stored at write time (which may differ from the caption painted, see UI), and a card that was removed elsewhere is caught by `Card not found: <id>`.
- No other storage key is added. `src/ui/boardReady.ts` keeps exactly one `saveBoard(` call, and `src/panel.ts`, `src/page.ts`, and the renderer still never touch storage.
- Neither command writes an event: there is no event log before slice 9. `queue.md` slice 9 requires an event for every command of slices 2–8, so slice 9 MUST log `addComment`; `setUserLabel` has no card, so slice 9 MUST either log it without a card id or amend `queue.md` explicitly, and the choice of event payload belongs to slice 9.

UI (`src/ui/surfaceRenderer.ts`, `panel/style.css`):

- Comments are shown and written only in the view mode of the detail panel (like the `Move to` buttons). Edit mode paints no comment section. The comment drafts and the busy flags live in the detail state and survive a switch to edit mode and back.
- Detail state gains `commentDraft` (`''`), `commentError`, `commentBusy`, `nameEditing` (`false`), `nameDraft` (`''`), `nameError`, and `nameBusy`. `detail.busy` keeps its meaning: only the edit save is in flight, and it implies edit mode. `commentBusy` and `nameBusy` are separate flags. A named constant `COMMENT_ROWS = 3` is the visible row count of the comment field (layout only, not an input cap).
- The name form is shown when `board.userLabel` is `undefined`, or `nameEditing` is true, or `nameBusy` is true (a send of the name that was pressed when no label was set must stay painted until its result). When the panel is painted in view mode and the name form is not shown and `nameBusy` is false, the renderer resets `nameDraft` to `''` and `nameError` to none as part of that paint, so a name draft that is no longer painted (the label was set from the other surface and a load arrived) cannot hold the panel. The comment draft is not reset by a load: the composer stays painted whenever the name form is not.
- In view mode the panel paints one `section.card-comments` after `div.card-detail-move` (after `div.card-detail-actions` and the move buttons). Which sections slices after this one paint after it or between is decided by those slices; this slice does not claim to be the last child. Its children, in order:
  - `div.card-comments-title`, text `Comments <n>` (`n` is the number of comments of the painted card, base 10), filled through `textContent`.
  - `div.card-comment-list`, always present. For each comment, in stored order, one `div.card-comment` that holds `div.card-comment-author` (the author), a `time.card-comment-time` (its `datetime` attribute and its text are `createdAtIso` as stored; no locale formatting), and `div.card-comment-text` (the text). All of them are set with `textContent` (no `mountText`, no Markdown, no links, no `innerHTML`). `authorKind` is not shown. With no comments the list holds one `div.card-comment-empty` with the text `No comments yet`.
  - The name form when it is shown: a `div.card-comment-name` that holds the text field labeled `Your name` (value `nameDraft`), a `div.card-comment-name-error` when `nameError` is set (through `textContent`), and a `div.card-comment-name-actions` with the buttons `Save name` and, only when `board.userLabel` is defined, `Cancel`.
  - Otherwise the comment composer: a `div.card-comment-as` that holds a `span.card-comment-as-text` with the text `Commenting as <userLabel>` (through `textContent`) and the button `Change name`, then a `div.card-comment-compose` that holds the multiline field labeled `Comment` (rows `COMMENT_ROWS`, value `commentDraft`), a `div.card-comment-error` when `commentError` is set (through `textContent`), and a `div.card-comment-actions` with the button `Send`.
- While `commentBusy` the field is disabled, `Send` is `loading`, and `Change name` is disabled. While `nameBusy` the name field is disabled, `Save name` is `loading`, and `Cancel` is disabled. Field `onChange` handlers store the draft and do not repaint.
- `Send` does nothing when `commentBusy` or the mode is not view. Otherwise it sets busy, clears `commentError`, repaints, and calls `handlers.onAddComment(cardId, commentDraft)`. On resolve the renderer always calls `renderBoard(next, handlers)`, because `next` is the freshest saved board and a result for a gone panel must not leave the next opened panel with a stale feed (this differs from the edit result, which is ignored for a gone panel). When the open panel still has the captured `detailId` it first sets `commentBusy` false, `commentDraft` to `''`, and `commentError` to none; this is a second exception, beside the edit save, to "a load keeps the panel state as it is". On reject with the same `detailId` it sets busy false and `commentError` to `error.message` (`String(reason)` for a non-`Error`), keeps the draft, and repaints; a reject for another `detailId` or no panel is ignored. A blank draft is not blocked by the UI: the domain error `Comment text is required` shows in `div.card-comment-error`.
- `Change name` (composer, not busy) sets `nameEditing` true, `nameDraft` to the stored label, clears `nameError`, and repaints. `Save name` does nothing when `nameBusy`; otherwise it sets busy, clears `nameError`, repaints, and calls `handlers.onSetUserLabel(nameDraft)`. On resolve it always calls `renderBoard(next, handlers)`; when the panel still has the same `detailId` it first sets `nameBusy` false, `nameEditing` false, `nameDraft` `''`, and `nameError` none. On reject with the same `detailId` it sets busy false and `nameError`, keeps the draft, and repaints; otherwise it is ignored. `Cancel` (only painted when a label exists, not busy) sets `nameEditing` false, `nameDraft` `''`, `nameError` none.
- The caption is a copy of the label of the board painted last and may be stale: the author written is the label read at write time, so when the other surface changed the label, `Send` writes the other label as the author and the caption changes only with the next paint (the result of that send repaints the saved board, so the caption is right right after the result). The renderer does not compare, warn, or retry.
- A card press must not drop an unsent draft, as it does not drop an edit draft. The card press of `card-editing` `Detail panel` does nothing when the open panel is for that card, or is in edit mode, or `holdsDrafts(detail)` is true: `commentDraft !== ''`, `commentBusy`, `nameBusy`, `nameEditing`, or (the name form is shown and `nameDraft !== ''`). A `nameDraft` of a form that is not painted does not count (it is reset by the paint above). `Close` still closes the panel and drops everything. One private helper states this rule.
- Every `renderBoard` keeps the detail state with these new fields. A load that no longer has the card closes the panel; a load error closes it and drops the drafts (existing rule, unchanged). The feed and `userLabel` always show the board painted last. A comment sent on the other surface appears here only after the next load or command result of this surface: there is no live refresh (slice 16).
- The comment section is independent of the create form, the move prompt, and the edit mode: none of them is changed or blocked by a comment send, and a busy send does not block `Edit`, `Close`, the `Move to` buttons, drag and drop, or the create form. `Edit` pressed during a busy send switches to edit mode; the result is still handled by `detailId` and the board is repainted. The renderer makes no `focus()` call and no `scrollIntoView` call when it paints the section or after a send, as `card-move` `No scroll and no focus` says for the prompt.
- Source rule: `src/ui/surfaceRenderer.ts` must have no match for the case-sensitive regular expression `/blocked|done|archived/`, anywhere in the file, comments and new strings included (rule of `card-move`, `Source stays clean`). New identifiers, strings, and comments avoid those substrings.
- `panel/style.css`: `.card-comments`, `.card-comment-list`, `.card-comment`, `.card-comment-name`, `.card-comment-compose` are flex columns with `gap: var(--board-gap)`; `.card-comment-as`, `.card-comment-name-actions`, and `.card-comment-actions` are flex containers with `flex-wrap: wrap` and `gap: var(--board-gap)`, like `.card-move-actions`; `.card-comment-text` has `white-space: pre-wrap`; `.card-comments`, `.card-comment`, `.card-comment-author`, `.card-comment-time`, `.card-comment-text`, `.card-comment-as-text`, `.card-comment-error`, and `.card-comment-name-error` have `min-width: 0` and `overflow-wrap: anywhere`. No new custom property and no `px` value.

Both surfaces: the panel and the page run the same renderer and the same two commands. Each surface re-reads the stored board before it writes, does not merge, and does not refresh the other surface. A surface that painted before the other surface set or changed the label shows the older caption (or the name form) until its next paint, and a comment it sends is written with the label stored at that moment. The slice-2 rule stays: if a comment on one surface and another command on the other read the same board, the `storage.set` made last wins and the other change is lost, until the host service of slice 11. The manifest gains no capability, and `panel/main.js` and `panel/page.js` are rebuilt.

Test support (`tests/support`, written with the tasks of this slice, listed here so the tests do not break by accident):

- `tests/support/dom.ts`: `UNUSED_HANDLERS` gets `onAddComment` and `onSetUserLabel`, both `() => Promise.reject(new Error('unused'))`, because `BoardHandlers` has them as required members.
- `tests/support/panel.ts`: `panelAllButtons` and `panelButton` select `section.card-detail button`, which would now include the comment buttons. `panelAllButtons` is limited to buttons outside `section.card-comments`, so the nine buttons of `card-move` `Move buttons` stay the nine; `panelButton` keeps working for `Edit`, `Close`, `Save`, `Cancel` (edit mode only, where no comment section exists) and `Move to <title>`. A new helper `commentButtons(root)` returns the button texts inside `section.card-comments`, and a helper `commentSection(root)` returns that node. `panelButtons` (inside `div.card-detail-actions`) is unchanged.
- `tests/support/host.ts`: `seedCard(id, columnId, title = id, comments?)` takes an optional fourth parameter and sets the `comments` key only when it is given and non-empty; `boardOf(...tasks)` stays variadic and a new sibling `boardWithLabel(userLabel, ...tasks)` returns `{ columns: BOARD_COLUMNS, tasks, userLabel }`. Existing callers do not change.

### Scenarios (to be written into the delta specs)

- Add a comment: board with card `a` (no comments) and `userLabel` `Ann`; `addComment` with text `Hi` and `nowIso` `T` returns card `a` with `comments` `[{ author: 'Ann', authorKind: 'human', text: 'Hi', createdAtIso: 'T' }]`, `updatedAtIso`, `columnId`, `priority`, `title`, and `description` unchanged, and `userLabel` kept. A second comment is appended after the first.
- Check order of `addComment`: blank text with a missing id and no label → `Comment text is required`; text `x`, missing id, no label → `Card not found: <id>`; text `x`, existing card, no label → `User label is not set`.
- Comment on any column: a comment on a card in `archived` (and in each other column) is written, and the card stays in that column.
- Text is stored as given: text `  a\nb  ` is stored with its spaces and newline; text `   ` throws `Comment text is required`.
- `setUserLabel`: label `  Ann  ` stores `Ann`; `"   "` throws `User label is required`; `tasks` is the same array; existing comments keep their author.
- Commands keep the label: `createCard`, `updateCard`, and `moveCard` on a board with `userLabel` return a board with the same `userLabel`.
- `updateCard` keeps the other keys: a card with `comments` keeps the same array object after an edit, a card with an unknown extra key (passed through a cast) keeps that key, a card with `priority` and an empty priority text loses only `priority`.
- Compatibility: a board stored by slice 4 (no `comments`, no `userLabel`) loads, and `serializeBoardState` of it equals the stored value; the load writes nothing.
- Round trip: a card with two comments and a board with `userLabel` serialize and load to deep-equal boards; a card with `comments: []` is serialized without the `comments` key and loads without it.
- Malformed comments: `comments` `null`, `[]`, `{}`, `[null]`, an element with a numeric `text`, a blank `author`, a blank `text`, a missing `authorKind`, and `authorKind` `agent` each throw `Invalid task record: malformed fields`.
- Malformed label: `userLabel` `null`, `""`, `"  "`, or a number throws `Invalid board payload in storage`; a task error and a label error together throw the task error.
- Empty task array: the existing scenario `Empty task array` of `board-columns` is modified (see Deviations): an object whose `tasks` array is empty and that has no `userLabel` yields `createEmptyBoard()`; with `userLabel` `Ann` it yields `{ columns: BOARD_COLUMNS, tasks: [], userLabel: 'Ann' }`.
- Feed: a card with two comments paints `Comments 2`, two `div.card-comment` in stored order, the author, the ISO text in `time.card-comment-time` with the same `datetime`, and a text with `<b>x</b>` as plain text (no `b` element); a card without comments paints `Comments 0` and `div.card-comment-empty`.
- No label: the panel paints the name form (`Your name`, `Save name`, no `Cancel`, no `Comment` field, no `Send`). `Save name` with a blank draft shows `User label is required` in `div.card-comment-name-error`. A valid name paints `Commenting as <name>`, `Change name`, the `Comment` field, and `Send`.
- Send: `Send` with draft `Hi` calls `onAddComment('a', 'Hi')` once, `Send` is `loading` and the field disabled until the promise settles; on resolve the feed shows the comment and the draft is empty. A rejection with `Error('boom')` and with the string `7` shows `boom` and `7` in `div.card-comment-error`, keeps the draft, and `Send` is not loading. A blank draft shows `Comment text is required`.
- Result for a gone panel: `Send` is pressed, `Close` is pressed, the promise resolves, the card is opened again: the feed shows the comment, and no error or draft is shown.
- Stale caption: the panel paints `Commenting as A`, storage holds `userLabel` `B` (written by the other surface), `Send` writes author `B`, and after the result the caption reads `Commenting as B`.
- Change name: `Change name` paints the name form with the stored label in the field and a `Cancel`; `Cancel` returns to the composer with no draft; a successful `Save name` returns to the composer with the new caption, and old comments keep their author.
- Card press with drafts: with a non-empty comment draft, a busy send, a busy name save, or a shown name form with a draft, a press on card `b` leaves the panel on card `a` with its draft; with an empty comment draft it opens `b`.
- Name draft that is no longer painted: the panel shows the name form with the draft `Bo` (no label stored); a load paints the board with `userLabel` `Ann`; the composer is painted, `nameDraft` is reset, and a press on card `b` opens the panel for `b`. A busy `Save name` keeps the form painted when such a load arrives and is resolved by its own result.
- Drafts survive edit mode: a comment draft `Hi` survives `Edit` then `Cancel`; edit mode has no `section.card-comments`.
- Load rules: a load that removes the card closes the panel; a load error closes it and a later load does not bring the drafts back.
- Position: in view mode `section.card-comments` comes after `div.card-detail-move`; no assertion is made about other siblings after it.
- Source stays clean: `src/ui/surfaceRenderer.ts` has no match for `/blocked|done|archived/` and contains no `focus(` and no `scrollIntoView` call added by this slice.
- Commands: `onAddComment('a', 'Hi')` writes once with the board that holds the comment; failures (read rejects, blank text, missing card, no label, write rejects, oversize with the `<bytes>`/`<limit>` message) reject and do not write and leave the token; the commands share the queue and the single `saveBoard(` call; an earlier load does not overwrite a comment.
- Both surfaces: the panel and the page each send a comment on a shared store; two `storage.set` calls, and the second command (it re-reads) keeps the first comment.

### The board user label

The queue says the human author is "the board user label" and names no source. What the host offers does not give one:

- `HostReadyContext.connection.account` is the account of a declared `integration`. This extension declares none, so the value is `EMPTY_GUEST_CONNECTION` (`connected: false`, `account: ''`).
- `HostReadyContext.settings` carries only the keys declared in `contributes.integration.settings`, which exist only inside an `integration` card (Settings → Integrations). That adds a card, and a token or OAuth scheme, to an extension that has no network use. The manifest rule of `AGENTS.md` forbids capabilities the code does not use.
- Device storage (`{ scope: 'device' }`) works only when `features.deviceStorage` is reported, the SDK does not fall back to instance storage, and the existing specs fix the board storage to the instance scope with a key-only call. A fallback is forbidden here.

So there is no existing source. Decision D1 (decided): the label is one optional field of the board document, set by the person in the panel, never defaulted, never taken from the host. The document is the right home because slice 11 migrates the document as a whole into the service (a separate key would be forgotten there), and slice 15 gives each board its own document, so each board gets its own label.

### Deviations and conflicts with earlier text

- Queue item 5 names the author "the board user label" without saying where it comes from. This slice defines it (above). Without a set label the person cannot comment: the panel shows the name form, and the domain throws `User label is not set`.
- `board-columns` `All columns stay on one row` bans a comment control and lists the allowed buttons. That requirement is modified: the list gains the comment section (`Change name`, `Send`, `Save name`, `Cancel` inside `section.card-comments`), the `Your name` and `Comment` fields, and the `no comment control` clause is dropped. Its scenario `Only the allowed controls` is rewritten (the view-mode panel buttons are `Edit`, `Close`, the seven `Move to`, and the comment buttons); `No controls` (the empty board, no panel) stays true.
- `card-move` `Move buttons` says `section.card-detail` holds exactly `Edit`, `Close`, and the seven `Move to` buttons in view mode, and its scenario `Buttons for the other seven columns` says all buttons of the panel are those nine. That is modified: the panel also holds the comment buttons inside `section.card-comments`; `div.card-detail-actions` and `div.card-detail-move` are unchanged.
- `card-editing` `Detail panel`:
  - The press on a card does nothing when the panel is open for that card or in edit mode, "(a busy panel is always in edit mode)". The parenthesis is removed. `detail.busy` means only that the edit save is in flight, and it implies edit mode; `commentBusy` and `nameBusy` are separate flags. The rule gains `holdsDrafts(detail)` for the unsent comment and name drafts, with the name-form condition above.
  - The shape of the card built by `updateCard` is rewritten as `{ ...old, title, description, updatedAtIso }` with `priority` replaced or removed as the single exception (requirement `Domain function updateCard`), so unknown and future keys survive.
- `card-editing` `Panel follows loads` says every `renderBoard` keeps the panel with its mode, drafts, error, and busy flag, except the success path of the panel's own save. The exception list grows to three: the success of `Save` (view mode), the success of `Send` (comment draft, busy, and error reset), and the success of `Save name` (name draft, editing flag, busy, and error reset). The reset of `nameDraft` and `nameError` for a name form that is no longer painted is a fourth, paint-time case (see UI).
- `board-columns` `Empty board document` and `Board storage load` name the `TaskCard` fields, the board shape, the malformed-record errors, and the empty result. They are modified for the optional `comments` (with `authorKind`) and `userLabel`. Its scenario `Empty task array` ("a payload whose `tasks` array is empty MUST yield `createEmptyBoard()`") is modified: that holds only when the payload has no `userLabel` key; with a valid `userLabel` the result is `{ columns: BOARD_COLUMNS, tasks: [], userLabel }`. The check order is: shape of the payload, then every task, then `userLabel`.
- `card-creation` `Domain function createCard`, `card-editing` `Domain function updateCard`, and `card-move` `Domain function moveCard` say the result is `{ columns: BOARD_COLUMNS, tasks }`. They are modified to carry `userLabel`; nothing changes for a board without the new keys.
- Author and caption: the author of a comment is the label stored at write time, not the caption painted when `Send` was pressed. When the other surface changed the label in between, the comment is written with the new label and the caption is corrected by the result paint. Queue item 5 does not say which, and the stored value is the only one both surfaces agree on.
- Statements of earlier slices about "the create, edit, and move commands" (one shared function, one `saveBoard(` call, one at a time, both surfaces may write) stay true as written. The comment and label commands are two more commands on the same function and queue; the new capability `card-comments` states that, and no earlier requirement is rewritten for it.
- The slice-3 rule that the result of an edit is ignored for a gone panel is not copied. Comment and label results always repaint the saved board, as the move result does.

### Not in scope

- Edit and delete of a comment (queue item 5). A card delete that removes its comments is slice 19.
- Any status or column change from a comment (queue item 5), and any change of `updatedAtIso`, `priority`, title, or description.
- Markdown or links in a comment (the queue asks Markdown only for the description). Comments are plain text.
- A comment id, a comment count on the board card node, a filter or search over comments (slice 7 searches title and description only), a comment time format, relative time, or a time zone. An agent author and `authorKind: 'agent'` (slice 11), hotspot detection (slice 27), attachments (slice 20).
- The event log (slice 9). `queue.md` slice 9 requires logging commands of slices 2–8 (`addComment`, plus `setUserLabel` without a card id or an explicit `queue.md` amendment); slice 9 decides the event payload, and this slice writes none.
- Any limit: no maximum comment or label length, no maximum number of comments, no rate limit, no pagination of the feed, no size warning (see Open Questions).
- Live refresh of the feed across surfaces (slice 16) and a version check on write (slice 11).
- A way to clear the label, per-user labels, and per-device labels. There is one label per board document.

## Alternatives Considered

### Alternative A: Comments on the card and the label in the board document (chosen)

- **Approach**: `TaskCard.comments` and `BoardState.userLabel` as optional keys of the one `kanban-flow.board` value; one `addComment` command, one `setUserLabel` command, both through the existing queued write; a comment section and a name form in the view mode of the detail panel.
- **Pros**: One document, one write, one size guard, one queue. Stored boards stay valid with no migration. The label and the comments move together into the service at slice 11 and get a board scope at slice 15. The author is always the stored label, so both surfaces agree.
- **Cons**: Comments make the document grow toward `GUEST_STORAGE_VALUE_BYTES`, and the later slices that add runs and events share the same budget. The three existing commands must keep `userLabel`, and `updateCard` must stop rebuilding the card from named fields (small, mechanical). A person must set a name before the first comment.
- **Why chosen**: It is the smallest change that follows the document model of the goal and has no hidden source for the author.

### Alternative B: Separate storage keys for comments and the label

- **Approach**: `kanban-flow.comments` (a map by card id) and `kanban-flow.user-label` beside the board value.
- **Pros**: Comments do not enlarge the board value. The three existing commands need no change.
- **Cons**: A second and a third written value with no atomic write across keys: a half-written pair is possible. Slice 9 fixes exactly two keys (document and log) and slice 11 migrates one document, so both extra keys would need their own migration. Slice 19 would have to delete comments in a second key.
- **Why not chosen**: It breaks the one-document model, and the per-value bound of `GUEST_STORAGE_VALUE_BYTES` is the same problem split in two.

### Alternative C: Take the author from the host

- **Approach**: Read `ready.connection.account`, a declared `integration` setting, or device storage for the label.
- **Pros**: No name form in the panel.
- **Cons**: There is no value: `connection.account` is empty without an integration, and an integration adds a Settings card, a token scheme, and a `network` capability that the code does not use. Device storage needs a feature flag and a fallback that the rules forbid.
- **Why not chosen**: No source exists, and every substitute adds a capability or an implicit default.

### Alternative D: The person types the author on every comment

- **Approach**: A name field beside the comment field, sent with each comment.
- **Pros**: No stored label and no label command.
- **Cons**: There is no "board user label" any more, since each comment has a free author. Repeated typing, and the same person may write different names. A remembered last name would be an implicit default.
- **Why not chosen**: It drops the queue's own term and pushes the default problem back in.

## Agreed Approach

Alternative A with the contract above.

## Key Decisions

- D1 (decided): the board user label is an explicit optional field `userLabel` of the board document, set only by the person through `Save name` in the comment section, with no default and no host source. Until it is set, no comment can be sent.
- D2 (decided): a comment does not change `updatedAtIso`, `columnId`, or any other card key.
- D3 (decided): a card press is ignored while the panel holds an unsent comment draft, a busy send, or a painted name draft; `Close` still works. A name draft that is no longer painted does not hold the panel.
- D4 (decided): `Change name` is in this slice.
- D5 (decided): the time is shown as the stored ISO string in a `time` element. No locale formatting is introduced.
- The author of a comment is read inside `addComment` from the stored board at write time. The caller cannot pass an author, so the future agent path (slice 11) needs its own explicit author input and `authorKind: 'agent'`, and does not reuse this one by accident.
- A comment stores `author`, `authorKind`, `text`, and `createdAtIso`. `authorKind` is `'human'` here and is required on load, so no default is ever applied to a stored comment. The author is a snapshot: changing the label never rewrites old comments.
- `comments` is optional and the domain never writes an empty array; the serializer also drops an empty one; the loader rejects one. `createCard` and the six-key card rule do not change.
- `updateCard` keeps every key of the old card except `priority`, which is replaced or removed. This is a prerequisite for comments and for the keys of later slices.
- The text is stored as given and shown as plain text with `textContent` and `white-space: pre-wrap`. Only the emptiness check trims. On load, author and text must be non-blank, like the label.
- A comment can be added to a card in any column, `archived` included.
- Order is storage order, oldest first, and the new comment is appended last. No sort.
- The comment section lives only in the view mode of the panel, after `div.card-detail-move`; drafts survive a mode switch.
- Comment and label results always repaint the saved board, so a reopened panel never shows a stale feed. The caption may be stale until the next paint; the author written is the stored label.
- Both commands re-read the stored board before they write, like create, edit, and move, and share the one queue and the one `saveBoard(` call.
- No limit is added. The existing board size guard is the only bound and it rejects with the explicit size error.
- The manifest gains no capability. `panel/main.js` and `panel/page.js` are rebuilt.

## Open Questions

One question remains. All earlier questions (the label source, `updatedAtIso`, the card press with a draft, `Change name`, the time format) are decided above.

- Size warning (a recommendation, not installed; it needs your approval of both that it exists and its size). Comments are the first unbounded growth of the board value, and before slice 19 (delete) a user cannot free space, so a full value makes every command fail, not only a comment. Recommended: show a warning line when the serialized board reaches 80% of `GUEST_STORAGE_VALUE_BYTES`, shown in the comment section after a successful send, with no refusal and no truncation. If you approve it, these Contract lines change:
  - Domain: the bullet "No limit is set on the label length, the comment length, or the number of comments per card" stays true (the warning is not a limit), and a pure function is added that returns the ratio or the warning flag of a serialized size; no domain function takes a limit.
  - Store: the `Size` bullet gains the 80% threshold constant next to `GUEST_STORAGE_VALUE_BYTES` (a named constant, not a literal in the renderer).
  - Command: `onAddComment` resolves the board and the size, or a second read-only handler returns the size; the "one `saveBoard(` call" rule is unchanged.
  - UI: a new `div.card-comment-warning` in `section.card-comments`, filled through `textContent`, shown only after a successful send at or above the threshold; the style list gains `.card-comment-warning`.
  - Not in scope: the line "no size warning" is removed.
  - Scenarios: a send that brings the board to 80% shows the warning; one below does not; the send itself is written in both cases.
  Without your answer none of this is written, and the delta specs, the plan, and the tasks stay without a warning.
