import { describe, expect, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES, type JsonValue } from '@openchamber/sdk';
import { BOARD_COLUMNS, type BoardState, type TaskCard } from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  createHostBoardRepository,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';
import { boardOf, fakeHost, seedCard } from './support/host.ts';

function withParents(task: TaskCard, parentIds: readonly string[]): TaskCard {
  return { ...task, parentIds };
}

describe('card dependency storage persistence and graph integrity', () => {
  test('round-trips parentIds verbatim as canonical last task key, omits empty/absent, keeps slice 4/6/7 byte-identical, and never writes on loadBoard', async () => {
    const pSpace = seedCard(' p ', 'done', 'Spaced Parent');
    const c = withParents(
      seedCard(
        'c',
        'todo',
        'Child',
        [{ author: 'Ann', authorKind: 'human', text: 'hi', createdAtIso: 'T0' }],
        'proj',
      ),
      [' p '],
    );
    const slice7Payload: JsonValue = {
      tasks: [
        {
          id: 's7',
          title: 'Legacy',
          description: '',
          columnId: 'todo',
          createdAtIso: '2026-12-04T00:00:00.000Z',
          updatedAtIso: '2026-12-04T00:00:00.000Z',
          priority: 1,
          comments: [{ author: 'Ann', authorKind: 'human', text: 'hi', createdAtIso: 'T0' }],
          assigneeProjectId: 'proj',
        },
      ],
      userLabel: 'Ann',
      filters: { search: 'Leg', showArchived: true },
    };
    expect(JSON.stringify(serializeBoardState(deserializeBoardState(slice7Payload)))).toBe(
      JSON.stringify(slice7Payload),
    );

    const payload = serializeBoardState(boardOf(pSpace, c)) as {
      tasks: Array<Record<string, unknown>>;
    };
    const childObj = payload.tasks[1] ?? {};
    expect(Object.keys(childObj)).toEqual([
      'id',
      'title',
      'description',
      'columnId',
      'createdAtIso',
      'updatedAtIso',
      'comments',
      'assigneeProjectId',
      'parentIds',
      'triageSpecified',
    ]);
    expect(childObj.parentIds).toEqual([' p ']);

    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, payload as unknown as JsonValue]]));
    const loaded = await createHostBoardRepository(fake.host.storage).loadBoard(BOARD_STORAGE_KEY);
    expect(fake.setCalls).toBe(0);
    expect(loaded.tasks[1]?.parentIds).toEqual([' p ']);
    expect('parentIds' in (loaded.tasks[0] ?? {})).toBe(false);
  });

  test('rejects malformed per-task parentIds before board-level checks with Invalid task record: malformed fields', () => {
    const badEntries: unknown[] = [null, [], {}, [''], ['   '], [12], ['p', 'p'], ['c']];
    for (const bad of badEntries) {
      const raw = {
        columns: BOARD_COLUMNS.map((col) => ({ id: col.id, title: col.title })),
        tasks: [
          {
            id: 'c',
            title: 'C',
            description: '',
            columnId: 'todo',
            createdAtIso: 'T0',
            updatedAtIso: 'T0',
            parentIds: bad,
          },
          {
            id: 'c',
            title: 'Dup',
            description: '',
            columnId: 'todo',
            createdAtIso: 'T0',
            updatedAtIso: 'T0',
          },
        ],
        userLabel: 99,
      } as unknown as JsonValue;
      expect(() => deserializeBoardState(raw)).toThrow('Invalid task record: malformed fields');
    }
  });

  test('rejects duplicate ids, dangling parents, and 2/3-node cycles on deserialize and serialize (including oversize) without writing', async () => {
    const rawFrom = (tasks: unknown[]): JsonValue =>
      ({
        columns: BOARD_COLUMNS.map((col) => ({ id: col.id, title: col.title })),
        tasks,
      }) as unknown as JsonValue;
    const baseTask = (id: string, parentIds?: readonly string[]) => ({
      id,
      title: id,
      description: '',
      columnId: 'todo',
      createdAtIso: 'T0',
      updatedAtIso: 'T0',
      ...(parentIds === undefined ? {} : { parentIds }),
    });

    for (const tasks of [
      [baseTask('dup'), baseTask('dup')],
      [baseTask('c', ['ghost'])],
      [baseTask('a', ['b']), baseTask('b', ['a'])],
      [baseTask('a', ['c']), baseTask('b', ['a']), baseTask('c', ['b'])],
    ]) {
      expect(() => deserializeBoardState(rawFrom(tasks))).toThrow(
        'Invalid board payload in storage',
      );
    }

    const emptyParentBoard = boardOf({ ...seedCard('a', 'todo'), parentIds: [] });
    const serialized = serializeBoardState(emptyParentBoard) as {
      tasks: Array<Record<string, unknown>>;
    };
    expect('parentIds' in (serialized.tasks[0] ?? {})).toBe(false);

    const filler = 'x'.repeat(GUEST_STORAGE_VALUE_BYTES);
    const badInMemory: BoardState[] = [
      boardOf(withParents(seedCard('a', 'todo'), 'bad' as unknown as string[])),
      boardOf(withParents(seedCard('a', 'todo'), [12 as unknown as string])),
      boardOf(withParents(seedCard('a', 'todo'), [''])),
      boardOf(withParents(seedCard('a', 'todo'), ['   '])),
      boardOf(withParents(seedCard('a', 'todo'), ['b', 'b']), seedCard('b', 'todo')),
      boardOf(withParents(seedCard('a', 'todo'), ['a'])),
      boardOf(seedCard('dup', 'todo'), seedCard('dup', 'done')),
      boardOf(withParents(seedCard('a', 'todo'), ['ghost'])),
      boardOf(
        withParents(seedCard('a', 'todo', filler), ['b']),
        withParents(seedCard('b', 'todo'), ['a']),
      ),
    ];
    const fake = fakeHost();
    const repo = createHostBoardRepository(fake.host.storage);
    for (const invalid of badInMemory) {
      expect(() => serializeBoardState(invalid)).toThrow('Invalid board payload in storage');
      await expect(repo.saveBoard(BOARD_STORAGE_KEY, invalid)).rejects.toThrow(
        'Invalid board payload in storage',
      );
    }
    expect(fake.setCalls).toBe(0);

    const bigValid = boardOf(
      seedCard('p', 'done', filler),
      withParents(seedCard('c', 'todo'), ['p']),
    );
    const bigRaw = serializeBoardState(bigValid);
    expect(deserializeBoardState(bigRaw)).toEqual(bigValid);
  });
});
