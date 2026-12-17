## Why

Cards can be created but not read in full or changed. A person needs to open a card, read its description as Markdown, and fix the title, description, and priority. Columns also need an order that follows priority, so the card that matters sits on top.

## What Changes

**Detail panel**
- From: a card is a title in a column. Nothing opens it.
- To: a click, or Enter or Space on a focused card, opens one `section.card-detail` below the board row. View mode shows the title, `Priority: <n>` or `Priority: none`, the description rendered as Markdown, and the buttons `Edit` and `Close`. `Edit` swaps the view for fields (title, multiline description, priority), filled from the stored card (the priority field is empty when the card has none), with the error cleared, and the buttons `Save` and `Cancel`. `Save` writes, returns to view, and clears the error. `Cancel` drops the drafts and the error and returns to the previous text. Only one panel is open. A click, Enter, or Space on a card is the same action. It is ignored when that card's panel is already open or when any panel is busy. Otherwise it replaces the open panel with a new one in view mode on that card. The create form and the panel are independent: opening one never changes the other, and a busy panel does not block the create form.
- Reason: queue item 3.
- Impact: non-breaking for the manifest (no capability).

**Edit rules**
- A title that is empty after `trim()` is not saved: `Card title is required`; the stored title is trimmed and the description is stored as typed. A card id that is gone is `Card not found: <id>`. Priority text is trimmed: empty means no priority, otherwise it must match `^-?\d+$` and convert to an integer (so `+1`, `1.0`, and `1e3` are rejected), otherwise `Priority must be an integer`. The checks run in that order. A failure keeps the panel in edit mode with its drafts and shows the message (`String(reason)` for a non-`Error`). A success sets `updatedAtIso` to the injected clock, keeps `id`, `columnId`, and `createdAtIso`, keeps the card at the same index in `tasks`, and raises the load token so an earlier load does not repaint the old board.
- A load repaint keeps the panel with its mode, drafts, error, and busy flag, and view mode shows the values of the board painted last. The panel closes when its card is not in the loaded board and on any load error (`Error` or not). A result for a panel that is gone is ignored: the card it saved stays in storage and nothing is painted.

**Priority and order**
- From: `TaskCard` has six fields and a column lists cards in `tasks` order.
- To: `TaskCard` has an optional integer `priority`, stored in JSON only when set. A column lists cards with a priority first, by ascending priority, with equal priorities in `tasks` order, then cards without a priority by `createdAtIso` ascending (older first), with equal timestamps in `tasks` order. `createdAtIso` is compared as a string; the app writes ISO 8601 UTC values, which sort in time order. A stored `priority` that is not an integer is `Invalid task record: malformed fields`. There is no range limit; digits beyond double precision are stored as the nearest number.
- Reason: queue item 3.
- Impact: breaking for the slice-2 rule that a new card is first in its column. Queue item 3 is later and wins: a new card without a priority sits after cards with a priority and after older cards without one. `createCard` still stores the card first in `tasks` and still produces six keys.

**Markdown view**
- From: the description is not shown.
- To: the description is parsed by a pure subset parser and drawn with DOM nodes, never `innerHTML`. Supported: headings `#` to `######`, bold, italic, inline code, fenced code blocks, unordered and ordered lists, and links with `http` or `https`. Everything else stays literal text. Links carry `target="_blank"` and `rel="noopener noreferrer"` and open through `host.openUrl` on click, because a sandboxed guest cannot open a link itself. Deviation from queue item 3: `mailto` links are not supported, because `host.openUrl` opens `http(s)` only and such a link would be dead; the text stays literal.

**Write path**
- From: only the create command writes. To: the create and edit commands both persist through one shared call site of `saveBoard`. Each re-reads the stored board before writing. The slice-2 writer exception stands: both surfaces write, last save wins.

## Capabilities

### New Capabilities

- `card-ordering`: the optional `priority`, its storage form, and the column order.
- `card-markdown`: the pure Markdown subset parser and its DOM rendering.
- `card-editing`: `parsePriority`, `updateCard`, the edit command, and the detail panel with its modes and rules.

### Modified Capabilities

- `board-columns`: `Empty board document` (TaskCard may carry `priority`), `Board storage load` (priority parse and write, the single `saveBoard` call site shared by commands), `Column headings` (card order from the ordering rule), `Load error` (a load error also closes the detail panel), `All columns stay on one row` (the detail panel controls are allowed).
- `card-creation`: `Create command` (`saveBoard` call site is shared), `Create form` (a new card is not always first), and `Two surfaces may write` (the rule covers the edit command too).

## Impact

- `src/domain/board.ts`, `src/domain/index.ts`: `priority`, `parsePriority`, `updateCard`, `cardsInColumn`. New `src/domain/markdown.ts`.
- `src/store/boardRepository.ts`: read and write `priority`.
- `src/ui/surfaceRenderer.ts`: card click, detail panel, ordering. New `src/ui/markdownView.ts`.
- `src/ui/boardReady.ts`: `onUpdateCard`, `onOpenUrl`, shared persist queued per surface.
- `panel/style.css`: detail panel layout and Markdown elements.
- `tests/`: domain, markdown, store, surface, create, and edit tests; slice-2 tests updated for the new order.
- `panel/main.js`, `panel/page.js`: rebuilt. No new manifest capability.
