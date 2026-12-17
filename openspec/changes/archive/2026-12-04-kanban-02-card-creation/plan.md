# Card creation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person creates a card in any column from the panel or the page through an inline form, and the board is saved to `kanban-flow.board`.

**Architecture:** `src/domain/board.ts` gets the pure `createCard`. `src/store/boardRepository.ts` guards `saveBoard` by the host value size. `src/ui/surfaceRenderer.ts` paints columns, cards, and the form from stored state. `src/ui/boardReady.ts` owns the command that reads, creates, saves, and bumps the load token.

**Tech Stack:** TypeScript strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`), Bun, `bun:test` with happy-dom, `@openchamber/sdk` (`GUEST_STORAGE_VALUE_BYTES`), `@openchamber/sdk/ui` (`mountText`, `mountButton`, `mountTextField`), Biome recommended with `--error-on-warnings`.

## Global Constraints

- Error messages are exact: `Card title is required`, `Unknown column: <columnId>`, `Card id already exists: <id>`, `Board is too large for host storage: <bytes> bytes, limit <limit>`.
- `createCard` checks title, then column, then id. New card is first in `tasks`, `description` is `''`, both timestamps are `nowIso`, six keys only.
- `saveBoard` measures `new TextEncoder().encode(JSON.stringify(value)).length` and refuses only when it is greater than `GUEST_STORAGE_VALUE_BYTES`. Load never checks size.
- `createBoardReady(renderer, deps)` has no default `deps`. Only `panel.ts` and `page.ts` name `crypto.randomUUID()` and `new Date().toISOString()`.
- Only `src/ui/boardReady.ts` calls `saveBoard`. `panel.ts`, `page.ts`, and `surfaceRenderer.ts` contain none of `saveBoard`, `.set(`, `.delete(`, `.get(`.
- DOM: `.board-columns` > `section.board-column[data-column-id]` > `div.board-column-header` (heading text, `+` button), optional `div.board-card-form`, `div.board-cards` > `div.board-card[data-card-id]`.
- No manifest capability, no event log, no `status` field, no new linter suppression.
- Do not commit inside a step. The pipeline commits the implementation once after the tasks.
- Tasks 1–2 pass on their own. Tasks 3–5 are one compile unit: run `bun test <file>` per task and `bun run check` only at Task 5.

---

### Task 1: Domain `createCard`

**Files:**
- Modify: `src/domain/board.ts`
- Modify: `src/domain/index.ts`
- Test: `tests/domain.test.ts`

**Interfaces:**
- Produces: `CreateCardInput`, `createCard(board, input): BoardState`.

- [ ] **Step 1: Write the failing tests** in `tests/domain.test.ts` for every scenario of the requirement `Domain function createCard`: card first with exactly the six keys, `columns` equal to `BOARD_COLUMNS`; `"  Write spec  "` stored as `Write spec`; blank titles `""`, `"   "`, `"\t\n"`; `backlog` through `as unknown as ColumnId`; duplicate id; order (blank title plus unknown column gives the title error; non-blank, unknown column, and duplicate id gives the column error); input board unchanged (tasks length, each task same object, fields equal) after success and after each throw.

- [ ] **Step 2: Run** `bun test tests/domain.test.ts`. Expected: FAIL, `createCard` is not exported.

- [ ] **Step 3: Implement** in `src/domain/board.ts`:

```ts
export interface CreateCardInput {
  readonly id: string;
  readonly title: string;
  readonly columnId: ColumnId;
  readonly nowIso: string;
}

export function createCard(board: BoardState, input: CreateCardInput): BoardState {
  const title = input.title.trim();
  if (title === '') {
    throw new Error('Card title is required');
  }
  if (!BOARD_COLUMNS.some((column) => column.id === input.columnId)) {
    throw new Error(`Unknown column: ${String(input.columnId)}`);
  }
  if (board.tasks.some((task) => task.id === input.id)) {
    throw new Error(`Card id already exists: ${input.id}`);
  }
  const card: TaskCard = {
    id: input.id,
    title,
    description: '',
    columnId: input.columnId,
    createdAtIso: input.nowIso,
    updatedAtIso: input.nowIso,
  };
  return { columns: BOARD_COLUMNS, tasks: [card, ...board.tasks] };
}
```

Export `createCard` and `type CreateCardInput` from `src/domain/index.ts`.

- [ ] **Step 4: Run** `bun test tests/domain.test.ts`. Expected: PASS.

---

### Task 2: Storage size guard

**Files:**
- Modify: `src/store/boardRepository.ts`
- Test: `tests/domain.test.ts`

- [ ] **Step 1: Write the failing tests**: with a fake storage whose `set` is a spy, build a board and pad the title so `new TextEncoder().encode(JSON.stringify(serializeBoardState(board))).length` is exactly 65536, 65537, and a multi-byte case (a title of fewer than 65536 characters with more than 65536 UTF-8 bytes in the serialized JSON). Assert: 65536 calls `set` once with key `kanban-flow.board` and the serialized value; 65537 rejects with `Board is too large for host storage: 65537 bytes, limit 65536` and does not call `set`; the multi-byte board rejects with the same message pattern. Assert `deserializeBoardState` of a valid payload larger than 65536 bytes returns its tasks.

- [ ] **Step 2: Run** `bun test tests/domain.test.ts`. Expected: FAIL on the oversize cases.

- [ ] **Step 3: Implement.** In `boardRepository.ts`: `import { GUEST_STORAGE_VALUE_BYTES, type HostClient, type JsonValue } from '@openchamber/sdk';` and

```ts
async saveBoard(storageKey: string, state: BoardState): Promise<void> {
  const value = serializeBoardState(state);
  const bytes = new TextEncoder().encode(JSON.stringify(value)).length;
  if (bytes > GUEST_STORAGE_VALUE_BYTES) {
    throw new Error(
      `Board is too large for host storage: ${String(bytes)} bytes, limit ${String(GUEST_STORAGE_VALUE_BYTES)}`,
    );
  }
  await storage.set(storageKey, value);
},
```

- [ ] **Step 4: Run** `bun test tests/domain.test.ts`. Expected: PASS.

---

### Task 3: Renderer with columns, cards, form

**Files:**
- Modify: `src/ui/surfaceRenderer.ts`
- Modify: `panel/style.css`

**Interfaces:**
- Produces: `BoardHandlers`, `SurfaceRenderer.renderBoard(state, handlers)`, `clear()`, `renderError(message)`.

- [ ] **Step 1: Rewrite `surfaceRenderer.ts`** with these parts (adjust prop spreading for `exactOptionalPropertyTypes`; read `node_modules/@openchamber/sdk/dist/ui/button.d.ts` and `text-field.d.ts` for props):
  - `export interface BoardHandlers { onCreateCard(columnId: ColumnId, title: string): Promise<BoardState>; }`
  - `interface Disposable { dispose(): void }`, `interface FormState { readonly formId: number; readonly columnId: ColumnId; draft: string; error: string | undefined; busy: boolean }`.
  - Fields, all initialized: `private readonly root: HTMLElement`, `private handles: Disposable[] = []`, `private state: BoardState | undefined = undefined`, `private handlers: BoardHandlers | undefined = undefined`, `private form: FormState | null = null`, `private formCounter = 0`.
  - `clear()`: dispose handles, empty the list, remove `.board-columns`, set `form = null`.
  - `renderBoard(state, handlers)`: store both, call `paint()`.
  - `renderError(message)`: `clear()`, then `mountText(root, { text: message })` pushed to `handles`.
  - `private paint()`: `const state = this.state; if (state === undefined) { return; }` (a local, so narrowing holds). Dispose handles and remove `.board-columns` (without touching `form`), create `div.board-columns` appended to root, for each column of `BOARD_COLUMNS` build `section.board-column` with `dataset.columnId`, `div.board-column-header` with `mountText` (`${title} ${String(count)}`) and `mountButton(header, { label: '+', onClick: () => this.openForm(column.id) })`, the form when `this.form?.columnId === column.id`, then `div.board-cards` with a `div.board-card` per task of this column (`dataset.cardId`) holding `mountText(card, { text: task.title })`.
  - Form: when painting the form of `const open = this.form`, build `div.board-card-form` with `mountTextField(formNode, { label: 'Title', value: open.draft, onChange: (value) => { open.draft = value; }, disabled: open.busy, ...(open.error === undefined ? {} : { error: open.error }) })` (the record `open` is changed in place, so the closure always writes the live draft; the SDK prop file is `node_modules/@openchamber/sdk/dist/ui/field.d.ts`), `mountButton(form, { label: 'Create', loading: busy, onClick: () => this.submit() })`, `mountButton(form, { label: 'Cancel', disabled: busy, onClick: () => this.cancel() })`.
  - `openForm(columnId)`: return if `form?.busy`; return if `form?.columnId === columnId`; `form = { formId: ++formCounter, columnId, draft: '', error: undefined, busy: false }`; `paint()`.
  - `cancel()`: return if busy; `form = null`; `paint()`.
  - `submit()`: `const form = this.form; const handlers = this.handlers; if (form === null || form.busy || handlers === undefined) { return; }` (locals, so narrowing survives the later `paint()` call); `const formId = form.formId;` set `form.busy = true; form.error = undefined;` call `paint()`; then `handlers.onCreateCard(form.columnId, form.draft).then((next) => { if (this.form?.formId !== formId) return; this.form = null; this.renderBoard(next, handlers); }, (reason: unknown) => { const open = this.form; if (open?.formId !== formId) return; open.busy = false; open.error = reason instanceof Error ? reason.message : String(reason); this.paint(); });` — the two-argument `then` keeps a render error out of the reject branch. Mark the promise with `void`.

- [ ] **Step 2: Update `panel/style.css`**: keep the existing `.board-columns` rule, add `gap: var(--board-gap)` to it, and append `:root { --board-column-width: 14rem; --board-gap: 0.5rem; }`, `.board-column { flex: 0 0 var(--board-column-width); }`, `.board-column-header { display: flex; align-items: center; justify-content: space-between; }`, `.board-cards, .board-card-form { display: flex; flex-direction: column; gap: var(--board-gap); }`.

- [ ] **Step 3:** No test run here. The old tests in `tests/` do not compile against the new signature until Task 5. `bun run typecheck` checks `src`, `tests`, and `scripts` together and cannot be narrowed to two files.

---

### Task 4: Command and surfaces

**Files:**
- Modify: `src/ui/boardReady.ts`
- Modify: `src/panel.ts`
- Modify: `src/page.ts`

- [ ] **Step 1: Rewrite `boardReady.ts`**:

```ts
import type { HostClient } from '@openchamber/sdk';
import { createCard } from '../domain/index.ts';
import { BOARD_STORAGE_KEY, createHostBoardRepository } from '../store/index.ts';
import type { BoardHandlers, SurfaceRenderer } from './surfaceRenderer.ts';

export interface BoardReadyDeps {
  readonly newId: () => string;
  readonly nowIso: () => string;
}

export function createBoardReady(
  renderer: SurfaceRenderer,
  deps: BoardReadyDeps,
): (host: HostClient) => Promise<void> {
  let current = 0;
  let latestHost: HostClient | undefined;

  const handlers: BoardHandlers = {
    onCreateCard: async (columnId, title) => {
      if (!latestHost) {
        throw new Error('Host is not ready');
      }
      const repository = createHostBoardRepository(latestHost.storage);
      const board = await repository.loadBoard(BOARD_STORAGE_KEY);
      const next = createCard(board, { id: deps.newId(), title, columnId, nowIso: deps.nowIso() });
      await repository.saveBoard(BOARD_STORAGE_KEY, next);
      current += 1;
      return next;
    },
  };
  ...
}
```

`latestHost` is read at the start of `onCreateCard` and then used for all three steps through one `repository`, so a later `ready(h2)` call during the awaits does not split a create across hosts. The returned function sets `latestHost = host`, takes the token (`const token = ++current;`), loads, and keeps both slice-1 token checks: after the await on the success path (`if (token !== current) { return; }` before `renderer.renderBoard(state, handlers)`) and in the `catch`. The `Host is not ready` throw is unreachable (handlers reach the renderer only after a ready call has set `latestHost`) and exists to satisfy the type of `latestHost`; it is not in the specs and gets no test.

- [ ] **Step 2: Edit `panel.ts` and `page.ts`**: `const ready = createBoardReady(renderer, { newId: () => crypto.randomUUID(), nowIso: () => new Date().toISOString() });`. Keep the rest.

- [ ] **Step 3: Run** `bun run typecheck`. Expected: errors only inside `tests/` (fixed in Task 5), none in `src/`. Run `bun run lint`; fix findings by refactoring.

---

### Task 5: Tests and bundles

**Files:**
- Modify: `tests/surface.test.ts`
- Create: `tests/createCard.test.ts`
- Modify: `panel/main.js`, `panel/page.js` (generated)

- [ ] **Step 1: Update `tests/surface.test.ts`** per `tasks.md` 5.1: `headings()` reads `.board-column-header > .oc-sdk-text`; pass `deps` and stub `handlers`; replace the no-button assertion with eight `+` and nothing else; replace `[data-card]` by `[data-card-id]` assertions; add the 1001-task card counts, cards-stay-in-column, and the large-payload heading test; extend the layout test with the new CSS properties.

- [ ] **Step 2: Create `tests/createCard.test.ts`** with the scenarios listed in `tasks.md` 5.2. Use happy-dom with the `beforeAll` globals of `tests/surface.test.ts` plus every constructor the field and button components touch (at least `HTMLInputElement`, `HTMLTextAreaElement`, `HTMLButtonElement`, `HTMLLabelElement`, `HTMLSpanElement`, taken from the happy-dom window; read `node_modules/@openchamber/sdk/dist/ui/field.js` and `button.js` for the exact ones). Use a fake `HostClient` with `storage.get/set` spies over a `Map`, and `deps` with a counter id (`id-1`, `id-2`, ...) and a fixed `nowIso` of `2026-12-04T00:00:00.000Z`. Find buttons by position, not by text (every `+` has the same text): `section[data-column-id="todo"] .board-column-header button`; `Create` and `Cancel` by their text inside `.board-card-form`. Read `loading` from the button's `data-loading` and `disabled`, and the field error from `.oc-sdk-field-note` (check both in the SDK sources). Type by setting the input `value` and dispatching an `input` event. Use deferred promises (`new Promise` with captured resolvers) for the busy, race, overlap, and earlier-load cases, and flush with `await Promise.resolve()` loops.

- [ ] **Step 3: Run** `bun test`. Expected: PASS.

- [ ] **Step 4: Run** `bun run build`, then `bun run check`. Expected: PASS and `panel/main.js` and `panel/page.js` updated.
