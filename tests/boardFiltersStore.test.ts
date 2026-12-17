import { describe, expect, spyOn, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES, type JsonValue } from '@openchamber/sdk';
import { BOARD_COLUMNS, type BoardFilters, type BoardState } from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  createHostBoardRepository,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';
import { fakeHost } from './support/host.ts';

const SLICE_4_JSON = JSON.stringify({
  tasks: [
    {
      id: 'c1',
      title: 'T',
      description: 'D',
      columnId: 'todo',
      createdAtIso: '2026-12-04T00:00:00.000Z',
      updatedAtIso: '2026-12-04T00:00:00.000Z',
    },
  ],
});

const SLICE_6_JSON = JSON.stringify({
  tasks: [
    {
      id: 'c2',
      title: 'A',
      description: '',
      columnId: 'todo',
      createdAtIso: '2026-12-04T00:00:00.000Z',
      updatedAtIso: '2026-12-04T00:00:00.000Z',
      comments: [
        {
          author: 'Ann',
          authorKind: 'human',
          text: 'hi',
          createdAtIso: '2026-12-04T00:01:00.000Z',
        },
      ],
      assigneeProjectId: 'p1',
    },
  ],
  userLabel: 'Ann',
});

describe('board repository filters serialization and validation', () => {
  test('round trip preserves filter values, top-level key order, and canonical filter key order', () => {
    const raw: JsonValue = {
      tasks: [],
      userLabel: 'Ann',
      filters: {
        showArchived: true,
        assigneeProjectId: ' p1 ',
        search: '  hi ',
      },
    };
    const state = deserializeBoardState(raw);
    expect(state).toEqual({
      columns: BOARD_COLUMNS,
      tasks: [],
      userLabel: 'Ann',
      filters: {
        search: '  hi ',
        assigneeProjectId: ' p1 ',
        showArchived: true,
      },
    });
    expect(Object.keys(state.filters ?? {})).toEqual([
      'search',
      'assigneeProjectId',
      'showArchived',
    ]);

    const encoded = serializeBoardState(state) as Record<string, JsonValue>;
    expect(Object.keys(encoded)).toEqual(['tasks', 'userLabel', 'filters']);
    expect(Object.keys((encoded.filters as Record<string, JsonValue>) ?? {})).toEqual([
      'search',
      'assigneeProjectId',
      'showArchived',
    ]);
    expect(encoded.filters).toEqual({
      search: '  hi ',
      assigneeProjectId: ' p1 ',
      showArchived: true,
    });
  });

  test('empty tasks with filters does not collapse while empty tasks without filters returns empty board', () => {
    const withFilters = deserializeBoardState({ tasks: [], filters: { showArchived: true } });
    expect(withFilters).toEqual({
      columns: BOARD_COLUMNS,
      tasks: [],
      filters: { showArchived: true },
    });

    const withoutFilters = deserializeBoardState({ tasks: [] });
    expect(withoutFilters.columns).toEqual(BOARD_COLUMNS);
    expect(withoutFilters.tasks).toEqual([]);
    expect(withoutFilters.nudgeMaxAttempts).toBeUndefined();
    expect('filters' in withoutFilters).toBe(false);
  });

  test('slice 4 and slice 6 payloads stay byte-identical and load writes nothing', async () => {
    for (const rawText of [SLICE_4_JSON, SLICE_6_JSON]) {
      const parsed = JSON.parse(rawText) as JsonValue;
      const state = deserializeBoardState(parsed);
      expect('filters' in state).toBe(false);
      expect(JSON.stringify(serializeBoardState(state))).toBe(rawText);

      const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, parsed]]));
      const setSpy = spyOn(fake.host.storage, 'set');
      const loaded = await createHostBoardRepository(fake.host.storage).loadBoard(
        BOARD_STORAGE_KEY,
      );
      expect(loaded).toEqual(state);
      expect(setSpy).toHaveBeenCalledTimes(0);
    }
  });

  test('rejects malformed or non-canonical filters in storage', () => {
    const malformed: unknown[] = [
      null,
      [],
      'x',
      {},
      { unknown: 1 },
      { unknown: 1, showArchived: true },
      { search: '' },
      { search: 12 },
      { assigneeProjectId: '' },
      { assigneeProjectId: '   ' },
      { assigneeProjectId: null },
      { showArchived: false },
      { showArchived: 'true' },
      { showArchived: 1 },
    ];
    for (const entry of malformed) {
      expect(() => deserializeBoardState({ tasks: [], filters: entry } as JsonValue)).toThrow(
        'Invalid board payload in storage',
      );
    }
  });

  test('validates tasks before top-level userLabel and filters', () => {
    expect(() =>
      deserializeBoardState({
        tasks: [
          {
            id: 'c1',
            title: 'T',
            description: 'D',
            columnId: 'todo',
            createdAtIso: 'T1',
            updatedAtIso: 'T2',
            assigneeProjectId: '   ',
          },
        ],
        userLabel: '',
        filters: {},
      }),
    ).toThrow('Invalid task record: malformed fields');
  });

  test('in-memory serialize omits inactive filters and rejects blank assigneeProjectId before storage.set', async () => {
    const inactive: BoardState = {
      columns: BOARD_COLUMNS,
      tasks: [],
      filters: { search: '', showArchived: false } as unknown as BoardFilters,
    };
    const encodedInactive = serializeBoardState(inactive) as Record<string, JsonValue>;
    expect('filters' in encodedInactive).toBe(false);

    const blankAssignee: BoardState = {
      columns: BOARD_COLUMNS,
      tasks: [],
      filters: { assigneeProjectId: '   ' },
    };
    expect(() => serializeBoardState(blankAssignee)).toThrow('Invalid board payload in storage');

    const fake = fakeHost();
    const repo = createHostBoardRepository(fake.host.storage);
    await expect(repo.saveBoard(BOARD_STORAGE_KEY, blankAssignee)).rejects.toThrow(
      'Invalid board payload in storage',
    );
    expect(fake.sets).toHaveLength(0);
  });

  test('saveBoard rejects oversize board with filters without writing while loadBoard reads it', async () => {
    const bigBoard: BoardState = {
      columns: BOARD_COLUMNS,
      tasks: [
        {
          id: 'big',
          title: 'Big',
          description: '',
          columnId: 'todo',
          createdAtIso: '2026-12-04T00:00:00.000Z',
          updatedAtIso: '2026-12-04T00:00:00.000Z',
        },
      ],
      filters: { search: 'x'.repeat(GUEST_STORAGE_VALUE_BYTES) },
    };

    const fake = fakeHost();
    await expect(
      createHostBoardRepository(fake.host.storage).saveBoard(BOARD_STORAGE_KEY, bigBoard),
    ).rejects.toThrow(
      new RegExp(
        `^Board is too large for host storage: \\d+ bytes, limit ${String(GUEST_STORAGE_VALUE_BYTES)}$`,
      ),
    );
    expect(fake.sets).toHaveLength(0);

    const seeded = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(bigBoard)]]));
    const loaded = await createHostBoardRepository(seeded.host.storage).loadBoard(
      BOARD_STORAGE_KEY,
    );
    expect(loaded).toEqual(bigBoard);
  });
});
