## Context

Slices 1–4 (`kanban-01-board-columns`, `kanban-02-card-creation`, `kanban-03-card-editing`, `kanban-04-card-drag`) are archived and define the living specs `board-columns`, `card-creation`, `card-ordering`, `card-markdown`, `card-editing`, and `card-move`. Currently:
- `src/domain/board.ts` defines `TaskCard` (six required fields plus optional integer `priority`), `BoardState` (`columns`, `tasks`), `createCard`, `updateCard` (which constructs the replacement card from six named fields), `moveCard`, and `cardsInColumn`.
- `src/store/boardRepository.ts` persists `kanban-flow.board` in `host.storage` with `GUEST_STORAGE_VALUE_BYTES` enforcement on `saveBoard` and no storage writes during load.
- `src/ui/boardReady.ts` owns the per-surface load token (`current`), command queue (`tail`), and single `saveBoard(` site inside `applyAndSave`.
- `src/ui/surfaceRenderer.ts` holds `FormState`, `DetailState` (view/edit modes for title, Markdown description, priority, and move buttons), `MoveState`, and `paint()`.

The OpenChamber host provides no user label (`HostReadyContext.connection.account` is empty without an integration; adding an integration card violates the unused-capability rule; device storage requires a feature flag and would violate the no-fallback rule and instance-scope storage contract).

## Goals / Non-Goals

**Goals:**
- Let a person set and change an explicit board user label and append plain-text comments to any card from the view mode of the card detail panel on both the rail panel and the full-screen page.
- Store `comments` optionally on `TaskCard` and `userLabel` optionally on `BoardState` in the existing `kanban-flow.board` JSON document, preserving slice-4 compatibility.
- Keep one queued write path (`applyAndSave`, single `saveBoard(` call), update `createCard`/`updateCard`/`moveCard` to preserve `userLabel`, and update `updateCard` to preserve all extra card keys (`comments` and future slice fields).
- Protect unsent comment/name drafts across card presses and edit-mode switches while resetting unpainted view-mode name drafts so they cannot lock navigation.

**Non-Goals:**
- Editing or deleting individual comments (card deletion is slice 19).
- Changing card `columnId`, status, or `updatedAtIso` when adding a comment.
- Markdown rendering, linkification, or `innerHTML` in comments.
- Comment ids, comment counts on board card tiles, comment search/filtering (slice 7 searches title and description only), or locale/relative date formatting.
- `'agent'` author kind or agent-supplied comment author (slice 11), `hotspot:` detection (slice 27), attachments (slice 20), event-log entries (slice 9), live cross-surface refresh (slice 16), optimistic version checks (slice 11), clearing `userLabel`, per-user/per-device labels.
- Numeric limits (label length, comment length, comment count, pagination) or an unapproved storage size warning.

## Decisions

### Domain (`src/domain/board.ts`, `src/domain/index.ts`)

- **Types**:
  - `export type CommentAuthorKind = 'human';` — closed union extended with `'agent'` in slice 11. Requiring `authorKind` on every stored comment avoids inventing an implicit default during slice-11 migration.
  - `export interface CardComment { readonly author: string; readonly authorKind: CommentAuthorKind; readonly text: string; readonly createdAtIso: string; }` — no `id` field because nothing in slices 5–10 addresses individual comments.
  - `TaskCard` gains `readonly comments?: readonly CardComment[]`. The domain never creates `comments: []`; the key is either absent or has at least one item.
  - `BoardState` gains `readonly userLabel?: string`. Absent means unset. `createEmptyBoard()` is unchanged and omits `userLabel`.
- **`addComment(board, input)`** (`AddCommentInput = { readonly id: string; readonly text: string; readonly nowIso: string }`):
  - Validates in order: `input.text.trim() === ''` -> throws `Comment text is required`; no task with `input.id` -> throws `Card not found: <id>`; `board.userLabel === undefined || board.userLabel.trim() === ''` -> throws `User label is not set`.
  - Returns `{ ...board, columns: BOARD_COLUMNS, tasks }` replacing only the matching task at the same index with `{ ...old, comments: [...(old.comments ?? []), { author: board.userLabel, authorKind: 'human', text: input.text, createdAtIso: input.nowIso }] }`.
  - Works in all eight columns (`archived` included). Stores `input.text` verbatim (untrimmed); only the emptiness check uses `trim()`. Appends at the end (send order). Reads `author` exclusively from `board.userLabel` (never passed by caller, keeping the future slice-11 agent command distinct). Keeps `updatedAtIso`, `columnId`, `priority`, `title`, `description`, other task references, and `tasks` length/order unchanged. Never mutates `board` or `input`, including on throw.
- **`setUserLabel(board, input)`** (`SetUserLabelInput = { readonly label: string }`):
  - Validates `input.label.trim() === ''` -> throws `User label is required`.
  - Returns `{ ...board, columns: BOARD_COLUMNS, userLabel: trimmed }` reusing `board.tasks` (same array reference). Accepts setting the same label again and writes. Never rewrites existing `CardComment.author` values (snapshot semantics). Never mutates `board`, including on throw.
- **Preservation in existing domain commands**:
  - `createCard`, `updateCard`, and `moveCard` return `{ ...board, columns: BOARD_COLUMNS, tasks }` so `userLabel` (and future board fields such as slice 7 filters) survives every command. When `board.userLabel` is `undefined`, the result has no `userLabel` key (identical to slices 1–4).
  - `updateCard` drops `priority` when `priorityText` is empty and preserves every other key of `old` (`comments` as the same array reference, plus unknown/future slice keys) using object-rest:
    `const { priority: _replaced, ...rest } = old; const next: TaskCard = { ...rest, title, description: input.description, updatedAtIso: input.nowIso, ...(priority === undefined ? {} : { priority }) };`
    (`delete` is not used because `TaskCard` properties are `readonly`. If Biome's unused-variable rule flags `_replaced`, extract a small helper `withoutPriority(card: TaskCard)` or use a parameter/destructuring form accepted by existing Biome settings without any suppression comment.) `createCard` still constructs the six-key card; `moveCard` already spreads `old`.

### Store (`src/store/boardRepository.ts`)

- **Serialization (`serializeBoardState`)**:
  - Writes `comments` on a task object only when `task.comments !== undefined && task.comments.length > 0` (so an explicit `comments: []` is omitted), preserving `[ { author, authorKind, text, createdAtIso } ]` order.
  - Writes `userLabel` at the top level only when `state.userLabel !== undefined`.
  - Optional keys are added with conditional spreads (`...(x === undefined ? {} : { x })`), never as `key: undefined` (`exactOptionalPropertyTypes: true`).
  - Fixed key order: top level `tasks`, then `userLabel` (when defined); per task `id`, `title`, `description`, `columnId`, `createdAtIso`, `updatedAtIso`, `priority` (when defined), `comments` (when defined and non-empty); per comment `author`, `authorKind`, `text`, `createdAtIso`.
  - For slice-4 boards without `comments` or `userLabel`, serialized JSON is byte-identical.
- **Deserialization (`deserializeBoardState`)**:
  - Validation order:
    1. `raw === undefined` -> `createEmptyBoard()` (never writes storage).
    2. `!isRecord(raw) || !Array.isArray(raw.tasks)` -> `Invalid board payload in storage`.
    3. Every task element in array order inside `parseTaskCard(raw)` (where `raw` is the task object): existing checks (`Invalid task record: expected object`, `Invalid task record: malformed fields`), plus if `'comments' in raw`, it must be a non-empty array of plain objects (`isRecord`) whose `author`, `text`, and `createdAtIso` are strings, `author.trim() !== ''`, `text.trim() !== ''`, and `authorKind === 'human'`; otherwise throw `Invalid task record: malformed fields`. Each valid comment is copied as `{ author, authorKind: 'human', text, createdAtIso }` (unknown extra keys on a comment are ignored on load and dropped on the next save; task cards still pass only known fields through load/save, so slices 6, 7, 8, 13, and 23 add their own serialize/deserialize support for new task and board keys).
    4. Top-level `userLabel`: if `'userLabel' in raw`, it must be a string with `raw.userLabel.trim() !== ''`, else throw `Invalid board payload in storage`. Stored value is returned verbatim without re-trimming; `null`, `""`, `"  "`, or non-string throws.
  - Result: `{ columns: BOARD_COLUMNS, tasks, ...(userLabel === undefined ? {} : { userLabel }) }`. `{ tasks: [] }` without `userLabel` returns `createEmptyBoard()`; `{ tasks: [], userLabel: 'Ann' }` returns `{ columns: BOARD_COLUMNS, tasks: [], userLabel: 'Ann' }`.
  - Task validation runs before `userLabel` validation so a payload with both errors throws the task error.
- **Size guard**: `saveBoard` continues rejecting serialized payloads exceeding `GUEST_STORAGE_VALUE_BYTES` with `Board is too large for host storage: <bytes> bytes, limit <limit>` without truncation, dropping, or an unapproved warning.

### Command (`src/ui/boardReady.ts`)

- `BoardHandlers` adds `onAddComment(cardId: string, text: string): Promise<BoardState>` and `onSetUserLabel(label: string): Promise<BoardState>`.
- Both execute through `applyAndSave`:
  - `onAddComment`: `(board) => addComment(board, { id: cardId, text, nowIso: deps.nowIso() })`
  - `onSetUserLabel`: `(board) => setUserLabel(board, { label })`
- Both share the per-surface `tail` queue, `latestHost` lookup, `Host is not ready` guard, load token increment on save resolve, and single `saveBoard(` call site. Errors reject without modifying storage or bumping the load token, and do not stall later queued commands.
- Re-reading before write ensures comments always record the `userLabel` currently stored (even if the other surface updated it) and catches cards deleted elsewhere (`Card not found: <id>`).
- Neither command writes an event in this slice (no log exists before slice 9). `queue.md` slice 9 requires an event for every command of slices 2–8, so slice 9 MUST log `addComment`. `setUserLabel` has no card; slice 9 MUST either log it without a card id or amend `queue.md` explicitly. The choice of event payload (whether text is included or omitted) belongs to slice 9.

### UI (`src/ui/surfaceRenderer.ts`, `panel/style.css`)

- **Placement of comment code**: All comment section rendering and handlers stay in `src/ui/surfaceRenderer.ts`. Source rules (`/blocked|done|archived/` match nowhere in the file including comments and strings, no `focus(`, no `scrollIntoView`, no `saveBoard`/`.get(`/`.set(`/`.delete(`) stay directly verifiable on `src/ui/surfaceRenderer.ts`.
- **Detail state & helpers**:
  - `COMMENT_ROWS = 3` (named layout constant, not a length cap).
  - `DetailState` adds: `commentDraft: string` (`''`), `commentError: string | undefined`, `commentBusy: boolean` (`false`), `nameEditing: boolean` (`false`), `nameDraft: string` (`''`), `nameError: string | undefined`, `nameBusy: boolean` (`false`). `detail.busy` continues to mean only edit-save in flight (and implies `mode === 'edit'`).
  - `isNameFormShown(label: string | undefined, detail: DetailState)`: `label === undefined || detail.nameEditing || detail.nameBusy`. Keeping `nameBusy` in the condition ensures an in-flight `Save name` stays visible until its result settles, even if a concurrent load delivers a label set on the other surface.
  - Paint-time reset: inside `paintDetailView(panel, state, card, detail)` (after `paint()` has already cleared `this.detail` if the card disappeared, and only when actually painting view mode), read `const label = state.userLabel` once. When `!this.isNameFormShown(label, detail)` (which implies `label !== undefined`, `!detail.nameEditing`, and `!detail.nameBusy`), reset `detail.nameDraft = ''` and `detail.nameError = undefined` before painting the composer. Thus a hidden name draft cannot lock card switching (`holdsDrafts`), while edit mode (`paintDetailEdit`) keeps all comment/name drafts across repaints.
  - `holdsDrafts(state: BoardState, detail: DetailState)`: returns `detail.commentDraft !== '' || detail.commentBusy || detail.nameBusy || detail.nameEditing || (this.isNameFormShown(state.userLabel, detail) && detail.nameDraft !== '')`. `commentError` alone does not hold the panel. Per `brainstorm.md` D3, draft emptiness checks exact inequality `!== ''`, so a whitespace-only draft counts as an unsent draft (`Close` drops it). If a load removes `userLabel` from storage while `commentDraft !== ''`, `holdsDrafts` stays true so the unsent comment draft survives until `Save name` returns to the composer or `Close` drops it.
  - `openDetail(cardId)` reads `const state = this.state; if (state === undefined) return;`, then returns early when `open !== null && (open.cardId === cardId || open.mode === 'edit' || this.holdsDrafts(state, open))`. `Close` (`closeDetail`) still sets `this.detail = null` unconditionally and repaints.
- **View-mode layout (`paintDetailView`)**:
  - After `div.card-detail-move`, append `section.card-comments` (edit mode renders no `section.card-comments`, while keeping drafts in `DetailState`):
    - `div.card-comments-title` (`textContent`: `Comments ${String(comments.length)}`).
    - `div.card-comment-list`: if `comments.length === 0`, append `div.card-comment-empty` with `textContent` `'No comments yet'`; else for each comment in stored order append `div.card-comment` with `div.card-comment-author` (`textContent`: `comment.author`), `time.card-comment-time` (`setAttribute('datetime', comment.createdAtIso)` and `textContent`: `comment.createdAtIso`, no locale formatting), and `div.card-comment-text` (`textContent`: `comment.text`). No `mountText`, Markdown, links, `innerHTML`, or `authorKind` output.
    - If `this.isNameFormShown(label, detail)`: append `div.card-comment-name` with `mountTextField` (`label: 'Your name'`, `value: detail.nameDraft`, `disabled: detail.nameBusy`, `onChange` sets `detail.nameDraft` without repainting), optional `div.card-comment-name-error` (`textContent`: `detail.nameError`), and `div.card-comment-name-actions` with `mountButton` `'Save name'` (`loading: detail.nameBusy`, `onClick: () => this.submitName()`) and, only when `label !== undefined`, `mountButton` `'Cancel'` (`disabled: detail.nameBusy`, `onClick: () => this.cancelName()`).
    - Else (`label` is narrowed directly to `string`, with no `?? ''` fallback): append `div.card-comment-as` with `span.card-comment-as-text` (`textContent`: `` `Commenting as ${label}` ``) and `mountButton` `'Change name'` (`disabled: detail.commentBusy`, `onClick: () => this.beginNameEdit()`), followed by `div.card-comment-compose` with `mountTextField` (`label: 'Comment'`, `multiline: true`, `rows: COMMENT_ROWS`, `value: detail.commentDraft`, `disabled: detail.commentBusy`, `onChange` sets `detail.commentDraft` without repainting), optional `div.card-comment-error` (`textContent`: `detail.commentError`), and `div.card-comment-actions` with `mountButton` `'Send'` (`loading: detail.commentBusy`, `onClick: () => this.submitComment()`).
- **Async command lifecycle, loads, and independence**:
  - `clear()` and `renderError()` set `this.detail = null`, dropping all comment/name drafts, errors, and busy flags; a subsequent `renderBoard` does not restore them. `renderBoard` with a board missing `detail.cardId` sets `this.detail = null`, dropping all drafts.
  - `submitComment()`: requires `detail !== null && handlers !== undefined && !detail.commentBusy && detail.mode === 'view'`. Sets `commentBusy = true`, `commentError = undefined`, `paint()`, calls `handlers.onAddComment(detail.cardId, detail.commentDraft)`. Blank text is not pre-rejected by the renderer so domain validation stays the single source of truth (`saveBoard` is never called; `Comment text is required` displays in `div.card-comment-error`, though if `loadBoard` fails first that read error shows instead — accepted).
    - On resolve: if `this.detail?.detailId === detailId`, resets `commentBusy = false`, `commentDraft = ''`, `commentError = undefined` (keeping `mode` if user switched to edit); always calls `this.renderBoard(next, handlers)` (even when the panel closed, was replaced, or `clear()`/`renderError()` ran, replacing any error screen while keeping an open create form and move prompt).
    - On reject: if `this.detail?.detailId === detailId`, sets `commentBusy = false`, `commentError = messageOf(reason)`, and repaints (if in edit mode, error is stored and displays when returning to view mode; if `detail` is gone or changed, reject is ignored).
  - `beginNameEdit()`: reads `const label = this.state?.userLabel;` and returns early if `detail === null || detail.mode !== 'view' || detail.commentBusy || label === undefined`. Sets `nameEditing = true`, `nameDraft = label`, `nameError = undefined`, `paint()`.
  - `cancelName()`: requires `detail !== null && !detail.nameBusy && detail.mode === 'view' && this.state?.userLabel !== undefined`. Sets `nameEditing = false`, `nameDraft = ''`, `nameError = undefined`, `paint()`.
  - `submitName()`: requires `detail !== null && handlers !== undefined && !detail.nameBusy && detail.mode === 'view'`. Sets `nameBusy = true`, `nameError = undefined`, `paint()`, calls `handlers.onSetUserLabel(detail.nameDraft)`.
    - On resolve: if `this.detail?.detailId === detailId`, resets `nameBusy = false`, `nameEditing = false`, `nameDraft = ''`, `nameError = undefined`; always calls `this.renderBoard(next, handlers)`.
    - On reject: if `this.detail?.detailId === detailId`, sets `nameBusy = false`, `nameError = messageOf(reason)`, repaints; otherwise ignored.
  - Stale caption: `Commenting as <userLabel>` shows the last painted board's label; `onAddComment` writes whatever label is in storage at write time, and its resolve paint updates the caption.
  - `Edit` (`beginEdit`) is allowed regardless of `commentBusy`, `nameBusy`, or `nameEditing`, and leaves all seven comment/name fields unchanged. `Cancel` or successful `Save` in edit mode returns to view mode with those fields as currently held (e.g. still busy or showing an error that occurred while in edit mode). Busy `Send`/`Save name` does not block `Edit`, `Close`, `Move to`, drag-and-drop, or the create form.
  - Reopening after `Close`: closing drops `detail`, so reopening the same card starts a new `detailId` with `commentBusy = false` even if a prior `onAddComment` is still in flight; queuing in `boardReady.ts` keeps writes ordered, and concurrency locking waits for slice 11.
  - Source rules: `src/ui/surfaceRenderer.ts` contains no match for `/blocked|done|archived/` across code, strings, and comments, and adds no `focus(` or `scrollIntoView` call.
- **CSS (`panel/style.css`)**:
  - `.card-comments`, `.card-comment-list`, `.card-comment`, `.card-comment-name`, `.card-comment-compose`: `display: flex; flex-direction: column; gap: var(--board-gap);`
  - `.card-comment-as`, `.card-comment-name-actions`, `.card-comment-actions`: `display: flex; flex-wrap: wrap; gap: var(--board-gap);`
  - `.card-comment-text`: `white-space: pre-wrap;`
  - `.card-comments`, `.card-comment`, `.card-comment-author`, `.card-comment-time`, `.card-comment-text`, `.card-comment-as-text`, `.card-comment-error`, `.card-comment-name-error`: `min-width: 0; overflow-wrap: anywhere;`
  - No new custom properties and no `px` values in these rules.

### Test Architecture

- `tests/support/dom.ts`: `UNUSED_HANDLERS` adds `onAddComment` and `onSetUserLabel` rejecting with `new Error('unused')`.
- `tests/support/panel.ts`:
  - `panelAllButtons(root)` and `panelButton(root, label)` select `section.card-detail button` and filter with `(node) => node.closest('section.card-comments') === null` (no `:not()` with complex descendant selector for happy-dom safety). Thus `panelAllButtons` keeps returning the 9 view-mode action/move buttons and `panelButton` never collides with view-mode `Cancel` in the name form.
  - `panelButtons(root)` is unchanged (`section.card-detail div.card-detail-actions button`).
  - `panelField(root, label)` stays unchanged (already locates fields inside `section.card-detail`).
  - New helpers: `commentSection(root): HTMLElement | null` (`root.querySelector<HTMLElement>('section.card-comments')`), `commentButtons(root): string[]` (button texts inside `section.card-comments`), `commentButton(root, label): HTMLButtonElement` (finds button inside `section.card-comments` by `textContent === label`, throws if missing), and `commentField(root, label): HTMLInputElement | HTMLTextAreaElement` (finds `label.oc-sdk-field` inside `section.card-comments`). Comment tests use `commentButton` / `commentField`.
- `tests/support/host.ts`: `seedCard(id, columnId, title = id, comments?)` adds `comments` only when provided and non-empty; `boardWithLabel(userLabel, ...tasks)` returns `{ columns: BOARD_COLUMNS, tasks, userLabel }`.
- **Existing tests updated**:
  - `tests/createCard.test.ts` `mounts only the allowed controls`: remove `expect(root.textContent?.toLowerCase().includes('comment')).toBe(false)`, assert `commentSection(root)` is non-null, change `expect(all).toHaveLength(21)` to `22` (with `userLabel` unset, adding `Save name`), assert `inside('section.card-comments')` equals `['Save name']`, and keep edit-mode `inside('section.card-detail')` equal to `['Save', 'Cancel']` and `commentSection(root)` null. (`tests/surface.test.ts:46` on an empty board without a panel stays valid.)
  - `tests/cardDetail.test.ts` `Cancel returns the old text and writes nothing` (line 278): replace `expect(panelHas(root, 'input')).toBe(false)` with an assertion that no `input` exists in `section.card-detail` outside `section.card-comments` (`[...root.querySelectorAll('section.card-detail input')].filter((node) => node.closest('section.card-comments') === null)` has length 0), because view mode now paints the `Your name` `<input>` inside `section.card-comments` when `userLabel` is unset.

## Risks / Trade-offs

- [Board grows toward 64 KiB before slice 19 delete or slice 11 service migration] → `saveBoard` fails explicitly with the size error without corrupting or dropping comments; an 80% warning remains an unapproved recommendation in `brainstorm.md` and is omitted until explicitly approved.
- [Empty board cannot set `userLabel` because the name form lives inside the card detail panel] → Recorded per `brainstorm.md` D1/D4; a user creates a card first and sets the label on their first comment.
- [`userLabel` lives on each board document: in slice 15 each board needs its own label with no copied default, and slice 11 must expose `setUserLabel` on the service/host path] → Accepted per `brainstorm.md` D1; handled in slices 11 and 15.
- [Two open surfaces overwrite each other if they read before saving, or paint a stale `Commenting as` caption until the next action] → Both re-read before write (so the written author matches storage), and the resolve repaint immediately refreshes the caption; full cross-surface atomicity and live sync arrive in slices 11 and 16.

## Migration Plan

No storage migration is needed. Slice-4 boards load unchanged with unset `userLabel` and unset `comments`. Rebuild `panel/main.js` and `panel/page.js` via `bun run build`; manifest `package.json` needs no new capability.

## Open Questions

None for implementation: per `brainstorm.md`, the 80% storage-size warning recommendation is not approved and is omitted from this slice.
