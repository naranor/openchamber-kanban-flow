# Empty board columns Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show eight empty Kanban columns on the panel and the page, loaded from `kanban-flow.board`.

**Architecture:** `src/domain/board.ts` owns the eight columns and the empty task list. `src/store/boardRepository.ts` loads that document from instance-scope storage and does not store columns. `src/ui/surfaceRenderer.ts` paints headings. `src/ui/boardReady.ts` awaits the load, and `src/panel.ts` and `src/page.ts` pass that function to the existing bootstrap.

**Tech Stack:** TypeScript strict, Bun, `bun:test`, `@openchamber/sdk` `mountText`, Biome recommended with `--error-on-warnings`.

## Global Constraints

- Column order and titles: `triage` / Triage, `todo` / To Do, `ready` / Ready, `running` / Running, `blocked` / Blocked, `review` / Review, `done` / Done, `archived` / Archived.
- `BOARD_STORAGE_KEY` is `kanban-flow.board`. `storage.get` takes that key only.
- Heading text is title, U+0020, and a base-10 count with no grouping separator.
- This slice does not call `storage.set` or `storage.delete` from the panel, the page, or the renderer. `saveBoard` stays.
- No event-log key. No byte-length rejection. No new manifest capability. No `status` field. No `moveTaskToColumn`.
- Do not commit inside a step. The pipeline commits the implementation once after the tasks.

---

### Task 1: Domain columns

**Files:**
- Modify: `src/domain/board.ts`
- Modify: `src/domain/index.ts`
- Test: `tests/domain.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces: `ColumnId`, `BOARD_COLUMNS`, `createEmptyBoard()`, `TaskCard`, `BoardState`. No `moveTaskToColumn`.

- [ ] **Step 1: Write the failing test**

Replace the move tests. Assert the literal column list and that the move function is absent:

```ts
const columns = createEmptyBoard().columns;
expect(columns).toEqual([
  { id: 'triage', title: 'Triage' },
  { id: 'todo', title: 'To Do' },
  { id: 'ready', title: 'Ready' },
  { id: 'running', title: 'Running' },
  { id: 'blocked', title: 'Blocked' },
  { id: 'review', title: 'Review' },
  { id: 'done', title: 'Done' },
  { id: 'archived', title: 'Archived' },
]);
expect(createEmptyBoard().tasks).toEqual([]);
const boardModule = await import('../src/domain/board.ts');
const barrel = await import('../src/domain/index.ts');
const boardSource = await Bun.file('src/domain/board.ts').text();
const barrelSource = await Bun.file('src/domain/index.ts').text();
expect(boardSource.includes('moveTaskToColumn')).toBe(false);
expect(barrelSource.includes('moveTaskToColumn')).toBe(false);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/domain.test.ts`
Expected: FAIL because the column list is still the five ids and `moveTaskToColumn` is exported.

- [ ] **Step 3: Write minimal implementation**

Set `ColumnId` to the eight ids. Set `BOARD_COLUMNS` to the pairs above. Delete `moveTaskToColumn`. Remove it from `src/domain/index.ts`. Keep `TaskCard` fields unchanged.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/domain.test.ts`
Expected: PASS for the empty-board test. Update the round-trip task to use `columnId: 'review'` so it still type-checks.

### Task 2: Storage load

**Files:**
- Modify: `src/store/boardRepository.ts`
- Modify: `src/store/index.ts`
- Test: `tests/domain.test.ts`

**Interfaces:**
- Consumes: `BOARD_COLUMNS`, `createEmptyBoard`, `ColumnId`, `BoardState`
- Produces: `BOARD_STORAGE_KEY`, `deserializeBoardState`, `serializeBoardState`, `createHostBoardRepository`

- [ ] **Step 1: Write the failing tests**

Add cases that throw `Invalid board payload in storage` for `null`, `'x'`, `1`, `true`, `[]`, `{}`, `{ tasks: null }`, and `{ tasks: {} }`. `{ tasks: [] }` returns `createEmptyBoard()`. Add `backlog`, `in_progress`, a numeric `title`, and a missing `id` throwing `Invalid task record: malformed fields`. Add a `null` task, an array task, and a string task throwing `Invalid task record: expected object`. A task with an extra property returns the six `TaskCard` fields and omits the extra property. Add a payload with `columns: [{ id: 'triage', title: 'Foo' }]` and one valid triage task, and expect returned columns to equal `BOARD_COLUMNS` and tasks to equal the input. Serialize one task and expect no `columns` key and a `columnId`. With a fake `{ get, set, delete }`, `loadBoard('kanban-flow.board')` calls `get` once with that string and does not call `set` or `delete` when `get` returns `undefined`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/domain.test.ts`
Expected: FAIL on `BOARD_STORAGE_KEY` missing and on any payload the current parser accepts that the new cases reject. `[]` already throws. `{ tasks: null }` already throws. A numeric title already throws. Keep the new assertions anyway.

- [ ] **Step 3: Write minimal implementation**

Export `BOARD_STORAGE_KEY = 'kanban-flow.board'` and re-export it from `src/store/index.ts`. Treat `tasks` as valid only when `Array.isArray`. Leave `parseTaskCard` messages as they are. Do not map old ids. Do not read `columns` from JSON. Do not add a length check.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/domain.test.ts`
Expected: PASS

### Task 3: Renderer

**Files:**
- Modify: `src/ui/surfaceRenderer.ts`
- Modify: `src/ui/index.ts`
- Test: `tests/surface.test.ts`

**Interfaces:**
- Consumes: `BoardState`, `BOARD_COLUMNS`, `mountText`
- Produces: `new SurfaceRenderer(root)`, `clear()`, `renderBoard(state)`, `renderError(message)`

- [ ] **Step 1: Write the failing test**

Build a root element. `renderBoard(createEmptyBoard())` yields one `.board-columns` with eight element children in `BOARD_COLUMNS` order. Each child is the element `mountText` appended, and its text is the zero heading. The row's child nodes are not raw `Text` nodes. There is no card element and no create button, drag handle, status menu, filter, or comment control. Read `src/ui/surfaceRenderer.ts` and expect no `mountEmpty` and no `render(context`. `renderBoard` of one triage task and 1000 todo tasks yields `Triage 1`, `To Do 1000`, and the six zero headings. A second `renderBoard` leaves one row and eight texts and disposes the previous handles. `renderError('Invalid board payload in storage')` after a painted board removes the row and leaves that string as the only text.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/surface.test.ts`
Expected: FAIL because `renderBoard` does not exist.

- [ ] **Step 3: Write minimal implementation**

Constructor stores the root. Store every `mountText` handle. `clear` calls `dispose()` on each stored handle and removes every `.board-columns` under the root. Do not remove root text nodes. `renderBoard` calls `clear`, appends a `div.board-columns`, and `mountText`s each heading on that div. Count with `state.tasks.filter((task) => task.columnId === column.id).length` and `String(count)`. `renderError` calls `clear` and `mountText(root, { text: message })`. Delete `render(context)`, the `mountEmpty` import, `mode`, and `SurfaceMode`. Do not keep a `render` method. Export only `SurfaceRenderer`.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/surface.test.ts`
Expected: PASS

### Task 4: Surfaces

**Files:**
- Create: `src/ui/boardReady.ts`
- Modify: `src/panel.ts`
- Modify: `src/page.ts`
- Modify: `src/ui/index.ts`
- Test: `tests/surface.test.ts`

**Interfaces:**
- Consumes: `SurfaceRenderer`, `createHostBoardRepository`, `BOARD_STORAGE_KEY`, `HostClient`
- Produces: `createBoardReady(renderer)` returning `(host) => Promise<void>`

- [ ] **Step 1: Write the failing test**

Drive two `createBoardReady` results. Do not import `src/panel.ts` or `src/page.ts`. Read those files as text and expect `createBoardReady`, `void ready(host)`, and neither `renderer.render` nor `mountEmpty`. Before resolve, the root has no `.board-columns` and no text. Resolve `undefined` and expect the eight zero headings. A second call that resolves first stays on screen when the first call resolves later, and that stale reject does not call `clear`. A payload `{ tasks: [triageTask], columns: [{ id: 'triage', title: 'Foo' }] }` shows `Triage 1`. Reject with `new Error('Invalid board payload in storage')` after a painted board and expect only that message and no row. Reject with `'nope'` after a painted board and expect an empty root with no previous error text. `get` is called once per ready call with one argument `kanban-flow.board`. `set` and `delete` are not called on success, on the error, or on `'nope'`. The same task stored under another key yields the eight zeros.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/surface.test.ts`
Expected: FAIL because `createBoardReady` is missing.

- [ ] **Step 3: Write minimal implementation**

```ts
export function createBoardReady(renderer: SurfaceRenderer): (host: HostClient) => Promise<void> {
  let current = 0;
  return async (host) => {
    const token = ++current;
    try {
      const state = await createHostBoardRepository(host.storage).loadBoard(BOARD_STORAGE_KEY);
      if (token !== current) {
        return;
      }
      renderer.renderBoard(state);
    } catch (reason) {
      if (token !== current) {
        return;
      }
      if (reason instanceof Error) {
        renderer.renderError(reason.message);
        return;
      }
      renderer.clear();
    }
  };
}
```

`panel.ts` and `page.ts` construct `new SurfaceRenderer(root)` and pass `( _context, host ) => { void ready(host); }` to bootstrap. The ready module does not call `connectHost`.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/surface.test.ts`
Expected: PASS

### Task 5: Layout and bundles

**Files:**
- Modify: `panel/style.css`
- Test: `tests/surface.test.ts`
- Test: `tests/manifest.test.ts`
- Modify: `panel/main.js`, `panel/page.js` via `bun run build`

**Interfaces:**
- Consumes: class `board-columns`
- Produces: flex row that does not wrap

- [ ] **Step 1: Write the failing test**

Read `panel/style.css` and expect `.board-columns` to contain `display: flex`, `flex-wrap: nowrap`, and `overflow-x: auto`. Read both HTML files and expect `href="style.css"`. In the DOM test, set `clientWidth` 10 and `scrollWidth` 400 on the row and expect the eight heading nodes to remain children of that one row. Assert `package.json` `openchamber.contributes` has no `capabilities` key.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/surface.test.ts tests/manifest.test.ts`
Expected: FAIL on the missing CSS rule.

- [ ] **Step 3: Write minimal implementation**

Append to `panel/style.css`:

```css
.board-columns {
  display: flex;
  flex-wrap: nowrap;
  overflow-x: auto;
}
```

Do not add `capabilities` to the manifest.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun run check`
Expected: format, lint, types, tests, build, and manifest verification pass. The first `bun run build` updates `panel/main.js` and `panel/page.js` to match the sources. A second `bun run build` does not change those files again.

## Self-review

- Empty document, deleted move helper, load matrix, headings, errors, stale loads, controls, stylesheet, and manifest are tasks 1–5.
- `createBoardReady` is the only new function name. `clear`, `renderBoard`, and `renderError` match task 3 and task 4.
- No placeholder steps.
