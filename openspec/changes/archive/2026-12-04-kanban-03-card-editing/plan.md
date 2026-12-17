# Card editing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person opens a card, reads its Markdown description, edits title, description, and priority, and sees every column ordered by priority, on the panel and on the page.

**Architecture:** `src/domain/board.ts` gets `priority`, `parsePriority`, `formatPriority`, `updateCard`, and `cardsInColumn`. `src/domain/markdown.ts` is a pure parser. `src/store/boardRepository.ts` reads and writes `priority`. `src/ui/markdownView.ts` builds DOM from blocks. `src/ui/surfaceRenderer.ts` paints cards, the create form, and one detail panel from stored state. `src/ui/boardReady.ts` owns the queued commands.

**Tech Stack:** TypeScript strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`), Bun, `bun:test` with happy-dom, `@openchamber/sdk` and `@openchamber/sdk/ui`, Biome recommended with `--error-on-warnings`.

## Global Constraints

- Error messages are exact: `Card title is required`, `Card not found: <id>`, `Priority must be an integer`, `Invalid task record: malformed fields`, `Board is too large for host storage: <bytes> bytes, limit <limit>`, `Host is not ready`.
- `updateCard` checks title, then card id, then priority. A card never carries `priority: undefined`; it omits the key. `createCard` is unchanged.
- Order is derived by `cardsInColumn`; `board.tasks` keeps its own order.
- Only `src/ui/boardReady.ts` calls `saveBoard`, exactly once. `panel.ts`, `page.ts`, and `surfaceRenderer.ts` contain none of `saveBoard`, `.get(`, `.set(`, `.delete(`; the renderer therefore uses no `Map`.
- `src/ui/markdownView.ts` contains none of `innerHTML`, `outerHTML`, `insertAdjacentHTML`. `src/domain/markdown.ts` imports no DOM and no SDK.
- Panel title, priority, and error text use `textContent`. `DESCRIPTION_ROWS = 8`.
- No manifest capability (`host.openUrl` needs none), no event log, no `status` field, no new linter suppression, no new limit.
- Do not commit inside a step. The pipeline commits the implementation once after the tasks.
- Tasks 1 and 2 pass on their own. Tasks 3 and 4 are one compile unit: run `bun test <file>` per task and `bun run check` only at Task 4.

---

### Task 1: Domain

**Files:** Modify `src/domain/board.ts`, `src/domain/index.ts`; create `src/domain/markdown.ts`; test `tests/domain.test.ts`, `tests/markdown.test.ts`.

- [ ] **Step 1: Write the failing tests** per `tasks.md` 1.2 and 1.4 (every scenario of `Priority parsing`, `Domain function updateCard`, `Column order`, `Markdown block parsing`, `Markdown inline parsing`).
- [ ] **Step 2: Run** `bun test tests/domain.test.ts tests/markdown.test.ts`. Expected: FAIL, names not exported.
- [ ] **Step 3: Implement** in `src/domain/board.ts`:

```ts
export interface TaskCard {
  // ... six existing fields ...
  readonly priority?: number;
}

const INTEGER_TEXT = /^-?\d+$/;

export function parsePriority(text: string): number | undefined {
  const trimmed = text.trim();
  if (trimmed === '') {
    return undefined;
  }
  if (!INTEGER_TEXT.test(trimmed)) {
    throw new Error('Priority must be an integer');
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value)) {
    throw new Error('Priority must be an integer');
  }
  return value === 0 ? 0 : value;
}

export function formatPriority(priority: number): string {
  return BigInt(priority).toString();
}

export interface UpdateCardInput {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly priorityText: string;
  readonly nowIso: string;
}

export function updateCard(board: BoardState, input: UpdateCardInput): BoardState {
  const title = input.title.trim();
  if (title === '') {
    throw new Error('Card title is required');
  }
  const index = board.tasks.findIndex((task) => task.id === input.id);
  const old = board.tasks[index];
  if (old === undefined) {
    throw new Error(`Card not found: ${input.id}`);
  }
  const priority = parsePriority(input.priorityText);
  const next: TaskCard = {
    id: old.id,
    title,
    description: input.description,
    columnId: old.columnId,
    createdAtIso: old.createdAtIso,
    updatedAtIso: input.nowIso,
    ...(priority === undefined ? {} : { priority }),
  };
  return { columns: BOARD_COLUMNS, tasks: board.tasks.map((task, position) => (position === index ? next : task)) };
}

export function cardsInColumn(board: BoardState, columnId: ColumnId): TaskCard[] {
  return board.tasks.filter((task) => task.columnId === columnId).sort(compareCards);
}
```

with `compareCards(a, b)`: both with priority → `a.priority - b.priority`; only `a` → `-1`; only `b` → `1`; neither → `a.createdAtIso < b.createdAtIso ? -1 : a.createdAtIso > b.createdAtIso ? 1 : 0`. (`findIndex` returns `-1` for a missing id, and `board.tasks[-1]` is `undefined`, so the not-found branch catches it.) Equal priorities compare `0` and the stable sort keeps the `tasks` order. Export the new names and `UpdateCardInput` from `src/domain/index.ts`.

In `src/domain/markdown.ts` implement `parseMarkdown` over `source.split(/\r\n|\r|\n/)`:

- Constants `FENCE = /^[ \t]*```/`, `HEADING = /^(#{1,6}) (.*)$/`, `BULLET = /^[-*] (.*)$/`, `ORDERED = /^\d+\. (.*)$/`.
- State: `blocks`, `paragraph: string[]`, `list: { ordered: boolean; items: InlineNode[][] } | null`, `fence: string[] | null`. `flush()` closes the paragraph (`kind: 'paragraph'`, `inline: parseInline(lines.map(trim).join(' '))`) and the list.
- Per line: when `fence !== null`: a fence line pushes `{ kind: 'code', text: fence.join('\n') }` and sets `fence = null`, otherwise push the raw line. Else a fence line: `flush()`, `fence = []`. Else a blank line (`line.trim() === ''`): `flush()`. Else heading (`const match = HEADING.exec(line)`; read `match[1]` and `match[2]` with `undefined` guards under `noUncheckedIndexedAccess`; `level` is narrowed through a lookup `const LEVELS = [1, 2, 3, 4, 5, 6] as const` and `LEVELS[hashes.length - 1]` with an `undefined` guard): `flush()`, push the heading with `parseInline(rest.trim())`. Else bullet or ordered: end a paragraph; if `list` exists with another `ordered` flag, close it and start a new one; push `parseInline(rest.trim())`. Else: close a list, push `line` to `paragraph`. After the loop, an open fence is pushed as a code block, then `flush()`.
- `parseInline(text)` works on `chars = Array.from(text)` and a buffer for literal characters (merged into one `text` node on flush; `parseInline('')` is `[]`). Module-level constants: `WORD_CHAR = /[\p{L}\p{N}]/u`, `HTTP_URL = /^https?:\/\//i`, `WHITESPACE = /\s/`. Helpers: `isWordChar(ch: string | undefined): boolean` is `ch !== undefined && WORD_CHAR.test(ch)` (so a missing neighbour is not a word character); `hasEdgeSpace(x: string[]): boolean` checks the first and last element with `WHITESPACE` and guards `undefined`; `nextIndex(chars, marker, from)` is `chars.indexOf(marker, from)` (`-1` means no match, and each rule returns no match on `-1`). At each index `i` (`const ch = chars[i]; if (ch === undefined) break;`) try, in order, and on the first success push the node, move `i` past it, and continue; else append `ch` to the buffer:
  1. backtick: `j = chars.indexOf('`', i + 1)`; match when `j > i + 1`; node `code` with `chars.slice(i + 1, j).join('')`.
  2. `[` with `chars[i - 1] !== '!'`: `close = chars.indexOf(']', i + 1)`; need `close > i + 1` and `chars[close + 1] === '('`; `end = chars.indexOf(')', close + 2)`; need `end > close + 2`; `url = chars.slice(close + 2, end).join('')` must not contain whitespace and `HTTP_URL.test(url)`; node `link`, next `i = end + 1`.
  3. `**` (`chars[i + 1] === '*'`): the first `k >= i + 3` with `chars[k] === '*' && chars[k + 1] === '*'`; `x = chars.slice(i + 2, k)`; match when `!hasEdgeSpace(x)`; node `strong`, next `i = k + 2`.
  4. `*`: `k = chars.indexOf('*', i + 1)`; `x = chars.slice(i + 1, k)`; match when `k > i + 1` and `!hasEdgeSpace(x)`; node `em`, next `i = k + 1`.
  5. `_` when `!isWordChar(chars[i - 1])`: the first `k >= i + 2` with `chars[k] === '_'` and `!isWordChar(chars[k + 1])`; `x = chars.slice(i + 1, k)`; match when `!hasEdgeSpace(x)`; node `em`, next `i = k + 1`.
  Only the first candidate closing marker is tried; a failed whitespace check is a non-match. Contents are `x.join('')`.
- [ ] **Step 4: Run** `bun test tests/domain.test.ts tests/markdown.test.ts`. Expected: PASS.

---

### Task 2: Storage

**Files:** Modify `src/store/boardRepository.ts`; test `tests/domain.test.ts`.

- [ ] **Step 1: Write the failing tests** per `tasks.md` 2.2.
- [ ] **Step 2: Run** `bun test tests/domain.test.ts`. Expected: FAIL on priority cases.
- [ ] **Step 3: Implement.** In `parseTaskCard` after the six checks: `if ('priority' in raw) { const value = raw.priority; if (typeof value !== 'number' || !Number.isInteger(value)) { throw new Error('Invalid task record: malformed fields'); } return { ...base, priority: value }; }` and `return base;` (use the repository's existing record guards for `raw`). In `serializeBoardState` map each task to its six keys plus `...(task.priority === undefined ? {} : { priority: task.priority })`.
- [ ] **Step 4: Run** `bun test tests/domain.test.ts`. Expected: PASS.

---

### Task 3: UI

**Files:** Create `src/ui/markdownView.ts`; modify `src/ui/surfaceRenderer.ts`, `src/ui/boardReady.ts`, `panel/style.css`.

- [ ] **Step 1: Create `markdownView.ts`.** `renderMarkdown(parent, source, onOpenUrl)`: `const root = document.createElement('div'); root.className = 'card-markdown'; parent.append(root);` loop over `parseMarkdown(source)`: heading → `h${level}` with inline children; paragraph → `p`; code → `pre` containing `code` with `textContent = text`; list → `ul`/`ol` with `li` per item. Inline: `text` → `document.createTextNode`; `code`/`strong`/`em` → element with `textContent`; `link` → `a` with `setAttribute('href'|'target'|'rel', ...)`, `textContent = node.text`, and `addEventListener('click', (event) => { event.preventDefault(); onOpenUrl(node.url); })`. Return `root`.
- [ ] **Step 2: Edit `surfaceRenderer.ts`** (read the current file first and keep its structure):
  - `BoardHandlers` gains `onUpdateCard(cardId: string, input: { title: string; description: string; priorityText: string }): Promise<BoardState>` and `onOpenUrl(url: string): Promise<void>`; add both to `UNUSED_HANDLERS` in `tests/support/dom.ts` in the same step (each `() => Promise.reject(new Error('unused'))`).
  - `interface DetailState { readonly detailId: number; readonly cardId: string; mode: 'view' | 'edit'; titleDraft: string; descriptionDraft: string; priorityDraft: string; error: string | undefined; busy: boolean }`; fields `private detail: DetailState | null = null`, `private detailCounter = 0`; `const DESCRIPTION_ROWS = 8;`.
  - Columns: `cardsInColumn(state, column.id)` for the card list. Each `div.board-card` gets `role`, `tabindex`, `click` → `openDetail(card.id)`, and `keydown` → `if (event.target !== node) return; if (event.key === 'Enter') openDetail; else if (event.key === ' ') { event.preventDefault(); openDetail }`.
  - `openDetail(cardId)`: `const open = this.detail; if (open?.cardId === cardId || open?.mode === 'edit') return;` then `this.detail = { detailId: ++this.detailCounter, cardId, mode: 'view', titleDraft: '', descriptionDraft: '', priorityDraft: '', error: undefined, busy: false }; this.paint();`.
  - `beginEdit()`: return unless the detail exists and `mode === 'view'`; return when `this.state === undefined` or the card is not found in `this.state.tasks`; then set drafts (`priorityDraft = card.priority === undefined ? '' : formatPriority(card.priority)`), `error = undefined`, `mode = 'edit'`, paint. `cancelEdit()`: return when busy or mode is not edit; clear drafts and error, `mode = 'view'`, paint. `closeDetail()`: `this.detail = null; this.paint()`.
  - `submitEdit()`: locals `detail`, `handlers`; return when missing, busy, or mode is not edit; capture `detailId`; `busy = true; error = undefined; paint()`; `handlers.onUpdateCard(detail.cardId, { title: detail.titleDraft, description: detail.descriptionDraft, priorityText: detail.priorityDraft }).then((next) => { const open = this.detail; if (open === null || open.detailId !== detailId) { return; } open.busy = false; open.mode = 'view'; open.error = undefined; this.renderBoard(next, handlers); }, (reason: unknown) => { const open = this.detail; if (open === null || open.detailId !== detailId) { return; } open.busy = false; open.error = reason instanceof Error ? reason.message : String(reason); this.paint(); })`; mark `void`. Always compare through a local with an explicit `=== null` check (a `?.` comparison does not narrow under strict TS).
  - Link callback `openUrl(url)`: locals `detail`, `handlers`; return when missing; capture `detailId`; `const hadError = detail.error !== undefined; detail.error = undefined; if (hadError) { this.paint(); }`; `handlers.onOpenUrl(url).catch((reason: unknown) => { const open = this.detail; if (open === null || open.detailId !== detailId || open.mode !== 'view') { return; } open.error = reason instanceof Error ? reason.message : String(reason); this.paint(); })` and `void`.
  - `paint()`: after `state` is narrowed, if `this.detail` has no card in `state.tasks` set it to `null`; dispose handles; remove `.board-columns` and `.card-detail`; build the row; then `if (this.detail !== null) this.paintDetail(...)`. `paintDetail` builds `section.card-detail` (`dataset.cardId`), appended after the row. View mode: `div.card-detail-title`, `div.card-detail-priority` (`textContent`), `div.card-detail-description` holding `renderMarkdown(box, card.description, (url) => this.openUrl(url))`, the optional `div.card-detail-error`, `div.card-detail-actions` with `mountButton` `Edit` and `Close`. Edit mode: three `mountTextField` (`Title`, `Description` with `multiline: true, rows: DESCRIPTION_ROWS`, `Priority`) with `value` from drafts, `disabled: detail.busy`, and `onChange` writing the live record (never repaint), the optional error div, and `Save` (`loading: busy`) and `Cancel` (`disabled: busy`).
  - `removeRendered()` removes only the DOM nodes `.board-columns` and `.card-detail` (it never touches state, because `paint()` calls it on every paint). `clear()` and `renderError()` set `detail = null` as well as `form = null`.
- [ ] **Step 3: Edit `boardReady.ts`**: add `let tail: Promise<unknown> = Promise.resolve();` and

```ts
function applyAndSave(apply: (board: BoardState) => BoardState): Promise<BoardState> {
  const run = tail.then(async () => {
    const host = latestHost;
    if (host === undefined) {
      throw new Error('Host is not ready');
    }
    const repository = createHostBoardRepository(host.storage);
    const next = apply(await repository.loadBoard(BOARD_STORAGE_KEY));
    await repository.saveBoard(BOARD_STORAGE_KEY, next);
    current += 1;
    return next;
  });
  tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
```

with `onCreateCard: (columnId, title) => applyAndSave((board) => createCard(board, { id: deps.newId(), title, columnId, nowIso: deps.nowIso() }))`, `onUpdateCard: (cardId, input) => applyAndSave((board) => updateCard(board, { id: cardId, ...input, nowIso: deps.nowIso() }))`, and `onOpenUrl: async (url) => { const host = latestHost; if (host === undefined) { throw new Error('Host is not ready'); } await host.openUrl(url); }`.- [ ] **Step 4: Edit `panel/style.css`** per `tasks.md` 3.4.
- [ ] **Step 5: Run** `bun run typecheck`. Expected: errors only inside `tests/` (fixed in Task 4), none in `src/`. Run `bun run lint`; fix findings by refactoring (extract helpers, not suppressions).

---

### Task 4: Tests and bundles

**Files:** Create `tests/support/host.ts`; modify `tests/surface.test.ts`, `tests/createCard.test.ts`; create `tests/markdownView.test.ts`, `tests/cardDetail.test.ts`, `tests/editCommand.test.ts`; regenerate `panel/main.js`, `panel/page.js`.

- [ ] **Step 1:** Extract the helpers into `tests/support/host.ts` and add the `openUrl` spy and the field and card selectors per `tasks.md` 4.1. `UNUSED_HANDLERS` already has the new handlers from Task 3.
- [ ] **Step 2:** Update `tests/surface.test.ts` and `tests/createCard.test.ts` per `tasks.md` 4.2.
- [ ] **Step 3:** Create `tests/markdownView.test.ts`, `tests/cardDetail.test.ts`, and `tests/editCommand.test.ts` per `tasks.md` 4.3 to 4.5. Find panel buttons inside `section.card-detail` by text and fields by `.oc-sdk-field-label` text (the label is a `span` inside `label.oc-sdk-field`; the multiline field is a `textarea`); click a link `a` with `dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }))` and read `defaultPrevented`; keys with `new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })`. The `Host is not ready` guard has no test.
- [ ] **Step 4: Run** `bun test`. Expected: PASS.
- [ ] **Step 5: Run** `bun run format`, then `bun run build`, then `bun run check`. Expected: PASS and `panel/main.js` and `panel/page.js` updated.
