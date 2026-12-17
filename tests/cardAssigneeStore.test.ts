import { describe, expect, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES, type HostClient, type JsonValue } from '@openchamber/sdk';
import { BOARD_COLUMNS, type BoardState, type TaskCard } from '../src/domain/index.ts';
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

function spyStorage(initial?: JsonValue): {
  readonly calls: string[];
  readonly storage: HostClient['storage'];
  readonly saved: () => JsonValue | undefined;
} {
  let stored = initial;
  const calls: string[] = [];
  return {
    calls,
    saved: () => stored,
    storage: {
      get: async (key: string) => {
        calls.push(`get:${key}`);
        return stored;
      },
      set: async (key: string, value: JsonValue) => {
        calls.push(`set:${key}`);
        stored = value;
      },
      delete: async (key: string) => {
        calls.push(`delete:${key}`);
        stored = undefined;
      },
      keys: async () => (stored === undefined ? [] : [BOARD_STORAGE_KEY]),
    },
  };
}

describe('store assignee round trip and canonical key order', () => {
  test('round-trips verbatim assigneeProjectId with and without priority/comments and preserves canonical order', async () => {
    const comment = {
      author: 'Ann',
      authorKind: 'human' as const,
      text: 'Note',
      createdAtIso: '2026-12-04T02:00:00.000Z',
    };
    const state: BoardState = {
      columns: BOARD_COLUMNS,
      userLabel: 'Ann',
      tasks: [
        sampleTask({
          id: 'full',
          priority: 1,
          comments: [comment],
          assigneeProjectId: ' proj-1 ',
        }),
        sampleTask({
          id: 'assigned-only',
          assigneeProjectId: ' proj-2 ',
        }),
        sampleTask({ id: 'unassigned' }),
      ],
    };

    const raw = serializeBoardState(state) as {
      tasks: Array<Record<string, JsonValue>>;
      userLabel?: string;
    };
    expect(Object.keys(raw)).toEqual(['tasks', 'userLabel']);
    expect(Object.keys(raw.tasks[0] ?? {})).toEqual([
      'id',
      'title',
      'description',
      'columnId',
      'createdAtIso',
      'updatedAtIso',
      'priority',
      'comments',
      'assigneeProjectId',
    ]);
    expect(Object.keys(raw.tasks[1] ?? {})).toEqual([
      'id',
      'title',
      'description',
      'columnId',
      'createdAtIso',
      'updatedAtIso',
      'assigneeProjectId',
    ]);
    expect(Object.keys(raw.tasks[2] ?? {})).toEqual([
      'id',
      'title',
      'description',
      'columnId',
      'createdAtIso',
      'updatedAtIso',
    ]);
    expect('assigneeProjectId' in (raw.tasks[2] ?? {})).toBe(false);

    const host = spyStorage();
    const repo = createHostBoardRepository(host.storage);
    await repo.saveBoard(BOARD_STORAGE_KEY, state);
    const loaded = await repo.loadBoard(BOARD_STORAGE_KEY);

    expect(loaded).toEqual(state);
    expect(loaded.tasks[0]?.assigneeProjectId).toBe(' proj-1 ');
    expect(loaded.tasks[1]?.assigneeProjectId).toBe(' proj-2 ');
    expect('assigneeProjectId' in (loaded.tasks[2] ?? {})).toBe(false);
    expect(
      Object.keys(serializeBoardState({ columns: BOARD_COLUMNS, tasks: [] }) as object),
    ).toEqual(['tasks']);
  });

  test('strips unknown task keys while retaining assigneeProjectId', () => {
    const raw: JsonValue = {
      tasks: [
        {
          id: 't1',
          title: 'One',
          description: 'Body',
          columnId: 'todo',
          createdAtIso: '2026-12-04T00:00:00.000Z',
          updatedAtIso: '2026-12-04T01:00:00.000Z',
          assigneeProjectId: 'p1',
          futureKey: 'x',
        },
      ],
    };

    const loaded = deserializeBoardState(raw);
    const serialized = serializeBoardState(loaded) as {
      tasks: Array<Record<string, JsonValue>>;
    };

    expect('futureKey' in (loaded.tasks[0] ?? {})).toBe(false);
    expect(loaded.tasks[0]?.assigneeProjectId).toBe('p1');
    expect('futureKey' in (serialized.tasks[0] ?? {})).toBe(false);
    expect(serialized.tasks[0]?.assigneeProjectId).toBe('p1');
  });

  test('slice 4 and slice 5 boards without assigneeProjectId stay byte-identical and load without writes', async () => {
    const slice4Raw: JsonValue = {
      tasks: [
        {
          id: 't1',
          title: 'Slice 4',
          description: 'Body',
          columnId: 'todo',
          createdAtIso: '2026-12-04T00:00:00.000Z',
          updatedAtIso: '2026-12-04T01:00:00.000Z',
          priority: 2,
        },
      ],
    };
    const slice5Raw: JsonValue = {
      tasks: [
        {
          id: 't2',
          title: 'Slice 5',
          description: 'Body',
          columnId: 'review',
          createdAtIso: '2026-12-04T00:00:00.000Z',
          updatedAtIso: '2026-12-04T01:00:00.000Z',
          comments: [
            {
              author: 'Ann',
              authorKind: 'human',
              text: 'Hello',
              createdAtIso: '2026-12-04T02:00:00.000Z',
            },
          ],
        },
      ],
      userLabel: 'Ann',
    };

    for (const raw of [slice4Raw, slice5Raw]) {
      const host = spyStorage(raw);
      const loaded = await createHostBoardRepository(host.storage).loadBoard(BOARD_STORAGE_KEY);
      expect('assigneeProjectId' in (loaded.tasks[0] ?? {})).toBe(false);
      expect(JSON.stringify(serializeBoardState(loaded))).toBe(JSON.stringify(raw));
      expect(host.calls).toEqual([`get:${BOARD_STORAGE_KEY}`]);
    }
  });
});

describe('store assignee validation and size checks', () => {
  test('rejects malformed assigneeProjectId values with Invalid task record: malformed fields', () => {
    const invalidValues: JsonValue[] = [null, '', '   ', '\t\n', 42, true, [], {}];

    for (const bad of invalidValues) {
      const payload: JsonValue = {
        tasks: [
          {
            id: 't1',
            title: 'One',
            description: 'Body',
            columnId: 'todo',
            createdAtIso: '2026-12-04T00:00:00.000Z',
            updatedAtIso: '2026-12-04T01:00:00.000Z',
            assigneeProjectId: bad,
          },
        ],
      };

      expect(() => deserializeBoardState(payload)).toThrow('Invalid task record: malformed fields');
    }
  });

  test('validates task assigneeProjectId before top-level userLabel', () => {
    const payload: JsonValue = {
      tasks: [
        {
          id: 't1',
          title: 'One',
          description: 'Body',
          columnId: 'todo',
          createdAtIso: '2026-12-04T00:00:00.000Z',
          updatedAtIso: '2026-12-04T01:00:00.000Z',
          assigneeProjectId: '',
        },
      ],
      userLabel: 123,
    };

    expect(() => deserializeBoardState(payload)).toThrow('Invalid task record: malformed fields');
  });

  test('loads oversize assigned board without writing and rejects oversize saveBoard without writing', async () => {
    const largeState: BoardState = {
      columns: BOARD_COLUMNS,
      tasks: [
        sampleTask({
          id: 'big',
          description: 'x'.repeat(GUEST_STORAGE_VALUE_BYTES + 100),
          assigneeProjectId: 'proj-1',
        }),
      ],
    };
    const oversizedJson = serializeBoardState(largeState);
    const bytes = new TextEncoder().encode(JSON.stringify(oversizedJson)).length;
    expect(bytes).toBeGreaterThan(GUEST_STORAGE_VALUE_BYTES);

    const loadHost = spyStorage(oversizedJson);
    const loadRepo = createHostBoardRepository(loadHost.storage);
    const loaded = await loadRepo.loadBoard(BOARD_STORAGE_KEY);
    expect(loaded).toEqual(largeState);
    expect(loadHost.calls).toEqual([`get:${BOARD_STORAGE_KEY}`]);

    const saveHost = spyStorage();
    const saveRepo = createHostBoardRepository(saveHost.storage);
    await expect(saveRepo.saveBoard(BOARD_STORAGE_KEY, largeState)).rejects.toThrow(
      `Board is too large for host storage: ${String(bytes)} bytes, limit ${String(GUEST_STORAGE_VALUE_BYTES)}`,
    );
    expect(saveHost.calls).toEqual([]);

    for (const blank of ['', '   ', '\t\n']) {
      const invalidState: BoardState = {
        columns: BOARD_COLUMNS,
        tasks: [sampleTask({ assigneeProjectId: blank })],
      };
      expect(() => serializeBoardState(invalidState)).toThrow('Invalid board payload in storage');
      await expect(saveRepo.saveBoard(BOARD_STORAGE_KEY, invalidState)).rejects.toThrow(
        'Invalid board payload in storage',
      );
    }
    expect(saveHost.calls).toEqual([]);
  });
});
