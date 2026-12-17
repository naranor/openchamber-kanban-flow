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

function seedTask(id: string, columnId: ColumnId, extra: Partial<TaskCard> = {}): TaskCard {
  return {
    id,
    title: `Title ${id}`,
    description: 'Desc',
    columnId,
    createdAtIso: '2026-12-04T00:00:00.000Z',
    updatedAtIso: '2026-12-04T01:00:00.000Z',
    triageSpecified: true,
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
    expect(
      next.tasks.every((task) => task.comments === undefined || task.comments.length > 0),
    ).toBe(true);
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
      'triageSpecified',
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
