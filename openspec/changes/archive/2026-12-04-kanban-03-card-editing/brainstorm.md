## Design Summary

The third slice lets a person open a card, read its description as Markdown, and change the title, the description, and the priority. It also orders every column by priority.

A click on a card opens one detail panel, `section.card-detail`, below the board row. The panel has a view mode and an edit mode. View mode shows the title, the priority, and the description rendered from a Markdown subset, with the buttons `Edit` and `Close`. `Edit` swaps the view for three fields: title, description (multiline), priority, and the buttons `Save` and `Cancel`. `Save` writes the card and returns to view mode. `Cancel` drops the drafts and returns to view mode with the previous text.

### Contract

Domain (`src/domain`):

- `TaskCard` gains `readonly priority?: number`. A card without the key has no priority. A created card has no `priority` key, so `createCard` and its six-key rule do not change.
- `parsePriority(text)` returns `undefined` when `text.trim()` is empty. It returns the number when `text.trim()` matches `^-?\d+$` and `Number.isInteger` holds for `Number(text.trim())`. Otherwise it throws `Priority must be an integer`. There is no range limit.
- `updateCard(board, input)` with `input = { id, title, description, priorityText, nowIso }`. Checks in this order: trimmed title is empty → `Card title is required`; no task with `id` → `Card not found: <id>`; `parsePriority(priorityText)` throws → `Priority must be an integer`. It returns a new board where that card is replaced at the same index by `{ id, title: title.trim(), description, columnId, createdAtIso, updatedAtIso: nowIso }` plus `priority` only when parsed defined. `columnId` and `createdAtIso` do not change. Other tasks are the same objects. The input is not mutated.
- `cardsInColumn(board, columnId)` returns the cards of that column ordered: cards with a priority first by ascending priority, equal priorities in `tasks` order; then cards without a priority by `createdAtIso` ascending as a string compare (the app writes ISO 8601 UTC, which sorts in time order), equal timestamps in `tasks` order. The sort is stable.
- Markdown parser `parseMarkdown(source)` (pure, no DOM) returns blocks.
  - Block rules, applied line by line. A line whose text after leading spaces or tabs starts with three backticks opens a fenced block. Everything up to the next such line, blank lines included, belongs to the block, and the text after the three backticks on the opening line (the info string) is dropped. The block is `code(text)` with the lines between the fence lines joined by `\n`, and the fence lines are not part of `text`. An unclosed fence runs to the end of the source. Outside a fence: a blank line ends the current block; a line matching `^#{1,6} ` is `heading(level, inline[])` from the text after the marker and one space, trimmed; consecutive lines matching `^[-*] ` form one `list(ordered=false)` and consecutive lines matching `^\d+\. ` form one `list(ordered=true)`, each item parsed as inline text after its marker and one space, trimmed; every other run of non-blank lines is one `paragraph` whose lines are each trimmed and joined with one space. A blank line is empty or only whitespace. The exact grammar, including list endings and fence detection, is in `design.md`. A heading, list, or fence line ends a running paragraph.
  - Inline rules, applied to the text of one block (after joining). Scan left to right; at each position try the rules in this order and take the first that matches, otherwise emit one literal character. (1) Code: a backtick, then the shortest non-empty text without a backtick, then a backtick: `code`, no parsing inside. (2) Link: `[text](url)` where `text` is non-empty and has no `]`, `url` has no whitespace and no `)`, the `[` is not preceded by `!`, and `url` starts, ignoring case, with `http://` or `https://`: `link(text, url)`, the text is plain (`host.openUrl` opens `http(s)` only, so there is no `mailto`). (3) Strong: `**`, then the shortest non-empty text that has no newline and ends before the next `**`: `strong` with plain text. (4) Emphasis: `*` or `_`, then the shortest non-empty text that does not contain that marker, then the same marker: `em` with plain text; for `_` the opening marker must not follow a letter or digit and the closing marker (the first one not followed by a letter or digit, so the text may contain `_`) must not be followed by a letter or digit, so `snake_case_name` stays literal. Images (`![a](u)`), HTML tags, block quotes, tables, rules, and links with other schemes stay literal text. An unmatched marker stays literal. For rules 3 and 4 the text does not start or end with whitespace (`2 * 3 * 4` stays literal), and for `_` the closing marker is the first `_` that is not followed by a letter or digit (`_a_b_` is `em` `a_b`). The exact text is in `design.md`.

Store (`src/store`): `serializeBoardState` writes `priority` only when defined. `deserializeBoardState` reads `priority` when the key is present: it must be an integer (`Number.isInteger`), otherwise `Invalid task record: malformed fields`. Absent means unset. A `null` priority is malformed.

UI (`src/ui`):

- `renderMarkdown(parent, source, onOpenUrl)` builds DOM from the parser result with `createElement` and `textContent` only. It never uses `innerHTML`. Mapping: heading → `h1`–`h6`; paragraph → `p`; fenced code → `pre` containing `code`; list → `ul` or `ol` with `li`; inline code → `code`; strong → `strong`; em → `em`; link → `a` with `href`, `target="_blank"`, and `rel="noopener noreferrer"`. The two attributes keep a sandboxed guest from navigating itself away.
- `renderBoard(state, handlers)` where `handlers` gains `onUpdateCard(cardId, input)` with `input = { title, description, priorityText }` returning `Promise<BoardState>`. Each column draws the `cardsInColumn` order.
- Card node `div.board-card` is clickable (`role="button"`, `tabindex="0"`, click and Enter or Space key; the key is the accessible equivalent of the click and has the same guards). A press on a card whose detail is already open, or while the open detail is in edit mode (so drafts are never dropped), does nothing. Otherwise it replaces the open detail with a new one in view mode on that card, with a new `detailId` from a renderer counter. The create form is independent: opening a detail does not touch it and the other way round, and a busy detail does not block the create form.
- Detail state: `{ detailId, cardId, mode: 'view' | 'edit', titleDraft, descriptionDraft, priorityDraft, error, busy }`. `Edit` (view mode) fills the drafts from the stored card (`priorityDraft` is the empty string when the card has no priority, else `formatPriority(priority)`, digits without exponent), clears the error, and switches to edit mode. `Save` (edit mode, not busy) sets busy, clears the error, and calls `handlers.onUpdateCard(cardId, drafts)`. On resolve, if the detail is not `null` and has the captured `detailId`, it sets busy false, mode view, error none, and repaints with `renderBoard(next, handlers)`; otherwise the result is ignored and the saved card stays in storage. On reject with the same `detailId` it sets busy false and the error to `error.message` (`String(reason)` for a non-`Error`) and stays in edit mode with the drafts; with another `detailId` or no detail it is ignored. `Cancel` (edit mode, not busy) drops the drafts and the error and returns to view mode. `Close` closes the panel. A link in the description opens through `handlers.onOpenUrl`; a rejection shows in the view-mode error line. The view of a card without a priority reads `Priority: none`; with a priority it reads `Priority: <n>`.
- A repaint by a load keeps the detail as it is (mode, drafts, error, busy). If the card id is no longer in the loaded board, the detail closes. A load error (`Error` or not) closes the detail and drops the drafts. The view mode always shows the stored values of the board that was painted last.

Command (`src/ui/boardReady.ts`): one shared internal function persists a board with the single `saveBoard(` call site. `onCreateCard` and `onUpdateCard` both read the board with `loadBoard(BOARD_STORAGE_KEY)`, apply the domain function (`updateCard` gets `nowIso: deps.nowIso()`), persist, bump the load token, and return the next board. A throw rejects and leaves the token. Writer rules as in slice 2: both surfaces write, last save wins, earlier loads do not repaint after a successful save.

### Conflicts with earlier slices, resolved here

- Queue item 2 puts a new card at the top of its column. Queue item 3 orders cards without a priority by creation time, older first. The later item wins: a new card without a priority sits after every card with a priority and after older cards without one. `createCard` still stores the new card first in `tasks`; the rendered order comes from `cardsInColumn`. Requirements modified: `card-creation` `Create form` (new card first), `board-columns` `Column headings` (order of cards).
- Requirements that name the field list, the writer, or the allowed controls are modified: `board-columns` `Empty board document` (TaskCard fields), `Board storage load` (priority, the single `saveBoard` site), `All columns stay on one row` (controls), `Load error` (the panel closes too), `card-creation` `Create command` (`saveBoard` call site, commands run one at a time), `Two surfaces may write` (covers the edit command).

## Alternatives Considered

### Alternative A: One detail panel below the board (chosen)

- **Approach**: One `section.card-detail` under the board row with view and edit modes.
- **Pros**: Works in a narrow rail. No overlay or popup. One state record.
- **Cons**: The panel can sit below the fold on long boards.
- **Why chosen**: Smallest surface that fits the rail and the page.

### Alternative B: Edit in place inside the card node

- **Approach**: The card node turns into the edit form.
- **Pros**: No second panel.
- **Cons**: A 14rem column cannot hold a description editor and a Markdown view.
- **Why not chosen**: Space.

### Alternative C: A Markdown library

- **Approach**: Add a dependency that returns HTML.
- **Pros**: Less parser code.
- **Cons**: New dependency, HTML injection risk, and more syntax than the queue lists.
- **Why not chosen**: The queue lists a closed subset, and a small parser to DOM nodes keeps output safe.

## Agreed Approach

Alternative A with the contract above.

## Key Decisions

- Order is derived at render time. `tasks` keeps its own order.
- Priority is optional and has no default number and no range limit.
- The parser is pure and lives in the domain. DOM building lives in the UI. No `innerHTML`. Only two link schemes, `http` and `https`: this deliberately drops the `mailto` of queue item 3, because `host.openUrl` opens `http(s)` only. Links open through `host.openUrl` from a click listener.
- The edit command re-reads the stored board before it writes.

## Open Questions

None.
