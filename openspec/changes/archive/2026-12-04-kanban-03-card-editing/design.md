## Context

Slice 2 is archived. `SurfaceRenderer` holds `state`, `handlers`, a create form state with `formId`, and `paint()` that rebuilds everything from that state. `createBoardReady(renderer, deps)` owns a load token `current` and `onCreateCard`, which reads, runs `createCard`, calls `saveBoard`, bumps the token, and returns the board. `TaskCard` has six fields. `saveBoard` has one caller in `src/ui/boardReady.ts` and the spec says so. A column lists cards by `tasks` order. `mountTextField` supports `multiline` and `rows`.

## Goals / Non-Goals

**Goals:**

- Open a card, read its Markdown description, edit title, description, and priority, and see columns ordered by priority.
- Keep the slice-2 rules for forms: no `update` calls, repaint from state, ids that make late results harmless.

**Non-Goals:**

- Moving cards, comments, assignee, dependencies, filters, an event log, and a service.
- Nested Markdown, tables, images, block quotes, and any link scheme other than `http` and `https` (`mailto` is not opened by `host.openUrl`), and keyboard focus management after a repaint.

## Decisions

### Domain

`TaskCard` gets `readonly priority?: number`. With `exactOptionalPropertyTypes` a card never carries `priority: undefined`; it omits the key.

`parsePriority(text: string): number | undefined`: `const trimmed = text.trim()`; empty returns `undefined`; a text that does not match `^-?\d+$` throws `Priority must be an integer`; `Number(trimmed)` that is not `Number.isInteger` throws the same message (a digit string too long to convert becomes `Infinity` and is rejected). Every other integer is accepted and stored as the nearest double, and `-0` becomes `0` (`n === 0 ? 0 : n`). The slice sets no range limit of its own. `formatPriority(priority: number): string` returns `BigInt(priority).toString()`, so a priority of `1e21` is shown and edited as digits, never as `1e+21`, and `parsePriority(formatPriority(n))` is `n`.

`updateCard(board, input)` takes `{ id, title, description, priorityText, nowIso }`. It computes the trimmed title and throws `Card title is required` when it is empty. It throws `Card not found: <id>` when no task has `id`. It calls `parsePriority(priorityText)`. It returns `{ columns: BOARD_COLUMNS, tasks }` where `tasks` is `board.tasks.map` replacing only the matching element with `{ id, title: trimmed, description, columnId, createdAtIso, updatedAtIso: nowIso }` and adding `priority` only when the parsed value is defined. The other elements are the same objects. A card that has a priority and gets an empty priority text loses the key.

`cardsInColumn(board, columnId)` filters by `columnId` and returns a new array sorted with `Array.prototype.sort` (stable) by this comparator: a card with a priority comes before a card without one; two cards with priorities compare `a.priority - b.priority` (ascending, so the smaller number comes first); two cards without compare `createdAtIso` as strings, ascending; two cards with equal priority or equal timestamps compare equal, so `tasks` order breaks the tie. It does not mutate the board.

`src/domain/markdown.ts` exports `parseMarkdown(source: string): MarkdownBlock[]`, plus the exported types `MarkdownBlock` (`{ kind: 'heading'; level: 1|2|3|4|5|6; inline: InlineNode[] }`, `{ kind: 'paragraph'; inline }`, `{ kind: 'code'; text }`, `{ kind: 'list'; ordered: boolean; items: InlineNode[][] }`) and `InlineNode` (`{ kind: 'text'|'code'|'strong'|'em'; text }` and `{ kind: 'link'; text; url }`). Both are re-exported from `src/domain/index.ts`. The source is split on `\r\n`, `\r`, or `\n`.

Block pass, top to bottom. A blank line is a line that is empty or has only whitespace. A fence line is a line whose text after leading spaces or tabs starts with three backticks (a longer run also counts). A fence line opens a fence: the info string after the backticks is dropped; the following lines up to the next fence line, or to the end, are the code lines, kept as they are including blank lines and leading whitespace and joined with `\n`; the closing fence line is consumed whatever follows its backticks; the result is one `code` block (an empty fence gives `text` equal to the empty string). Outside a fence: a blank line ends the running paragraph or list; a line matching `^#{1,6} ` becomes a `heading` whose inline text is the rest of the line after the marker and one space, trimmed; a line matching `^[-*] ` becomes an item of an unordered list and a line matching `^\d+\. ` an item of an ordered list, the item text being the rest after the marker and one space, trimmed; a list continues only while consecutive lines are list lines of the same kind, so a list line of the other kind, a heading, a fence, a blank line, or any other line ends it (a following list line starts a new list, and an ordinary line starts a paragraph); any other line joins the running paragraph, each line trimmed and joined with one space. A heading, list, or fence line ends a running paragraph. Heading and list markers are matched on the raw line, so an indented marker is paragraph text; a marker with an empty rest gives an empty inline array.

Inline pass over one text. Scan from the left. At each index apply the first matching rule, else append one character to the running `text` node (adjacent literal characters merge into one node): (1) `` `x` ``: a backtick, then the shortest non-empty run without a backtick, then a backtick; (2) `[t](u)`: `t` non-empty without `]`, `u` without whitespace and without `)`, the `[` not preceded by `!`, and `u` starting case-insensitively with `http://` or `https://`; (3) `**x**`: shortest non-empty `x` before the next `**`; (4) `*x*`: shortest non-empty `x` without `*` before the next `*`; (5) `_x_`: the opening `_` is not preceded by a letter or digit, `x` is non-empty and may contain `_`, and the closing `_` is the first `_` after the first character of `x` that is not followed by a letter or digit, where letter and digit mean the Unicode classes `\p{L}` and `\p{N}`. For rules 3 to 5 `x` does not start or end with whitespace, so `2 * 3 * 4` stays literal; `_a_b_` is `em` `a_b`, and `__a__` is `em` `_a` followed by a literal `_`. Only the first closing marker is tried: when `x` then has whitespace at an end the rule does not match and is not retried (`**a **b**` is the literal `**a ` followed by `strong` `b`). A rule without a closing marker, or a link without a closing `)`, does not match, and `parseInline('')` is `[]`. Contents of `code`, `strong`, `em`, and link text are plain text. A leftover marker is literal. Because rules are tried in this order, `***x***` is `strong` with the text `*x` followed by the literal `*`. The inline pass sees one line, because lines are joined before it, so a link is never split over lines.

### Store

`parseTaskCard` reads `priority` with `'priority' in raw`: when present it must satisfy `typeof === 'number'` and `Number.isInteger`, else `Invalid task record: malformed fields`; `null` is malformed. The returned card has the key only when the stored value was present. `serializeBoardState` emits `priority` only when defined. `saveBoard` and its size guard do not change.

### UI: Markdown view

`src/ui/markdownView.ts` exports `renderMarkdown(parent: HTMLElement, source: string, onOpenUrl: (url: string) => void): HTMLElement`. An empty or whitespace-only source gives an empty `div.card-markdown`. It creates `div.card-markdown`, appends it to `parent`, fills it from `parseMarkdown` with `createElement`, `textContent`, and `append`, and returns it. Mapping: `heading` to `h1`–`h6`; `paragraph` to `p`; `code` to `pre` containing `code`; `list` to `ul` or `ol` with one `li` per item; `code` inline to `code`; `strong` to `strong`; `em` to `em`; `link` to `a` whose `href`, `target` (`_blank`), and `rel` (`noopener noreferrer`) attributes are set with `setAttribute`, plus a `click` listener that calls `preventDefault` and `onOpenUrl(url)`; `text` to a text node. The guest iframe is sandboxed with `allow-scripts` only, so a link cannot open itself; the SDK documents that the guest forwards the URL to `host.openUrl`, which opens `http(s)` only (hence no `mailto`). There is no `innerHTML`, `outerHTML`, or `insertAdjacentHTML` in the file.

### UI: renderer

`BoardHandlers` gains `onUpdateCard(cardId: string, input: { title: string; description: string; priorityText: string }): Promise<BoardState>` and `onOpenUrl(url: string): Promise<void>`. The renderer passes `renderMarkdown` a callback that clears the detail error, calls `handlers.onOpenUrl(url)`, and on rejection with the same `detailId` sets the error and repaints. The renderer file contains no `Map`, so the "no `.get(`" source check passes. The column list is `cardsInColumn(state, column.id)`.

Card node: `div.board-card` gets `role="button"`, `tabindex="0"`, a `click` listener, and a `keydown` listener that acts only when `event.target` is the card node and `event.key` is `Enter` or a single space (the space key calls `preventDefault`); both call `openDetail(card.id)`. This is the accessible equivalent of the click and has the same guards.

Detail state is `null` or `{ detailId, cardId, mode, titleDraft, descriptionDraft, priorityDraft, error, busy }` kept next to the create form state. A `detailCounter` field starts at 0. `openDetail(cardId)` returns when a detail with that `cardId` exists or when the open detail is in edit mode (a busy detail is always in edit mode, and a card press must not drop unsaved drafts); otherwise it increments `detailCounter` by one, sets a new record in view mode with `detailId` equal to the new counter value, and repaints. Opening a detail never changes the create form, and a busy detail never blocks `openForm`, `submit`, or `cancel` of the create form; the create form's guards look only at the create form. `beginEdit()`, `cancelEdit()`, `closeDetail()`, `submitEdit()` follow the rules of the brainstorm: `cancelEdit` and `submitEdit` return when busy or when the mode is not edit; `beginEdit` returns when the mode is not view; `closeDetail` always closes. `beginEdit` sets the drafts from the card found in `this.state` (`priorityDraft` empty when `priority` is undefined, else `formatPriority(priority)`), clears the error, and sets the mode to edit. `submitEdit` captures `detailId`, sets busy and clears the error, repaints, and calls `handlers.onUpdateCard`; the two-argument `then` compares `this.detail?.detailId` with the captured id. On resolve it sets busy false, mode view, error `undefined`, and calls `renderBoard(next, handlers)`; on reject it sets busy false and the error to `reason instanceof Error ? reason.message : String(reason)` and repaints; both do nothing when the id does not match. The error field has the type `string | undefined`; it is passed to the SDK only through a conditional spread, so `exactOptionalPropertyTypes` holds. Locals (`state`, `handlers`) are narrowed before any `paint()` call, and string indexing in the parser checks for `undefined`.

`paint()` first looks up the open detail's card in the state. When the card is missing the detail is set to `null`. After the board row it appends the panel when a detail exists. `clear()` and `renderError()` set both the detail and the create form to `null`. `removeRendered()` also removes `.card-detail` elements.

Panel DOM, `section.card-detail` with `data-card-id`. View mode: `div.card-detail-title` (`textContent` of the stored title, so `mountText` does not mount a link or image from it), `div.card-detail-priority` (`textContent` of `Priority: <n>` with `formatPriority`, or `Priority: none`), `div.card-detail-description` holding `renderMarkdown` output of the stored description of the card found in the painted state, `div.card-detail-error` (`textContent`) when there is an error such as a failed link open, and `div.card-detail-actions` with `Edit` and `Close`. Edit mode: three `mountTextField` (`Title`; `Description` with `multiline: true` and `rows` set to the named constant `DESCRIPTION_ROWS = 8` of the renderer, a layout value and not an input cap, so the SDK default is not used silently; `Priority`), with `disabled` when busy and the drafts as `value`; a `div.card-detail-error` with the error text when there is one; `div.card-detail-actions` with `Save` (`loading` when busy) and `Cancel` (`disabled` when busy). `onChange` handlers write into the live record, never repaint.

### UI: command

In `boardReady.ts` a private `applyAndSave(apply)` takes a function from the board read to the next board. It runs after the earlier command of this surface has settled: a field `tail: Promise<unknown>` starts as a resolved promise, `run = tail.then(step)`, and `tail = run.then(noop, noop)` so a rejection reaches only its own caller. `step` reads `latestHost` once, throws `Host is not ready` when it is `undefined`, creates the repository, loads with `BOARD_STORAGE_KEY`, calls `apply(board)`, calls `repository.saveBoard(BOARD_STORAGE_KEY, next)`, does `current += 1`, and returns `next`. This keeps a create and an edit on one surface from overwriting each other; across surfaces the slice-2 exception applies. `onOpenUrl(url)` reads `latestHost`, rejects with `Host is not ready` when it is `undefined`, and returns `host.openUrl(url)`; it needs no capability and does not use the queue. `onCreateCard` passes an `apply` that runs `createCard` with `deps.newId()` and `deps.nowIso()`. `onUpdateCard` passes an `apply` that runs `updateCard` with `deps.nowIso()`. `saveBoard(` appears once in the file.

### CSS

`.board-card { cursor: pointer; }`, `.card-detail` as a flex column with the board gap, `.card-detail-actions` as a flex row with the gap, `.card-markdown pre { overflow-x: auto; }`. No new custom property is needed.

## Risks / Trade-offs

- [A panel below a long board is out of view] → Accepted; a later slice can scroll it into view.
- [Parser rules differ from CommonMark] → The queue lists a closed subset. Unsupported syntax is shown as typed.
- [A load closes the panel when another surface deleted the card] → The card id is gone, so the panel has nothing to show.
- [Priority digits beyond double precision are rounded] → JSON numbers are doubles. No limit is imposed.
- [Two surfaces overwrite each other's edit] → The slice-2 writer exception applies.
- [Repaints rebuild the DOM, so keyboard focus is lost] → Accepted in this slice; focus management is a later concern.
- [A card press is ignored while the panel is in edit mode] → Chosen to avoid losing drafts; the user presses `Cancel` or `Save` first.
- [Title of a board card goes through `mountText`, which may mount a link inside a `role="button"` node, with no `onOpenUrl`] → Accepted for the card node from slice 2: a click on that link opens the panel and the link itself does nothing in the sandbox. The panel title is plain text.
- [Queue item 3 names `mailto` links] → Dropped on purpose: `host.openUrl` opens `http(s)` only, so a `mailto` link would be dead. `mailto:` text stays literal.
- [A save that never settles keeps the panel busy] → No timeout is added, because no limit is approved. The user can reload the surface.
- [Existing tests] → `UNUSED_HANDLERS` in `tests/support/dom.ts` gains `onUpdateCard` and `onOpenUrl`. The slice-2 order tests keep passing because their cards share one timestamp; new tests cover the ordering.

## Migration Plan

Add the domain and parser, extend the store, add the renderer panel and the command, update the CSS, update the slice-2 tests that read card order, rebuild `panel/main.js` and `panel/page.js`. Rollback removes the panel and the parser and returns to `tasks` order; stored `priority` keys are then ignored by readers that predate this slice only if they skip unknown keys, and slice 2 code does (it drops extra properties). No data migration.

## Open Questions

None.
