import { describe, expect, test } from 'bun:test';
import {
  deserializeBoardState,
  deserializeEventLog,
  serializeBoardState,
} from '../src/store/index.ts';

describe('run history storage', () => {
  test('round-trips runAttempts before parentIds', () => {
    const raw = {
      tasks: [
        {
          id: 'p',
          title: 'P',
          description: '',
          columnId: 'done',
          createdAtIso: 'c',
          updatedAtIso: 'u',
        },
        {
          id: 'a',
          title: 'A',
          description: '',
          columnId: 'done',
          createdAtIso: 'c',
          updatedAtIso: 'u',
          workReport: 'reason',
          runAttempts: [
            {
              startedAtIso: 's',
              endedAtIso: 'e',
              outcome: 'completed',
              summary: 'sum',
            },
          ],
          parentIds: ['p'],
        },
      ],
    } as never;
    const state = deserializeBoardState(raw);
    const serialized = serializeBoardState(state) as { tasks: Record<string, unknown>[] };
    const keys = Object.keys(serialized.tasks[1] ?? {});
    const reviewIndex = keys.indexOf('workReport');
    const runsIndex = keys.indexOf('runAttempts');
    const parentsIndex = keys.indexOf('parentIds');
    expect(runsIndex).toBeGreaterThan(reviewIndex);
    expect(parentsIndex).toBeGreaterThan(runsIndex);
  });

  test('rejects malformed runAttempts and skips a run_ended event that carries handoff', () => {
    expect(() =>
      deserializeBoardState({
        tasks: [
          {
            id: 'a',
            title: 'A',
            description: '',
            columnId: 'running',
            createdAtIso: 'c',
            updatedAtIso: 'u',
            runAttempts: [
              { startedAtIso: 's', sessionId: 'x' },
              { startedAtIso: 's2', sessionId: 'y' },
            ],
          },
        ],
      } as never),
    ).toThrow('Invalid task record: malformed fields');

    expect(
      deserializeEventLog({
        events: [
          {
            kind: 'card.run_ended',
            cardId: 'a',
            outcome: 'completed',
            timestamp: 't',
            handoff: {},
          },
        ],
      } as never),
    ).toEqual([]);
  });
});
