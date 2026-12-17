import { describe, expect, test } from 'bun:test';
import {
  deserializeBoardState,
  deserializeEventLog,
  serializeBoardState,
  serializeEventLog,
} from '../src/store/index.ts';
import { BOARD_COLUMNS } from '../src/domain/index.ts';

const task = {
  id: 'a',
  title: 'A',
  description: '',
  columnId: 'done' as const,
  createdAtIso: 'T',
  updatedAtIso: 'T',
  assigneeProjectId: 'p',
  assigneeSessionId: 's',
  completionSummary: 'Shipped',
  comments: [{ author: 'Ann', authorKind: 'human' as const, text: 'Hi', createdAtIso: 'T' }],
  parentIds: ['p1'],
};

describe('agent board store', () => {
  test('coerces an absent comment authorKind to human and orders completionSummary', () => {
    const value = serializeBoardState({
      columns: BOARD_COLUMNS,
      tasks: [
        task,
        {
          id: 'p1',
          title: 'P',
          description: '',
          columnId: 'done',
          createdAtIso: 'T',
          updatedAtIso: 'T',
        },
      ],
    });
    const serializedTask = (value as { tasks: Array<Record<string, unknown>> }).tasks[0];
    expect(Object.keys(serializedTask ?? {})).toEqual([
      'id',
      'title',
      'description',
      'columnId',
      'createdAtIso',
      'updatedAtIso',
      'comments',
      'assigneeProjectId',
      'assigneeSessionId',
      'completionSummary',
      'parentIds',
    ]);
    expect(
      deserializeBoardState({
        tasks: [
          task,
          {
            id: 'p1',
            title: 'P',
            description: '',
            columnId: 'done',
            createdAtIso: 'T',
            updatedAtIso: 'T',
          },
        ],
      }).tasks[0]?.comments?.[0]?.authorKind,
    ).toBe('human');
  });

  test('serializes agent events and omits human authorKind', () => {
    const events = [
      { kind: 'card.commented' as const, cardId: 'a', author: 'Ann', timestamp: 'T' },
      {
        kind: 'card.commented' as const,
        cardId: 'a',
        author: 'Bot',
        authorKind: 'agent' as const,
        timestamp: 'T',
      },
      { kind: 'card.completed' as const, cardId: 'a', summary: 'Done', timestamp: 'T' },
      { kind: 'card.heartbeat' as const, cardId: 'a', timestamp: 'T', note: 'compiling' },
    ];
    expect(serializeEventLog(events)).toEqual({
      events: [
        { kind: 'card.commented', cardId: 'a', author: 'Ann', timestamp: 'T', seq: 1 },
        {
          kind: 'card.commented',
          cardId: 'a',
          author: 'Bot',
          authorKind: 'agent',
          timestamp: 'T',
          seq: 2,
        },
        { kind: 'card.completed', cardId: 'a', summary: 'Done', timestamp: 'T', seq: 3 },
        { kind: 'card.heartbeat', cardId: 'a', timestamp: 'T', note: 'compiling', seq: 4 },
      ],
    });
    expect(deserializeEventLog(serializeEventLog(events)).length).toBe(4);
  });
});
