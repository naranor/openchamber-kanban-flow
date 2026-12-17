import { describe, expect, test } from 'bun:test';
import {
  addComment,
  BOARD_COLUMNS,
  type BoardState,
  type ClearCardAssigneeInput,
  type ColumnId,
  clearCardAssignee,
  completeCard,
  createCard,
  createEmptyBoard,
  moveCard,
  type SetCardAssigneeInput,
  setCardAssignee,
  type TaskCard,
  updateCard,
} from '../src/domain/index.ts';

const NOW_ISO = '2026-12-04T05:00:00.000Z';

function seedTask(
  id: string,
  columnId: ColumnId,
  extra: Partial<TaskCard> & Record<string, unknown> = {},
): TaskCard {
  return {
    id,
    title: `Title ${id}`,
    description: 'Desc',
    columnId,
    createdAtIso: '2026-12-04T00:00:00.000Z',
    updatedAtIso: '2026-12-04T01:00:00.000Z',
    triageSpecified: true,
    ...extra,
  } as unknown as TaskCard;
}

function boardOf(userLabel: string | undefined, ...tasks: TaskCard[]): BoardState {
  return userLabel === undefined
    ? { columns: BOARD_COLUMNS, tasks }
    : { columns: BOARD_COLUMNS, tasks, userLabel };
}

describe('setCardAssignee', () => {
  test('stores projectId verbatim, updates timestamp, and preserves keys and references', () => {
    const comments = [
      { author: 'Ann', authorKind: 'human' as const, text: 'Hi', createdAtIso: 'T1' },
    ];
    const t0 = seedTask('a', 'todo');
    const t1 = seedTask('b', 'todo', {
      priority: 2,
      comments,
      assigneeProjectId: 'proj-0',
      assigneeSessionId: ' ses-keep ',
      futureKey: 'x',
    });
    const t2 = seedTask('c', 'ready');
    const input: SetCardAssigneeInput = { id: 'b', projectId: ' proj-1 ', nowIso: NOW_ISO };

    const next = setCardAssignee(boardOf('Ann', t0, t1, t2), input);
    const updated = next.tasks[1] as unknown as TaskCard & Record<string, unknown>;

    expect(next.tasks).toHaveLength(3);
    expect(next.tasks[0]).toBe(t0);
    expect(next.tasks[2]).toBe(t2);
    expect(updated.assigneeProjectId).toBe(' proj-1 ');
    expect(updated.assigneeSessionId).toBe(' ses-keep ');
    expect(updated.updatedAtIso).toBe(NOW_ISO);
    expect(updated.columnId).toBe('todo');
    expect(updated.createdAtIso).toBe(t1.createdAtIso);
    expect(updated.title).toBe(t1.title);
    expect(updated.description).toBe(t1.description);
    expect(updated.priority).toBe(2);
    expect(updated.comments).toBe(comments);
    expect(updated.futureKey).toBe('x');
    expect(next.columns).toEqual(BOARD_COLUMNS);
    expect(next.userLabel).toBe('Ann');
  });

  test('preserves omitted userLabel when undefined', () => {
    const next = setCardAssignee(boardOf(undefined, seedTask('a', 'todo')), {
      id: 'a',
      projectId: 'p1',
      nowIso: NOW_ISO,
    });

    expect('userLabel' in next).toBe(false);
  });

  test('validates blank projectId before missing card id', () => {
    const board = boardOf('Ann', seedTask('a', 'todo'));

    for (const blank of ['', '   ', '\t\n']) {
      expect(() =>
        setCardAssignee(board, { id: 'missing', projectId: blank, nowIso: 'T' }),
      ).toThrow('Project id is required');
    }
    expect(() => setCardAssignee(board, { id: 'missing', projectId: 'p1', nowIso: 'T' })).toThrow(
      'Card not found: missing',
    );
  });
});

describe('clearCardAssignee', () => {
  test('removes only assigneeProjectId, updates timestamp, and keeps extra keys', () => {
    const comments = [
      { author: 'Ann', authorKind: 'human' as const, text: 'Hi', createdAtIso: 'T1' },
    ];
    const t0 = seedTask('a', 'todo');
    const t1 = seedTask('b', 'review', {
      priority: 2,
      comments,
      assigneeProjectId: 'proj-1',
      futureKey: 'x',
    });
    const input: ClearCardAssigneeInput = { id: 'b', nowIso: NOW_ISO };

    const next = clearCardAssignee(boardOf('Ann', t0, t1), input);
    const cleared = next.tasks[1] as unknown as TaskCard & Record<string, unknown>;

    expect('assigneeProjectId' in cleared).toBe(false);
    expect(cleared.updatedAtIso).toBe(NOW_ISO);
    expect(cleared.columnId).toBe('review');
    expect(cleared.priority).toBe(2);
    expect(cleared.comments).toBe(comments);
    expect(cleared.futureKey).toBe('x');
    expect(next.tasks[0]).toBe(t0);
    expect(next.userLabel).toBe('Ann');

    const unlabeled = clearCardAssignee(boardOf(undefined, t1), input);
    expect('userLabel' in unlabeled).toBe(false);

    for (const columnId of ['running', 'ready'] as const) {
      const withSession = seedTask('s1', columnId, {
        priority: 2,
        comments,
        assigneeProjectId: 'proj-1',
        assigneeSessionId: 'ses-1',
        futureKey: 'x',
      });
      const clearedSession = clearCardAssignee(boardOf('Ann', t0, withSession), {
        id: 's1',
        nowIso: NOW_ISO,
      });
      const card = clearedSession.tasks[1] as unknown as TaskCard & Record<string, unknown>;
      expect('assigneeProjectId' in card).toBe(false);
      expect('assigneeSessionId' in card).toBe(false);
      expect(card.columnId).toBe(columnId);
      expect(card.updatedAtIso).toBe(NOW_ISO);
      expect(card.priority).toBe(2);
      expect(card.comments).toBe(comments);
      expect(card.futureKey).toBe('x');
    }
  });

  test('throws Card not found when card is missing', () => {
    expect(() =>
      clearCardAssignee(boardOf(undefined, seedTask('a', 'todo')), { id: 'missing', nowIso: 'T' }),
    ).toThrow('Card not found: missing');
  });
});

describe('columns, idempotency, immutability, limits, and existing commands', () => {
  test('accepts all eight columns including archived and allows idempotent repeats', () => {
    for (const column of BOARD_COLUMNS) {
      const assigned = setCardAssignee(boardOf(undefined, seedTask('a', column.id)), {
        id: 'a',
        projectId: 'p1',
        nowIso: 'T1',
      });
      const again = setCardAssignee(assigned, { id: 'a', projectId: 'p1', nowIso: 'T2' });
      const cleared = clearCardAssignee(again, { id: 'a', nowIso: 'T3' });
      const clearedAgain = clearCardAssignee(cleared, { id: 'a', nowIso: 'T4' });

      expect(again.tasks[0]?.columnId).toBe(column.id);
      expect(again.tasks[0]?.assigneeProjectId).toBe('p1');
      expect(again.tasks[0]?.updatedAtIso).toBe('T2');
      expect('assigneeProjectId' in (clearedAgain.tasks[0] ?? {})).toBe(false);
      expect(clearedAgain.tasks[0]?.updatedAtIso).toBe('T4');
    }
  });

  test('does not mutate inputs on success or throw and imposes no projectId limit', () => {
    const board = boardOf('Ann', seedTask('a', 'todo', { assigneeProjectId: 'p1' }));
    const boardCopy = structuredClone(board);
    const setInput: SetCardAssigneeInput = { id: 'a', projectId: 'p2', nowIso: NOW_ISO };
    const setCopy = structuredClone(setInput);
    const clearInput: ClearCardAssigneeInput = { id: 'a', nowIso: NOW_ISO };
    const clearCopy = structuredClone(clearInput);

    setCardAssignee(board, setInput);
    clearCardAssignee(board, clearInput);
    expect(board).toEqual(boardCopy);
    expect(setInput).toEqual(setCopy);
    expect(clearInput).toEqual(clearCopy);

    const badSet: SetCardAssigneeInput = { id: 'nope', projectId: '  ', nowIso: NOW_ISO };
    const badClear: ClearCardAssigneeInput = { id: 'nope', nowIso: NOW_ISO };
    expect(() => setCardAssignee(board, badSet)).toThrow();
    expect(() => clearCardAssignee(board, badClear)).toThrow();
    expect(board).toEqual(boardCopy);

    const hugeId = 'P'.repeat(100_000);
    const huge = setCardAssignee(board, { id: 'a', projectId: hugeId, nowIso: NOW_ISO });
    expect(huge.tasks[0]?.assigneeProjectId).toBe(hugeId);
  });

  test('createCard omits assigneeProjectId while updateCard, moveCard, and addComment keep or omit it', () => {
    const created = createCard(createEmptyBoard(), {
      id: 'new',
      title: 'T',
      columnId: 'todo',
      nowIso: NOW_ISO,
    });
    expect(Object.keys(created.tasks[0] ?? {}).sort()).toEqual([
      'columnId',
      'createdAtIso',
      'description',
      'id',
      'title',
      'updatedAtIso',
    ]);
    expect('assigneeProjectId' in (created.tasks[0] ?? {})).toBe(false);
    expect('assigneeSessionId' in (created.tasks[0] ?? {})).toBe(false);

    const base = boardOf(
      'Ann',
      seedTask('assigned', 'todo', {
        priority: 1,
        assigneeProjectId: 'proj-1',
        assigneeSessionId: 'ses-1',
      }),
      seedTask('unassigned', 'todo'),
    );
    const edited = updateCard(
      updateCard(base, {
        id: 'assigned',
        title: 'Edited',
        description: 'D',
        priorityText: '',
        nowIso: 'T2',
      }),
      { id: 'unassigned', title: 'Edited2', description: '', priorityText: '', nowIso: 'T2' },
    );
    expect(edited.tasks[0]?.assigneeProjectId).toBe('proj-1');
    expect(edited.tasks[0]?.assigneeSessionId).toBe('ses-1');
    expect('priority' in (edited.tasks[0] ?? {})).toBe(false);
    expect('assigneeProjectId' in (edited.tasks[1] ?? {})).toBe(false);
    expect('assigneeSessionId' in (edited.tasks[1] ?? {})).toBe(false);

    const moved = moveCard(moveCard(base, { id: 'assigned', columnId: 'ready', nowIso: 'T2' }), {
      id: 'unassigned',
      columnId: 'ready',
      nowIso: 'T2',
    });
    expect(moved.tasks[0]?.assigneeProjectId).toBe('proj-1');
    expect(moved.tasks[0]?.assigneeSessionId).toBe('ses-1');
    expect('assigneeProjectId' in (moved.tasks[1] ?? {})).toBe(false);
    expect('assigneeSessionId' in (moved.tasks[1] ?? {})).toBe(false);

    const commented = addComment(addComment(base, { id: 'assigned', text: 'note', nowIso: 'T2' }), {
      id: 'unassigned',
      text: 'note',
      nowIso: 'T2',
    });
    expect(commented.tasks[0]?.assigneeProjectId).toBe('proj-1');
    expect(commented.tasks[0]?.assigneeSessionId).toBe('ses-1');
    expect('assigneeProjectId' in (commented.tasks[1] ?? {})).toBe(false);
    expect('assigneeSessionId' in (commented.tasks[1] ?? {})).toBe(false);

    // Parent close does not cascade children; assigneeSessionId stays on unchanged cards.
    const cascadeBoard = boardOf(
      undefined,
      seedTask('parent', 'todo'),
      seedTask('cWith', 'todo', {
        parentIds: ['parent'],
        assigneeProjectId: 'p1',
        assigneeSessionId: 'ses-c',
      }),
      seedTask('cWithout', 'todo', { parentIds: ['parent'] }),
    );
    const cascaded = completeCard(cascadeBoard, {
      id: 'parent',
      summary: 'Closed',
      nowIso: 'T2',
    });
    expect(cascaded.tasks[1]?.columnId).toBe('todo');
    expect(cascaded.tasks[1]?.assigneeSessionId).toBe('ses-c');
    expect(cascaded.tasks[2]?.columnId).toBe('todo');
    expect('assigneeSessionId' in (cascaded.tasks[2] ?? {})).toBe(false);
  });
});
