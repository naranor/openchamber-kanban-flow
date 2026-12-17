import { describe, expect, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES, type JsonValue } from '@openchamber/sdk';
import { BOARD_COLUMNS, type BoardState, type TaskCard } from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  createHostBoardRepository,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';
import { fakeHost } from './support/host.ts';

function sampleTask(extra: Partial<TaskCard> = {}): TaskCard {
  return {
    id: 't1',
    title: 'One',
    description: 'Body',
    columnId: 'running',
    createdAtIso: '2026-12-04T00:00:00.000Z',
    updatedAtIso: '2026-12-04T01:00:00.000Z',
    ...extra,
  };
}

describe('session start task storage round trip and coupled invariants', () => {
  test('round-trips assigneeSessionId verbatim in canonical key order and omits undefined in-memory optional', async () => {
    const parent = sampleTask({ id: 'p1', columnId: 'done' });
    const started = sampleTask({
      id: 't1',
      priority: 1,
      comments: [{ author: 'Ann', authorKind: 'human', text: 'Note', createdAtIso: 'T1' }],
      assigneeProjectId: ' proj-1 ',
      assigneeSessionId: ' ses-1 ',
      parentIds: ['p1'],
    });
    const inMemUndefined = {
      ...sampleTask({ id: 't2', assigneeProjectId: 'proj-1' }),
      assigneeSessionId: undefined,
    } as unknown as TaskCard;
    const state: BoardState = { columns: BOARD_COLUMNS, tasks: [parent, started, inMemUndefined] };

    const raw = serializeBoardState(state) as { tasks: Array<Record<string, JsonValue>> };
    expect(Object.keys(raw.tasks[1] ?? {})).toEqual([
      'id',
      'title',
      'description',
      'columnId',
      'createdAtIso',
      'updatedAtIso',
      'priority',
      'comments',
      'assigneeProjectId',
      'assigneeSessionId',
      'parentIds',
    ]);
    expect(Object.keys(raw.tasks[2] ?? {})).toEqual([
      'id',
      'title',
      'description',
      'columnId',
      'createdAtIso',
      'updatedAtIso',
      'assigneeProjectId',
    ]);
    expect('assigneeSessionId' in (raw.tasks[2] ?? {})).toBe(false);

    const fake = fakeHost();
    const repo = createHostBoardRepository(fake.host.storage);
    await repo.saveBoard(BOARD_STORAGE_KEY, { columns: BOARD_COLUMNS, tasks: [parent, started] });
    const loaded = await repo.loadBoard(BOARD_STORAGE_KEY);
    expect(loaded.tasks[1]?.assigneeSessionId).toBe(' ses-1 ');
    expect(loaded.tasks[1]?.assigneeProjectId).toBe(' proj-1 ');
  });

  test('slices 1-9 payloads without assigneeSessionId stay byte-identical', () => {
    const legacyRaw: JsonValue = {
      tasks: [
        {
          id: 'p1',
          title: 'Parent',
          description: '',
          columnId: 'done',
          createdAtIso: 'T0',
          updatedAtIso: 'T1',
        },
        {
          id: 'c1',
          title: 'Child',
          description: 'D',
          columnId: 'ready',
          createdAtIso: 'T0',
          updatedAtIso: 'T1',
          priority: 2,
          comments: [{ author: 'Ann', authorKind: 'human', text: 'Hi', createdAtIso: 'T1' }],
          assigneeProjectId: 'proj-1',
          parentIds: ['p1'],
        },
      ],
      userLabel: 'Ann',
      filters: { search: 'Child', assigneeProjectId: 'proj-1', showArchived: true },
    };
    const loaded = deserializeBoardState(legacyRaw);
    expect('assigneeSessionId' in (loaded.tasks[1] ?? {})).toBe(false);
    expect(JSON.stringify(serializeBoardState(loaded))).toBe(JSON.stringify(legacyRaw));
  });

  test('rejects coupled and malformed assigneeSessionId on deserialize before board checks and on serialize before size check', async () => {
    const badRawTasks: Array<Record<string, unknown>> = [
      {
        id: 't1',
        title: 'One',
        description: '',
        columnId: 'running',
        createdAtIso: 'T0',
        updatedAtIso: 'T1',
        assigneeSessionId: 'ses-1',
      },
      {
        id: 't1',
        title: 'One',
        description: '',
        columnId: 'running',
        createdAtIso: 'T0',
        updatedAtIso: 'T1',
        assigneeProjectId: 'p1',
        assigneeSessionId: null,
      },
      {
        id: 't1',
        title: 'One',
        description: '',
        columnId: 'running',
        createdAtIso: 'T0',
        updatedAtIso: 'T1',
        assigneeProjectId: 'p1',
        assigneeSessionId: '   ',
      },
      {
        id: 't1',
        title: 'One',
        description: '',
        columnId: 'running',
        createdAtIso: 'T0',
        updatedAtIso: 'T1',
        assigneeProjectId: 'p1',
        assigneeSessionId: 42,
      },
    ];
    for (const bad of badRawTasks) {
      expect(() =>
        deserializeBoardState({ tasks: [bad], userLabel: 999 } as unknown as JsonValue),
      ).toThrow('Invalid task record: malformed fields');
    }

    const fake = fakeHost();
    const repo = createHostBoardRepository(fake.host.storage);
    const badMemoryBoards: BoardState[] = [
      {
        columns: BOARD_COLUMNS,
        tasks: [
          sampleTask({
            description: 'x'.repeat(GUEST_STORAGE_VALUE_BYTES),
            assigneeSessionId: 'ses-1',
          }),
        ],
      },
      {
        columns: BOARD_COLUMNS,
        tasks: [
          sampleTask({
            description: 'x'.repeat(GUEST_STORAGE_VALUE_BYTES),
            assigneeProjectId: 'p1',
            assigneeSessionId: '   ',
          }),
        ],
      },
      {
        columns: BOARD_COLUMNS,
        tasks: [
          sampleTask({
            description: 'x'.repeat(GUEST_STORAGE_VALUE_BYTES),
            assigneeProjectId: '   ',
          }),
        ],
      },
      {
        columns: BOARD_COLUMNS,
        tasks: [
          sampleTask({
            description: 'x'.repeat(GUEST_STORAGE_VALUE_BYTES),
            assigneeProjectId: 'p1',
            assigneeSessionId: 99 as unknown as string,
          }),
        ],
      },
    ];
    for (const badBoard of badMemoryBoards) {
      expect(() => serializeBoardState(badBoard)).toThrow('Invalid board payload in storage');
      await expect(repo.saveBoard(BOARD_STORAGE_KEY, badBoard)).rejects.toThrow(
        'Invalid board payload in storage',
      );
    }
    expect(fake.setCalls).toBe(0);
  });
});
