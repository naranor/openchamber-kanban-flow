import { describe, expect, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES, type JsonValue } from '@openchamber/sdk';
import {
  BOARD_COLUMNS,
  type BoardState,
  type CardComment,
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
    const loaded = deserializeBoardState({ tasks: [] });
    expect(loaded.columns).toEqual(BOARD_COLUMNS);
    expect(loaded.tasks).toEqual([]);
    expect(loaded.nudgeMaxAttempts).toBeUndefined();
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
    const serializedComments = serializedTask?.comments as
      | Array<Record<string, unknown>>
      | undefined;
    const serializedComment = serializedComments?.[0];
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

  test('coerces omitted authorKind to human and accepts agent comments', () => {
    expect(
      deserializeBoardState({
        tasks: [
          rawTask({
            comments: [{ author: 'Ann', text: 'Hi', createdAtIso: 'T' }],
          }),
        ],
      }).tasks[0]?.comments?.[0]?.authorKind,
    ).toBe('human');
    expect(
      deserializeBoardState({
        tasks: [rawTask({ comments: [{ ...validComment, authorKind: 'agent' }] })],
      }).tasks[0]?.comments?.[0]?.authorKind,
    ).toBe('agent');
  });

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
