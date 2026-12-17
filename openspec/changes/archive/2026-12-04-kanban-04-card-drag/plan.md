# Card move (drag and drop, prompt, buttons) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person moves a card to another column by dragging it, or with a `Move to <Column>` button in the detail panel. Moves into `blocked`, `done`, and `archived` ask first, in an inline prompt. This works on the panel and on the page.

**Architecture:** `src/domain/board.ts` gets `CONFIRMED_MOVE_COLUMNS`, `moveNeedsConfirmation`, `MoveCardInput`, and `moveCard`. `src/ui/boardReady.ts` adds `onMoveCard` as a third command on the shared `applyAndSave`. `src/ui/surfaceRenderer.ts` gets the drag listeners, the move state (`requestMove`, `submitMove`, `cancelMove`), the `section.card-move` prompt, and `div.card-detail-move`. `panel/style.css` gets the layout rules.

**Tech Stack:** TypeScript strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`), Bun, `bun:test` with happy-dom, `@openchamber/sdk` and `@openchamber/sdk/ui`, Biome recommended with `--error-on-warnings`.

## Global Constraints

- Error messages are exact: `Unknown column: <id>`, `Card not found: <id>`, `Card already in column: <id>`, `Host is not ready`, `Board is too large for host storage: <bytes> bytes, limit <limit>`. `moveCard` checks the column, then the card id, then the same column.
- `moveCard` is the only domain function that changes `columnId` of an existing card. It writes no reason, no event, and no attempt.
- Only `src/ui/boardReady.ts` calls `saveBoard`, exactly once (comments included). The renderer contains none of `saveBoard`, `.set(`, `.delete(`, `.get(`, uses no `Map`, and uses `Array.find`. `dataTransfer.setData(` and `getData(` do not match those strings.
- `src/ui/surfaceRenderer.ts` imports `moveNeedsConfirmation` and contains no match for `/blocked|done|archived/`, comments included (also avoid `abandoned`, `unblocked`, `undone`). The strings `application/x-kanban-card` and `'move'` occur once each, in the two named constants.
- Invalid ids in tests are passed as `'backlog' as unknown as ColumnId`: no `@ts-expect-error`, no `any`.
- No new manifest capability, no new limit, no default invented for a missing value, no `biome-ignore`, no `@ts-ignore`, no config edits, no `--no-verify`, no weakened assertion. Findings of Biome or `tsc` are fixed by refactoring: for example move the drag handlers or the move state out of `SurfaceRenderer` into a helper module under `src/ui/`. If you do, the two drag constants, their only uses, and the `moveNeedsConfirmation` import stay in `src/ui/surfaceRenderer.ts`, and every source-reading ban of the tests (no `saveBoard`, `.set(`, `.delete(`, `.get(`, no `/blocked|done|archived/`) is extended to the helper file.
- Tests that become false and are rewritten (as listed in `design.md`, section Tests): `tests/support/panel.ts` (`panelButtons` is narrowed to `div.card-detail-actions`), `tests/support/dom.ts` (`UNUSED_HANDLERS`, the one `BoardHandlers` fixture, gets `onMoveCard`), and `tests/createCard.test.ts` (`mounts only the allowed controls`).
- Happy-dom swallows exceptions thrown by event listeners and dispatches an `ErrorEvent` on `window` instead. Tests that must prove a listener did not throw use `listenerErrors()` from `tests/support/panel.ts` and assert `expect(errors).toEqual([])`; there is no `.not.toThrow()` around `dispatchEvent`.
- Do not commit inside a step. The only commit is Task 7.4.
- Comments in code are English. Shell commands are one action per call (PowerShell, no `&&`). Work from `C:\dev\j\my\openchamber-kanban-flow`.
- Tick the matching `- [ ]` line in `openspec/changes/kanban-04-card-drag/tasks.md` to `- [x]` when a task is green.
- Order inside a group: tests first and red, then code until green. `bun run typecheck` is required to pass only in Task 7.3.
- Note on `Both surfaces`: the second surface rejects with `Card already in column: ready` before it writes, so `storage.set` is called once in total (`setCalls` is 1 on the first fake host and 0 on the second). The second surface shows that message in `div.card-move-error`; that assertion needs the prompt of Task 5.2, so the test is green only after Task 5.2.
- Note on repaints: `submitMove` always repaints (spec `Move prompt`), so a replaced prompt disappears and the `Move to` buttons are disabled for a confirmed and for a direct move. `requestMove` repaints only when it waits for a prompt (`shown` is true); otherwise it calls `submitMove`, which repaints.

---

## Group 1: Domain

### Task 1.1: Domain tests (red)

**Files:** Create `tests/cardMove.test.ts`.

- [ ] **Step 1: Create `tests/cardMove.test.ts`** with every scenario of `Domain function moveCard`:

```ts
import { describe, expect, test } from 'bun:test';
import {
  BOARD_COLUMNS,
  CONFIRMED_MOVE_COLUMNS,
  type ColumnId,
  cardsInColumn,
  moveCard,
  moveNeedsConfirmation,
  type TaskCard,
} from '../src/domain/index.ts';
import { boardOf, seedCard } from './support/host.ts';

const MOVE_ISO = '2026-12-04T05:00:00.000Z';
const UNKNOWN_COLUMN = 'backlog' as unknown as ColumnId;
const OUTSIDE_COLUMN = 'nope' as unknown as ColumnId;

function card(id: string, columnId: ColumnId, extra: Partial<TaskCard> = {}): TaskCard {
  return { ...seedCard(id, columnId), ...extra };
}

function createdAt(hour: string): string {
  return `2026-12-04T${hour}:00:00.000Z`;
}

describe('moveCard', () => {
  test('moves the column and the time and keeps the other keys', () => {
    const old = { ...card('a', 'todo'), title: 'Title', description: 'Body' };

    const result = moveCard(boardOf(old), { id: 'a', columnId: 'ready', nowIso: MOVE_ISO });

    expect(result.tasks).toEqual([{ ...old, columnId: 'ready', updatedAtIso: MOVE_ISO }]);
    expect(result.columns).toEqual(BOARD_COLUMNS);
  });

  test('keeps the index in tasks and the other objects', () => {
    const first = card('a', 'todo');
    const middle = card('b', 'todo');
    const last = card('c', 'todo');

    const result = moveCard(boardOf(first, middle, last), {
      id: 'b',
      columnId: 'ready',
      nowIso: MOVE_ISO,
    });

    expect(result.tasks).toHaveLength(3);
    expect(result.tasks.map((task) => task.id)).toEqual(['a', 'b', 'c']);
    expect(result.tasks[0]).toBe(first);
    expect(result.tasks[1]?.columnId).toBe('ready');
    expect(result.tasks[2]).toBe(last);
  });

  test('keeps the priority key or leaves it absent', () => {
    const prioritized = card('p', 'todo', { priority: 3 });
    const plain = card('q', 'todo');

    const movedPrioritized = moveCard(boardOf(prioritized), {
      id: 'p',
      columnId: 'ready',
      nowIso: MOVE_ISO,
    });
    const movedPlain = moveCard(boardOf(plain), { id: 'q', columnId: 'ready', nowIso: MOVE_ISO });

    expect(movedPrioritized.tasks[0]?.priority).toBe(3);
    expect(Object.keys(movedPlain.tasks[0] ?? {})).not.toContain('priority');
  });

  test('a move out of running changes only the column and the time', () => {
    const old = card('a', 'running');

    const result = moveCard(boardOf(old), { id: 'a', columnId: 'todo', nowIso: MOVE_ISO });
    const moved = result.tasks[0];

    expect(moved).toEqual({ ...old, columnId: 'todo', updatedAtIso: MOVE_ISO });
    expect(Object.keys(moved ?? {}).sort()).toEqual(Object.keys(old).sort());
  });

  test('rejects an unknown column', () => {
    expect(() =>
      moveCard(boardOf(card('a', 'todo')), { id: 'a', columnId: UNKNOWN_COLUMN, nowIso: MOVE_ISO }),
    ).toThrow('Unknown column: backlog');
  });

  test('rejects a missing card', () => {
    expect(() =>
      moveCard(boardOf(card('a', 'todo')), { id: 'zzz', columnId: 'ready', nowIso: MOVE_ISO }),
    ).toThrow('Card not found: zzz');
  });

  test('rejects a move into the same column', () => {
    expect(() =>
      moveCard(boardOf(card('a', 'todo')), { id: 'a', columnId: 'todo', nowIso: MOVE_ISO }),
    ).toThrow('Card already in column: todo');
  });

  test('checks the column, then the card, then the same column', () => {
    const board = boardOf(card('a', 'todo'));

    expect(() =>
      moveCard(board, { id: 'nope', columnId: UNKNOWN_COLUMN, nowIso: MOVE_ISO }),
    ).toThrow('Unknown column: backlog');
    expect(() => moveCard(board, { id: 'nope', columnId: 'ready', nowIso: MOVE_ISO })).toThrow(
      'Card not found: nope',
    );
    expect(() => moveCard(board, { id: 'a', columnId: 'todo', nowIso: MOVE_ISO })).toThrow(
      'Card already in column: todo',
    );
  });

  test('does not mutate the input, also when it throws', () => {
    const board = boardOf(card('a', 'todo'), card('b', 'ready', { priority: 2 }));
    const copy = structuredClone(board);

    moveCard(board, { id: 'a', columnId: 'ready', nowIso: MOVE_ISO });
    expect(board).toEqual(copy);

    const failing: Array<{ id: string; columnId: ColumnId }> = [
      { id: 'a', columnId: UNKNOWN_COLUMN },
      { id: 'nope', columnId: 'ready' },
      { id: 'a', columnId: 'todo' },
    ];
    for (const attempt of failing) {
      expect(() => moveCard(board, { ...attempt, nowIso: MOVE_ISO })).toThrow();
      expect(board).toEqual(copy);
    }
  });
});

describe('confirmation columns', () => {
  test('lists blocked, done, and archived and nothing else', () => {
    expect(CONFIRMED_MOVE_COLUMNS).toEqual(['blocked', 'done', 'archived']);

    const confirmed = BOARD_COLUMNS.filter((column) => moveNeedsConfirmation(column.id));
    const direct = BOARD_COLUMNS.filter((column) => !moveNeedsConfirmation(column.id));

    expect(confirmed.map((column) => column.id)).toEqual(['blocked', 'done', 'archived']);
    expect(direct).toHaveLength(5);
    expect(moveNeedsConfirmation(OUTSIDE_COLUMN)).toBe(false);
  });
});

describe('place in the target column', () => {
  test('is chosen by creation time', () => {
    const board = boardOf(
      card('t1', 'todo', { createdAtIso: createdAt('01') }),
      card('t3', 'todo', { createdAtIso: createdAt('03') }),
      card('t5', 'todo', { createdAtIso: createdAt('05') }),
      card('m', 'ready', { createdAtIso: createdAt('02') }),
    );

    const result = moveCard(board, { id: 'm', columnId: 'todo', nowIso: MOVE_ISO });

    expect(cardsInColumn(result, 'todo').map((task) => task.createdAtIso)).toEqual([
      '2026-12-04T01:00:00.000Z',
      '2026-12-04T02:00:00.000Z',
      '2026-12-04T03:00:00.000Z',
      '2026-12-04T05:00:00.000Z',
    ]);
  });

  test('is chosen by priority, ties keep the tasks order', () => {
    const board = boardOf(
      card('x', 'todo', { priority: 1 }),
      card('m', 'ready', { priority: 1 }),
      card('z', 'todo', { priority: 1 }),
    );

    const result = moveCard(board, { id: 'm', columnId: 'todo', nowIso: MOVE_ISO });

    expect(cardsInColumn(result, 'todo').map((task) => task.id)).toEqual(['x', 'm', 'z']);
  });

  test('a prioritized card is listed before unprioritized ones', () => {
    const board = boardOf(
      card('u', 'todo', { createdAtIso: createdAt('01') }),
      card('v', 'todo', { createdAtIso: createdAt('02') }),
      card('p', 'ready', { priority: 5, createdAtIso: createdAt('09') }),
    );

    const result = moveCard(board, { id: 'p', columnId: 'todo', nowIso: MOVE_ISO });

    expect(cardsInColumn(result, 'todo').map((task) => task.id)).toEqual(['p', 'u', 'v']);
  });
});
```

- [ ] **Step 2: Run** `bun test tests/cardMove.test.ts`. Expected: FAIL, the file does not load because `moveCard`, `moveNeedsConfirmation`, and `CONFIRMED_MOVE_COLUMNS` are not exported.

### Task 1.2: Domain code (green)

**Files:** Modify `src/domain/board.ts`, `src/domain/index.ts`.

- [ ] **Step 1: Add the move code** in `src/domain/board.ts` after `updateCard` (before `compareCreatedAt`):

```ts
// Moves into these columns need a confirmation from the person first.
export const CONFIRMED_MOVE_COLUMNS: readonly ColumnId[] = ['blocked', 'done', 'archived'];

// An id outside the eight columns is not confirmed.
export function moveNeedsConfirmation(columnId: ColumnId): boolean {
  return CONFIRMED_MOVE_COLUMNS.includes(columnId);
}

export interface MoveCardInput {
  readonly id: string;
  readonly columnId: ColumnId;
  readonly nowIso: string;
}

// Pure command: replaces one card in place with a new column and time; every other key is kept.
export function moveCard(board: BoardState, input: MoveCardInput): BoardState {
  if (!BOARD_COLUMNS.some((column) => column.id === input.columnId)) {
    throw new Error(`Unknown column: ${String(input.columnId)}`);
  }
  const index = board.tasks.findIndex((task) => task.id === input.id);
  const old = board.tasks[index];
  if (old === undefined) {
    throw new Error(`Card not found: ${input.id}`);
  }
  if (old.columnId === input.columnId) {
    throw new Error(`Card already in column: ${input.columnId}`);
  }
  const next: TaskCard = { ...old, columnId: input.columnId, updatedAtIso: input.nowIso };
  return {
    columns: BOARD_COLUMNS,
    tasks: board.tasks.map((task, position) => (position === index ? next : task)),
  };
}
```

- [ ] **Step 2: Export** in `src/domain/index.ts`. Replace the `export { ... } from './board.ts'` block with this exact list (Biome order: letters compare ignoring case, a pure case difference puts the uppercase name first, as in the existing list). The `markdown.ts` export line stays as it is:

```ts
export {
  BOARD_COLUMNS,
  type BoardState,
  CONFIRMED_MOVE_COLUMNS,
  type ColumnDefinition,
  type ColumnId,
  type CreateCardInput,
  cardsInColumn,
  createCard,
  createEmptyBoard,
  formatPriority,
  type MoveCardInput,
  moveCard,
  moveNeedsConfirmation,
  parsePriority,
  type TaskCard,
  type UpdateCardInput,
  updateCard,
} from './board.ts';
```
- [ ] **Step 3: Run** `bun test tests/cardMove.test.ts`. Expected: PASS (all tests).

---

## Group 2: Test support

### Task 2.1: Helpers and the unused handler

**Files:** Modify `tests/support/dom.ts`, `tests/support/panel.ts`.

- [ ] **Step 1: Edit `tests/support/dom.ts`.** Add the handler to `UNUSED_HANDLERS`:

```ts
export const UNUSED_HANDLERS: BoardHandlers = {
  onCreateCard: () => Promise.reject(new Error('unused')),
  onUpdateCard: () => Promise.reject(new Error('unused')),
  onMoveCard: () => Promise.reject(new Error('unused')),
  onOpenUrl: () => Promise.reject(new Error('unused')),
};
```

- [ ] **Step 2: Edit `tests/support/panel.ts`.** Replace the first import line with:

```ts
import type { ColumnId } from '../../src/domain/index.ts';
import { type BoardReadyDeps, createBoardReady } from '../../src/ui/boardReady.ts';
import { SurfaceRenderer } from '../../src/ui/surfaceRenderer.ts';
import { inputEvent, rootWithId } from './dom.ts';
import type { FakeHost } from './host.ts';
```

- [ ] **Step 3: Narrow `panelButtons`** (view mode keeps meaning `Edit`, `Close`; edit mode `Save`, `Cancel`) by replacing its selector. `panelButton` keeps `section.card-detail button`:

```ts
export function panelButtons(root: HTMLElement): string[] {
  return [
    ...root.querySelectorAll<HTMLButtonElement>(
      'section.card-detail div.card-detail-actions button',
    ),
  ].map((node) => node.textContent ?? '');
}
```

- [ ] **Step 4: Append the new helpers** to `tests/support/panel.ts`:

```ts
export interface DragStub {
  readonly types: string[];
  effectAllowed: string;
  dropEffect: string;
  setData(type: string, value: string): void;
  getData(type: string): string;
}

// An in-memory stand-in for `DataTransfer`; `getData` of a missing type is the empty string.
export function dragStub(initial?: Iterable<readonly [string, string]>): DragStub {
  const data = new Map<string, string>(initial);
  return {
    effectAllowed: '',
    dropEffect: '',
    get types() {
      return [...data.keys()];
    },
    setData: (type, value) => {
      data.set(type, value);
    },
    getData: (type) => data.get(type) ?? '',
  };
}

// happy-dom aliases `DragEvent` to `Event`, so bubbling and cancelation are set explicitly.
// `dataTransfer` is always defined: the stub or `null`, never `undefined`.
export function dragEvent(type: string, transfer: DragStub | null): Event {
  const event = new window.DragEvent(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: transfer });
  return event;
}

export function columnNode(root: HTMLElement, columnId: ColumnId): HTMLElement {
  const node = root.querySelector<HTMLElement>(
    `section.board-column[data-column-id="${columnId}"]`,
  );
  if (!node) {
    throw new Error(`column node missing: ${columnId}`);
  }
  return node;
}

// The one prompt, or `null`; more than one is a test failure.
export function movePrompt(root: HTMLElement): HTMLElement | null {
  const found = root.querySelectorAll<HTMLElement>('section.card-move');
  if (found.length > 1) {
    throw new Error(`expected at most one move prompt, found ${String(found.length)}`);
  }
  return found[0] ?? null;
}

export function panelAllButtons(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLButtonElement>('section.card-detail button')].map(
    (node) => node.textContent ?? '',
  );
}

export function moveButtons(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLButtonElement>('div.card-detail-move button')].map(
    (node) => node.textContent ?? '',
  );
}

// Collects the exceptions that happy-dom catches in event listeners and reports as `ErrorEvent`
// on `window`. Call it before the events are dispatched; the array fills as errors arrive.
export function listenerErrors(): unknown[] {
  const errors: unknown[] = [];
  window.addEventListener('error', (event) => {
    errors.push(event.error);
  });
  return errors;
}

// Mounts a real renderer on a fake host; two calls on one store model the panel and the page.
// The caller passes the dependencies (tests use `counterDeps()` from `host.ts`).
export async function mountBoard(fake: FakeHost, deps: BoardReadyDeps) {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root);
  const ready = createBoardReady(renderer, deps);
  await ready(fake.host);
  return { root, ready, renderer };
}
```

- [ ] **Step 5: Run** `bun test tests/createCard.test.ts tests/cardDetail.test.ts tests/surface.test.ts tests/editCommand.test.ts`. Expected: PASS (helper changes only; the narrowed `panelButtons` gives the same lists in view and edit mode).

---

## Group 3: Move command

### Task 3.1: Command tests (red)

**Files:** Create `tests/moveCommand.test.ts`.

- [ ] **Step 1: Create `tests/moveCommand.test.ts`**:

```ts
import { beforeAll, describe, expect, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES, type JsonValue } from '@openchamber/sdk';
import { type ColumnId, moveCard, type TaskCard, updateCard } from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { installDom, settle } from './support/dom.ts';
import {
  boardOf,
  counterDeps,
  deferred,
  type FakeHost,
  fakeHost,
  rendererSpy,
  seedCard,
} from './support/host.ts';
import {
  cardNode,
  columnNode,
  dragEvent,
  dragStub,
  mountBoard,
  movePrompt,
} from './support/panel.ts';

beforeAll(installDom);

const MOVE_ISO = '2026-12-04T05:00:00.000Z';
const EDIT_INPUT = { title: 'Edited', description: 'D', priorityText: '2' };
const UNKNOWN_COLUMN = 'backlog' as unknown as ColumnId;

function card(id: string, columnId: ColumnId): TaskCard {
  return seedCard(id, columnId, `Title ${id}`);
}

function deps() {
  return { ...counterDeps(), nowIso: () => MOVE_ISO };
}

async function mount(cards: TaskCard[], hostDeps = deps()) {
  const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(...cards))]]));
  const spy = rendererSpy();
  const ready = createBoardReady(spy.renderer, hostDeps);
  await ready(fake.host);
  return { fake, spy, ready };
}

function storedTasks(fake: FakeHost): readonly TaskCard[] {
  const value: JsonValue | undefined = fake.store.get(BOARD_STORAGE_KEY);
  return deserializeBoardState(value).tasks;
}

function columnOf(fake: FakeHost, id: string): ColumnId | undefined {
  return storedTasks(fake).find((task) => task.id === id)?.columnId;
}

async function dropOn(root: HTMLElement, cardId: string, columnId: ColumnId): Promise<void> {
  const stub = dragStub();
  cardNode(root, cardId).dispatchEvent(dragEvent('dragstart', stub));
  columnNode(root, columnId).dispatchEvent(dragEvent('drop', stub));
  await settle();
}

describe('move command', () => {
  test('writes the stored board with the card moved, once', async () => {
    const { fake, spy } = await mount([card('a', 'todo'), card('b', 'todo')]);

    const next = await spy.handlers().onMoveCard('a', 'ready');

    const expected = moveCard(boardOf(card('a', 'todo'), card('b', 'todo')), {
      id: 'a',
      columnId: 'ready',
      nowIso: MOVE_ISO,
    });
    expect(next).toEqual(expected);
    expect(next.tasks[0]?.updatedAtIso).toBe(MOVE_ISO);
    expect(fake.sets).toEqual([{ key: BOARD_STORAGE_KEY, value: serializeBoardState(expected) }]);
  });

  const failures: Array<{
    name: string;
    arm: (fake: FakeHost) => void;
    cardId: string;
    columnId: ColumnId;
    message: string;
    setCalls: number;
  }> = [
    {
      name: 'read failure',
      arm: (fake) => {
        fake.nextGet(() => Promise.reject(new Error('read boom')));
      },
      cardId: 'a',
      columnId: 'ready',
      message: 'read boom',
      setCalls: 0,
    },
    {
      name: 'missing card',
      arm: () => undefined,
      cardId: 'zzz',
      columnId: 'ready',
      message: 'Card not found: zzz',
      setCalls: 0,
    },
    {
      name: 'card already in the target column in storage',
      arm: () => undefined,
      cardId: 'a',
      columnId: 'todo',
      message: 'Card already in column: todo',
      setCalls: 0,
    },
    {
      name: 'unknown column',
      arm: () => undefined,
      cardId: 'a',
      columnId: UNKNOWN_COLUMN,
      message: 'Unknown column: backlog',
      setCalls: 0,
    },
    {
      name: 'write failure',
      arm: (fake) => {
        fake.nextSet(() => Promise.reject(new Error('write boom')));
      },
      cardId: 'a',
      columnId: 'ready',
      message: 'write boom',
      setCalls: 1,
    },
  ];

  for (const failure of failures) {
    test(`${failure.name} rejects and leaves the load token`, async () => {
      const { fake, spy, ready } = await mount([card('a', 'todo')]);
      const pendingLoad = deferred<JsonValue | undefined>();
      fake.nextGet(() => pendingLoad.promise);
      const laterLoad = ready(fake.host);
      failure.arm(fake);

      await expect(spy.handlers().onMoveCard(failure.cardId, failure.columnId)).rejects.toThrow(
        failure.message,
      );
      expect(fake.setCalls).toBe(failure.setCalls);

      pendingLoad.resolve(serializeBoardState(boardOf(card('late', 'triage'))));
      await laterLoad;
      expect(spy.renders).toHaveLength(2);
    });
  }

  test('refuses an oversize move without writing', async () => {
    const bytesOf = (title: string) =>
      new TextEncoder().encode(
        JSON.stringify(serializeBoardState(boardOf(seedCard('big', 'todo', title)))),
      ).length;
    // The stored board is one byte under the limit; `todo` to `archived` adds four bytes.
    const filler = 'a'.repeat(GUEST_STORAGE_VALUE_BYTES - bytesOf('') - 1);
    const { fake, spy } = await mount([seedCard('big', 'todo', filler)]);

    await expect(spy.handlers().onMoveCard('big', 'archived')).rejects.toThrow(
      new RegExp(
        `^Board is too large for host storage: \\d+ bytes, limit ${String(GUEST_STORAGE_VALUE_BYTES)}$`,
      ),
    );
    expect(fake.setCalls).toBe(0);
  });

  test('an earlier load does not overwrite a move', async () => {
    const { fake, spy, ready } = await mount([card('a', 'todo')]);
    const pendingLoad = deferred<JsonValue | undefined>();
    fake.nextGet(() => pendingLoad.promise);
    const earlier = ready(fake.host);

    await spy.handlers().onMoveCard('a', 'ready');
    pendingLoad.resolve(serializeBoardState(boardOf(card('a', 'todo'))));
    await earlier;

    expect(spy.renders).toHaveLength(1);
    expect(spy.errors).toEqual([]);
  });

  test('after a rejected move the held load does paint', async () => {
    const { fake, spy, ready } = await mount([card('a', 'todo')]);
    const pendingLoad = deferred<JsonValue | undefined>();
    fake.nextGet(() => pendingLoad.promise);
    const earlier = ready(fake.host);

    await expect(spy.handlers().onMoveCard('zzz', 'ready')).rejects.toThrow('Card not found: zzz');
    pendingLoad.resolve(serializeBoardState(boardOf(card('a', 'todo'))));
    await earlier;

    expect(spy.renders).toHaveLength(2);
  });

  test('only the shared persist step writes', async () => {
    const ready = await Bun.file('src/ui/boardReady.ts').text();

    expect(ready.split('saveBoard(')).toHaveLength(2);
    expect(ready).not.toContain('randomUUID');
    expect(ready).not.toContain('toISOString');
    expect(ready).toContain('moveCard(board');
  });
});

describe('command queue with a move', () => {
  test('a move reads only after the held write of the create is released', async () => {
    const { fake, spy } = await mount([card('a', 'todo')]);
    const writeGate = deferred<void>();
    fake.nextSet(() => writeGate.promise);
    const getsBefore = fake.getKeys.length;

    const create = spy.handlers().onCreateCard('todo', 'c');
    const move = spy.handlers().onMoveCard('a', 'ready');
    await settle();
    // Only the create has read; its write is held, so the move has not read yet.
    expect(fake.getKeys.length - getsBefore).toBe(1);
    expect(fake.setCalls).toBe(1);

    writeGate.resolve();
    await create;
    await move;
    expect(fake.getKeys.length - getsBefore).toBe(2);

    expect(
      storedTasks(fake)
        .map((task) => task.id)
        .sort(),
    ).toEqual(['a', 'id-1']);
    expect(columnOf(fake, 'a')).toBe('ready');
    expect(fake.sets).toHaveLength(2);
  });

  test('a rejected move does not stop the next one', async () => {
    const { fake, spy } = await mount([card('a', 'todo')]);
    const firstRead = deferred<JsonValue | undefined>();
    fake.nextGet(() => firstRead.promise);
    const getsBefore = fake.getKeys.length;

    const first = spy.handlers().onMoveCard('x', 'ready');
    const second = spy.handlers().onMoveCard('a', 'ready');
    await settle();
    // The second move waits behind the first read.
    expect(fake.getKeys.length - getsBefore).toBe(1);

    firstRead.resolve(serializeBoardState(boardOf(card('a', 'todo'))));
    await expect(first).rejects.toThrow('Card not found: x');
    await second;

    expect(fake.getKeys.length - getsBefore).toBe(2);
    expect(fake.sets).toHaveLength(1);
    expect(columnOf(fake, 'a')).toBe('ready');
  });
});

describe('two surfaces with a move', () => {
  function sharedStore(...cards: TaskCard[]): Map<string, JsonValue> {
    return new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(...cards))]]);
  }

  test('both surfaces drop the same card, the second rejects before it writes', async () => {
    const store = sharedStore(card('a', 'todo'));
    const panelHost = fakeHost(store);
    const pageHost = fakeHost(store);
    const panel = await mountBoard(panelHost, counterDeps());
    const page = await mountBoard(pageHost, counterDeps());
    const panelReads = panelHost.getKeys.length;
    const pageReads = pageHost.getKeys.length;

    await dropOn(panel.root, 'a', 'ready');
    await dropOn(page.root, 'a', 'ready');

    // Each surface called `onMoveCard` once (one read each); only the first one wrote.
    expect(panelHost.getKeys.length - panelReads).toBe(1);
    expect(pageHost.getKeys.length - pageReads).toBe(1);
    expect(panelHost.setCalls + pageHost.setCalls).toBe(1);
    expect(panelHost.setCalls).toBe(1);
    expect(columnOf(panelHost, 'a')).toBe('ready');
    // The second surface shows the rejection in its prompt (painted since Task 5.2).
    expect(movePrompt(page.root)?.querySelector('div.card-move-error')?.textContent).toBe(
      'Card already in column: ready',
    );
  });

  test('a move on the page after a create on the panel keeps both', async () => {
    const store = sharedStore(card('a', 'todo'));
    const panelHost = fakeHost(store);
    const pageHost = fakeHost(store);
    const panelSpy = rendererSpy();
    await createBoardReady(panelSpy.renderer, counterDeps())(panelHost.host);
    const pageSpy = rendererSpy();
    await createBoardReady(pageSpy.renderer, deps())(pageHost.host);

    await panelSpy.handlers().onCreateCard('todo', 'x');
    await pageSpy.handlers().onMoveCard('a', 'ready');

    expect(
      storedTasks(pageHost)
        .map((task) => task.id)
        .sort(),
    ).toEqual(['a', 'id-1']);
    expect(columnOf(pageHost, 'a')).toBe('ready');
  });

  test('overlapping move and edit keep the edit that writes last', async () => {
    const store = sharedStore(card('a', 'todo'));
    const panelHost = fakeHost(store);
    const pageHost = fakeHost(store);
    const panelSpy = rendererSpy();
    await createBoardReady(panelSpy.renderer, deps())(panelHost.host);
    const pageSpy = rendererSpy();
    await createBoardReady(pageSpy.renderer, deps())(pageHost.host);
    const stored = serializeBoardState(boardOf(card('a', 'todo')));
    const moveRead = deferred<JsonValue | undefined>();
    const editRead = deferred<JsonValue | undefined>();
    panelHost.nextGet(() => moveRead.promise);
    pageHost.nextGet(() => editRead.promise);

    const move = panelSpy.handlers().onMoveCard('a', 'ready');
    const edit = pageSpy.handlers().onUpdateCard('a', EDIT_INPUT);
    await settle();
    moveRead.resolve(stored);
    await move;
    editRead.resolve(stored);
    await edit;

    const expected = updateCard(boardOf(card('a', 'todo')), {
      id: 'a',
      ...EDIT_INPUT,
      nowIso: MOVE_ISO,
    });
    expect(storedTasks(pageHost)).toEqual(expected.tasks);
    expect(columnOf(pageHost, 'a')).toBe('todo');
    expect(panelHost.sets).toHaveLength(1);
    expect(pageHost.sets).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run** `bun test tests/moveCommand.test.ts`. Expected: FAIL. Every spy test fails with `onMoveCard is not a function`, `only the shared persist step writes` fails on `toContain('moveCard(board')`, and the `both surfaces` test fails (no drag handling in the renderer yet).

### Task 3.2: Command code (green except the drop test)

**Files:** Modify `src/ui/surfaceRenderer.ts`, `src/ui/boardReady.ts`.

- [ ] **Step 1: Edit `BoardHandlers`** in `src/ui/surfaceRenderer.ts`:

```ts
export interface BoardHandlers {
  onCreateCard(columnId: ColumnId, title: string): Promise<BoardState>;
  onUpdateCard(cardId: string, input: CardEditInput): Promise<BoardState>;
  onMoveCard(cardId: string, columnId: ColumnId): Promise<BoardState>;
  onOpenUrl(url: string): Promise<void>;
}
```

- [ ] **Step 2: Edit `src/ui/boardReady.ts`.** Import `moveCard`:

```ts
import { type BoardState, createCard, moveCard, updateCard } from '../domain/index.ts';
```

Add the handler between `onUpdateCard` and `onOpenUrl` (no second `saveBoard(` and no storage call):

```ts
    onMoveCard: (cardId, columnId) =>
      applyAndSave((board) => moveCard(board, { id: cardId, columnId, nowIso: deps.nowIso() })),
```

- [ ] **Step 3: Run** `bun test tests/moveCommand.test.ts`. Expected: PASS except `both surfaces drop the same card, the second rejects before it writes` (needs the drop handling of Task 4.2 and the prompt of Task 5.2).

---

## Group 4: Drag and drop

### Task 4.1: Drag tests (red)

**Files:** Create `tests/cardDrag.test.ts`.

- [ ] **Step 1: Create `tests/cardDrag.test.ts`**:

```ts
import { beforeAll, describe, expect, test } from 'bun:test';
import type { BoardState, ColumnId, TaskCard } from '../src/domain/index.ts';
import { type BoardHandlers, SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import { boardOf, type Deferred, deferred, seedCard } from './support/host.ts';
import {
  cardNode,
  columnNode,
  type DragStub,
  dragEvent,
  dragStub,
  listenerErrors,
  panel,
  panelButton,
  panelButtons,
  panelCount,
  panelField,
  setField,
} from './support/panel.ts';

beforeAll(installDom);

const DRAG_TYPE = 'application/x-kanban-card';

interface Harness {
  readonly root: HTMLElement;
  readonly renderer: SurfaceRenderer;
  readonly handlers: BoardHandlers;
  readonly moves: Array<{ cardId: string; columnId: ColumnId }>;
  readonly gates: Array<Deferred<BoardState>>;
}

// A real renderer whose move handler records the call and waits for the test to settle it.
function setup(...tasks: TaskCard[]): Harness {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root);
  const moves: Harness['moves'] = [];
  const gates: Harness['gates'] = [];
  const handlers: BoardHandlers = {
    ...UNUSED_HANDLERS,
    onMoveCard: (cardId, columnId) => {
      moves.push({ cardId, columnId });
      const gate = deferred<BoardState>();
      gates.push(gate);
      return gate.promise;
    },
  };
  renderer.renderBoard(boardOf(...tasks), handlers);
  return { root, renderer, handlers, moves, gates };
}

function fire(target: HTMLElement, type: string, transfer: DragStub | null): Event {
  const event = dragEvent(type, transfer);
  target.dispatchEvent(event);
  return event;
}

function startDrag(root: HTMLElement, cardId: string): DragStub {
  const stub = dragStub();
  fire(cardNode(root, cardId), 'dragstart', stub);
  return stub;
}

function headerOf(root: HTMLElement, columnId: ColumnId): HTMLElement {
  const node = columnNode(root, columnId).querySelector<HTMLElement>('div.board-column-header');
  if (!node) {
    throw new Error(`header missing: ${columnId}`);
  }
  return node;
}

function dropCard(root: HTMLElement, cardId: string, columnId: ColumnId): Event {
  return fire(columnNode(root, columnId), 'drop', startDrag(root, cardId));
}

function gateAt(harness: Harness, index: number): Deferred<BoardState> {
  const found = harness.gates[index];
  if (found === undefined) {
    throw new Error(`move ${String(index)} was not requested`);
  }
  return found;
}

function twoCards(): TaskCard[] {
  return [seedCard('a', 'todo'), seedCard('b', 'todo')];
}

describe('draggable cards', () => {
  test('every card node is draggable', () => {
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'done'));

    const nodes = [...h.root.querySelectorAll('div.board-card')];

    expect(nodes).toHaveLength(2);
    expect(nodes.every((node) => node.getAttribute('draggable') === 'true')).toBe(true);
  });

  test('the renderer source names the drag constants and keeps the column ids out', async () => {
    const source = await Bun.file('src/ui/surfaceRenderer.ts').text();

    expect(source).toContain("const DRAG_DATA_TYPE = 'application/x-kanban-card'");
    expect(source).toContain("const DRAG_EFFECT = 'move'");
    expect(source.split('application/x-kanban-card')).toHaveLength(2);
    expect(source.split("'move'")).toHaveLength(2);
    expect(source).not.toMatch(/blocked|done|archived/);
    expect(source).toMatch(/import \{[^}]*moveNeedsConfirmation[^}]*\} from '\.\.\/domain\/index\.ts'/);
  });
});

describe('drag start', () => {
  test('stores the card id under the private type and allows a move', () => {
    const h = setup(...twoCards());

    const stub = startDrag(h.root, 'a');

    expect(stub.getData(DRAG_TYPE)).toBe('a');
    expect(stub.effectAllowed).toBe('move');
  });

  test('a null data transfer throws nothing and no drop moves the card', () => {
    const errors = listenerErrors();
    const h = setup(...twoCards());

    fire(cardNode(h.root, 'a'), 'dragstart', null);
    const event = fire(columnNode(h.root, 'ready'), 'drop', dragStub());

    expect(errors).toEqual([]);
    expect(h.moves).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('drag over', () => {
  test('a valid column is prevented, also from a child node', () => {
    const h = setup(...twoCards());
    const stub = startDrag(h.root, 'a');

    const onSection = fire(columnNode(h.root, 'ready'), 'dragover', stub);
    expect(onSection.defaultPrevented).toBe(true);
    expect(stub.dropEffect).toBe('move');

    stub.dropEffect = '';
    const onChild = fire(headerOf(h.root, 'ready'), 'dragover', stub);
    expect(onChild.defaultPrevented).toBe(true);
    expect(stub.dropEffect).toBe('move');
  });

  test('an unanswered prompt of another card does not refuse it', () => {
    const h = setup(...twoCards());
    dropCard(h.root, 'b', 'done');
    const stub = startDrag(h.root, 'a');

    const event = fire(columnNode(h.root, 'ready'), 'dragover', stub);

    expect(event.defaultPrevented).toBe(true);
    expect(h.moves).toEqual([]);
  });

  const refusals: Array<{
    name: string;
    column: ColumnId;
    arrange: (h: Harness) => DragStub | null;
  }> = [
    { name: 'the own column', column: 'todo', arrange: (h) => startDrag(h.root, 'a') },
    {
      name: 'types that miss the private type',
      column: 'ready',
      arrange: (h) => {
        startDrag(h.root, 'a');
        return dragStub();
      },
    },
    {
      name: 'a null data transfer',
      column: 'ready',
      arrange: (h) => {
        startDrag(h.root, 'a');
        return null;
      },
    },
    { name: 'no drag started', column: 'ready', arrange: () => dragStub([[DRAG_TYPE, 'a']]) },
    {
      name: 'a busy move',
      column: 'ready',
      arrange: (h) => {
        dropCard(h.root, 'b', 'ready');
        return startDrag(h.root, 'a');
      },
    },
    {
      name: 'a card removed by a load',
      column: 'ready',
      arrange: (h) => {
        startDrag(h.root, 'a');
        h.renderer.renderBoard(boardOf(seedCard('b', 'todo')), h.handlers);
        return dragStub([[DRAG_TYPE, 'a']]);
      },
    },
  ];

  for (const refusal of refusals) {
    test(`is refused for ${refusal.name}`, () => {
      const errors = listenerErrors();
      const h = setup(...twoCards());
      const transfer = refusal.arrange(h);

      const event = fire(columnNode(h.root, refusal.column), 'dragover', transfer);

      expect(errors).toEqual([]);
      expect(event.defaultPrevented).toBe(false);
    });
  }
});

describe('drop', () => {
  test('moves the card from a child of the column section', () => {
    const h = setup(...twoCards());
    const stub = startDrag(h.root, 'a');

    const event = fire(headerOf(h.root, 'ready'), 'drop', stub);

    expect(h.moves).toEqual([{ cardId: 'a', columnId: 'ready' }]);
    expect(event.defaultPrevented).toBe(true);
  });

  const refusals: Array<{
    name: string;
    column: ColumnId;
    arrange: (h: Harness) => DragStub | null;
  }> = [
    {
      name: 'a foreign id',
      column: 'ready',
      arrange: (h) => {
        startDrag(h.root, 'a');
        return dragStub([[DRAG_TYPE, 'x']]);
      },
    },
    {
      name: 'a null data transfer',
      column: 'ready',
      arrange: (h) => {
        startDrag(h.root, 'a');
        return null;
      },
    },
    { name: 'no drag started', column: 'ready', arrange: () => dragStub([[DRAG_TYPE, 'a']]) },
    { name: 'the own column', column: 'todo', arrange: (h) => startDrag(h.root, 'a') },
    {
      name: 'a busy move',
      column: 'ready',
      arrange: (h) => {
        dropCard(h.root, 'b', 'ready');
        return startDrag(h.root, 'a');
      },
    },
    {
      name: 'a card removed by a load',
      column: 'ready',
      arrange: (h) => {
        const stub = startDrag(h.root, 'a');
        h.renderer.renderBoard(boardOf(seedCard('b', 'todo')), h.handlers);
        return stub;
      },
    },
  ];

  for (const refusal of refusals) {
    test(`does nothing for ${refusal.name}`, () => {
      const errors = listenerErrors();
      const h = setup(...twoCards());
      const transfer = refusal.arrange(h);
      const movesBefore = h.moves.length;

      const event = fire(columnNode(h.root, refusal.column), 'drop', transfer);

      expect(errors).toEqual([]);
      expect(h.moves).toHaveLength(movesBefore);
      expect(event.defaultPrevented).toBe(false);
    });
  }
});

describe('drag end and repaints', () => {
  test('a drag end clears the drag and a late drag end of another card does not', () => {
    const h = setup(...twoCards());
    const stubA = startDrag(h.root, 'a');
    fire(cardNode(h.root, 'a'), 'dragend', null);
    const afterEnd = fire(columnNode(h.root, 'ready'), 'drop', stubA);
    expect(h.moves).toEqual([]);
    expect(afterEnd.defaultPrevented).toBe(false);

    const stubB = startDrag(h.root, 'b');
    fire(cardNode(h.root, 'a'), 'dragend', null);
    fire(columnNode(h.root, 'ready'), 'drop', stubB);
    expect(h.moves).toEqual([{ cardId: 'b', columnId: 'ready' }]);
  });

  test('a repaint keeps the drag', () => {
    const h = setup(...twoCards());
    const stub = startDrag(h.root, 'a');

    h.renderer.renderBoard(boardOf(...twoCards()), h.handlers);
    fire(columnNode(h.root, 'ready'), 'drop', stub);

    expect(h.moves).toEqual([{ cardId: 'a', columnId: 'ready' }]);
  });

  test('a load error drops the drag', () => {
    const h = setup(...twoCards());
    const stub = startDrag(h.root, 'a');

    h.renderer.renderError('load boom');
    h.renderer.renderBoard(boardOf(...twoCards()), h.handlers);
    fire(columnNode(h.root, 'ready'), 'drop', stub);

    expect(h.moves).toEqual([]);
  });
});

describe('drop leaves the panel alone', () => {
  test('no panel exists after a drop without a panel', async () => {
    const h = setup(...twoCards());

    dropCard(h.root, 'a', 'ready');
    gateAt(h, 0).resolve(boardOf(seedCard('a', 'ready'), seedCard('b', 'todo')));
    await settle();

    expect(panelCount(h.root)).toBe(0);
  });

  test('the edit panel of another card keeps its id, mode, and draft', async () => {
    const h = setup(...twoCards());
    cardNode(h.root, 'b').click();
    panelButton(h.root, 'Edit').click();
    setField(panelField(h.root, 'Title'), 'draft D');

    dropCard(h.root, 'a', 'ready');
    gateAt(h, 0).resolve(boardOf(seedCard('a', 'ready'), seedCard('b', 'todo')));
    await settle();

    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('b');
    expect(panelButtons(h.root)).toEqual(['Save', 'Cancel']);
    expect(panelField(h.root, 'Title').value).toBe('draft D');
  });
});
```

- [ ] **Step 2: Run** `bun test tests/cardDrag.test.ts`. Expected: FAIL (no `draggable`, no listeners, no `moveNeedsConfirmation` import; the source test fails on the constants).

### Task 4.2: Drag code and the move state skeleton (green)

**Files:** Modify `src/ui/surfaceRenderer.ts`.

- [ ] **Step 1: Edit the imports and the constants.** Add `moveNeedsConfirmation` to the domain import (keep the list ordered) and, after `DESCRIPTION_ROWS`, add the constants. Keep every comment free of the three column words and of the two literals:

```ts
// Private drag type: keeps the card id from being dropped as text and foreign drags from matching.
const DRAG_DATA_TYPE = 'application/x-kanban-card';
const DRAG_EFFECT = 'move';
```

- [ ] **Step 2: Add the move state type** after `DetailState`:

```ts
interface MoveState {
  readonly moveId: number;
  readonly cardId: string;
  readonly columnId: ColumnId;
  shown: boolean;
  error: string | undefined;
  busy: boolean;
}
```

- [ ] **Step 3: Add the fields** next to the `detail` fields, and make `clear()` drop the drag (the move state is dropped in Task 5.2):

```ts
  private move: MoveState | null = null;
  private moveCounter = 0;
  private dragCardId: string | null = null;
```

```ts
  clear(): void {
    this.removeRendered();
    this.form = null;
    this.detail = null;
    this.dragCardId = null;
  }
```

- [ ] **Step 4: Make cards draggable.** In `paintCard`, after the `tabindex` attribute add:

```ts
    node.setAttribute('draggable', 'true');
    node.addEventListener('dragstart', (event) => this.startDrag(card.id, event));
    node.addEventListener('dragend', () => {
      if (this.dragCardId === card.id) {
        this.dragCardId = null;
      }
    });
```

- [ ] **Step 5: Make columns drop targets.** In `paintColumn`, right after `row.append(section);` add:

```ts
    section.addEventListener('dragover', (event) => this.dragOver(id, event));
    section.addEventListener('drop', (event) => this.drop(id, event));
```

- [ ] **Step 6: Add the drag and move methods** before `openUrl`:

```ts
  private startDrag(cardId: string, event: DragEvent): void {
    this.dragCardId = cardId;
    const transfer = event.dataTransfer;
    if (transfer !== null) {
      transfer.setData(DRAG_DATA_TYPE, cardId);
      transfer.effectAllowed = DRAG_EFFECT;
    }
  }

  private dragOver(columnId: ColumnId, event: DragEvent): void {
    const dragged = this.dragCardId;
    const transfer = event.dataTransfer;
    if (
      dragged === null ||
      transfer === null ||
      !transfer.types.includes(DRAG_DATA_TYPE) ||
      !this.canMove(dragged, columnId)
    ) {
      return;
    }
    event.preventDefault();
    transfer.dropEffect = DRAG_EFFECT;
  }

  private drop(columnId: ColumnId, event: DragEvent): void {
    const dragged = this.dragCardId;
    const transfer = event.dataTransfer;
    if (
      dragged === null ||
      transfer === null ||
      transfer.getData(DRAG_DATA_TYPE) !== dragged ||
      !this.canMove(dragged, columnId)
    ) {
      return;
    }
    event.preventDefault();
    this.dragCardId = null;
    this.requestMove(dragged, columnId);
  }

  private canMove(cardId: string, columnId: ColumnId): boolean {
    if (this.state === undefined || this.handlers === undefined) {
      return false;
    }
    const card = this.state.tasks.find((task) => task.id === cardId);
    if (card === undefined || card.columnId === columnId) {
      return false;
    }
    return this.move === null || (this.move.shown && !this.move.busy);
  }

  private requestMove(cardId: string, columnId: ColumnId): void {
    if (!this.canMove(cardId, columnId)) {
      return;
    }
    this.moveCounter += 1;
    const shown = moveNeedsConfirmation(columnId);
    this.move = {
      moveId: this.moveCounter,
      cardId,
      columnId,
      shown,
      error: undefined,
      busy: false,
    };
    if (shown) {
      // Wait for the answer of the person; the prompt is painted.
      this.paint();
    } else {
      // Submit paints too, so a replaced prompt disappears.
      this.submitMove();
    }
  }

  private submitMove(): void {
    const move = this.move;
    const handlers = this.handlers;
    if (move === null || move.busy || handlers === undefined) {
      return;
    }
    const moveId = move.moveId;
    move.busy = true;
    move.error = undefined;
    // Always repaint: a replaced prompt is removed and the `Move to` buttons are disabled.
    // A direct move paints no prompt because `shown` is false.
    this.paint();
    handlers.onMoveCard(move.cardId, move.columnId).then(
      (next) => {
        if (this.move?.moveId === moveId) {
          this.move = null;
        }
        // The result is the freshest saved board, so it is painted in every case.
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.move;
        if (open === null || open.moveId !== moveId) {
          return;
        }
        open.busy = false;
        open.shown = true;
        open.error = messageOf(reason);
        this.paint();
      },
    );
  }

  private cancelMove(): void {
    if (this.move === null || this.move.busy) {
      return;
    }
    this.move = null;
    this.paint();
  }
```

`cancelMove` and the prompt painting are used from Task 5.2; if `tsc` or Biome flags `cancelMove` as unused before then, ignore it until Task 7.3 (the lint run is only required there).

- [ ] **Step 7: Run** `bun test tests/cardDrag.test.ts tests/moveCommand.test.ts`. Expected: PASS except the last assertion of `both surfaces drop the same card, the second rejects before it writes` (`div.card-move-error` of the second surface), which stays red until the prompt is painted in Task 5.2. Its counts of reads and writes already hold.
- [ ] **Step 8: Run** `bun test tests/createCard.test.ts`. Expected: FAIL only on `mounts only the allowed controls` (it asserts that nothing is draggable); it is rewritten in Task 7.1.

---

## Group 5: Move prompt

### Task 5.1: Prompt tests (red)

**Files:** Create `tests/movePrompt.test.ts`.

- [ ] **Step 1: Create `tests/movePrompt.test.ts`**:

```ts
import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import type { JsonValue } from '@openchamber/sdk';
import type { BoardState, ColumnId, TaskCard } from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';
import { type BoardHandlers, SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { inputEvent, installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import {
  boardOf,
  counterDeps,
  type Deferred,
  deferred,
  fakeHost,
  seedCard,
} from './support/host.ts';
import {
  cardNode,
  columnNode,
  dragEvent,
  dragStub,
  listenerErrors,
  mountBoard,
  movePrompt,
  panelButton,
  panelButtons,
  panelField,
  setField,
} from './support/panel.ts';

beforeAll(installDom);

interface Harness {
  readonly root: HTMLElement;
  readonly renderer: SurfaceRenderer;
  readonly handlers: BoardHandlers;
  readonly moves: Array<{ cardId: string; columnId: ColumnId }>;
  readonly moveGates: Array<Deferred<BoardState>>;
  readonly createGates: Array<Deferred<BoardState>>;
  readonly editGates: Array<Deferred<BoardState>>;
}

// A real renderer whose three commands wait for the test to settle them.
function setup(...tasks: TaskCard[]): Harness {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root);
  const moves: Harness['moves'] = [];
  const moveGates: Harness['moveGates'] = [];
  const createGates: Harness['createGates'] = [];
  const editGates: Harness['editGates'] = [];
  const hold = (gates: Array<Deferred<BoardState>>): Promise<BoardState> => {
    const gate = deferred<BoardState>();
    gates.push(gate);
    return gate.promise;
  };
  const handlers: BoardHandlers = {
    ...UNUSED_HANDLERS,
    onCreateCard: () => hold(createGates),
    onUpdateCard: () => hold(editGates),
    onMoveCard: (cardId, columnId) => {
      moves.push({ cardId, columnId });
      return hold(moveGates);
    },
  };
  renderer.renderBoard(boardOf(...tasks), handlers);
  return { root, renderer, handlers, moves, moveGates, createGates, editGates };
}

function gateAt(gates: Array<Deferred<BoardState>>, index: number): Deferred<BoardState> {
  const found = gates[index];
  if (found === undefined) {
    throw new Error(`gate ${String(index)} missing`);
  }
  return found;
}

function dropCard(root: HTMLElement, cardId: string, columnId: ColumnId): Event {
  const stub = dragStub();
  cardNode(root, cardId).dispatchEvent(dragEvent('dragstart', stub));
  const event = dragEvent('drop', stub);
  columnNode(root, columnId).dispatchEvent(event);
  return event;
}

function promptText(root: HTMLElement): string {
  return movePrompt(root)?.querySelector('div.card-move-text')?.textContent ?? '';
}

function promptError(root: HTMLElement): string | null {
  return movePrompt(root)?.querySelector('div.card-move-error')?.textContent ?? null;
}

function promptLabels(root: HTMLElement): string[] {
  return [...(movePrompt(root)?.querySelectorAll<HTMLButtonElement>('button') ?? [])].map(
    (node) => node.textContent ?? '',
  );
}

function promptButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [
    ...(movePrompt(root)?.querySelectorAll<HTMLButtonElement>('button') ?? []),
  ].find((node) => node.textContent === label);
  if (!found) {
    throw new Error(`prompt button missing: ${label}`);
  }
  return found;
}

function isLoading(node: HTMLButtonElement): boolean {
  return node.getAttribute('data-loading') === 'true';
}

function cardIds(root: HTMLElement, columnId: ColumnId): Array<string | null> {
  return [...root.querySelectorAll(`section[data-column-id="${columnId}"] div.board-card`)].map(
    (node) => node.getAttribute('data-card-id'),
  );
}

function openForm(root: HTMLElement, columnId: ColumnId): void {
  const button = columnNode(root, columnId).querySelector<HTMLButtonElement>(
    '.board-column-header button',
  );
  if (!button) {
    throw new Error(`plus button missing for ${columnId}`);
  }
  button.click();
}

function formInput(root: HTMLElement): HTMLInputElement {
  const node = root.querySelector<HTMLInputElement>('.board-card-form input');
  if (!node) {
    throw new Error('form input missing');
  }
  return node;
}

function typeInForm(root: HTMLElement, text: string): void {
  const input = formInput(root);
  input.value = text;
  input.dispatchEvent(inputEvent());
}

function pressCreate(root: HTMLElement): void {
  const button = [...root.querySelectorAll<HTMLButtonElement>('.board-card-form button')].find(
    (node) => node.textContent === 'Create',
  );
  if (!button) {
    throw new Error('Create button missing');
  }
  button.click();
}

const LOAD_ERRORS: Array<{ name: string; fail: (renderer: SurfaceRenderer) => void }> = [
  { name: 'an Error', fail: (renderer) => renderer.renderError('load boom') },
  { name: 'a non-Error value', fail: (renderer) => renderer.clear() },
];

const CONFIRMED: Array<[ColumnId, string]> = [
  ['done', 'Done'],
  ['archived', 'Archived'],
  ['blocked', 'Blocked'],
];

describe('direct and confirmed moves', () => {
  test('a direct move is submitted at once and paints no prompt', async () => {
    const h = setup(seedCard('a', 'todo'));

    dropCard(h.root, 'a', 'ready');

    expect(h.moves).toEqual([{ cardId: 'a', columnId: 'ready' }]);
    expect(movePrompt(h.root)).toBeNull();
    expect(cardIds(h.root, 'todo')).toEqual(['a']);

    gateAt(h.moveGates, 0).resolve(boardOf(seedCard('a', 'ready')));
    await settle();
    expect(cardIds(h.root, 'ready')).toEqual(['a']);
    expect(cardIds(h.root, 'todo')).toEqual([]);
    expect(movePrompt(h.root)).toBeNull();
  });

  for (const [columnId, title] of CONFIRMED) {
    test(`a move into ${columnId} asks first`, () => {
      const h = setup(seedCard('a', 'todo'));

      dropCard(h.root, 'a', columnId);

      expect(h.moves).toEqual([]);
      const section = columnNode(h.root, columnId);
      expect(movePrompt(h.root)?.parentElement).toBe(section);
      expect([...section.children].map((node) => node.className)).toEqual([
        'board-column-header',
        'card-move',
        'board-cards',
      ]);
      expect(promptText(h.root)).toBe(`Move "a" to ${title}?`);
      expect(promptLabels(h.root)).toEqual(['Move', 'Cancel']);
    });
  }

  test('Cancel keeps the card where it is', () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'done');

    promptButton(h.root, 'Cancel').click();

    expect(movePrompt(h.root)).toBeNull();
    expect(h.moves).toEqual([]);
    expect(cardIds(h.root, 'todo')).toEqual(['a']);
  });

  test('Move writes, shows loading, and ends with the board', async () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'done');

    promptButton(h.root, 'Move').click();

    expect(h.moves).toEqual([{ cardId: 'a', columnId: 'done' }]);
    expect(isLoading(promptButton(h.root, 'Move'))).toBe(true);
    expect(promptButton(h.root, 'Cancel').disabled).toBe(true);

    gateAt(h.moveGates, 0).resolve(boardOf(seedCard('a', 'done')));
    await settle();
    expect(cardIds(h.root, 'done')).toEqual(['a']);
    expect(movePrompt(h.root)).toBeNull();
  });
});

describe('failed moves', () => {
  const reasons: Array<{ reason: unknown; text: string }> = [
    { reason: new Error('boom'), text: 'boom' },
    { reason: 7, text: '7' },
  ];

  for (const { reason, text } of reasons) {
    test(`a failed confirmed move keeps the question and shows ${text}`, async () => {
      const h = setup(seedCard('a', 'todo'));
      dropCard(h.root, 'a', 'done');
      promptButton(h.root, 'Move').click();

      gateAt(h.moveGates, 0).reject(reason);
      await settle();

      expect(promptError(h.root)).toBe(text);
      expect(promptText(h.root)).toBe('Move "a" to Done?');
      expect(isLoading(promptButton(h.root, 'Move'))).toBe(false);
      promptButton(h.root, 'Cancel').click();
      expect(movePrompt(h.root)).toBeNull();
    });
  }

  test('a failed direct move shows the prompt and Move retries without a question', async () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'ready');

    gateAt(h.moveGates, 0).reject(new Error('boom'));
    await settle();
    expect(movePrompt(h.root)).not.toBeNull();
    expect(promptText(h.root)).toBe('Could not move "a" to Ready');
    expect(promptError(h.root)).toBe('boom');
    expect(promptLabels(h.root)).toEqual(['Move', 'Cancel']);

    promptButton(h.root, 'Move').click();
    expect(h.moves).toHaveLength(2);
    expect(promptText(h.root)).toBe('Could not move "a" to Ready');
    expect(isLoading(promptButton(h.root, 'Move'))).toBe(true);

    gateAt(h.moveGates, 1).resolve(boardOf(seedCard('a', 'ready')));
    await settle();
    expect(movePrompt(h.root)).toBeNull();
    expect(cardIds(h.root, 'ready')).toEqual(['a']);
  });
});

describe('replacing and blocking', () => {
  test('a prompt is replaced by another prompt without a write', () => {
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    dropCard(h.root, 'a', 'done');

    dropCard(h.root, 'b', 'archived');

    expect(h.root.querySelectorAll('section.card-move')).toHaveLength(1);
    expect(promptText(h.root)).toBe('Move "b" to Archived?');
    expect(h.moves).toEqual([]);
  });

  test('a prompt is replaced by a direct move that is submitted', () => {
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    dropCard(h.root, 'a', 'done');

    dropCard(h.root, 'b', 'ready');

    expect(h.moves).toEqual([{ cardId: 'b', columnId: 'ready' }]);
    expect(movePrompt(h.root)).toBeNull();
  });

  test('a prompt that shows an error is replaced by a prompt without it', async () => {
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    dropCard(h.root, 'a', 'done');
    promptButton(h.root, 'Move').click();
    gateAt(h.moveGates, 0).reject(new Error('boom'));
    await settle();
    expect(promptError(h.root)).toBe('boom');

    dropCard(h.root, 'b', 'archived');

    expect(promptText(h.root)).toBe('Move "b" to Archived?');
    expect(promptError(h.root)).toBeNull();
  });

  test('a busy confirmed move blocks other drops', () => {
    const errors = listenerErrors();
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    dropCard(h.root, 'a', 'done');
    promptButton(h.root, 'Move').click();

    const event = dropCard(h.root, 'b', 'ready');

    expect(errors).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
    expect(h.moves).toHaveLength(1);
    expect(isLoading(promptButton(h.root, 'Move'))).toBe(true);
  });

  test('a busy direct move blocks other drops', () => {
    const errors = listenerErrors();
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    dropCard(h.root, 'a', 'ready');

    const event = dropCard(h.root, 'b', 'done');

    expect(errors).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
    expect(h.moves).toHaveLength(1);
    expect(movePrompt(h.root)).toBeNull();
  });
});

describe('moves follow renders and loads', () => {
  test('a second move starts after a load error and the first result still paints', async () => {
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    dropCard(h.root, 'a', 'ready');
    h.renderer.renderError('load boom');
    h.renderer.renderBoard(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo')), h.handlers);

    dropCard(h.root, 'b', 'ready');
    expect(h.moves).toEqual([
      { cardId: 'a', columnId: 'ready' },
      { cardId: 'b', columnId: 'ready' },
    ]);

    gateAt(h.moveGates, 0).resolve(boardOf(seedCard('a', 'ready'), seedCard('b', 'todo')));
    await settle();
    expect(cardIds(h.root, 'ready')).toEqual(['a']);
  });

  test('the prompt shows the current title after a load', () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'done');

    h.renderer.renderBoard(boardOf(seedCard('a', 'todo', 'New title')), h.handlers);

    expect(promptText(h.root)).toBe('Move "New title" to Done?');
  });

  test('a load without the card removes the stale prompt without an error', () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'done');

    h.renderer.renderBoard(boardOf(seedCard('b', 'todo')), h.handlers);
    expect(movePrompt(h.root)).toBeNull();
    expect(h.root.querySelector('div.card-move-error')).toBeNull();

    h.renderer.renderBoard(boardOf(seedCard('a', 'todo')), h.handlers);
    expect(movePrompt(h.root)).toBeNull();
  });

  test('a load that shows the card in the target column removes the prompt', () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'done');

    h.renderer.renderBoard(boardOf(seedCard('a', 'done')), h.handlers);
    expect(movePrompt(h.root)).toBeNull();
    expect(h.root.querySelector('div.card-move-error')).toBeNull();

    h.renderer.renderBoard(boardOf(seedCard('a', 'todo')), h.handlers);
    expect(movePrompt(h.root)).toBeNull();
  });

  for (const loadError of LOAD_ERRORS) {
    test(`a load error with ${loadError.name} drops the prompt for good`, () => {
      const h = setup(seedCard('a', 'todo'));
      dropCard(h.root, 'a', 'done');

      loadError.fail(h.renderer);
      expect(movePrompt(h.root)).toBeNull();

      h.renderer.renderBoard(boardOf(seedCard('a', 'todo')), h.handlers);
      expect(movePrompt(h.root)).toBeNull();
    });

    test(`a move result after a load error with ${loadError.name} paints the board`, async () => {
      const h = setup(seedCard('a', 'todo'));
      dropCard(h.root, 'a', 'ready');
      loadError.fail(h.renderer);

      gateAt(h.moveGates, 0).resolve(boardOf(seedCard('a', 'ready')));
      await settle();

      expect(h.root.querySelector('.board-columns')).not.toBeNull();
      expect(cardIds(h.root, 'ready')).toEqual(['a']);
      expect(h.root.textContent).not.toContain('load boom');
      expect(h.root.querySelector('section.card-detail')).toBeNull();
      expect(h.root.querySelector('.board-card-form')).toBeNull();
      expect(movePrompt(h.root)).toBeNull();
    });
  }

  test('a second paint keeps one prompt and one row', () => {
    const h = setup(seedCard('a', 'todo'));
    dropCard(h.root, 'a', 'done');

    for (let paint = 0; paint < 3; paint += 1) {
      h.renderer.renderBoard(boardOf(seedCard('a', 'todo')), h.handlers);
    }

    expect(h.root.querySelectorAll('section.card-move')).toHaveLength(1);
    expect(h.root.querySelectorAll('.board-columns')).toHaveLength(1);
  });

  test('a create result keeps the prompt', async () => {
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    openForm(h.root, 'todo');
    typeInForm(h.root, 'New');
    pressCreate(h.root);
    dropCard(h.root, 'a', 'done');

    gateAt(h.createGates, 0).resolve(
      boardOf(seedCard('a', 'todo'), seedCard('b', 'todo'), seedCard('n', 'todo')),
    );
    await settle();

    expect(h.root.querySelector('.board-card-form')).toBeNull();
    expect(promptText(h.root)).toBe('Move "a" to Done?');
  });

  test('an edit result keeps the prompt', async () => {
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    cardNode(h.root, 'b').click();
    panelButton(h.root, 'Edit').click();
    setField(panelField(h.root, 'Title'), 'B2');
    panelButton(h.root, 'Save').click();
    dropCard(h.root, 'a', 'done');

    gateAt(h.editGates, 0).resolve(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo', 'B2')));
    await settle();

    expect(promptText(h.root)).toBe('Move "a" to Done?');
  });
});

describe('prompt and the other panes', () => {
  test('the form and the edit panel keep their drafts through a prompt, a failed move, and Cancel', async () => {
    const h = setup(seedCard('a', 'todo'), seedCard('b', 'todo'));
    openForm(h.root, 'todo');
    typeInForm(h.root, 'draft');
    cardNode(h.root, 'b').click();
    panelButton(h.root, 'Edit').click();
    setField(panelField(h.root, 'Title'), 'panel draft');
    const expectPanes = () => {
      expect(formInput(h.root).value).toBe('draft');
      expect(panelField(h.root, 'Title').value).toBe('panel draft');
      expect(panelButtons(h.root)).toEqual(['Save', 'Cancel']);
    };

    dropCard(h.root, 'a', 'done');
    expect(movePrompt(h.root)).not.toBeNull();
    expectPanes();

    promptButton(h.root, 'Move').click();
    // A busy prompt does not disable the create form.
    expect(formInput(h.root).disabled).toBe(false);
    expectPanes();

    gateAt(h.moveGates, 0).reject(new Error('boom'));
    await settle();
    expect(promptError(h.root)).toBe('boom');
    expectPanes();

    promptButton(h.root, 'Cancel').click();
    expect(movePrompt(h.root)).toBeNull();
    expectPanes();
  });
});

describe('prompt with real storage', () => {
  function storedTasks(store: Map<string, JsonValue>): readonly TaskCard[] {
    return deserializeBoardState(store.get(BOARD_STORAGE_KEY)).tasks;
  }

  test('a card moved on the other surface makes Move show the error until Cancel', async () => {
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))]]),
    );
    const { root } = await mountBoard(fake, counterDeps());
    dropCard(root, 'a', 'done');
    fake.store.set(BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'done'))));

    promptButton(root, 'Move').click();
    await settle();

    expect(fake.setCalls).toBe(0);
    expect(promptError(root)).toBe('Card already in column: done');
    expect(promptText(root)).toBe('Move "a" to Done?');
    promptButton(root, 'Cancel').click();
    expect(movePrompt(root)).toBeNull();
  });

  test('a direct move rejected by the other surface shows the error', async () => {
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))]]),
    );
    const { root } = await mountBoard(fake, counterDeps());
    fake.store.set(BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'ready'))));

    dropCard(root, 'a', 'ready');
    await settle();

    expect(fake.setCalls).toBe(0);
    expect(promptText(root)).toBe('Could not move "a" to Ready');
    expect(promptError(root)).toBe('Card already in column: ready');
  });

  const busyCommands: Array<{ name: string; start: (root: HTMLElement) => void }> = [
    {
      name: 'create',
      start: (root) => {
        openForm(root, 'todo');
        typeInForm(root, 'New');
        pressCreate(root);
      },
    },
    {
      name: 'edit',
      start: (root) => {
        cardNode(root, 'b').click();
        panelButton(root, 'Edit').click();
        panelButton(root, 'Save').click();
      },
    },
  ];

  for (const command of busyCommands) {
    for (const columnId of ['done', 'ready'] as const) {
      test(`a busy ${command.name} and a drop on ${columnId}`, async () => {
        const fake = fakeHost(
          new Map([
            [
              BOARD_STORAGE_KEY,
              serializeBoardState(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo'))),
            ],
          ]),
        );
        const { root } = await mountBoard(fake, counterDeps());
        const writeGate = deferred<void>();
        fake.nextSet(() => writeGate.promise);
        command.start(root);
        await settle();
        expect(fake.setCalls).toBe(1);
        const readsBefore = fake.getKeys.length;

        dropCard(root, 'a', columnId);
        await settle();

        if (columnId === 'done') {
          // A confirmed column asks first: the prompt is shown and nothing is read or written.
          expect(promptText(root)).toBe('Move "a" to Done?');
          expect(fake.getKeys).toHaveLength(readsBefore);
          expect(fake.setCalls).toBe(1);
          writeGate.resolve();
          await settle();
        } else {
          // `onMoveCard` was called: it is queued behind the held write and reads after the release.
          expect(movePrompt(root)).toBeNull();
          expect(fake.getKeys).toHaveLength(readsBefore);
          writeGate.resolve();
          await settle();
          expect(fake.getKeys).toHaveLength(readsBefore + 1);
          expect(fake.setCalls).toBe(2);
          expect(storedTasks(fake.store).find((task) => task.id === 'a')?.columnId).toBe('ready');
        }
      });
    }
  }

  test('a move during edit mode keeps the draft and Save keeps the new column', async () => {
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))]]),
    );
    const { root } = await mountBoard(fake, counterDeps());
    cardNode(root, 'a').click();
    panelButton(root, 'Edit').click();
    setField(panelField(root, 'Title'), 'Edited');

    dropCard(root, 'a', 'ready');
    await settle();

    expect(panelButtons(root)).toEqual(['Save', 'Cancel']);
    expect(panelField(root, 'Title').value).toBe('Edited');

    panelButton(root, 'Save').click();
    await settle();
    const saved = storedTasks(fake.store)[0];
    expect(saved?.columnId).toBe('ready');
    expect(saved?.title).toBe('Edited');
  });
});

describe('no scroll and no focus', () => {
  test('painting a prompt neither focuses nor scrolls', () => {
    const h = setup(seedCard('a', 'todo'));
    const focus = spyOn(HTMLElement.prototype, 'focus');
    const scroll = spyOn(Element.prototype, 'scrollIntoView');
    const active = document.activeElement;

    try {
      dropCard(h.root, 'a', 'done');

      expect(movePrompt(h.root)).not.toBeNull();
      expect(document.activeElement).toBe(active);
      expect(focus).not.toHaveBeenCalled();
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      focus.mockRestore();
      scroll.mockRestore();
    }
  });
});
```

- [ ] **Step 2: Run** `bun test tests/movePrompt.test.ts`. Expected: FAIL (no prompt is painted yet: `movePrompt` is `null`, text assertions fail; tests that only check `moves` already pass).

### Task 5.2: Prompt code (green)

**Files:** Modify `src/ui/surfaceRenderer.ts`.

- [ ] **Step 1: Drop the move state on a load error.** In `clear()` add `this.move = null;` (so `renderError()` drops it through `clear()`):

```ts
  clear(): void {
    this.removeRendered();
    this.form = null;
    this.detail = null;
    this.move = null;
    this.dragCardId = null;
  }
```

- [ ] **Step 2: Drop a stale state in `paint()`.** After the existing detail check and before `this.removeRendered();` add:

```ts
    const move = this.move;
    if (move !== null && !move.busy) {
      const moving = state.tasks.find((task) => task.id === move.cardId);
      if (moving === undefined || moving.columnId === move.columnId) {
        this.move = null;
      }
    }
```

- [ ] **Step 3: Paint the prompt in the column.** In `paintColumn`, after the create form block and before `const list = divWithClass('board-cards', section);` add:

```ts
    if (this.move?.columnId === id) {
      this.paintMove(section, state, this.move, title);
    }
```

- [ ] **Step 4: Add `paintMove`** next to `paintForm`:

```ts
  private paintMove(
    section: HTMLElement,
    state: BoardState,
    move: MoveState,
    columnTitle: string,
  ): void {
    const card = state.tasks.find((task) => task.id === move.cardId);
    if (!move.shown || card === undefined) {
      return;
    }
    const node = document.createElement('section');
    node.className = 'card-move';
    section.append(node);
    divWithClass('card-move-text', node).textContent = moveNeedsConfirmation(move.columnId)
      ? `Move "${card.title}" to ${columnTitle}?`
      : `Could not move "${card.title}" to ${columnTitle}`;
    if (move.error !== undefined) {
      divWithClass('card-move-error', node).textContent = move.error;
    }
    const actions = divWithClass('card-move-actions', node);
    this.handles.push(
      mountButton(actions, { label: 'Move', loading: move.busy, onClick: () => this.submitMove() }),
    );
    this.handles.push(
      mountButton(actions, {
        label: 'Cancel',
        disabled: move.busy,
        onClick: () => this.cancelMove(),
      }),
    );
  }
```

No `focus()` and no `scrollIntoView` anywhere.

- [ ] **Step 5: Run** `bun test tests/movePrompt.test.ts tests/cardDrag.test.ts tests/moveCommand.test.ts`. Expected: PASS (all tests, the second-surface prompt assertion of `both surfaces drop the same card, the second rejects before it writes` included).

---

## Group 6: Move buttons and styles

### Task 6.1: Button and style tests (red)

**Files:** Create `tests/moveButtons.test.ts`.

- [ ] **Step 1: Create `tests/moveButtons.test.ts`**:

```ts
import { beforeAll, describe, expect, test } from 'bun:test';
import type { ColumnId, TaskCard } from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';
import { installDom, settle } from './support/dom.ts';
import {
  boardOf,
  counterDeps,
  deferred,
  type FakeHost,
  fakeHost,
  seedCard,
} from './support/host.ts';
import {
  cardNode,
  columnNode,
  mountBoard,
  moveButtons,
  movePrompt,
  panel,
  panelAllButtons,
  panelButton,
  panelButtons,
} from './support/panel.ts';

beforeAll(installDom);

const ALL_MOVE_LABELS = [
  'Move to Triage',
  'Move to Ready',
  'Move to Running',
  'Move to Blocked',
  'Move to Review',
  'Move to Done',
  'Move to Archived',
];

async function mountWith(...tasks: TaskCard[]) {
  const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(...tasks))]]));
  const { root } = await mountBoard(fake, counterDeps());
  return { fake, root };
}

function storedColumn(fake: FakeHost, id: string): ColumnId | undefined {
  return deserializeBoardState(fake.store.get(BOARD_STORAGE_KEY)).tasks.find(
    (task) => task.id === id,
  )?.columnId;
}

describe('move buttons', () => {
  test('a card in To Do shows the other seven columns and the nine buttons', async () => {
    const { root } = await mountWith(seedCard('a', 'todo'));

    cardNode(root, 'a').click();

    expect(moveButtons(root)).toEqual(ALL_MOVE_LABELS);
    expect(panelButtons(root)).toEqual(['Edit', 'Close']);
    expect(panelAllButtons(root)).toEqual(['Edit', 'Close', ...ALL_MOVE_LABELS]);
  });

  test('a direct press writes at once and paints no prompt', async () => {
    const { fake, root } = await mountWith(seedCard('a', 'todo'));
    cardNode(root, 'a').click();

    panelButton(root, 'Move to Ready').click();
    expect(movePrompt(root)).toBeNull();
    await settle();

    expect(fake.setCalls).toBe(1);
    expect(storedColumn(fake, 'a')).toBe('ready');
  });

  test('a confirmed press asks in the target column and writes nothing', async () => {
    const { fake, root } = await mountWith(seedCard('a', 'todo'));
    cardNode(root, 'a').click();
    const readsBefore = fake.getKeys.length;

    panelButton(root, 'Move to Done').click();
    await settle();

    // `onMoveCard` was not called: the command would have read the board.
    expect(fake.getKeys).toHaveLength(readsBefore);
    expect(fake.setCalls).toBe(0);
    expect(movePrompt(root)?.parentElement).toBe(columnNode(root, 'done'));
  });

  test('the buttons follow the card and the panel stays after the row', async () => {
    const { root } = await mountWith(seedCard('a', 'todo'));
    cardNode(root, 'a').click();

    panelButton(root, 'Move to Ready').click();
    await settle();

    expect(panelButtons(root)).toEqual(['Edit', 'Close']);
    expect(moveButtons(root)).toEqual([
      'Move to Triage',
      'Move to To Do',
      'Move to Running',
      'Move to Blocked',
      'Move to Review',
      'Move to Done',
      'Move to Archived',
    ]);
    expect(root.lastElementChild).toBe(panel(root));
  });

  test('edit mode paints no move buttons', async () => {
    const { root } = await mountWith(seedCard('a', 'todo'));
    cardNode(root, 'a').click();

    panelButton(root, 'Edit').click();

    expect(root.querySelector('div.card-detail-move')).toBeNull();
    expect(panelAllButtons(root)).toEqual(['Save', 'Cancel']);
  });

  test('every button is disabled while a direct move is busy', async () => {
    const { fake, root } = await mountWith(seedCard('a', 'todo'));
    cardNode(root, 'a').click();
    const gate = deferred<void>();
    fake.nextSet(() => gate.promise);

    panelButton(root, 'Move to Ready').click();
    await settle();

    expect(movePrompt(root)).toBeNull();
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('div.card-detail-move button')];
    expect(buttons).toHaveLength(7);
    expect(buttons.every((node) => node.disabled)).toBe(true);

    gate.resolve();
    await settle();
    expect(storedColumn(fake, 'a')).toBe('ready');
    expect(
      [...root.querySelectorAll<HTMLButtonElement>('div.card-detail-move button')].some(
        (node) => node.disabled,
      ),
    ).toBe(false);
  });

  test('every button is disabled while a confirmed move is busy', async () => {
    const { fake, root } = await mountWith(seedCard('a', 'todo'));
    cardNode(root, 'a').click();
    const gate = deferred<void>();
    fake.nextSet(() => gate.promise);
    panelButton(root, 'Move to Done').click();

    const confirm = [...(movePrompt(root)?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
      (node) => node.textContent === 'Move',
    );
    confirm?.click();
    await settle();

    const buttons = [...root.querySelectorAll<HTMLButtonElement>('div.card-detail-move button')];
    expect(buttons).toHaveLength(7);
    expect(buttons.every((node) => node.disabled)).toBe(true);

    gate.resolve();
    await settle();
    expect(storedColumn(fake, 'a')).toBe('done');
  });
});

describe('move styles', () => {
  // Joins the bodies of every rule whose selector list contains the selector.
  function declarationsOf(css: string, selector: string): string {
    const bodies: string[] = [];
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selectors = (rule[1] ?? '').split(',').map((part) => part.trim());
      if (selectors.includes(selector)) {
        bodies.push(rule[2] ?? '');
      }
    }
    return bodies.join('\n');
  }

  const expectations: Array<{ selector: string; required: string[] }> = [
    {
      selector: '.card-move',
      required: [
        'display: flex',
        'flex-direction: column',
        'gap: var(--board-gap)',
        'min-width: 0',
        'overflow-wrap: anywhere',
      ],
    },
    {
      selector: '.card-move-actions',
      required: ['display: flex', 'flex-wrap: wrap', 'gap: var(--board-gap)'],
    },
    {
      selector: '.card-detail-move',
      required: ['display: flex', 'flex-wrap: wrap', 'gap: var(--board-gap)'],
    },
    { selector: '.card-move-text', required: ['min-width: 0', 'overflow-wrap: anywhere'] },
    { selector: '.card-move-error', required: ['min-width: 0', 'overflow-wrap: anywhere'] },
  ];

  for (const { selector, required } of expectations) {
    test(`${selector} has its declarations and no custom property or pixel value`, async () => {
      const css = await Bun.file('panel/style.css').text();
      const body = declarationsOf(css, selector);

      expect(body).not.toBe('');
      for (const declaration of required) {
        expect(body).toContain(declaration);
      }
      expect(body).not.toMatch(/(^|[;{\s])--[\w-]+\s*:/);
      expect(body).not.toContain('px');
    });
  }

  test('the existing root padding is untouched', async () => {
    const css = await Bun.file('panel/style.css').text();

    expect(declarationsOf(css, '#root')).toContain('padding: 12px');
  });
});
```

- [ ] **Step 2: Run** `bun test tests/moveButtons.test.ts`. Expected: FAIL (no `div.card-detail-move`, no style rules; the `#root` test passes).

### Task 6.2: Buttons and styles (green)

**Files:** Modify `src/ui/surfaceRenderer.ts`, `panel/style.css`.

- [ ] **Step 1: Add the move buttons.** In `paintDetailView`, after the `Close` button (the end of the method) add:

```ts
    const moves = divWithClass('card-detail-move', panel);
    for (const target of BOARD_COLUMNS.filter((column) => column.id !== card.columnId)) {
      this.handles.push(
        mountButton(moves, {
          label: `Move to ${target.title}`,
          disabled: this.move?.busy === true,
          onClick: () => this.requestMove(card.id, target.id),
        }),
      );
    }
```

`paintDetailEdit` stays unchanged, so edit mode has no move buttons.

- [ ] **Step 2: Add the rules** to `panel/style.css` after the `.card-detail-actions` rule:

```css
.card-move {
  display: flex;
  flex-direction: column;
  gap: var(--board-gap);
}

.card-move-actions,
.card-detail-move {
  display: flex;
  flex-wrap: wrap;
  gap: var(--board-gap);
}

.card-move,
.card-move-text,
.card-move-error {
  min-width: 0;
  overflow-wrap: anywhere;
}
```

No new custom property and no `px`.

- [ ] **Step 3: Run** `bun test tests/moveButtons.test.ts tests/movePrompt.test.ts tests/cardDrag.test.ts tests/moveCommand.test.ts`. Expected: PASS (all tests).

---

## Group 7: Earlier tests, full run, and commit

### Task 7.1: Rewrite the allowed-controls test

**Files:** Modify `tests/createCard.test.ts`.

- [ ] **Step 1: Search** the earlier tests for assumptions that the new code breaks, with two separate calls. Run `rg -n "draggable" tests`. Expected: only `tests/createCard.test.ts` (the test rewritten below) and the new files `tests/cardDrag.test.ts` and `tests/moveButtons.test.ts` (none of them if they only use the attribute through other words). Run `rg -n "section\.card-detail button" tests`. Expected: only `tests/support/panel.ts` (`panelButton` and `panelAllButtons`). The same searches with the Grep tool: pattern `draggable` and pattern `section\.card-detail button`, path `tests`, output mode `content`. If any other test appears, fix that test without weakening an assertion.
- [ ] **Step 2: Replace the body of `mounts only the allowed controls`** (scenario `Only the allowed controls`) with:

```ts
  test('mounts only the allowed controls', async () => {
    const seeded = boardOf(seedCard('a', 'todo'), seedCard('b', 'done'));
    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(seeded)]]));
    const { root } = await mount(fake);
    plus(root, 'ready').click();
    cardNode(root, 'a').click();
    panelButton(root, 'Move to Done').click();

    const inside = (selector: string) =>
      [...root.querySelectorAll(`${selector} button`)].map((node) => node.textContent);
    const all = [...root.querySelectorAll('button')].map((node) => node.textContent);
    expect(all.filter((label) => label === '+')).toHaveLength(8);
    expect(inside('section.card-detail div.card-detail-actions')).toEqual(['Edit', 'Close']);
    expect(inside('div.card-detail-move')).toEqual([
      'Move to Triage',
      'Move to Ready',
      'Move to Running',
      'Move to Blocked',
      'Move to Review',
      'Move to Done',
      'Move to Archived',
    ]);
    expect(inside('section.card-move')).toEqual(['Move', 'Cancel']);
    expect(inside('div.board-card-form')).toEqual(['Create', 'Cancel']);
    expect(all).toHaveLength(21);
    const cards = [...root.querySelectorAll('div.board-card')];
    expect(cards).toHaveLength(2);
    expect(cards.every((node) => node.getAttribute('role') === 'button')).toBe(true);
    expect(cards.every((node) => node.getAttribute('draggable') === 'true')).toBe(true);
    expect(root.querySelector('[role="menu"]')).toBeNull();
    expect(root.querySelector('select')).toBeNull();
    expect(root.textContent?.toLowerCase().includes('comment')).toBe(false);

    panelButton(root, 'Edit').click();
    expect(inside('section.card-detail')).toEqual(['Save', 'Cancel']);
    expect(root.querySelector('div.card-detail-move')).toBeNull();
    expect(inside('div.board-card-form')).toEqual(['Create', 'Cancel']);
  });
```

- [ ] **Step 3: Run** `bun test tests/createCard.test.ts tests/cardDetail.test.ts`. Expected: PASS (the six view-mode `panelButtons` assertions in `tests/cardDetail.test.ts` stay valid because of the narrowed selector).

### Task 7.2: Full test run

- [ ] **Step 1: Run** `bun test`. Expected: PASS, no failed test. If one fails, fix the code or the new test; never weaken an assertion.

### Task 7.3: Format, build, check

- [ ] **Step 1: Run** `bun run format`. Expected: Biome rewrites formatting only.
- [ ] **Step 2: Run** `bun run build`. Expected: `panel/main.js` and `panel/page.js` are rebuilt from the sources (IIFE bundles).
- [ ] **Step 3: Run** `bun run check`. Expected: PASS (`format:check`, `lint`, `typecheck`, `test`, `build`, `verify:manifest`). If `lint` or `tsc` reports a finding, refactor: for example move the drag handlers and the move state out of `SurfaceRenderer` into a helper module under `src/ui/` (the two drag constants, their only uses, and the `moveNeedsConfirmation` import stay in `src/ui/surfaceRenderer.ts`; the helper is free of `saveBoard`, `.set(`, `.delete(`, `.get(`, and of the three column words, and the source-reading tests `tests/createCard.test.ts` and `tests/cardDrag.test.ts` read the helper file too), then run the affected `bun test` files and `bun run check` again. Add no suppression and change no config.

### Task 7.4: Commit

- [ ] **Step 1: Check the branch.** Run `git branch --show-current`. Expected: `kanban-04-card-drag`.
- [ ] **Step 2: Run** `git status`. Expected: changes in `src/`, `tests/`, `panel/` (the rebuilt `panel/main.js` and `panel/page.js` included), and `openspec/changes/kanban-04-card-drag/`; untracked `.cursor/` and `tails.tmp.ts` stay out.
- [ ] **Step 3: Stage by explicit pathspecs.** Run `git add src tests panel openspec/changes/kanban-04-card-drag`. The change folder is staged by its own path, `.openspec.yaml` inside it included, as in earlier slices. Stage no other dotfile path (`.cursor/`, `.agents/`, `.gitignore`) and no other file (`tails.tmp.ts` stays out).
- [ ] **Step 4: Run** `git status` again and check that only the intended paths are staged.
- [ ] **Step 5: Commit once.** Run `git commit -m "feat(kanban-04): move cards by drag and by buttons"`. Expected: one commit on `kanban-04-card-drag`.
