import { describe, expect, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES, type JsonValue } from '@openchamber/sdk';
import {
  BOARD_COLUMNS,
  type BoardState,
  type ColumnId,
  createCard,
  createEmptyBoard,
  type TaskCard,
} from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  createHostBoardRepository,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';

const task: TaskCard = {
  id: 'task-42',
  title: 'Verify manifest',
  description: 'Run SDK guest check',
  columnId: 'review',
  createdAtIso: '2026-12-04T00:00:00.000Z',
  updatedAtIso: '2026-12-04T00:30:00.000Z',
};

describe('domain/board', () => {
  test('creates an empty board with the eight queue columns', () => {
    const board = createEmptyBoard();

    expect(board.tasks).toEqual([]);
    expect(board.columns).toEqual([
      { id: 'triage', title: 'Triage' },
      { id: 'todo', title: 'To Do' },
      { id: 'ready', title: 'Ready' },
      { id: 'running', title: 'Running' },
      { id: 'blocked', title: 'Blocked' },
      { id: 'review', title: 'Review' },
      { id: 'done', title: 'Done' },
      { id: 'archived', title: 'Archived' },
    ]);
  });

  test('does not declare moveTaskToColumn', async () => {
    const boardSource = await Bun.file('src/domain/board.ts').text();
    const barrelSource = await Bun.file('src/domain/index.ts').text();

    expect(boardSource.includes('moveTaskToColumn')).toBe(false);
    expect(barrelSource.includes('moveTaskToColumn')).toBe(false);
  });
});

const NOW_ISO = '2026-12-04T01:00:00.000Z';

function boardOf(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

function snapshot(board: BoardState): string {
  return JSON.stringify(board.tasks);
}

describe('domain/createCard', () => {
  const first: TaskCard = { ...task, id: 'a' };
  const second: TaskCard = { ...task, id: 'b' };

  test('puts the new card first with exactly six keys', () => {
    const next = createCard(boardOf(first, second), {
      id: 'c',
      title: 'New card',
      columnId: 'todo',
      nowIso: NOW_ISO,
    });

    expect(next.tasks.map((item) => item.id)).toEqual(['c', 'a', 'b']);
    const card = next.tasks[0];
    expect(card).toEqual({
      id: 'c',
      title: 'New card',
      description: '',
      columnId: 'todo',
      createdAtIso: NOW_ISO,
      updatedAtIso: NOW_ISO,
    });
    expect(Object.keys(card ?? {}).sort()).toEqual([
      'columnId',
      'createdAtIso',
      'description',
      'id',
      'title',
      'updatedAtIso',
    ]);
    expect(next.columns).toEqual(BOARD_COLUMNS);
  });

  test('trims the title', () => {
    const next = createCard(createEmptyBoard(), {
      id: 'c',
      title: '  Write spec  ',
      columnId: 'ready',
      nowIso: NOW_ISO,
    });

    expect(next.tasks[0]?.title).toBe('Write spec');
  });

  test('rejects blank titles', () => {
    for (const title of ['', '   ', '\t\n']) {
      expect(() =>
        createCard(createEmptyBoard(), { id: 'c', title, columnId: 'todo', nowIso: NOW_ISO }),
      ).toThrow('Card title is required');
    }
  });

  test('rejects an unknown column', () => {
    expect(() =>
      createCard(createEmptyBoard(), {
        id: 'c',
        title: 'x',
        columnId: 'backlog' as unknown as ColumnId,
        nowIso: NOW_ISO,
      }),
    ).toThrow('Unknown column: backlog');
  });

  test('rejects a duplicate id', () => {
    expect(() =>
      createCard(boardOf(first), { id: 'a', title: 'x', columnId: 'todo', nowIso: NOW_ISO }),
    ).toThrow('Card id already exists: a');
  });

  test('checks title, then column, then id', () => {
    const unknownColumn = 'backlog' as unknown as ColumnId;

    expect(() =>
      createCard(boardOf(first), { id: 'a', title: ' ', columnId: unknownColumn, nowIso: NOW_ISO }),
    ).toThrow('Card title is required');
    expect(() =>
      createCard(boardOf(first), { id: 'a', title: 'x', columnId: unknownColumn, nowIso: NOW_ISO }),
    ).toThrow('Unknown column: backlog');
  });

  test('does not mutate the input board on success or failure', () => {
    const board = boardOf(first, second);
    const before = snapshot(board);
    const tasksBefore = [...board.tasks];

    createCard(board, { id: 'c', title: 'x', columnId: 'todo', nowIso: NOW_ISO });
    expect(snapshot(board)).toBe(before);
    expect(board.tasks).toHaveLength(2);
    expect(board.tasks[0]).toBe(first);
    expect(board.tasks[1]).toBe(second);
    expect(tasksBefore).toEqual([first, second]);

    const attempts = [
      { id: 'c', title: ' ', columnId: 'todo' as ColumnId },
      { id: 'c', title: 'x', columnId: 'backlog' as unknown as ColumnId },
      { id: 'a', title: 'x', columnId: 'todo' as ColumnId },
    ];
    for (const attempt of attempts) {
      expect(() => createCard(board, { ...attempt, nowIso: NOW_ISO })).toThrow();
      expect(snapshot(board)).toBe(before);
      expect(board.tasks).toHaveLength(2);
    }
  });
});

describe('store/boardRepository serialization', () => {
  const rawTask: Record<string, JsonValue> = {
    id: task.id,
    title: task.title,
    description: task.description,
    columnId: task.columnId,
    createdAtIso: task.createdAtIso,
    updatedAtIso: task.updatedAtIso,
  };

  test('round-trips board state through JSON value', () => {
    const state = {
      columns: BOARD_COLUMNS,
      tasks: [task],
    };

    const serialized = serializeBoardState(state);
    const restored = deserializeBoardState(serialized);

    expect(restored).toEqual(state);
    expect(serialized).not.toHaveProperty('columns');
    expect(serialized).toMatchObject({ tasks: [{ columnId: 'review' }] });
  });

  test('returns empty board when storage key is unset', () => {
    expect(deserializeBoardState(undefined)).toEqual(createEmptyBoard());
  });

  test('returns empty board for an empty task array', () => {
    const loaded = deserializeBoardState({ tasks: [] });
    expect(loaded.columns).toEqual(BOARD_COLUMNS);
    expect(loaded.tasks).toEqual([]);
    expect(loaded.nudgeMaxAttempts).toBeUndefined();
  });

  test('throws on malformed storage payload', () => {
    const payloads = [null, 'x', 1, true, [], {}, { tasks: null }, { tasks: {} }];

    for (const payload of payloads) {
      expect(() => deserializeBoardState(payload)).toThrow('Invalid board payload in storage');
    }
  });

  test('throws on a column id outside the eight statuses', () => {
    for (const columnId of ['backlog', 'in_progress']) {
      expect(() =>
        deserializeBoardState({
          tasks: [{ ...rawTask, columnId }],
        }),
      ).toThrow('Invalid task record: malformed fields');
    }
  });

  test('throws when a task field is not a string', () => {
    expect(() => deserializeBoardState({ tasks: [{ ...rawTask, title: 1 }] })).toThrow(
      'Invalid task record: malformed fields',
    );
    const withoutId = {
      title: task.title,
      description: task.description,
      columnId: task.columnId,
      createdAtIso: task.createdAtIso,
      updatedAtIso: task.updatedAtIso,
    };
    expect(() => deserializeBoardState({ tasks: [withoutId] })).toThrow(
      'Invalid task record: malformed fields',
    );
  });

  test('throws when a task element is not a record', () => {
    expect(() => deserializeBoardState({ tasks: [null] })).toThrow(
      'Invalid task record: expected object',
    );
    expect(() => deserializeBoardState({ tasks: [[]] })).toThrow(
      'Invalid task record: expected object',
    );
  });

  test('ignores stored columns and extra task properties', () => {
    const restored = deserializeBoardState({
      columns: [{ id: 'triage', title: 'Foo' }],
      tasks: [{ ...rawTask, extra: 1 }],
    });

    expect(restored.columns).toEqual(BOARD_COLUMNS);
    expect(restored.tasks).toEqual([task]);
  });

  test('loads the board key without writing', async () => {
    const calls: string[] = [];
    const storage = {
      get: async (key: string) => {
        calls.push(`get:${key}`);
        return undefined;
      },
      set: async () => {
        calls.push('set');
      },
      delete: async () => {
        calls.push('delete');
      },
      keys: async () => [],
    };

    const board = await createHostBoardRepository(storage).loadBoard(BOARD_STORAGE_KEY);

    expect(board).toEqual(createEmptyBoard());
    expect(BOARD_STORAGE_KEY).toBe('kanban-flow.board');
    expect(calls).toEqual(['get:kanban-flow.board']);
  });
});

describe('store/boardRepository saveBoard size guard', () => {
  const LIMIT = GUEST_STORAGE_VALUE_BYTES;

  function byteLength(board: BoardState): number {
    return new TextEncoder().encode(JSON.stringify(serializeBoardState(board))).length;
  }

  function boardWithTitle(title: string): BoardState {
    return { columns: BOARD_COLUMNS, tasks: [{ ...task, title }] };
  }

  function boardWithBytes(target: number): BoardState {
    const base = byteLength(boardWithTitle(''));
    return boardWithTitle('a'.repeat(target - base));
  }

  function spyStorage() {
    const sets: Array<{ key: string; value: JsonValue }> = [];
    const storage = {
      get: async () => undefined,
      set: async (key: string, value: JsonValue) => {
        sets.push({ key, value });
      },
      delete: async () => undefined,
      keys: async () => [],
    };
    return { sets, storage };
  }

  test('limit is the SDK constant', () => {
    expect(LIMIT).toBe(65536);
  });

  test('writes a board of exactly the limit', async () => {
    const { sets, storage } = spyStorage();
    const board = boardWithBytes(LIMIT);

    expect(byteLength(board)).toBe(LIMIT);
    await createHostBoardRepository(storage).saveBoard(BOARD_STORAGE_KEY, board);

    expect(sets).toEqual([{ key: 'kanban-flow.board', value: serializeBoardState(board) }]);
  });

  test('refuses a board one byte over the limit', async () => {
    const { sets, storage } = spyStorage();
    const board = boardWithBytes(LIMIT + 1);

    await expect(
      createHostBoardRepository(storage).saveBoard(BOARD_STORAGE_KEY, board),
    ).rejects.toThrow('Board is too large for host storage: 65537 bytes, limit 65536');
    expect(sets).toEqual([]);
  });

  test('measures UTF-8 bytes and not characters', async () => {
    const { sets, storage } = spyStorage();
    const title = '€'.repeat(Math.ceil(LIMIT / 3));
    const board = boardWithTitle(title);

    expect(title.length).toBeLessThan(LIMIT);
    expect(byteLength(board)).toBeGreaterThan(LIMIT);
    await expect(
      createHostBoardRepository(storage).saveBoard(BOARD_STORAGE_KEY, board),
    ).rejects.toThrow('Board is too large for host storage:');
    expect(sets).toEqual([]);
  });

  test('still loads a valid payload larger than the limit', () => {
    const board = boardWithBytes(LIMIT + 1);
    const restored = deserializeBoardState(serializeBoardState(board));

    expect(restored.tasks).toEqual(board.tasks);
  });
});
