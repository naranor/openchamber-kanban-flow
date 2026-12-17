# Card comments and board user label Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let collaborators set an explicit board user label and append plain-text comments with ISO timestamps to any card from the view mode of the card detail panel on both the rail panel and the full-screen page.

**Architecture:** `src/domain/board.ts` adds `CommentAuthorKind`, `CardComment`, `AddCommentInput`, `SetUserLabelInput`, `addComment`, and `setUserLabel`, updates `createCard`, `updateCard`, and `moveCard` to keep `BoardState.userLabel`, and updates `updateCard` via object-rest so `comments` and unknown keys survive. `src/store/boardRepository.ts` persists optional `comments` and `userLabel` on `kanban-flow.board` with strict validation and slice-4 compatibility; `src/ui/boardReady.ts` adds `onAddComment` and `onSetUserLabel` on the shared `applyAndSave` queue; `src/ui/surfaceRenderer.ts` and `panel/style.css` render `section.card-comments` in view mode with draft protection and paint-time reset.

**Tech Stack:** TypeScript strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`), Bun, `bun:test` with happy-dom, `@openchamber/sdk` and `@openchamber/sdk/ui`, Biome recommended with `--error-on-warnings`.

## Global Constraints

- Exact error messages: `Comment text is required`, `Card not found: <id>`, `User label is not set`, `User label is required`, `Invalid board payload in storage`, `Invalid task record: expected object`, `Invalid task record: malformed fields`, `Host is not ready`, `Board is too large for host storage: <bytes> bytes, limit <limit>`.
- `addComment` validates in order: blank `text.trim()`, missing `id`, unset/blank `board.userLabel`. It reads `author` exclusively from `board.userLabel`, stores untrimmed `input.text`, leaves `updatedAtIso`, `columnId`, `priority`, `title`, `description`, and `board.userLabel` untouched, works across all eight columns (`archived` included), and never creates an empty `comments` array.
- Only `src/ui/boardReady.ts` calls `saveBoard(`, exactly once (comments included), with no `randomUUID` or `toISOString`. `src/panel.ts`, `src/page.ts`, and `src/ui/surfaceRenderer.ts` contain none of `saveBoard`, `.get(`, `.set(`, or `.delete(`.
- `src/ui/surfaceRenderer.ts` stays as the single UI placement for comments and has no match for case-sensitive `/blocked|done|archived/` anywhere in the file (comments, strings, and substrings such as `abandoned` or `undone` included), and makes no `focus(` or `scrollIntoView` call.
- `COMMENT_ROWS = 3` is a layout constant, not a character limit. No domain or UI limit is imposed on label length, comment length, or comment count, and no storage warning is added.
- Invalid/edge test values use `as unknown as ColumnId`, `as unknown as TaskCard`, or `JsonValue`: no `@ts-expect-error`, no `any`.
- No new manifest capability, no default or silent fallback, no `biome-ignore`, no `@ts-ignore`, no config edits, no `--no-verify`, no weakened assertion. Any Biome or `tsc` issue in `SurfaceRenderer` is fixed by refactoring inside `src/ui/surfaceRenderer.ts`.
- Order inside each group: tests first and red on behavioral assertions, then implementation until green. `bun run typecheck` is required to pass at Group 6.
- Comments in code are English. Shell commands are one action per call (PowerShell, no `&&`). Work from `C:\dev\j\my\openchamber-kanban-flow`.
- Before Task 1.1, `git branch --show-current` must equal `kanban-05-card-comments` (created in Phase B after planning validation); Task 6.3 Step 5 runs only on that branch.
- Tick `- [ ]` to `- [x]` in `openspec/changes/kanban-05-card-comments/tasks.md` as each task passes; do not commit intermediate steps (the only implementation commit is Task 6.3).

---

## Group 1: Domain

### Task 1.1: Domain tests (red)

**Files:**
- Create: `tests/cardComments.test.ts`

**Interfaces:**
- Consumes: `BOARD_COLUMNS`, `type BoardState`, `type ColumnId`, `type TaskCard`, `createCard`, `createEmptyBoard`, `moveCard`, `updateCard`, plus new slice-5 exports `addComment`, `setUserLabel`, `type AddCommentInput`, `type CardComment`, `type CommentAuthorKind`, `type SetUserLabelInput` from `src/domain/index.ts`.
- Produces: behavioral unit tests covering `card-comments` (`Domain comment and label functions`), `board-columns` (`Empty document`), `card-creation` (`Board user label is preserved`), `card-editing` (`Existing comments and unknown keys survive`, `Board user label is preserved`), and `card-move` (`moveCard` keeps `comments` reference, `Board user label is preserved`).

- [ ] **Step 1: Create `tests/cardComments.test.ts`**

```ts
import { describe, expect, test } from 'bun:test';
import {
  type AddCommentInput,
  addComment,
  BOARD_COLUMNS,
  type BoardState,
  type CardComment,
  type ColumnId,
  type CommentAuthorKind,
  createCard,
  createEmptyBoard,
  moveCard,
  type SetUserLabelInput,
  setUserLabel,
  type TaskCard,
  updateCard,
} from '../src/domain/index.ts';

const NOW_ISO = '2026-12-04T05:00:00.000Z';

function seedTask(
  id: string,
  columnId: ColumnId,
  extra: Partial<TaskCard> = {},
): TaskCard {
  return {
    id,
    title: `Title ${id}`,
    description: 'Desc',
    columnId,
    createdAtIso: '2026-12-04T00:00:00.000Z',
    updatedAtIso: '2026-12-04T01:00:00.000Z',
    ...extra,
  };
}

function boardOf(userLabel: string | undefined, ...tasks: TaskCard[]): BoardState {
  return userLabel === undefined
    ? { columns: BOARD_COLUMNS, tasks }
    : { columns: BOARD_COLUMNS, tasks, userLabel };
}

describe('empty board document', () => {
  test('createEmptyBoard omits userLabel', () => {
    const empty = createEmptyBoard();

    expect(empty.columns).toEqual(BOARD_COLUMNS);
    expect(empty.tasks).toEqual([]);
    expect('userLabel' in empty).toBe(false);
  });
});

describe('addComment', () => {
  test('appends a human comment using board.userLabel without touching card fields', () => {
    const kind: CommentAuthorKind = 'human';
    const card = seedTask('a', 'todo', { priority: 2 });
    const input: AddCommentInput = { id: 'a', text: 'Hi', nowIso: 'T' };

    const next = addComment(boardOf('Ann', card), input);
    const updated = next.tasks[0];

    expect(updated?.comments).toEqual([
      { author: 'Ann', authorKind: kind, text: 'Hi', createdAtIso: 'T' },
    ]);
    expect(Object.keys(updated?.comments?.[0] ?? {}).sort()).toEqual([
      'author',
      'authorKind',
      'createdAtIso',
      'text',
    ]);
    expect(updated?.updatedAtIso).toBe(card.updatedAtIso);
    expect(updated?.columnId).toBe('todo');
    expect(updated?.priority).toBe(2);
    expect(updated?.title).toBe(card.title);
    expect(updated?.description).toBe(card.description);
    expect(next.userLabel).toBe('Ann');
    expect(next.columns).toEqual(BOARD_COLUMNS);
    expect(next.tasks.every((task) => task.comments === undefined || task.comments.length > 0)).toBe(
      true,
    );
  });

  test('appends a second comment last and keeps index and other task references', () => {
    const firstComment: CardComment = {
      author: 'Ann',
      authorKind: 'human',
      text: 'One',
      createdAtIso: 'T1',
    };
    const t0 = seedTask('a', 'todo');
    const t1 = seedTask('b', 'ready', { comments: [firstComment] });
    const t2 = seedTask('c', 'review');

    const next = addComment(boardOf('Bob', t0, t1, t2), { id: 'b', text: 'Two', nowIso: 'T2' });

    expect(next.tasks).toHaveLength(3);
    expect(next.tasks[0]).toBe(t0);
    expect(next.tasks[2]).toBe(t2);
    expect(next.tasks[1]?.id).toBe('b');
    expect(next.tasks[1]?.comments).toEqual([
      firstComment,
      { author: 'Bob', authorKind: 'human', text: 'Two', createdAtIso: 'T2' },
    ]);
  });

  test('validates text, then card id, then board userLabel (incl. blank string)', () => {
    const missingLabelBoard = boardOf(undefined, seedTask('a', 'todo'));
    const blankLabelBoard = boardOf('  ', seedTask('a', 'todo'));

    expect(() => addComment(missingLabelBoard, { id: 'nope', text: '  ', nowIso: 'T' })).toThrow(
      'Comment text is required',
    );
    expect(() => addComment(missingLabelBoard, { id: 'nope', text: 'x', nowIso: 'T' })).toThrow(
      'Card not found: nope',
    );
    expect(() => addComment(missingLabelBoard, { id: 'a', text: 'x', nowIso: 'T' })).toThrow(
      'User label is not set',
    );
    expect(() => addComment(blankLabelBoard, { id: 'a', text: 'x', nowIso: 'T' })).toThrow(
      'User label is not set',
    );
  });

  test('accepts cards in all eight columns including archived', () => {
    for (const column of BOARD_COLUMNS) {
      const next = addComment(boardOf('Ann', seedTask('a', column.id)), {
        id: 'a',
        text: 'note',
        nowIso: NOW_ISO,
      });

      expect(next.tasks[0]?.columnId).toBe(column.id);
      expect(next.tasks[0]?.comments).toHaveLength(1);
    }
  });

  test('stores untrimmed comment text verbatim and rejects whitespace-only text', () => {
    const board = boardOf('Ann', seedTask('a', 'todo'));

    const next = addComment(board, { id: 'a', text: '  a\nb  ', nowIso: NOW_ISO });

    expect(next.tasks[0]?.comments?.[0]?.text).toBe('  a\nb  ');
    expect(() => addComment(board, { id: 'a', text: '   ', nowIso: NOW_ISO })).toThrow(
      'Comment text is required',
    );
  });

  test('does not mutate input board or input argument on success or throw', () => {
    const existing: CardComment = {
      author: 'Ann',
      authorKind: 'human',
      text: 'Hi',
      createdAtIso: 'T1',
    };
    const board = boardOf('Ann', seedTask('a', 'todo', { comments: [existing] }));
    const boardCopy = structuredClone(board);
    const okInput: AddCommentInput = { id: 'a', text: 'Two', nowIso: NOW_ISO };
    const okInputCopy = structuredClone(okInput);

    addComment(board, okInput);
    expect(board).toEqual(boardCopy);
    expect(okInput).toEqual(okInputCopy);

    const failingBoards = [
      boardOf('Ann', seedTask('a', 'todo')),
      boardOf('Ann', seedTask('a', 'todo')),
      boardOf(undefined, seedTask('a', 'todo')),
    ];
    const failingInputs: AddCommentInput[] = [
      { id: 'a', text: '   ', nowIso: NOW_ISO },
      { id: 'nope', text: 'x', nowIso: NOW_ISO },
      { id: 'a', text: 'x', nowIso: NOW_ISO },
    ];
    for (let index = 0; index < failingBoards.length; index += 1) {
      const targetBoard = failingBoards[index];
      const targetInput = failingInputs[index];
      if (targetBoard === undefined || targetInput === undefined) {
        throw new Error('fixture missing');
      }
      const bCopy = structuredClone(targetBoard);
      const iCopy = structuredClone(targetInput);
      expect(() => addComment(targetBoard, targetInput)).toThrow();
      expect(targetBoard).toEqual(bCopy);
      expect(targetInput).toEqual(iCopy);
    }
  });

  test('imposes no domain limit on text length, label length, or comment count', () => {
    const longLabel = 'L'.repeat(10_000);
    const longText = 'X'.repeat(100_000);
    const labeled = setUserLabel(boardOf(undefined, seedTask('a', 'todo')), { label: longLabel });
    const commented = addComment(labeled, { id: 'a', text: longText, nowIso: NOW_ISO });

    expect(labeled.userLabel).toBe(longLabel);
    expect(commented.tasks[0]?.comments?.[0]?.text).toHaveLength(100_000);
  });
});

describe('setUserLabel', () => {
  test('trims label, accepts equal label again, and keeps the same tasks array reference', () => {
    const tasks = [seedTask('a', 'todo')];
    const board: BoardState = { columns: BOARD_COLUMNS, tasks };
    const input: SetUserLabelInput = { label: '  Ann  ' };

    const first = setUserLabel(board, input);
    const second = setUserLabel(first, { label: 'Ann' });

    expect(first.userLabel).toBe('Ann');
    expect(first.tasks).toBe(tasks);
    expect(first.columns).toEqual(BOARD_COLUMNS);
    expect(second.userLabel).toBe('Ann');
    expect(second.tasks).toBe(tasks);
  });

  test('rejects empty and whitespace-only labels', () => {
    const board = boardOf(undefined, seedTask('a', 'todo'));

    for (const label of ['', '   ', '\t\n']) {
      expect(() => setUserLabel(board, { label })).toThrow('User label is required');
    }
  });

  test('does not rewrite the author of existing comments', () => {
    const comment: CardComment = {
      author: 'Ann',
      authorKind: 'human',
      text: 'Hi',
      createdAtIso: 'T1',
    };
    const next = setUserLabel(boardOf('Ann', seedTask('a', 'todo', { comments: [comment] })), {
      label: 'Bob',
    });

    expect(next.userLabel).toBe('Bob');
    expect(next.tasks[0]?.comments?.[0]?.author).toBe('Ann');
  });

  test('does not mutate input board or input object on success or throw', () => {
    const board = boardOf('Ann', seedTask('a', 'todo'));
    const boardCopy = structuredClone(board);
    const okInput: SetUserLabelInput = { label: 'Bob' };
    const badInput: SetUserLabelInput = { label: '   ' };

    setUserLabel(board, okInput);
    expect(board).toEqual(boardCopy);
    expect(okInput).toEqual({ label: 'Bob' });

    expect(() => setUserLabel(board, badInput)).toThrow('User label is required');
    expect(board).toEqual(boardCopy);
    expect(badInput).toEqual({ label: '   ' });
  });
});

describe('existing domain commands preserve userLabel and extra keys', () => {
  test('createCard keeps userLabel when set and omits it when absent', () => {
    const withLabel = createCard(boardOf('Ann'), {
      id: 'c',
      title: 'Card',
      columnId: 'todo',
      nowIso: NOW_ISO,
    });
    const withoutLabel = createCard(boardOf(undefined), {
      id: 'c',
      title: 'Card',
      columnId: 'todo',
      nowIso: NOW_ISO,
    });

    expect(withLabel.userLabel).toBe('Ann');
    expect('userLabel' in withoutLabel).toBe(false);
    expect('comments' in (withLabel.tasks[0] ?? {})).toBe(false);
  });

  test('updateCard keeps comments same reference, unknown keys, and userLabel, and omits comments when absent', () => {
    const comments: readonly CardComment[] = [
      { author: 'Ann', authorKind: 'human', text: 'Note', createdAtIso: 'T1' },
    ];
    const withExtra = {
      ...seedTask('a', 'todo', { priority: 4, comments }),
      futureField: 'keep-me',
    } as unknown as TaskCard;
    const plain = seedTask('b', 'todo', { priority: 2 });

    const nextWith = updateCard(boardOf('Ann', withExtra), {
      id: 'a',
      title: 'New',
      description: 'Body',
      priorityText: '',
      nowIso: NOW_ISO,
    });
    const edited = nextWith.tasks[0] as unknown as Record<string, unknown>;
    expect('priority' in edited).toBe(false);
    expect(edited.comments).toBe(comments);
    expect(edited.futureField).toBe('keep-me');
    expect(Object.keys(edited).sort()).toEqual([
      'columnId',
      'comments',
      'createdAtIso',
      'description',
      'futureField',
      'id',
      'title',
      'updatedAtIso',
    ]);
    expect(nextWith.userLabel).toBe('Ann');
    expect(
      nextWith.tasks.every((task) => task.comments === undefined || task.comments.length > 0),
    ).toBe(true);

    const nextWithout = updateCard(boardOf(undefined, plain), {
      id: 'b',
      title: 'Plain',
      description: '',
      priorityText: '',
      nowIso: NOW_ISO,
    });
    expect('comments' in (nextWithout.tasks[0] ?? {})).toBe(false);
    expect('userLabel' in nextWithout).toBe(false);
  });

  test('moveCard keeps comments same reference and userLabel, and omits userLabel when absent', () => {
    const comments: readonly CardComment[] = [
      { author: 'Ann', authorKind: 'human', text: 'Note', createdAtIso: 'T1' },
    ];
    const card = seedTask('a', 'todo', { comments });

    const withLabel = moveCard(boardOf('Ann', card), {
      id: 'a',
      columnId: 'ready',
      nowIso: NOW_ISO,
    });
    const withoutLabel = moveCard(boardOf(undefined, card), {
      id: 'a',
      columnId: 'ready',
      nowIso: NOW_ISO,
    });

    expect(withLabel.tasks[0]?.comments).toBe(comments);
    expect(withLabel.tasks[0]?.comments).toHaveLength(1);
    expect(withLabel.userLabel).toBe('Ann');
    expect(withoutLabel.tasks[0]?.comments).toBe(comments);
    expect('userLabel' in withoutLabel).toBe(false);
  });
});
```

- [ ] **Step 2: Run** `bun test tests/cardComments.test.ts`. Expected: FAIL (`addComment` and `setUserLabel` are not exported from `src/domain/index.ts`).

### Task 1.2: Domain code (green)

**Files:**
- Modify: `src/domain/board.ts`
- Modify: `src/domain/index.ts`

**Interfaces:**
- Produces: `CommentAuthorKind`, `CardComment`, `AddCommentInput`, `SetUserLabelInput`, `addComment`, `setUserLabel`, `TaskCard.comments`, `BoardState.userLabel` in `src/domain/board.ts` and `src/domain/index.ts`.

- [ ] **Step 1: Edit `src/domain/board.ts`.** Add `CommentAuthorKind`, `CardComment`, optional `TaskCard.comments`, and optional `BoardState.userLabel` at the top:

```ts
export type CommentAuthorKind = 'human';

export interface CardComment {
  readonly author: string;
  readonly authorKind: CommentAuthorKind;
  readonly text: string;
  readonly createdAtIso: string;
}

export interface TaskCard {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly columnId: ColumnId;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
  // Optional: a card without the key has no priority (never `undefined`).
  readonly priority?: number;
  // Optional: never stored as an empty array by domain functions.
  readonly comments?: readonly CardComment[];
}

export interface BoardState {
  readonly columns: readonly ColumnDefinition[];
  readonly tasks: readonly TaskCard[];
  // Optional: unset until explicitly saved by a user.
  readonly userLabel?: string;
}
```

- [ ] **Step 2: Update `createCard`, `updateCard`, and `moveCard` in `src/domain/board.ts`** so `userLabel` (and any future board keys) survives, and `updateCard` drops `priority` without losing `comments` or unknown keys:

In `createCard`:
```ts
  return { ...board, columns: BOARD_COLUMNS, tasks: [card, ...board.tasks] };
```

Add `withoutPriority` right before `updateCard`, update `updateCard`, and update `moveCard`:
```ts
function withoutPriority(card: TaskCard): Omit<TaskCard, 'priority'> {
  const { priority: _omitted, ...rest } = card;
  return rest;
}

// Pure command: replaces one card in place; column, creation time, comments, and extra keys survive.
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
    ...withoutPriority(old),
    title,
    description: input.description,
    updatedAtIso: input.nowIso,
    ...(priority === undefined ? {} : { priority }),
  };
  return {
    ...board,
    columns: BOARD_COLUMNS,
    tasks: board.tasks.map((task, position) => (position === index ? next : task)),
  };
}
```

In `moveCard`:
```ts
  return {
    ...board,
    columns: BOARD_COLUMNS,
    tasks: board.tasks.map((task, position) => (position === index ? next : task)),
  };
```

- [ ] **Step 3: Add `AddCommentInput`, `addComment`, `SetUserLabelInput`, and `setUserLabel` in `src/domain/board.ts`** right after `moveCard`:

```ts
export interface AddCommentInput {
  readonly id: string;
  readonly text: string;
  readonly nowIso: string;
}

// Pure command: appends one human comment using the board's stored user label as author.
export function addComment(board: BoardState, input: AddCommentInput): BoardState {
  if (input.text.trim() === '') {
    throw new Error('Comment text is required');
  }
  const index = board.tasks.findIndex((task) => task.id === input.id);
  const old = board.tasks[index];
  if (old === undefined) {
    throw new Error(`Card not found: ${input.id}`);
  }
  if (board.userLabel === undefined || board.userLabel.trim() === '') {
    throw new Error('User label is not set');
  }
  const comment: CardComment = {
    author: board.userLabel,
    authorKind: 'human',
    text: input.text,
    createdAtIso: input.nowIso,
  };
  const next: TaskCard = {
    ...old,
    comments: [...(old.comments ?? []), comment],
  };
  return {
    ...board,
    columns: BOARD_COLUMNS,
    tasks: board.tasks.map((task, position) => (position === index ? next : task)),
  };
}

export interface SetUserLabelInput {
  readonly label: string;
}

// Pure command: sets the board user label without rewriting past comment authors.
export function setUserLabel(board: BoardState, input: SetUserLabelInput): BoardState {
  const userLabel = input.label.trim();
  if (userLabel === '') {
    throw new Error('User label is required');
  }
  return {
    ...board,
    columns: BOARD_COLUMNS,
    userLabel,
  };
}
```

- [ ] **Step 4: Export the new symbols in `src/domain/index.ts`** in Biome's alphabetical order (case-insensitive, uppercase first on ties):

```ts
export {
  type AddCommentInput,
  addComment,
  BOARD_COLUMNS,
  type BoardState,
  CONFIRMED_MOVE_COLUMNS,
  type CardComment,
  type ColumnDefinition,
  type ColumnId,
  type CommentAuthorKind,
  type CreateCardInput,
  cardsInColumn,
  createCard,
  createEmptyBoard,
  formatPriority,
  type MoveCardInput,
  moveCard,
  moveNeedsConfirmation,
  parsePriority,
  type SetUserLabelInput,
  setUserLabel,
  type TaskCard,
  type UpdateCardInput,
  updateCard,
} from './board.ts';
export { type InlineNode, type MarkdownBlock, parseMarkdown } from './markdown.ts';
```

- [ ] **Step 5: Run** `bun test tests/cardComments.test.ts`. Expected: PASS.

---

## Group 2: Store serialization and validation

### Task 2.1: Store tests (red)

**Files:**
- Create: `tests/commentStore.test.ts`

**Interfaces:**
- Consumes: `BOARD_STORAGE_KEY`, `createHostBoardRepository`, `deserializeBoardState`, `serializeBoardState` from `src/store/index.ts`; `BOARD_COLUMNS`, `createEmptyBoard`, `type BoardState`, `type CardComment`, `type TaskCard` from `src/domain/index.ts`.
- Produces: tests for every slice-5 `Board storage load` scenario.

- [ ] **Step 1: Create `tests/commentStore.test.ts`**

```ts
import { describe, expect, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES, type JsonValue } from '@openchamber/sdk';
import {
  BOARD_COLUMNS,
  type BoardState,
  type CardComment,
  createEmptyBoard,
  type TaskCard,
} from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  createHostBoardRepository,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';

function sampleTask(extra: Partial<TaskCard> = {}): TaskCard {
  return {
    id: 't1',
    title: 'One',
    description: 'Body',
    columnId: 'todo',
    createdAtIso: '2026-12-04T00:00:00.000Z',
    updatedAtIso: '2026-12-04T01:00:00.000Z',
    ...extra,
  };
}

describe('store empty board and slice-4 compatibility', () => {
  test('empty task array respects absence or presence of userLabel', () => {
    expect(deserializeBoardState({ tasks: [] })).toEqual(createEmptyBoard());
    expect('userLabel' in deserializeBoardState({ tasks: [] })).toBe(false);

    expect(deserializeBoardState({ tasks: [], userLabel: 'Ann' })).toEqual({
      columns: BOARD_COLUMNS,
      tasks: [],
      userLabel: 'Ann',
    });
  });

  test('slice-4 payload round-trips byte-identically without writing storage', async () => {
    const raw: JsonValue = {
      tasks: [
        {
          id: 't1',
          title: 'One',
          description: 'Body',
          columnId: 'todo',
          createdAtIso: '2026-12-04T00:00:00.000Z',
          updatedAtIso: '2026-12-04T01:00:00.000Z',
          priority: 2,
        },
      ],
    };
    const calls: string[] = [];
    const storage = {
      get: async (key: string) => {
        calls.push(`get:${key}`);
        return raw;
      },
      set: async () => {
        calls.push('set');
      },
      delete: async () => {
        calls.push('delete');
      },
      keys: async () => [],
    };

    const loaded = await createHostBoardRepository(storage).loadBoard(BOARD_STORAGE_KEY);
    const reserialized = serializeBoardState(loaded);

    expect(JSON.stringify(reserialized)).toBe(JSON.stringify(raw));
    expect(calls).toEqual([`get:${BOARD_STORAGE_KEY}`]);
  });
});

describe('store comments and userLabel round trip', () => {
  test('preserves comments order, verbatim userLabel, key order, and drops unknown comment keys and empty comments', () => {
    const raw: JsonValue = {
      userLabel: ' Ann ',
      tasks: [
        {
          id: 't1',
          title: 'One',
          description: 'Body',
          columnId: 'todo',
          createdAtIso: '2026-12-04T00:00:00.000Z',
          updatedAtIso: '2026-12-04T01:00:00.000Z',
          priority: 1,
          comments: [
            {
              author: 'Ann',
              authorKind: 'human',
              text: 'First',
              createdAtIso: '2026-12-04T02:00:00.000Z',
              x: 'ignored',
            },
            {
              author: 'Bob',
              authorKind: 'human',
              text: 'Second',
              createdAtIso: '2026-12-04T03:00:00.000Z',
            },
          ],
        },
      ],
    };

    const loaded = deserializeBoardState(raw);
    expect(loaded.userLabel).toBe(' Ann ');
    expect(loaded.tasks[0]?.comments).toEqual([
      {
        author: 'Ann',
        authorKind: 'human',
        text: 'First',
        createdAtIso: '2026-12-04T02:00:00.000Z',
      },
      {
        author: 'Bob',
        authorKind: 'human',
        text: 'Second',
        createdAtIso: '2026-12-04T03:00:00.000Z',
      },
    ]);
    expect(Object.keys(loaded.tasks[0]?.comments?.[0] ?? {})).toEqual([
      'author',
      'authorKind',
      'text',
      'createdAtIso',
    ]);

    const serialized = serializeBoardState(loaded) as Record<string, unknown>;
    expect(Object.keys(serialized)).toEqual(['tasks', 'userLabel']);
    const serializedTask = (serialized.tasks as Array<Record<string, unknown>>)[0];
    expect(Object.keys(serializedTask ?? {})).toEqual([
      'id',
      'title',
      'description',
      'columnId',
      'createdAtIso',
      'updatedAtIso',
      'priority',
      'comments',
    ]);
    const serializedComment = (serializedTask?.comments as Array<Record<string, unknown>>)[0];
    expect(Object.keys(serializedComment ?? {})).toEqual([
      'author',
      'authorKind',
      'text',
      'createdAtIso',
    ]);
    expect(serializedComment).not.toHaveProperty('x');

    const withEmptyComments: BoardState = {
      columns: BOARD_COLUMNS,
      tasks: [sampleTask({ comments: [] })],
    };
    const serializedEmpty = serializeBoardState(withEmptyComments) as {
      tasks: Array<Record<string, unknown>>;
    };
    expect('comments' in (serializedEmpty.tasks[0] ?? {})).toBe(false);
    expect('userLabel' in serializedEmpty).toBe(false);
  });
});

describe('store malformed comments and userLabel', () => {
  const validComment = {
    author: 'Ann',
    authorKind: 'human',
    text: 'Hi',
    createdAtIso: '2026-12-04T02:00:00.000Z',
  };

  const badComments: Array<{ name: string; value: JsonValue }> = [
    { name: 'null', value: null },
    { name: 'empty array', value: [] },
    { name: 'object', value: {} },
    { name: 'array containing null', value: [null] },
    { name: 'array containing array', value: [[]] },
    { name: 'numeric text', value: [{ ...validComment, text: 5 }] },
    { name: 'numeric author', value: [{ ...validComment, author: 5 }] },
    { name: 'missing createdAtIso', value: [{ author: 'Ann', authorKind: 'human', text: 'Hi' }] },
    { name: 'numeric createdAtIso', value: [{ ...validComment, createdAtIso: 5 }] },
    { name: 'whitespace author', value: [{ ...validComment, author: '   ' }] },
    { name: 'whitespace text', value: [{ ...validComment, text: '   ' }] },
    {
      name: 'missing authorKind',
      value: [{ author: 'Ann', text: 'Hi', createdAtIso: '2026-12-04T02:00:00.000Z' }],
    },
    { name: 'agent authorKind', value: [{ ...validComment, authorKind: 'agent' }] },
    { name: 'capitalized Human authorKind', value: [{ ...validComment, authorKind: 'Human' }] },
  ];

  function rawTask(extra: Record<string, JsonValue> = {}): Record<string, JsonValue> {
    return {
      id: 't1',
      title: 'One',
      description: 'Body',
      columnId: 'todo',
      createdAtIso: '2026-12-04T00:00:00.000Z',
      updatedAtIso: '2026-12-04T01:00:00.000Z',
      ...extra,
    };
  }

  for (const testCase of badComments) {
    test(`rejects comments equal to ${testCase.name}`, () => {
      expect(() =>
        deserializeBoardState({
          tasks: [rawTask({ comments: testCase.value })],
        }),
      ).toThrow('Invalid task record: malformed fields');
    });
  }

  test('rejects malformed userLabel values and validates tasks before userLabel', () => {
    for (const bad of [null, '', '  ', 42]) {
      expect(() => deserializeBoardState({ tasks: [], userLabel: bad })).toThrow(
        'Invalid board payload in storage',
      );
    }

    expect(() =>
      deserializeBoardState({
        tasks: [rawTask({ title: 9 })],
        userLabel: '',
      }),
    ).toThrow('Invalid task record: malformed fields');

    expect(() =>
      deserializeBoardState({
        tasks: [null],
        userLabel: '',
      }),
    ).toThrow('Invalid task record: expected object');
  });
});

describe('store large comments payload', () => {
  test('loads valid board with comments over GUEST_STORAGE_VALUE_BYTES and refuses save over limit', async () => {
    const comment: CardComment = {
      author: 'Ann',
      authorKind: 'human',
      text: 'x'.repeat(GUEST_STORAGE_VALUE_BYTES),
      createdAtIso: '2026-12-04T02:00:00.000Z',
    };
    const bigBoard: BoardState = {
      columns: BOARD_COLUMNS,
      tasks: [sampleTask({ comments: [comment] })],
      userLabel: 'Ann',
    };
    const serialized = serializeBoardState(bigBoard);
    const bytes = new TextEncoder().encode(JSON.stringify(serialized)).length;
    expect(bytes).toBeGreaterThan(GUEST_STORAGE_VALUE_BYTES);

    const loaded = deserializeBoardState(serialized);
    expect(loaded.tasks[0]?.comments?.[0]?.text).toBe(comment.text);
    expect(loaded.userLabel).toBe('Ann');

    const sets: JsonValue[] = [];
    const storage = {
      get: async () => undefined,
      set: async (_key: string, value: JsonValue) => {
        sets.push(value);
      },
      delete: async () => undefined,
      keys: async () => [],
    };
    await expect(
      createHostBoardRepository(storage).saveBoard(BOARD_STORAGE_KEY, bigBoard),
    ).rejects.toThrow(
      `Board is too large for host storage: ${String(bytes)} bytes, limit ${String(GUEST_STORAGE_VALUE_BYTES)}`,
    );
    expect(sets).toEqual([]);
  });
});
```

- [ ] **Step 2: Run** `bun test tests/commentStore.test.ts`. Expected: FAIL (`comments` and `userLabel` are stripped by `deserializeBoardState` / `serializeBoardState`, malformed checks pass silently).

### Task 2.2: Store code (green)

**Files:**
- Modify: `src/store/boardRepository.ts`
- Modify: `tests/domain.test.ts`

**Interfaces:**
- Consumes: `CardComment`, `BoardState`, `TaskCard` from `src/domain/index.ts`.
- Produces: updated `deserializeBoardState` and `serializeBoardState` keeping `BoardRepository` contract.

- [ ] **Step 1: Update imports and add comment validation in `src/store/boardRepository.ts`**

Update the domain import:
```ts
import {
  BOARD_COLUMNS,
  type BoardState,
  type CardComment,
  type ColumnId,
  createEmptyBoard,
  type TaskCard,
} from '../domain/index.ts';
```

Add `parseCardComment` and `parseComments` right before `parseTaskCard`, and update `parseTaskCard`, `deserializeBoardState`, and `serializeBoardState`:

```ts
function parseCardComment(raw: unknown): CardComment {
  if (!isRecord(raw)) {
    throw new Error('Invalid task record: malformed fields');
  }
  const { author, authorKind, text, createdAtIso } = raw;
  if (
    typeof author !== 'string' ||
    author.trim() === '' ||
    authorKind !== 'human' ||
    typeof text !== 'string' ||
    text.trim() === '' ||
    typeof createdAtIso !== 'string'
  ) {
    throw new Error('Invalid task record: malformed fields');
  }
  return { author, authorKind, text, createdAtIso };
}

function parseComments(raw: unknown): readonly CardComment[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('Invalid task record: malformed fields');
  }
  return raw.map((item) => parseCardComment(item));
}

function parseTaskCard(raw: unknown): TaskCard {
  if (!isRecord(raw)) {
    throw new Error('Invalid task record: expected object');
  }

  const { id, title, description, columnId, createdAtIso, updatedAtIso } = raw;

  if (
    typeof id !== 'string' ||
    typeof title !== 'string' ||
    typeof description !== 'string' ||
    !isColumnId(columnId) ||
    typeof createdAtIso !== 'string' ||
    typeof updatedAtIso !== 'string'
  ) {
    throw new Error('Invalid task record: malformed fields');
  }

  let priority: number | undefined;
  if ('priority' in raw) {
    if (typeof raw.priority !== 'number' || !Number.isInteger(raw.priority)) {
      throw new Error('Invalid task record: malformed fields');
    }
    priority = raw.priority;
  }

  let comments: readonly CardComment[] | undefined;
  if ('comments' in raw) {
    comments = parseComments(raw.comments);
  }

  return {
    id,
    title,
    description,
    columnId,
    createdAtIso,
    updatedAtIso,
    ...(priority === undefined ? {} : { priority }),
    ...(comments === undefined ? {} : { comments }),
  };
}

export function deserializeBoardState(raw: JsonValue | undefined): BoardState {
  if (raw === undefined) {
    return createEmptyBoard();
  }

  if (!isRecord(raw) || !Array.isArray(raw.tasks)) {
    throw new Error('Invalid board payload in storage');
  }

  // Validate tasks before top-level userLabel so task errors win when both are malformed.
  const tasks = raw.tasks.map((item) => parseTaskCard(item));

  let userLabel: string | undefined;
  if ('userLabel' in raw) {
    if (typeof raw.userLabel !== 'string' || raw.userLabel.trim() === '') {
      throw new Error('Invalid board payload in storage');
    }
    userLabel = raw.userLabel;
  }

  return {
    columns: BOARD_COLUMNS,
    tasks,
    ...(userLabel === undefined ? {} : { userLabel }),
  };
}

export function serializeBoardState(state: BoardState): JsonValue {
  return {
    tasks: state.tasks.map((task) => ({
      id: task.id,
      title: task.title,
      description: task.description,
      columnId: task.columnId,
      createdAtIso: task.createdAtIso,
      updatedAtIso: task.updatedAtIso,
      ...(task.priority === undefined ? {} : { priority: task.priority }),
      ...(task.comments === undefined || task.comments.length === 0
        ? {}
        : {
            comments: task.comments.map((comment) => ({
              author: comment.author,
              authorKind: comment.authorKind,
              text: comment.text,
              createdAtIso: comment.createdAtIso,
            })),
          }),
    })),
    ...(state.userLabel === undefined ? {} : { userLabel: state.userLabel }),
  };
}
```

- [ ] **Step 2: Update raw-JSON spreads in `tests/domain.test.ts` (lines 203, 210, 237)**

Once `TaskCard` gains `readonly comments?: readonly CardComment[]`, `{ ...task, ... }` is no longer assignable to `JsonValue` under strict TypeScript. Inside `describe('store/boardRepository serialization', ...)` in `tests/domain.test.ts`, add a `JsonValue`-compatible record fixture built from `task`'s primitive fields and use it in those three `deserializeBoardState` checks:

```ts
  const rawTask: Record<string, JsonValue> = {
    id: task.id,
    title: task.title,
    description: task.description,
    columnId: task.columnId,
    createdAtIso: task.createdAtIso,
    updatedAtIso: task.updatedAtIso,
  };
```

Replace `{ ...task, columnId }`, `{ ...task, title: 1 }`, and `{ ...task, extra: 1 }` on lines 203, 210, and 237 with `{ ...rawTask, columnId }`, `{ ...rawTask, title: 1 }`, and `{ ...rawTask, extra: 1 }`.

- [ ] **Step 3: Run** `bun test tests/commentStore.test.ts tests/domain.test.ts`. Expected: PASS.

---

## Group 3: Test support

### Task 3.1: Helpers and unused handler stubs

**Files:**
- Modify: `tests/support/dom.ts`
- Modify: `tests/support/host.ts`
- Modify: `tests/support/panel.ts`

**Interfaces:**
- Produces: updated `UNUSED_HANDLERS` (with `onAddComment` and `onSetUserLabel`), `seedCard(id, columnId, title = id, comments?)`, `boardWithLabel(userLabel, ...tasks)`, comment-scoped `panelAllButtons` / `panelButton`, and new helpers `commentSection`, `commentButtons`, `commentButton`, `commentField`, `declarationsOf`.

- [ ] **Step 1: Edit `tests/support/dom.ts`** — add `onAddComment` and `onSetUserLabel` to `UNUSED_HANDLERS`:

```ts
export const UNUSED_HANDLERS: BoardHandlers = {
  onCreateCard: () => Promise.reject(new Error('unused')),
  onUpdateCard: () => Promise.reject(new Error('unused')),
  onMoveCard: () => Promise.reject(new Error('unused')),
  onAddComment: () => Promise.reject(new Error('unused')),
  onSetUserLabel: () => Promise.reject(new Error('unused')),
  onOpenUrl: () => Promise.reject(new Error('unused')),
};
```

- [ ] **Step 2: Edit `tests/support/host.ts`** — import `type CardComment`, update `seedCard`, and add `boardWithLabel`:

```ts
import {
  BOARD_COLUMNS,
  type BoardState,
  type CardComment,
  type ColumnId,
  type TaskCard,
} from '../../src/domain/index.ts';
```

```ts
export function seedCard(
  id: string,
  columnId: ColumnId,
  title = id,
  comments?: readonly CardComment[],
): TaskCard {
  return {
    id,
    title,
    description: '',
    columnId,
    createdAtIso: NOW_ISO,
    updatedAtIso: NOW_ISO,
    ...(comments === undefined || comments.length === 0 ? {} : { comments }),
  };
}

export function boardOf(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

export function boardWithLabel(userLabel: string, ...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks, userLabel };
}
```

- [ ] **Step 3: Edit `tests/support/panel.ts`** — filter `panelButton` and `panelAllButtons` to exclude `section.card-comments` buttons, and append `commentSection`, `commentButtons`, `commentButton`, `commentField`, and `declarationsOf`:

```ts
export function panelButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('section.card-detail button')]
    .filter((node) => node.closest('section.card-comments') === null)
    .find((node) => node.textContent === label);
  if (!found) {
    throw new Error(`panel button missing: ${label}`);
  }
  return found;
}
```

```ts
export function panelAllButtons(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLButtonElement>('section.card-detail button')]
    .filter((node) => node.closest('section.card-comments') === null)
    .map((node) => node.textContent ?? '');
}
```

Append to `tests/support/panel.ts`:

```ts
export function commentSection(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section.card-comments');
}

export function commentButtons(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLButtonElement>('section.card-comments button')].map(
    (node) => node.textContent ?? '',
  );
}

export function commentButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [
    ...root.querySelectorAll<HTMLButtonElement>('section.card-comments button'),
  ].find((node) => node.textContent === label);
  if (!found) {
    throw new Error(`comment button missing: ${label}`);
  }
  return found;
}

export function commentField(
  root: HTMLElement,
  label: string,
): HTMLInputElement | HTMLTextAreaElement {
  for (const field of root.querySelectorAll('section.card-comments label.oc-sdk-field')) {
    if (field.querySelector('.oc-sdk-field-label')?.textContent === label) {
      const input = field.querySelector<HTMLInputElement | HTMLTextAreaElement>('.oc-sdk-input');
      if (input) {
        return input;
      }
    }
  }
  throw new Error(`comment field missing: ${label}`);
}

// Joins CSS declaration blocks for every rule whose comma-separated selector list includes `selector`.
export function declarationsOf(css: string, selector: string): string {
  const bodies: string[] = [];
  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = (rule[1] ?? '').split(',').map((part) => part.trim());
    if (selectors.includes(selector)) {
      bodies.push(rule[2] ?? '');
    }
  }
  return bodies.join('\n');
}
```

- [ ] **Step 4: Run** `bun test`. Expected: PASS (`tests/support/*` helpers keep every existing test green; `bun run typecheck` waits for Group 4 when `BoardHandlers` gains the two new methods).

---

## Group 4: Comment and label commands

### Task 4.1: Command tests (red)

**Files:**
- Create: `tests/commentCommand.test.ts`

**Interfaces:**
- Consumes: `createBoardReady` (`src/ui/boardReady.ts`), `boardOf`, `boardWithLabel`, `counterDeps`, `deferred`, `fakeHost`, `rendererSpy`, `seedCard` (`tests/support/host.ts`).
- Produces: tests for every scenario under `Comment and label commands`.

- [ ] **Step 1: Create `tests/commentCommand.test.ts`**

```ts
import { describe, expect, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES, type JsonValue } from '@openchamber/sdk';
import {
  addComment,
  type BoardState,
  setUserLabel,
} from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { settle } from './support/dom.ts';
import {
  boardOf,
  boardWithLabel,
  counterDeps,
  deferred,
  type FakeHost,
  fakeHost,
  rendererSpy,
  seedCard,
} from './support/host.ts';

const COMMENT_ISO = '2026-12-04T05:00:00.000Z';

function deps() {
  return { ...counterDeps(), nowIso: () => COMMENT_ISO };
}

async function mount(board: BoardState, hostDeps = deps()) {
  const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(board)]]));
  const spy = rendererSpy();
  const ready = createBoardReady(spy.renderer, hostDeps);
  await ready(fake.host);
  return { fake, spy, ready };
}

function storedBoard(fake: FakeHost): BoardState {
  return deserializeBoardState(fake.store.get(BOARD_STORAGE_KEY));
}

describe('comment and label commands', () => {
  test('onAddComment writes once on kanban-flow.board and resolves next board', async () => {
    const initial = boardWithLabel('Ann', seedCard('a', 'todo'));
    const { fake, spy } = await mount(initial);

    const next = await spy.handlers().onAddComment('a', 'Hi');

    const expected = addComment(initial, { id: 'a', text: 'Hi', nowIso: COMMENT_ISO });
    expect(next).toEqual(expected);
    expect(fake.sets).toEqual([{ key: BOARD_STORAGE_KEY, value: serializeBoardState(expected) }]);
  });

  test('onSetUserLabel trims, writes once on kanban-flow.board, and resolves next board', async () => {
    const initial = boardOf(seedCard('a', 'todo'));
    const { fake, spy } = await mount(initial);

    const next = await spy.handlers().onSetUserLabel('  Ann  ');

    const expected = setUserLabel(initial, { label: '  Ann  ' });
    expect(next).toEqual(expected);
    expect(next.userLabel).toBe('Ann');
    expect(fake.sets).toEqual([{ key: BOARD_STORAGE_KEY, value: serializeBoardState(expected) }]);
  });

  test('setting the same label again still writes once', async () => {
    const { fake, spy } = await mount(boardWithLabel('Ann', seedCard('a', 'todo')));

    const next = await spy.handlers().onSetUserLabel('Ann');

    expect(next.userLabel).toBe('Ann');
    expect(fake.setCalls).toBe(1);
    expect(fake.sets).toHaveLength(1);
  });

  const failures: Array<{
    name: string;
    initial: BoardState;
    arm: (fake: FakeHost) => void;
    run: (handlers: ReturnType<ReturnType<typeof rendererSpy>['handlers']>) => Promise<BoardState>;
    message: string;
    setCalls: number;
  }> = [
    {
      name: 'read rejection on comment',
      initial: boardWithLabel('Ann', seedCard('a', 'todo')),
      arm: (fake) => {
        fake.nextGet(() => Promise.reject(new Error('read boom')));
      },
      run: (h) => h.onAddComment('a', 'Hi'),
      message: 'read boom',
      setCalls: 0,
    },
    {
      name: 'blank comment text',
      initial: boardWithLabel('Ann', seedCard('a', 'todo')),
      arm: () => undefined,
      run: (h) => h.onAddComment('a', '   '),
      message: 'Comment text is required',
      setCalls: 0,
    },
    {
      name: 'missing card on comment',
      initial: boardWithLabel('Ann', seedCard('a', 'todo')),
      arm: () => undefined,
      run: (h) => h.onAddComment('zzz', 'Hi'),
      message: 'Card not found: zzz',
      setCalls: 0,
    },
    {
      name: 'unset userLabel on comment',
      initial: boardOf(seedCard('a', 'todo')),
      arm: () => undefined,
      run: (h) => h.onAddComment('a', 'Hi'),
      message: 'User label is not set',
      setCalls: 0,
    },
    {
      name: 'blank label on setUserLabel',
      initial: boardOf(seedCard('a', 'todo')),
      arm: () => undefined,
      run: (h) => h.onSetUserLabel('  '),
      message: 'User label is required',
      setCalls: 0,
    },
    {
      name: 'write rejection on comment',
      initial: boardWithLabel('Ann', seedCard('a', 'todo')),
      arm: (fake) => {
        fake.nextSet(() => Promise.reject(new Error('write boom')));
      },
      run: (h) => h.onAddComment('a', 'Hi'),
      message: 'write boom',
      setCalls: 1,
    },
    {
      name: 'write rejection on setUserLabel',
      initial: boardOf(seedCard('a', 'todo')),
      arm: (fake) => {
        fake.nextSet(() => Promise.reject(new Error('label write boom')));
      },
      run: (h) => h.onSetUserLabel('Ann'),
      message: 'label write boom',
      setCalls: 1,
    },
  ];

  for (const failure of failures) {
    test(`${failure.name} rejects without advancing the load token`, async () => {
      const { fake, spy, ready } = await mount(failure.initial);
      const pendingLoad = deferred<JsonValue | undefined>();
      fake.nextGet(() => pendingLoad.promise);
      const laterLoad = ready(fake.host);
      failure.arm(fake);

      await expect(failure.run(spy.handlers())).rejects.toThrow(failure.message);
      expect(fake.setCalls).toBe(failure.setCalls);

      pendingLoad.resolve(serializeBoardState(boardOf(seedCard('late', 'triage'))));
      await laterLoad;
      expect(spy.renders).toHaveLength(2);
      expect(spy.renders[1]?.tasks[0]?.id).toBe('late');
    });
  }

  test('refuses oversize comment and oversize label without writing', async () => {
    const initial = boardWithLabel('Ann', seedCard('a', 'todo'));
    const { fake, spy } = await mount(initial);
    const huge = 'x'.repeat(GUEST_STORAGE_VALUE_BYTES);
    const expectedComment = addComment(initial, { id: 'a', text: huge, nowIso: COMMENT_ISO });
    const commentBytes = new TextEncoder().encode(
      JSON.stringify(serializeBoardState(expectedComment)),
    ).length;

    await expect(spy.handlers().onAddComment('a', huge)).rejects.toThrow(
      `Board is too large for host storage: ${String(commentBytes)} bytes, limit ${String(GUEST_STORAGE_VALUE_BYTES)}`,
    );
    expect(fake.setCalls).toBe(0);

    const expectedLabel = setUserLabel(initial, { label: huge });
    const labelBytes = new TextEncoder().encode(
      JSON.stringify(serializeBoardState(expectedLabel)),
    ).length;
    await expect(spy.handlers().onSetUserLabel(huge)).rejects.toThrow(
      `Board is too large for host storage: ${String(labelBytes)} bytes, limit ${String(GUEST_STORAGE_VALUE_BYTES)}`,
    );
    expect(fake.setCalls).toBe(0);
  });

  test('an earlier load does not overwrite a succeeded comment', async () => {
    const { fake, spy, ready } = await mount(boardWithLabel('Ann', seedCard('a', 'todo')));
    const pendingLoad = deferred<JsonValue | undefined>();
    fake.nextGet(() => pendingLoad.promise);
    const earlier = ready(fake.host);

    await spy.handlers().onAddComment('a', 'Hi');
    pendingLoad.resolve(serializeBoardState(boardWithLabel('Ann', seedCard('a', 'todo'))));
    await earlier;

    expect(spy.renders).toHaveLength(1);
    expect(spy.errors).toEqual([]);
  });

  test('uses only the board storage key and never writes an event key or deletes', async () => {
    const keysDeleted: string[] = [];
    const store = new Map<string, JsonValue>([
      [BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))],
    ]);
    const fake = fakeHost(store);
    const originalDelete = fake.host.storage.delete.bind(fake.host.storage);
    fake.host.storage.delete = async (key: string) => {
      keysDeleted.push(key);
      return originalDelete(key);
    };
    const spy = rendererSpy();
    await createBoardReady(spy.renderer, deps())(fake.host);

    await spy.handlers().onSetUserLabel('Ann');
    await spy.handlers().onAddComment('a', 'Hi');

    expect(fake.getKeys.every((key) => key === BOARD_STORAGE_KEY)).toBe(true);
    expect(fake.sets.every((entry) => entry.key === BOARD_STORAGE_KEY)).toBe(true);
    expect([...store.keys()]).toEqual([BOARD_STORAGE_KEY]);
    expect(keysDeleted).toEqual([]);
  });
});

describe('comment and label queue behavior', () => {
  test('onSetUserLabel and onAddComment share the surface queue', async () => {
    const { fake, spy } = await mount(boardOf(seedCard('a', 'todo')));
    const writeGate = deferred<void>();
    fake.nextSet(() => writeGate.promise);
    const getsBefore = fake.getKeys.length;

    const labelSave = spy.handlers().onSetUserLabel('Ann');
    const commentSave = spy.handlers().onAddComment('a', 'Hi');
    await settle();

    expect(fake.getKeys.length - getsBefore).toBe(1);
    expect(fake.setCalls).toBe(1);

    writeGate.resolve();
    await labelSave;
    await commentSave;

    expect(fake.getKeys.length - getsBefore).toBe(2);
    const board = storedBoard(fake);
    expect(board.userLabel).toBe('Ann');
    expect(board.tasks[0]?.comments).toEqual([
      { author: 'Ann', authorKind: 'human', text: 'Hi', createdAtIso: COMMENT_ISO },
    ]);
  });

  test('a rejected comment does not stop a queued label command', async () => {
    const { fake, spy } = await mount(boardWithLabel('Ann', seedCard('a', 'todo')));
    const firstRead = deferred<JsonValue | undefined>();
    fake.nextGet(() => firstRead.promise);

    const bad = spy.handlers().onAddComment('a', ' ');
    const good = spy.handlers().onSetUserLabel('Bob');
    await settle();

    firstRead.resolve(serializeBoardState(boardWithLabel('Ann', seedCard('a', 'todo'))));
    await expect(bad).rejects.toThrow('Comment text is required');
    await good;

    expect(storedBoard(fake).userLabel).toBe('Bob');
    expect(fake.sets).toHaveLength(1);
  });

  test('re-reads storage so deleted card fails and stored userLabel is used', async () => {
    const { fake, spy } = await mount(boardWithLabel('A', seedCard('a', 'todo')));
    fake.store.set(BOARD_STORAGE_KEY, serializeBoardState(boardWithLabel('B', seedCard('a', 'todo'))));

    const next = await spy.handlers().onAddComment('a', 'Hi');
    expect(next.tasks[0]?.comments?.[0]?.author).toBe('B');

    fake.store.set(BOARD_STORAGE_KEY, serializeBoardState(boardWithLabel('B', seedCard('b', 'todo'))));
    await expect(spy.handlers().onAddComment('a', 'Gone')).rejects.toThrow('Card not found: a');
    expect(fake.setCalls).toBe(1);
  });
});

describe('comment command source and multi-surface behavior', () => {
  test('one saveBoard site in boardReady.ts and no storage calls in renderers', async () => {
    const ready = await Bun.file('src/ui/boardReady.ts').text();
    expect(ready.split('saveBoard(').length - 1).toBe(1);
    expect(ready).not.toContain('randomUUID');
    expect(ready).not.toContain('toISOString');

    for (const path of ['src/panel.ts', 'src/page.ts', 'src/ui/surfaceRenderer.ts']) {
      const source = await Bun.file(path).text();
      for (const word of ['saveBoard', '.get(', '.set(', '.delete(']) {
        expect(source).not.toContain(word);
      }
    }
  });

  test('both surfaces share storage sequentially and overlapping commands let last write win', async () => {
    const store = new Map<string, JsonValue>([
      [BOARD_STORAGE_KEY, serializeBoardState(boardWithLabel('Ann', seedCard('a', 'todo')))],
    ]);
    const panelHost = fakeHost(store);
    const pageHost = fakeHost(store);
    const panelSpy = rendererSpy();
    const pageSpy = rendererSpy();
    await createBoardReady(panelSpy.renderer, deps())(panelHost.host);
    await createBoardReady(pageSpy.renderer, deps())(pageHost.host);

    await panelSpy.handlers().onAddComment('a', 'From panel');
    await pageSpy.handlers().onAddComment('a', 'From page');

    expect(panelHost.setCalls + pageHost.setCalls).toBe(2);
    expect(storedBoard(pageHost).tasks[0]?.comments?.map((item) => item.text)).toEqual([
      'From panel',
      'From page',
    ]);

    const initial = serializeBoardState(boardWithLabel('Ann', seedCard('a', 'todo')));
    store.set(BOARD_STORAGE_KEY, initial);
    const panelRead = deferred<JsonValue | undefined>();
    const pageRead = deferred<JsonValue | undefined>();
    panelHost.nextGet(() => panelRead.promise);
    pageHost.nextGet(() => pageRead.promise);

    const commentRun = panelSpy.handlers().onAddComment('a', 'Race');
    const labelRun = pageSpy.handlers().onSetUserLabel('Bob');
    await settle();
    panelRead.resolve(initial);
    await commentRun;
    pageRead.resolve(initial);
    await labelRun;

    const finalBoard = deserializeBoardState(store.get(BOARD_STORAGE_KEY));
    expect(finalBoard.userLabel).toBe('Bob');
    expect(finalBoard.tasks[0]?.comments).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run** `bun test tests/commentCommand.test.ts`. Expected: FAIL on behavioral tests (`onAddComment is not a function`, `onSetUserLabel is not a function`); the source-reading regression guard passes.

### Task 4.2: Command code (green)

**Files:**
- Modify: `src/ui/surfaceRenderer.ts`
- Modify: `src/ui/boardReady.ts`

**Interfaces:**
- Produces: `BoardHandlers.onAddComment`, `BoardHandlers.onSetUserLabel`, and implementations inside `createBoardReady` sharing `applyAndSave`.

- [ ] **Step 1: Add methods to `BoardHandlers` in `src/ui/surfaceRenderer.ts`**

```ts
export interface BoardHandlers {
  onCreateCard(columnId: ColumnId, title: string): Promise<BoardState>;
  onUpdateCard(cardId: string, input: CardEditInput): Promise<BoardState>;
  onMoveCard(cardId: string, columnId: ColumnId): Promise<BoardState>;
  onAddComment(cardId: string, text: string): Promise<BoardState>;
  onSetUserLabel(label: string): Promise<BoardState>;
  onOpenUrl(url: string): Promise<void>;
}
```

- [ ] **Step 2: Update `src/ui/boardReady.ts`**

Update import:
```ts
import {
  addComment,
  type BoardState,
  createCard,
  moveCard,
  setUserLabel,
  updateCard,
} from '../domain/index.ts';
```

Add `onAddComment` and `onSetUserLabel` inside `handlers` right after `onMoveCard`:
```ts
    onAddComment: (cardId, text) =>
      applyAndSave((board) => addComment(board, { id: cardId, text, nowIso: deps.nowIso() })),
    onSetUserLabel: (label) => applyAndSave((board) => setUserLabel(board, { label })),
```

- [ ] **Step 3: Run** `bun test tests/commentCommand.test.ts`. Expected: PASS.

---

## Group 5: Comment feed, composer, drafts, and styles

### Task 5.1: Comment UI, draft, and CSS tests (red)

**Files:**
- Create: `tests/commentPanel.test.ts`

**Interfaces:**
- Consumes: `SurfaceRenderer`, `type BoardHandlers` (`src/ui/surfaceRenderer.ts`), `boardOf`, `boardWithLabel`, `counterDeps`, `deferred`, `fakeHost`, `seedCard` (`tests/support/host.ts`), `cardNode`, `columnNode`, `commentButton`, `commentButtons`, `commentField`, `commentSection`, `declarationsOf`, `dragEvent`, `dragStub`, `movePrompt`, `mountBoard`, `panel`, `panelButton`, `panelButtons`, `panelField`, `setField` (`tests/support/panel.ts`).
- Produces: full test suite for `Comment feed and composer UI`, `Comment drafts and paint-time reset`, `Comment styles`, `board-columns` `No controls`, `card-editing` `Panel follows loads`, and `card-move` `Comment and label results keep the prompt`.

- [ ] **Step 1: Create `tests/commentPanel.test.ts`**

```ts
import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES } from '@openchamber/sdk';
import {
  type BoardState,
  type CardComment,
  createEmptyBoard,
} from '../src/domain/index.ts';
import { BOARD_STORAGE_KEY, deserializeBoardState, serializeBoardState } from '../src/store/index.ts';
import { type BoardHandlers, SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { inputEvent, installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import {
  boardOf,
  boardWithLabel,
  counterDeps,
  type Deferred,
  deferred,
  fakeHost,
  seedCard,
} from './support/host.ts';
import {
  cardNode,
  columnNode,
  commentButton,
  commentButtons,
  commentField,
  commentSection,
  declarationsOf,
  dragEvent,
  dragStub,
  mountBoard,
  movePrompt,
  panel,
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
  readonly commentCalls: Array<{ cardId: string; text: string }>;
  readonly labelCalls: string[];
  readonly commentGates: Array<Deferred<BoardState>>;
  readonly labelGates: Array<Deferred<BoardState>>;
  readonly createGates: Array<Deferred<BoardState>>;
  readonly editGates: Array<Deferred<BoardState>>;
  readonly moveGates: Array<Deferred<BoardState>>;
}

function setup(board: BoardState): Harness {
  const root = rootWithId();
  const renderer = new SurfaceRenderer(root);
  const commentCalls: Harness['commentCalls'] = [];
  const labelCalls: string[] = [];
  const commentGates: Harness['commentGates'] = [];
  const labelGates: Harness['labelGates'] = [];
  const createGates: Harness['createGates'] = [];
  const editGates: Harness['editGates'] = [];
  const moveGates: Harness['moveGates'] = [];
  const hold = (gates: Array<Deferred<BoardState>>): Promise<BoardState> => {
    const gate = deferred<BoardState>();
    gates.push(gate);
    return gate.promise;
  };
  const handlers: BoardHandlers = {
    ...UNUSED_HANDLERS,
    onCreateCard: () => hold(createGates),
    onUpdateCard: () => hold(editGates),
    onMoveCard: () => hold(moveGates),
    onAddComment: (cardId, text) => {
      commentCalls.push({ cardId, text });
      return hold(commentGates);
    },
    onSetUserLabel: (label) => {
      labelCalls.push(label);
      return hold(labelGates);
    },
  };
  renderer.renderBoard(board, handlers);
  return {
    root,
    renderer,
    handlers,
    commentCalls,
    labelCalls,
    commentGates,
    labelGates,
    createGates,
    editGates,
    moveGates,
  };
}

function gateAt(gates: Array<Deferred<BoardState>>, index: number): Deferred<BoardState> {
  const gate = gates[index];
  if (gate === undefined) {
    throw new Error(`gate ${String(index)} missing`);
  }
  return gate;
}

function isLoading(button: HTMLButtonElement): boolean {
  return button.getAttribute('data-loading') === 'true';
}

describe('comment feed layout and plain text rendering', () => {
  test('empty board paints only the eight plus buttons and no comment control', () => {
    const h = setup(createEmptyBoard());

    expect([...h.root.querySelectorAll('button')].map((node) => node.textContent)).toEqual(
      Array.from({ length: 8 }, () => '+'),
    );
    expect(commentSection(h.root)).toBeNull();
    expect(h.root.textContent?.toLowerCase().includes('comment')).toBe(false);
  });

  test('section appears after card-detail-move with empty state and Comment textarea rows=3', () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo')));

    cardNode(h.root, 'a').click();

    const detail = panel(h.root);
    const children = [...(detail?.children ?? [])].map((node) => node.className);
    expect(children).toEqual([
      'card-detail-title',
      'card-detail-priority',
      'card-detail-description',
      'card-detail-actions',
      'card-detail-move',
      'card-comments',
    ]);
    const commentsEl = commentSection(h.root);
    expect([...(commentsEl?.children ?? [])].map((node) => node.className)).toEqual([
      'card-comments-title',
      'card-comment-list',
      'card-comment-as',
      'card-comment-compose',
    ]);
    expect(
      [...(commentsEl?.querySelector('.card-comment-compose')?.children ?? [])].map(
        (node) => node.className,
      ),
    ).toEqual(['oc-sdk-field', 'card-comment-actions']);
    expect(commentsEl?.querySelector('.card-comments-title')?.textContent).toBe('Comments 0');
    expect(commentsEl?.querySelector('.card-comment-list .card-comment-empty')?.textContent).toBe(
      'No comments yet',
    );
    const field = commentField(h.root, 'Comment');
    expect(field.tagName).toBe('TEXTAREA');
    expect(Number((field as HTMLTextAreaElement).rows)).toBe(3);
  });

  test('renders comments in order with plain-text escaping and ISO time element without authorKind', () => {
    const comments: CardComment[] = [
      { author: 'Ann', authorKind: 'human', text: '<b>x</b>', createdAtIso: 'T1' },
      { author: '<i>Bob</i>', authorKind: 'human', text: 'second', createdAtIso: 'T2' },
    ];
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo', 'Title a', comments)));

    cardNode(h.root, 'a').click();

    const section = commentSection(h.root);
    expect(section?.querySelector('.card-comments-title')?.textContent).toBe('Comments 2');
    const items = [...(section?.querySelectorAll('.card-comment') ?? [])];
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelector('.card-comment-author')?.textContent).toBe('Ann');
    const time0 = items[0]?.querySelector('time.card-comment-time');
    expect(time0?.getAttribute('datetime')).toBe('T1');
    expect(time0?.textContent).toBe('T1');
    expect(items[0]?.querySelector('.card-comment-text')?.textContent).toBe('<b>x</b>');
    expect(items[0]?.querySelector('b')).toBeNull();

    expect(items[1]?.querySelector('.card-comment-author')?.textContent).toBe('<i>Bob</i>');
    expect(items[1]?.querySelector('i')).toBeNull();
    expect(items[1]?.querySelector('.card-comment-text')?.textContent).toBe('second');
    expect(section?.textContent).not.toContain('human');
  });
});

describe('name form, composer, and errors', () => {
  test('unset label shows name form without Cancel, shows domain error, then transitions to composer', async () => {
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))]]),
    );
    const { root } = await mountBoard(fake, counterDeps());

    cardNode(root, 'a').click();

    expect([...(commentSection(root)?.children ?? [])].map((node) => node.className)).toEqual([
      'card-comments-title',
      'card-comment-list',
      'card-comment-name',
    ]);
    expect(commentButtons(root)).toEqual(['Save name']);
    expect(() => commentField(root, 'Comment')).toThrow();
    expect(commentField(root, 'Your name').value).toBe('');

    const nameFieldBefore = commentField(root, 'Your name');
    setField(nameFieldBefore, '   ');
    expect(commentField(root, 'Your name')).toBe(nameFieldBefore);
    commentButton(root, 'Save name').click();
    await settle();
    expect(
      [...(commentSection(root)?.querySelector('.card-comment-name')?.children ?? [])].map(
        (node) => node.className,
      ),
    ).toEqual(['oc-sdk-field', 'card-comment-name-error', 'card-comment-name-actions']);
    expect(commentSection(root)?.querySelector('div.card-comment-name-error')?.textContent).toBe(
      'User label is required',
    );
    expect(fake.setCalls).toBe(0);

    setField(commentField(root, 'Your name'), 'Ann');
    commentButton(root, 'Save name').click();
    await settle();

    expect(fake.setCalls).toBe(1);
    expect(commentSection(root)?.querySelector('span.card-comment-as-text')?.textContent).toBe(
      'Commenting as Ann',
    );
    expect(commentButtons(root)).toEqual(['Change name', 'Send']);
    expect(commentField(root, 'Comment').value).toBe('');
  });

  test('name save shows busy state and handles Error and non-Error rejections', async () => {
    for (const testCase of [
      { reason: new Error('boom'), expected: 'boom' },
      { reason: 7, expected: '7' },
    ]) {
      const h = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
      cardNode(h.root, 'a').click();
      commentButton(h.root, 'Change name').click();
      setField(commentField(h.root, 'Your name'), 'Bob');

      commentButton(h.root, 'Save name').click();
      commentButton(h.root, 'Save name').click();

      expect(h.labelCalls).toEqual(['Bob']);
      expect(commentField(h.root, 'Your name').disabled).toBe(true);
      expect(isLoading(commentButton(h.root, 'Save name'))).toBe(true);
      expect(commentButton(h.root, 'Cancel').disabled).toBe(true);

      gateAt(h.labelGates, 0).reject(testCase.reason);
      await settle();

      expect(commentSection(h.root)?.querySelector('div.card-comment-name-error')?.textContent).toBe(
        testCase.expected,
      );
      expect(commentField(h.root, 'Your name').value).toBe('Bob');
      expect(isLoading(commentButton(h.root, 'Save name'))).toBe(false);
    }
  });

  test('send comment disables controls while busy, clears draft on resolve, and shows errors on reject', async () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(h.root, 'a').click();
    const commentFieldBefore = commentField(h.root, 'Comment');
    setField(commentFieldBefore, 'Hi');
    expect(commentField(h.root, 'Comment')).toBe(commentFieldBefore);

    commentButton(h.root, 'Send').click();
    commentButton(h.root, 'Send').click();

    expect(h.commentCalls).toEqual([{ cardId: 'a', text: 'Hi' }]);
    expect(isLoading(commentButton(h.root, 'Send'))).toBe(true);
    expect(commentField(h.root, 'Comment').disabled).toBe(true);
    expect(commentButton(h.root, 'Change name').disabled).toBe(true);

    const nextBoard = boardWithLabel(
      'Ann',
      seedCard('a', 'todo', 'a', [
        { author: 'Ann', authorKind: 'human', text: 'Hi', createdAtIso: 'T1' },
      ]),
    );
    gateAt(h.commentGates, 0).resolve(nextBoard);
    await settle();

    expect(commentField(h.root, 'Comment').value).toBe('');
    expect(isLoading(commentButton(h.root, 'Send'))).toBe(false);
    expect(commentSection(h.root)?.querySelector('.card-comment-text')?.textContent).toBe('Hi');

    for (const testCase of [
      { reason: new Error('boom'), expected: 'boom' },
      { reason: 7, expected: '7' },
    ]) {
      const rejectHarness = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
      cardNode(rejectHarness.root, 'a').click();
      setField(commentField(rejectHarness.root, 'Comment'), 'Draft text');
      commentButton(rejectHarness.root, 'Send').click();
      gateAt(rejectHarness.commentGates, 0).reject(testCase.reason);
      await settle();

      expect(
        commentSection(rejectHarness.root)?.querySelector('div.card-comment-error')?.textContent,
      ).toBe(testCase.expected);
      expect(commentField(rejectHarness.root, 'Comment').value).toBe('Draft text');
      expect(isLoading(commentButton(rejectHarness.root, 'Send'))).toBe(false);
    }
  });

  test('blank comment draft, stale card/label errors, and oversize board show domain errors in UI', async () => {
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardWithLabel('Ann', seedCard('a', 'todo')))]]),
    );
    const { root } = await mountBoard(fake, counterDeps());
    cardNode(root, 'a').click();

    setField(commentField(root, 'Comment'), '   ');
    commentButton(root, 'Send').click();
    await settle();
    expect(
      [...(commentSection(root)?.querySelector('.card-comment-compose')?.children ?? [])].map(
        (node) => node.className,
      ),
    ).toEqual(['oc-sdk-field', 'card-comment-error', 'card-comment-actions']);
    expect(commentSection(root)?.querySelector('div.card-comment-error')?.textContent).toBe(
      'Comment text is required',
    );
    expect(isLoading(commentButton(root, 'Send'))).toBe(false);
    expect(fake.setCalls).toBe(0);

    fake.store.set(BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo'))));
    setField(commentField(root, 'Comment'), 'Keep me');
    commentButton(root, 'Send').click();
    await settle();
    expect(commentSection(root)?.querySelector('div.card-comment-error')?.textContent).toBe(
      'User label is not set',
    );
    expect(isLoading(commentButton(root, 'Send'))).toBe(false);
    expect(commentField(root, 'Comment').value).toBe('Keep me');

    fake.store.set(BOARD_STORAGE_KEY, serializeBoardState(boardWithLabel('Ann', seedCard('b', 'todo'))));
    commentButton(root, 'Send').click();
    await settle();
    expect(commentSection(root)?.querySelector('div.card-comment-error')?.textContent).toBe(
      'Card not found: a',
    );
    expect(isLoading(commentButton(root, 'Send'))).toBe(false);
    expect(commentField(root, 'Comment').value).toBe('Keep me');

    fake.store.set(BOARD_STORAGE_KEY, serializeBoardState(boardWithLabel('Ann', seedCard('a', 'todo'))));
    setField(commentField(root, 'Comment'), 'z'.repeat(GUEST_STORAGE_VALUE_BYTES));
    commentButton(root, 'Send').click();
    await settle();
    expect(commentSection(root)?.querySelector('div.card-comment-error')?.textContent).toMatch(
      new RegExp(
        `^Board is too large for host storage: \\d+ bytes, limit ${String(GUEST_STORAGE_VALUE_BYTES)}$`,
      ),
    );
    expect(fake.setCalls).toBe(0);
    expect(isLoading(commentButton(root, 'Send'))).toBe(false);
  });

  test('gone panel still repaints on resolve, and reopening before settle is not busy', async () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(h.root, 'a').click();
    setField(commentField(h.root, 'Comment'), 'Hello');
    commentButton(h.root, 'Send').click();
    panelButton(h.root, 'Close').click();

    cardNode(h.root, 'a').click();
    expect(isLoading(commentButton(h.root, 'Send'))).toBe(false);

    panelButton(h.root, 'Close').click();
    gateAt(h.commentGates, 0).resolve(
      boardWithLabel(
        'Ann',
        seedCard('a', 'todo', 'a', [
          { author: 'Ann', authorKind: 'human', text: 'Hello', createdAtIso: 'T1' },
        ]),
      ),
    );
    await settle();

    expect(panel(h.root)).toBeNull();
    cardNode(h.root, 'a').click();
    expect(commentSection(h.root)?.querySelector('.card-comment-text')?.textContent).toBe('Hello');
    expect(commentSection(h.root)?.querySelector('div.card-comment-error')).toBeNull();
    expect(commentField(h.root, 'Comment').value).toBe('');
  });

  test('stale caption writes stored label and refreshes caption on resolve', async () => {
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardWithLabel('A', seedCard('a', 'todo')))]]),
    );
    const { root } = await mountBoard(fake, counterDeps());
    cardNode(root, 'a').click();
    expect(commentSection(root)?.querySelector('.card-comment-as-text')?.textContent).toBe(
      'Commenting as A',
    );

    fake.store.set(BOARD_STORAGE_KEY, serializeBoardState(boardWithLabel('B', seedCard('a', 'todo'))));
    setField(commentField(root, 'Comment'), 'Hi');
    commentButton(root, 'Send').click();
    await settle();

    expect(commentSection(root)?.querySelector('.card-comment-author')?.textContent).toBe('B');
    expect(commentSection(root)?.querySelector('.card-comment-as-text')?.textContent).toBe(
      'Commenting as B',
    );
  });

  test('Change name, Cancel, and Save name update composer without changing past comment authors', async () => {
    const fake = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(
            boardWithLabel(
              'Ann',
              seedCard('a', 'todo', 'a', [
                { author: 'Ann', authorKind: 'human', text: 'Old', createdAtIso: 'T0' },
              ]),
            ),
          ),
        ],
      ]),
    );
    const { root } = await mountBoard(fake, counterDeps());
    cardNode(root, 'a').click();

    commentButton(root, 'Change name').click();
    expect(commentField(root, 'Your name').value).toBe('Ann');
    expect(commentButtons(root)).toEqual(['Save name', 'Cancel']);

    setField(commentField(root, 'Your name'), 'Temporary');
    commentButton(root, 'Cancel').click();
    expect(commentSection(root)?.querySelector('.card-comment-as-text')?.textContent).toBe(
      'Commenting as Ann',
    );
    expect(commentSection(root)?.querySelector('div.card-comment-name-error')).toBeNull();

    commentButton(root, 'Change name').click();
    setField(commentField(root, 'Your name'), 'Bob');
    commentButton(root, 'Save name').click();
    await settle();

    expect(commentSection(root)?.querySelector('.card-comment-as-text')?.textContent).toBe(
      'Commenting as Bob',
    );
    expect(commentSection(root)?.querySelector('.card-comment-author')?.textContent).toBe('Ann');
  });
});

describe('cross-pane behavior, drafts, and reset rules', () => {
  test('Edit during busy Send or Save name preserves edit draft and shows comment/name errors after Cancel', async () => {
    const h1 = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(h1.root, 'a').click();
    setField(commentField(h1.root, 'Comment'), 'Hi');
    commentButton(h1.root, 'Send').click();
    panelButton(h1.root, 'Edit').click();
    expect(panelButtons(h1.root)).toEqual(['Save', 'Cancel']);
    expect(commentSection(h1.root)).toBeNull();

    gateAt(h1.commentGates, 0).reject(new Error('send fail'));
    await settle();
    expect(panelButtons(h1.root)).toEqual(['Save', 'Cancel']);
    panelButton(h1.root, 'Cancel').click();
    expect(commentSection(h1.root)?.querySelector('div.card-comment-error')?.textContent).toBe(
      'send fail',
    );

    const h2 = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(h2.root, 'a').click();
    setField(commentField(h2.root, 'Comment'), 'Hi');
    commentButton(h2.root, 'Send').click();
    panelButton(h2.root, 'Edit').click();
    setField(panelField(h2.root, 'Title'), 'Draft');
    gateAt(h2.commentGates, 0).resolve(
      boardWithLabel(
        'Ann',
        seedCard('a', 'todo', 'a', [
          { author: 'Ann', authorKind: 'human', text: 'Hi', createdAtIso: 'T1' },
        ]),
      ),
    );
    await settle();
    expect(panelField(h2.root, 'Title').value).toBe('Draft');
    panelButton(h2.root, 'Cancel').click();
    expect(commentSection(h2.root)?.querySelector('.card-comment-text')?.textContent).toBe('Hi');

    const h3 = setup(boardOf(seedCard('a', 'todo')));
    cardNode(h3.root, 'a').click();
    setField(commentField(h3.root, 'Your name'), 'Bob');
    commentButton(h3.root, 'Save name').click();
    panelButton(h3.root, 'Edit').click();
    expect(panelButtons(h3.root)).toEqual(['Save', 'Cancel']);
    gateAt(h3.labelGates, 0).reject(new Error('name fail'));
    await settle();
    panelButton(h3.root, 'Cancel').click();
    expect(commentSection(h3.root)?.querySelector('div.card-comment-name-error')?.textContent).toBe(
      'name fail',
    );
  });

  test('Edit clears only detail.error and keeps commentError and nameError across edit mode', async () => {
    // Pass 1: preserve commentError in composer across Edit -> Save fail -> Cancel -> Edit -> Cancel.
    const hComment = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(hComment.root, 'a').click();
    commentButton(hComment.root, 'Send').click();
    gateAt(hComment.commentGates, 0).reject(new Error('Comment text is required'));
    await settle();

    panelButton(hComment.root, 'Edit').click();
    setField(panelField(hComment.root, 'Title'), '');
    panelButton(hComment.root, 'Save').click();
    gateAt(hComment.editGates, 0).reject(new Error('Card title is required'));
    await settle();
    expect(panel(hComment.root)?.querySelector('.card-detail-error')?.textContent).toBe(
      'Card title is required',
    );

    panelButton(hComment.root, 'Cancel').click();
    expect(commentSection(hComment.root)?.querySelector('div.card-comment-error')?.textContent).toBe(
      'Comment text is required',
    );
    panelButton(hComment.root, 'Edit').click();
    expect(panel(hComment.root)?.querySelector('.card-detail-error')).toBeNull();
    panelButton(hComment.root, 'Cancel').click();
    expect(commentSection(hComment.root)?.querySelector('div.card-comment-error')?.textContent).toBe(
      'Comment text is required',
    );

    // Pass 2: preserve nameError in name form across Edit -> Cancel.
    const hName = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(hName.root, 'a').click();
    commentButton(hName.root, 'Change name').click();
    setField(commentField(hName.root, 'Your name'), '  ');
    commentButton(hName.root, 'Save name').click();
    gateAt(hName.labelGates, 0).reject(new Error('User label is required'));
    await settle();

    panelButton(hName.root, 'Edit').click();
    setField(panelField(hName.root, 'Title'), '');
    panelButton(hName.root, 'Save').click();
    gateAt(hName.editGates, 0).reject(new Error('Card title is required'));
    await settle();

    panelButton(hName.root, 'Cancel').click();
    expect(
      commentSection(hName.root)?.querySelector('div.card-comment-name-error')?.textContent,
    ).toBe('User label is required');
    panelButton(hName.root, 'Edit').click();
    expect(panel(hName.root)?.querySelector('.card-detail-error')).toBeNull();
    panelButton(hName.root, 'Cancel').click();
    expect(
      commentSection(hName.root)?.querySelector('div.card-comment-name-error')?.textContent,
    ).toBe('User label is required');
  });

  test('busy Send does not block create form, Edit, Close, Move to, drag, and keeps form + prompt on resolve', async () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo'), seedCard('b', 'todo')));
    columnNode(h.root, 'todo').querySelector<HTMLButtonElement>('.board-column-header button')?.click();
    const formInput = h.root.querySelector<HTMLInputElement>('.board-card-form input');
    if (formInput === null) {
      throw new Error('form input missing');
    }
    formInput.value = 'new';
    formInput.dispatchEvent(inputEvent());
    cardNode(h.root, 'a').click();
    panelButton(h.root, 'Move to Done').click();
    setField(commentField(h.root, 'Comment'), 'Hi');

    commentButton(h.root, 'Send').click();

    expect(
      [...h.root.querySelectorAll<HTMLButtonElement>('.board-card-form button')].every(
        (node) => !node.disabled,
      ),
    ).toBe(true);
    expect(panelButton(h.root, 'Edit').disabled).toBe(false);
    expect(panelButton(h.root, 'Close').disabled).toBe(false);
    expect(panelButton(h.root, 'Move to Ready').disabled).toBe(false);

    const stub = dragStub();
    cardNode(h.root, 'b').dispatchEvent(dragEvent('dragstart', stub));
    const overEvent = dragEvent('dragover', stub);
    columnNode(h.root, 'ready').dispatchEvent(overEvent);
    expect(overEvent.defaultPrevented).toBe(true);

    gateAt(h.commentGates, 0).resolve(
      boardWithLabel(
        'Ann',
        seedCard('a', 'todo', 'a', [
          { author: 'Ann', authorKind: 'human', text: 'Hi', createdAtIso: 'T1' },
        ]),
        seedCard('b', 'todo'),
      ),
    );
    await settle();

    expect(h.root.querySelector<HTMLInputElement>('.board-card-form input')?.value).toBe('new');
    expect(movePrompt(h.root)?.querySelector('.card-move-text')?.textContent).toBe('Move "a" to Done?');

    commentButton(h.root, 'Change name').click();
    setField(commentField(h.root, 'Your name'), 'Bob');
    commentButton(h.root, 'Save name').click();
    gateAt(h.labelGates, 0).resolve(boardWithLabel('Bob', seedCard('a', 'todo'), seedCard('b', 'todo')));
    await settle();

    expect(movePrompt(h.root)?.querySelector('.card-move-text')?.textContent).toBe('Move "a" to Done?');
  });

  test('card press holds panel for drafts/busy/editing and switches when empty or only error', async () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo'), seedCard('b', 'todo')));
    cardNode(h.root, 'a').click();

    // Whitespace draft holds panel.
    setField(commentField(h.root, 'Comment'), '   ');
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');

    // Empty comment draft + error alone does not hold panel.
    setField(commentField(h.root, 'Comment'), '');
    commentButton(h.root, 'Send').click();
    gateAt(h.commentGates, 0).reject(new Error('err'));
    await settle();
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('b');

    // Busy Send with prior commentError: Close drops draft, error, and busy flag.
    cardNode(h.root, 'a').click();
    setField(commentField(h.root, 'Comment'), 'ErrDraft');
    commentButton(h.root, 'Send').click();
    gateAt(h.commentGates, 1).reject(new Error('send err'));
    await settle();
    expect(commentSection(h.root)?.querySelector('div.card-comment-error')?.textContent).toBe(
      'send err',
    );
    commentButton(h.root, 'Send').click();
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');

    panelButton(h.root, 'Close').click();
    cardNode(h.root, 'a').click();
    expect(commentField(h.root, 'Comment').value).toBe('');
    expect(commentSection(h.root)?.querySelector('div.card-comment-error')).toBeNull();
    expect(isLoading(commentButton(h.root, 'Send'))).toBe(false);

    // nameEditing with nameDraft, nameError, and busy Save name: Close drops all of them.
    commentButton(h.root, 'Change name').click();
    setField(commentField(h.root, 'Your name'), '');
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');

    setField(commentField(h.root, 'Your name'), 'Tmp');
    commentButton(h.root, 'Save name').click();
    gateAt(h.labelGates, 0).reject(new Error('name err'));
    await settle();
    expect(commentSection(h.root)?.querySelector('div.card-comment-name-error')?.textContent).toBe(
      'name err',
    );
    commentButton(h.root, 'Save name').click();
    // nameBusy holds panel on card press until Close drops all drafts, errors, and busy flags.
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');
    panelButton(h.root, 'Close').click();

    cardNode(h.root, 'a').click();
    expect(commentButtons(h.root)).toEqual(['Change name', 'Send']);
    expect(commentSection(h.root)?.querySelector('div.card-comment-name-error')).toBeNull();
    expect(isLoading(commentButton(h.root, 'Send'))).toBe(false);

    // Unset userLabel: empty nameDraft switches on card press; non-empty nameDraft holds panel.
    const hUnset = setup(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo')));
    cardNode(hUnset.root, 'a').click();
    cardNode(hUnset.root, 'b').click();
    expect(panel(hUnset.root)?.getAttribute('data-card-id')).toBe('b');

    setField(commentField(hUnset.root, 'Your name'), 'Bo');
    cardNode(hUnset.root, 'a').click();
    expect(panel(hUnset.root)?.getAttribute('data-card-id')).toBe('b');

    // nameBusy on unset label also holds panel on card press.
    commentButton(hUnset.root, 'Save name').click();
    cardNode(hUnset.root, 'a').click();
    expect(panel(hUnset.root)?.getAttribute('data-card-id')).toBe('b');
  });

  test('renderBoard preserves commentBusy, commentError, nameEditing, nameError, and shown nameDraft', async () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(h.root, 'a').click();
    setField(commentField(h.root, 'Comment'), 'Draft');
    commentButton(h.root, 'Send').click();
    h.renderer.renderBoard(boardWithLabel('Ann', seedCard('a', 'todo', 'Updated title')), h.handlers);
    expect(panel(h.root)?.querySelector('.card-detail-title')?.textContent).toBe('Updated title');
    expect(isLoading(commentButton(h.root, 'Send'))).toBe(true);
    expect(commentField(h.root, 'Comment').value).toBe('Draft');

    const hErr = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(hErr.root, 'a').click();
    commentButton(hErr.root, 'Send').click();
    gateAt(hErr.commentGates, 0).reject(new Error('keep error'));
    await settle();
    hErr.renderer.renderBoard(boardWithLabel('Ann', seedCard('a', 'todo', 'Renamed')), hErr.handlers);
    expect(panel(hErr.root)?.querySelector('.card-detail-title')?.textContent).toBe('Renamed');
    expect(commentSection(hErr.root)?.querySelector('div.card-comment-error')?.textContent).toBe(
      'keep error',
    );

    const hName = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(hName.root, 'a').click();
    commentButton(hName.root, 'Change name').click();
    setField(commentField(hName.root, 'Your name'), 'Bob');
    commentButton(hName.root, 'Save name').click();
    gateAt(hName.labelGates, 0).reject(new Error('keep name error'));
    await settle();
    hName.renderer.renderBoard(boardWithLabel('Ann', seedCard('a', 'todo', 'Renamed')), hName.handlers);
    expect(panel(hName.root)?.querySelector('.card-detail-title')?.textContent).toBe('Renamed');
    expect(commentButtons(hName.root)).toEqual(['Save name', 'Cancel']);
    expect(commentField(hName.root, 'Your name').value).toBe('Bob');
    expect(commentSection(hName.root)?.querySelector('div.card-comment-name-error')?.textContent).toBe(
      'keep name error',
    );
  });

  test('hidden comment draft when userLabel is removed holds panel and returns after Save name', async () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo'), seedCard('b', 'todo')));
    cardNode(h.root, 'a').click();
    setField(commentField(h.root, 'Comment'), 'Hi');

    h.renderer.renderBoard(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo')), h.handlers);
    expect(commentButtons(h.root)).toEqual(['Save name']);

    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('a');

    setField(commentField(h.root, 'Your name'), 'Ann');
    commentButton(h.root, 'Save name').click();
    gateAt(h.labelGates, 0).resolve(
      boardWithLabel('Ann', seedCard('a', 'todo'), seedCard('b', 'todo')),
    );
    await settle();
    expect(commentField(h.root, 'Comment').value).toBe('Hi');
  });

  test('paint-time reset clears hidden nameDraft and nameError when another load sets userLabel', async () => {
    const h = setup(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo')));
    cardNode(h.root, 'a').click();
    setField(commentField(h.root, 'Your name'), 'Bo');

    h.renderer.renderBoard(boardWithLabel('Ann', seedCard('a', 'todo'), seedCard('b', 'todo')), h.handlers);
    expect(commentSection(h.root)?.querySelector('.card-comment-as-text')?.textContent).toBe(
      'Commenting as Ann',
    );
    cardNode(h.root, 'b').click();
    expect(panel(h.root)?.getAttribute('data-card-id')).toBe('b');

    // Busy Save name keeps form painted until settle, and if it rejects after label arrived, resets error & draft.
    const hBusy = setup(boardOf(seedCard('a', 'todo'), seedCard('b', 'todo')));
    cardNode(hBusy.root, 'a').click();
    setField(commentField(hBusy.root, 'Your name'), 'Bo');
    commentButton(hBusy.root, 'Save name').click();
    hBusy.renderer.renderBoard(
      boardWithLabel('Ann', seedCard('a', 'todo'), seedCard('b', 'todo')),
      hBusy.handlers,
    );
    expect(commentButtons(hBusy.root)).toEqual(['Save name', 'Cancel']);
    expect(commentButton(hBusy.root, 'Cancel').disabled).toBe(true);

    gateAt(hBusy.labelGates, 0).reject(new Error('late error'));
    await settle();
    expect(commentSection(hBusy.root)?.querySelector('.card-comment-as-text')?.textContent).toBe(
      'Commenting as Ann',
    );
    expect(commentSection(hBusy.root)?.querySelector('div.card-comment-name-error')).toBeNull();
    cardNode(hBusy.root, 'b').click();
    expect(panel(hBusy.root)?.getAttribute('data-card-id')).toBe('b');
  });

  test('commentDraft, nameDraft, and nameEditing survive Edit then Cancel', () => {
    const h = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(h.root, 'a').click();
    setField(commentField(h.root, 'Comment'), 'Hi');

    panelButton(h.root, 'Edit').click();
    expect(commentSection(h.root)).toBeNull();
    panelButton(h.root, 'Cancel').click();
    expect(commentField(h.root, 'Comment').value).toBe('Hi');

    commentButton(h.root, 'Change name').click();
    setField(commentField(h.root, 'Your name'), 'Bob');
    panelButton(h.root, 'Edit').click();
    expect(commentSection(h.root)).toBeNull();
    panelButton(h.root, 'Cancel').click();
    expect(commentField(h.root, 'Your name').value).toBe('Bob');
  });

  test('load removing card or load error drops drafts and busy send or save name resolves over error screen', async () => {
    const h1 = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
    cardNode(h1.root, 'a').click();
    setField(commentField(h1.root, 'Comment'), 'Hi');
    h1.renderer.renderBoard(boardWithLabel('Ann'), h1.handlers);
    expect(panel(h1.root)).toBeNull();
    h1.renderer.renderBoard(boardWithLabel('Ann', seedCard('a', 'todo')), h1.handlers);
    expect(panel(h1.root)).toBeNull();

    for (const fail of [
      (r: SurfaceRenderer) => r.renderError('load boom'),
      (r: SurfaceRenderer) => r.clear(),
    ]) {
      const hSend = setup(boardWithLabel('Ann', seedCard('a', 'todo')));
      cardNode(hSend.root, 'a').click();
      setField(commentField(hSend.root, 'Comment'), 'Hi');
      commentButton(hSend.root, 'Send').click();
      fail(hSend.renderer);
      expect(panel(hSend.root)).toBeNull();

      gateAt(hSend.commentGates, 0).resolve(boardWithLabel('Ann', seedCard('a', 'todo')));
      await settle();
      expect(hSend.root.querySelector('.board-columns')).not.toBeNull();
      expect(panel(hSend.root)).toBeNull();

      const hName = setup(boardOf(seedCard('a', 'todo')));
      cardNode(hName.root, 'a').click();
      setField(commentField(hName.root, 'Your name'), 'Ann');
      commentButton(hName.root, 'Save name').click();
      fail(hName.renderer);
      expect(panel(hName.root)).toBeNull();

      gateAt(hName.labelGates, 0).resolve(boardWithLabel('Ann', seedCard('a', 'todo')));
      await settle();
      expect(hName.root.querySelector('.board-columns')).not.toBeNull();
      expect(panel(hName.root)).toBeNull();
    }
  });
});

describe('both surfaces, comment source safety, no focus/scroll, and styles', () => {
  test('both surfaces paint comments identically', async () => {
    for (const entryPath of ['src/panel.ts', 'src/page.ts']) {
      const source = await Bun.file(entryPath).text();
      expect(source).toContain('createBoardReady');
      expect(source).toContain('SurfaceRenderer');
    }

    const store = new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))]]);
    const panelHost = fakeHost(store);
    const pageHost = fakeHost(store);
    const panelMounted = await mountBoard(panelHost, counterDeps());

    cardNode(panelMounted.root, 'a').click();
    setField(commentField(panelMounted.root, 'Your name'), 'PanelUser');
    commentButton(panelMounted.root, 'Save name').click();
    await settle();
    setField(commentField(panelMounted.root, 'Comment'), 'Note from panel');
    commentButton(panelMounted.root, 'Send').click();
    await settle();

    // Second surface reads the shared store, changes label, and appends its comment.
    const pageMounted = await mountBoard(pageHost, counterDeps());
    cardNode(pageMounted.root, 'a').click();
    commentButton(pageMounted.root, 'Change name').click();
    setField(commentField(pageMounted.root, 'Your name'), 'PageUser');
    commentButton(pageMounted.root, 'Save name').click();
    await settle();
    setField(commentField(pageMounted.root, 'Comment'), 'Note from page');
    commentButton(pageMounted.root, 'Send').click();
    await settle();

    expect(panelHost.setCalls).toBe(2);
    expect(pageHost.setCalls).toBe(2);
    expect(panelHost.sets.every((entry) => entry.key === BOARD_STORAGE_KEY)).toBe(true);
    expect(pageHost.sets.every((entry) => entry.key === BOARD_STORAGE_KEY)).toBe(true);

    // Re-mounting the first surface yields identical comment feed DOM on the final stored board.
    const reloadedPanel = await mountBoard(fakeHost(store), counterDeps());
    cardNode(reloadedPanel.root, 'a').click();
    expect(commentSection(reloadedPanel.root)?.innerHTML).toBe(
      commentSection(pageMounted.root)?.innerHTML,
    );
    expect(commentSection(pageMounted.root)?.querySelector('.card-comment-as-text')?.textContent).toBe(
      'Commenting as PageUser',
    );
    const stored = deserializeBoardState(store.get(BOARD_STORAGE_KEY));
    expect(stored.tasks[0]?.comments?.map((item) => item.text)).toEqual([
      'Note from panel',
      'Note from page',
    ]);
  });

  test('surfaceRenderer.ts contains no match for case-sensitive /blocked|done|archived/', async () => {
    const source = await Bun.file('src/ui/surfaceRenderer.ts').text();
    expect(source).not.toMatch(/blocked|done|archived/);
  });

  test('comment painting, Send, and Save name make no focus or scrollIntoView call', async () => {
    const h = setup(boardOf(seedCard('a', 'todo')));
    const focusSpy = spyOn(HTMLElement.prototype, 'focus');
    const scrollSpy = spyOn(Element.prototype, 'scrollIntoView');
    const activeBefore = document.activeElement;
    try {
      cardNode(h.root, 'a').click();
      setField(commentField(h.root, 'Your name'), 'Ann');
      commentButton(h.root, 'Save name').click();
      gateAt(h.labelGates, 0).resolve(boardWithLabel('Ann', seedCard('a', 'todo')));
      await settle();
      setField(commentField(h.root, 'Comment'), 'Hi');
      commentButton(h.root, 'Send').click();
      gateAt(h.commentGates, 0).resolve(
        boardWithLabel(
          'Ann',
          seedCard('a', 'todo', 'a', [
            { author: 'Ann', authorKind: 'human', text: 'Hi', createdAtIso: 'T1' },
          ]),
        ),
      );
      await settle();

      expect(document.activeElement).toBe(activeBefore);
      expect(focusSpy).not.toHaveBeenCalled();
      expect(scrollSpy).not.toHaveBeenCalled();
    } finally {
      focusSpy.mockRestore();
      scrollSpy.mockRestore();
    }
  });

  const styleExpectations: Array<{ selector: string; required: string[] }> = [
    {
      selector: '.card-comments',
      required: [
        'display: flex',
        'flex-direction: column',
        'gap: var(--board-gap)',
        'min-width: 0',
        'overflow-wrap: anywhere',
      ],
    },
    {
      selector: '.card-comment-list',
      required: ['display: flex', 'flex-direction: column', 'gap: var(--board-gap)'],
    },
    {
      selector: '.card-comment',
      required: [
        'display: flex',
        'flex-direction: column',
        'gap: var(--board-gap)',
        'min-width: 0',
        'overflow-wrap: anywhere',
      ],
    },
    {
      selector: '.card-comment-name',
      required: ['display: flex', 'flex-direction: column', 'gap: var(--board-gap)'],
    },
    {
      selector: '.card-comment-compose',
      required: ['display: flex', 'flex-direction: column', 'gap: var(--board-gap)'],
    },
    {
      selector: '.card-comment-as',
      required: ['display: flex', 'flex-wrap: wrap', 'gap: var(--board-gap)'],
    },
    {
      selector: '.card-comment-name-actions',
      required: ['display: flex', 'flex-wrap: wrap', 'gap: var(--board-gap)'],
    },
    {
      selector: '.card-comment-actions',
      required: ['display: flex', 'flex-wrap: wrap', 'gap: var(--board-gap)'],
    },
    {
      selector: '.card-comment-text',
      required: ['white-space: pre-wrap', 'min-width: 0', 'overflow-wrap: anywhere'],
    },
    {
      selector: '.card-comment-author',
      required: ['min-width: 0', 'overflow-wrap: anywhere'],
    },
    {
      selector: '.card-comment-time',
      required: ['min-width: 0', 'overflow-wrap: anywhere'],
    },
    {
      selector: '.card-comment-as-text',
      required: ['min-width: 0', 'overflow-wrap: anywhere'],
    },
    {
      selector: '.card-comment-error',
      required: ['min-width: 0', 'overflow-wrap: anywhere'],
    },
    {
      selector: '.card-comment-name-error',
      required: ['min-width: 0', 'overflow-wrap: anywhere'],
    },
  ];

  for (const { selector, required } of styleExpectations) {
    test(`${selector} has its declarations and no custom property definition or px`, async () => {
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

- [ ] **Step 2: Run** `bun test tests/commentPanel.test.ts`. Expected: only the empty-board `No controls` test, the source-reading `/blocked|done|archived/` check, and the `#root` padding test pass; every other test fails until Task 5.3.

### Task 5.2: Update earlier tests before UI code (red)

**Files:**
- Modify: `tests/createCard.test.ts`
- Modify: `tests/cardDetail.test.ts`

- [ ] **Step 1: Update `tests/createCard.test.ts`**

Import `boardWithLabel` from `./support/host.ts` and `commentSection` from `./support/panel.ts`. Replace `mounts only the allowed controls` with:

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
    expect(commentSection(root)).not.toBeNull();
    expect(inside('section.card-comments')).toEqual(['Save name']);
    expect(inside('section.card-move')).toEqual(['Move', 'Cancel']);
    expect(inside('div.board-card-form')).toEqual(['Create', 'Cancel']);
    expect(all).toHaveLength(22);
    const cards = [...root.querySelectorAll('div.board-card')];
    expect(cards).toHaveLength(2);
    expect(cards.every((node) => node.getAttribute('role') === 'button')).toBe(true);
    expect(cards.every((node) => node.getAttribute('draggable') === 'true')).toBe(true);
    expect(root.querySelector('[role="menu"]')).toBeNull();
    expect(root.querySelector('select')).toBeNull();

    panelButton(root, 'Edit').click();
    expect(inside('section.card-detail')).toEqual(['Save', 'Cancel']);
    expect(root.querySelector('div.card-detail-move')).toBeNull();
    expect(commentSection(root)).toBeNull();
    expect(inside('div.board-card-form')).toEqual(['Create', 'Cancel']);

    const labeledFake = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(boardWithLabel('Ann', seedCard('a', 'todo'), seedCard('b', 'done'))),
        ],
      ]),
    );
    const labeled = await mount(labeledFake);
    plus(labeled.root, 'ready').click();
    cardNode(labeled.root, 'a').click();
    panelButton(labeled.root, 'Move to Done').click();
    expect([...labeled.root.querySelectorAll('section.card-comments button')].map((n) => n.textContent)).toEqual([
      'Change name',
      'Send',
    ]);
    expect(labeled.root.querySelectorAll('button')).toHaveLength(23);
  });
```

- [ ] **Step 2: Update `tests/cardDetail.test.ts`** in `Cancel returns the old text and writes nothing` (replacing `expect(panelHas(root, 'input')).toBe(false);` on line 278):

```ts
    const editInputs = [...root.querySelectorAll('section.card-detail input')].filter(
      (node) => node.closest('section.card-comments') === null,
    );
    expect(editInputs).toHaveLength(0);
```

- [ ] **Step 3: Run** `bun test tests/createCard.test.ts tests/cardDetail.test.ts`. Expected: FAIL (`createCard.test.ts` expects `commentSection(root)` and 22/23 buttons; `cardDetail.test.ts` passes cleanly).

### Task 5.3: Comment UI and CSS implementation (green)

**Files:**
- Modify: `src/ui/surfaceRenderer.ts`
- Modify: `panel/style.css`

**Interfaces:**
- Consumes: `type CardComment`, `type BoardState`, `type TaskCard` (`src/domain/index.ts`).
- Produces: complete view-mode `section.card-comments` feed, name form, composer, draft protection, paint-time reset, and CSS rules.

- [ ] **Step 1: Update imports, `DetailState`, and constants in `src/ui/surfaceRenderer.ts`**

Add `type CardComment` to the domain import (Biome alphabetical order):
```ts
import {
  BOARD_COLUMNS,
  type BoardState,
  type CardComment,
  type ColumnId,
  cardsInColumn,
  formatPriority,
  moveNeedsConfirmation,
  type TaskCard,
} from '../domain/index.ts';
```

Extend `DetailState` and add `COMMENT_ROWS`:
```ts
interface DetailState {
  readonly detailId: number;
  readonly cardId: string;
  mode: 'view' | 'edit';
  titleDraft: string;
  descriptionDraft: string;
  priorityDraft: string;
  error: string | undefined;
  busy: boolean;
  commentDraft: string;
  commentError: string | undefined;
  commentBusy: boolean;
  nameEditing: boolean;
  nameDraft: string;
  nameError: string | undefined;
  nameBusy: boolean;
}
```

Right after `const DESCRIPTION_ROWS = 8;` add:
```ts
// Visible rows of the comment input (layout only, not an input cap).
const COMMENT_ROWS = 3;
```

- [ ] **Step 2: Update `paintDetail`, `paintDetailView`, and add comment section painters in `src/ui/surfaceRenderer.ts`**

In `paintDetail(state)`:
```ts
    if (detail.mode === 'view') {
      this.paintDetailView(panel, state, card, detail);
    } else {
      this.paintDetailEdit(panel, detail);
    }
```

In `paintDetailView(panel: HTMLElement, state: BoardState, card: TaskCard, detail: DetailState)`:
after the `div.card-detail-move` loop append:
```ts
    this.paintCommentSection(panel, state, card, detail);
```

Add the helper methods right after `paintDetailView`:
```ts
  private isNameFormShown(label: string | undefined, detail: DetailState): boolean {
    return label === undefined || detail.nameEditing || detail.nameBusy;
  }

  private hasComposerLabel(label: string | undefined, detail: DetailState): label is string {
    return !this.isNameFormShown(label, detail);
  }

  private holdsDrafts(state: BoardState, detail: DetailState): boolean {
    return (
      detail.commentDraft !== '' ||
      detail.commentBusy ||
      detail.nameBusy ||
      detail.nameEditing ||
      (this.isNameFormShown(state.userLabel, detail) && detail.nameDraft !== '')
    );
  }

  private paintCommentSection(
    panel: HTMLElement,
    state: BoardState,
    card: TaskCard,
    detail: DetailState,
  ): void {
    const section = document.createElement('section');
    section.className = 'card-comments';
    panel.append(section);
    const comments = card.comments ?? [];
    divWithClass('card-comments-title', section).textContent =
      `Comments ${String(comments.length)}`;
    this.paintCommentList(section, comments);
    const label = state.userLabel;
    if (!this.hasComposerLabel(label, detail)) {
      this.paintNameForm(section, label, detail);
      return;
    }
    // Reset hidden name drafts during view paint so an unseen draft cannot lock navigation.
    detail.nameDraft = '';
    detail.nameError = undefined;
    this.paintCommentComposer(section, label, detail);
  }

  private paintCommentList(section: HTMLElement, comments: readonly CardComment[]): void {
    const list = divWithClass('card-comment-list', section);
    if (comments.length === 0) {
      divWithClass('card-comment-empty', list).textContent = 'No comments yet';
      return;
    }
    for (const comment of comments) {
      const item = divWithClass('card-comment', list);
      divWithClass('card-comment-author', item).textContent = comment.author;
      const timestamp = document.createElement('time');
      timestamp.className = 'card-comment-time';
      timestamp.setAttribute('datetime', comment.createdAtIso);
      timestamp.textContent = comment.createdAtIso;
      item.append(timestamp);
      divWithClass('card-comment-text', item).textContent = comment.text;
    }
  }

  private paintNameForm(
    section: HTMLElement,
    label: string | undefined,
    detail: DetailState,
  ): void {
    const box = divWithClass('card-comment-name', section);
    this.handles.push(
      mountTextField(box, {
        label: 'Your name',
        value: detail.nameDraft,
        onChange: (value) => {
          detail.nameDraft = value;
        },
        disabled: detail.nameBusy,
      }),
    );
    if (detail.nameError !== undefined) {
      divWithClass('card-comment-name-error', box).textContent = detail.nameError;
    }
    const actions = divWithClass('card-comment-name-actions', box);
    this.handles.push(
      mountButton(actions, {
        label: 'Save name',
        loading: detail.nameBusy,
        onClick: () => this.submitName(),
      }),
    );
    if (label !== undefined) {
      this.handles.push(
        mountButton(actions, {
          label: 'Cancel',
          disabled: detail.nameBusy,
          onClick: () => this.cancelName(),
        }),
      );
    }
  }

  private paintCommentComposer(
    section: HTMLElement,
    label: string,
    detail: DetailState,
  ): void {
    const asRow = divWithClass('card-comment-as', section);
    const asText = document.createElement('span');
    asText.className = 'card-comment-as-text';
    asText.textContent = `Commenting as ${label}`;
    asRow.append(asText);
    this.handles.push(
      mountButton(asRow, {
        label: 'Change name',
        disabled: detail.commentBusy,
        onClick: () => this.beginNameEdit(),
      }),
    );
    const compose = divWithClass('card-comment-compose', section);
    this.handles.push(
      mountTextField(compose, {
        label: 'Comment',
        value: detail.commentDraft,
        multiline: true,
        rows: COMMENT_ROWS,
        onChange: (value) => {
          detail.commentDraft = value;
        },
        disabled: detail.commentBusy,
      }),
    );
    if (detail.commentError !== undefined) {
      divWithClass('card-comment-error', compose).textContent = detail.commentError;
    }
    const actions = divWithClass('card-comment-actions', compose);
    this.handles.push(
      mountButton(actions, {
        label: 'Send',
        loading: detail.commentBusy,
        onClick: () => this.submitComment(),
      }),
    );
  }
```

- [ ] **Step 3: Update `openDetail` and add comment/name handlers in `src/ui/surfaceRenderer.ts`**

Update `openDetail`:
```ts
  private openDetail(cardId: string): void {
    const state = this.state;
    if (state === undefined) {
      return;
    }
    const open = this.detail;
    // A press never drops unsaved edit, comment, or shown name drafts.
    if (
      open !== null &&
      (open.cardId === cardId || open.mode === 'edit' || this.holdsDrafts(state, open))
    ) {
      return;
    }
    this.detailCounter += 1;
    this.detail = {
      detailId: this.detailCounter,
      cardId,
      mode: 'view',
      titleDraft: '',
      descriptionDraft: '',
      priorityDraft: '',
      error: undefined,
      busy: false,
      commentDraft: '',
      commentError: undefined,
      commentBusy: false,
      nameEditing: false,
      nameDraft: '',
      nameError: undefined,
      nameBusy: false,
    };
    this.paint();
  }
```

Add `submitComment`, `beginNameEdit`, `cancelName`, and `submitName` right after `submitEdit`:
```ts
  private submitComment(): void {
    const detail = this.detail;
    const handlers = this.handlers;
    if (
      detail === null ||
      handlers === undefined ||
      detail.commentBusy ||
      detail.mode !== 'view'
    ) {
      return;
    }
    const detailId = detail.detailId;
    detail.commentBusy = true;
    detail.commentError = undefined;
    this.paint();
    handlers.onAddComment(detail.cardId, detail.commentDraft).then(
      (next) => {
        const open = this.detail;
        if (open !== null && open.detailId === detailId) {
          open.commentBusy = false;
          open.commentDraft = '';
          open.commentError = undefined;
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.commentBusy = false;
        open.commentError = messageOf(reason);
        this.paint();
      },
    );
  }

  private beginNameEdit(): void {
    const detail = this.detail;
    const label = this.state?.userLabel;
    if (detail === null || detail.mode !== 'view' || detail.commentBusy || label === undefined) {
      return;
    }
    detail.nameEditing = true;
    detail.nameDraft = label;
    detail.nameError = undefined;
    this.paint();
  }

  private cancelName(): void {
    const detail = this.detail;
    if (
      detail === null ||
      detail.nameBusy ||
      detail.mode !== 'view' ||
      this.state?.userLabel === undefined
    ) {
      return;
    }
    detail.nameEditing = false;
    detail.nameDraft = '';
    detail.nameError = undefined;
    this.paint();
  }

  private submitName(): void {
    const detail = this.detail;
    const handlers = this.handlers;
    if (detail === null || handlers === undefined || detail.nameBusy || detail.mode !== 'view') {
      return;
    }
    const detailId = detail.detailId;
    detail.nameBusy = true;
    detail.nameError = undefined;
    this.paint();
    handlers.onSetUserLabel(detail.nameDraft).then(
      (next) => {
        const open = this.detail;
        if (open !== null && open.detailId === detailId) {
          open.nameBusy = false;
          open.nameEditing = false;
          open.nameDraft = '';
          open.nameError = undefined;
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.nameBusy = false;
        open.nameError = messageOf(reason);
        this.paint();
      },
    );
  }
```

- [ ] **Step 4: Append comment CSS rules to `panel/style.css`**

```css
.card-comments,
.card-comment-list,
.card-comment,
.card-comment-name,
.card-comment-compose {
  display: flex;
  flex-direction: column;
  gap: var(--board-gap);
}

.card-comment-as,
.card-comment-name-actions,
.card-comment-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--board-gap);
}

.card-comment-text {
  white-space: pre-wrap;
}

.card-comments,
.card-comment,
.card-comment-author,
.card-comment-time,
.card-comment-text,
.card-comment-as-text,
.card-comment-error,
.card-comment-name-error {
  min-width: 0;
  overflow-wrap: anywhere;
}
```

- [ ] **Step 5: Run** `bun test tests/commentPanel.test.ts tests/createCard.test.ts tests/cardDetail.test.ts`. Expected: PASS.

---

## Group 6: Full run, build, verification, and commit

### Task 6.1: Full test suite

- [ ] **Step 1: Run** `bun test`. Expected: PASS across all test files with zero failures.

### Task 6.2: Format, build, and check

- [ ] **Step 1: Run** `bun run format`. Expected: exits 0.
- [ ] **Step 2: Run** `bun run build`. Expected: rebuilds `panel/main.js` and `panel/page.js`.
- [ ] **Step 3: Run** `bun run check`. Expected: exits 0 (`format:check`, `lint`, `typecheck`, `test`, `build`, `verify:manifest`). Fix any diagnostics by refactoring inside `src/ui/surfaceRenderer.ts` without suppressions or config edits.

### Task 6.3: Record apply/verify artifacts and commit

- [ ] **Step 1: Verify that tasks `1.1–6.2` are already ticked in `openspec/changes/kanban-05-card-comments/tasks.md`.**
- [ ] **Step 2: Write `openspec/changes/kanban-05-card-comments/apply.md`** (recording branch `kanban-05-card-comments`, no worktree, summary per group, deviations if any, and downstream obligations: slice 9 logs `addComment` and `setUserLabel` without a card id or explicitly amends `queue.md`; slice 11 exposes `setUserLabel` on the service path and extends `CommentAuthorKind` with `'agent'` plus relaxed load validation; slice 15 stores a separate `userLabel` per board without copying defaults; slice 16 refreshes the `Commenting as` caption on live updates; slices 6, 7, 8, 13, 23 add their own serialize/deserialize for new task and board keys) and `openspec/changes/kanban-05-card-comments/verify.md` (verification table mapping every requirement and scenario of `card-comments`, `board-columns`, `card-creation`, `card-editing`, `card-move` to its passing tests and `bun run check` results).
- [ ] **Step 3: Run** `git status --short`. Expected: changes only in `src/`, `tests/`, `panel/`, and `openspec/changes/kanban-05-card-comments/` (apart from untracked `.cursor/rules/simple-cli-commands.mdc`). Tick `6.3` in `tasks.md` before staging so the branch stays clean after commit.
- [ ] **Step 4: Run** `git add src tests panel openspec/changes/kanban-05-card-comments` (as explicitly ordered by the user prompt, including `.openspec.yaml` inside that change directory as in slices 1–4; never stage `.cursor/`, `.agents/`, `.gitignore`, or other dotfiles).
- [ ] **Step 5: Run** `git commit -m "feat(kanban-05): add card comments and board user label"`.
- [ ] **Step 6: Run** `git status --short` to confirm the branch is clean apart from untracked `.cursor/rules/simple-cli-commands.mdc`.
