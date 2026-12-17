import { describe, expect, test } from 'bun:test';
import {
  createEmptyBoard,
  type BoardEvent,
  type BoardState,
  type TaskCard,
} from '../src/domain/index.ts';
import {
  deserializeBoardState,
  deserializeEventLog,
  serializeBoardState,
  serializeEventLog,
} from '../src/store/index.ts';

const NOW = '2026-12-05T12:00:00.000Z';

function task(id: string, overrides: Partial<TaskCard> = {}): TaskCard {
  return {
    id,
    title: id,
    description: '',
    columnId: 'ready',
    createdAtIso: NOW,
    updatedAtIso: NOW,
    ...overrides,
  };
}

describe('pr completion contract store', () => {
  test('round-trips PR fields and rejection event with lineage', () => {
    const board: BoardState = {
      ...createEmptyBoard(),
      tasks: [
        task('c1', {
          tenant: 'acme',
          skills: ['s'],
          model: 'm',
          modelProvider: 'p',
          goal: true,
          goalMoveLimit: 2,
          prCompletionContract: 'acme/app',
          prBoundUrl: 'https://github.com/acme/app/pull/1',
        }),
      ],
    };
    const events: BoardEvent[] = [
      {
        kind: 'card.pr_completion_rejected',
        cardId: 'c1',
        reason: 'pending',
        checkLinks: [{ name: 'ci', url: 'https://example.com/ci', state: 'pending' }],
        timestamp: NOW,
        seq: 1,
      },
    ];
    const parsed = deserializeBoardState(serializeBoardState(board));
    expect(parsed.tasks[0]?.prCompletionContract).toBe('acme/app');
    expect(parsed.tasks[0]?.prBoundUrl).toBe('https://github.com/acme/app/pull/1');
    expect(parsed.tasks[0]?.tenant).toBe('acme');
    expect(parsed.tasks[0]?.goal).toBe(true);
    expect(deserializeEventLog(serializeEventLog(events))).toEqual(events);
  });

  test('malformed PR field types fail', () => {
    const raw = serializeBoardState({
      ...createEmptyBoard(),
      tasks: [task('c1')],
    }) as Record<string, unknown>;
    const tasks = raw.tasks as Array<Record<string, unknown>>;
    tasks[0] = { ...tasks[0], prCompletionContract: 1 };
    expect(() => deserializeBoardState(raw as never)).toThrow();
  });

  test('malformed rejection event is skipped', () => {
    expect(
      deserializeEventLog({
        events: [
          {
            kind: 'card.pr_completion_rejected',
            cardId: 'c1',
            reason: '',
            checkLinks: [],
            timestamp: NOW,
            seq: 1,
          },
        ],
      }),
    ).toEqual([]);
    expect(
      deserializeEventLog({
        events: [
          {
            kind: 'card.pr_completion_rejected',
            cardId: 'c1',
            reason: 'x',
            checkLinks: 'nope',
            timestamp: NOW,
            seq: 1,
          },
        ],
      }),
    ).toEqual([]);
  });
});
