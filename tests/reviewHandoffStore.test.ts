import { describe, expect, test } from 'bun:test';
import {
  deserializeBoardState,
  deserializeEventLog,
  serializeBoardState,
  serializeEventLog,
} from '../src/store/index.ts';

describe('review handoff storage', () => {
  test('round-trips workReport verbatim and drops reviewReturnReason', () => {
    const raw = {
      tasks: [
        {
          id: 'a',
          title: 'A',
          description: '',
          columnId: 'review',
          createdAtIso: 'created',
          updatedAtIso: 'updated',
          completionSummary: 'complete',
          reviewSummary: '  summary  ',
          workReport: '  ready  ',
          reviewReturnReason: 'old',
          parentIds: ['p'],
        },
        {
          id: 'p',
          title: 'P',
          description: '',
          columnId: 'done',
          createdAtIso: 'created',
          updatedAtIso: 'updated',
        },
      ],
    } as never;
    const state = deserializeBoardState(raw);
    const serialized = serializeBoardState(state) as unknown as {
      readonly tasks: readonly Record<string, unknown>[];
    };
    expect(serialized.tasks[0]).toEqual({
      id: 'a',
      title: 'A',
      description: '',
      columnId: 'review',
      createdAtIso: 'created',
      updatedAtIso: 'updated',
      completionSummary: 'complete',
      reviewSummary: '  summary  ',
      workReport: '  ready  ',
      parentIds: ['p'],
    });
    expect(state.tasks[0]?.workReport).toBe('  ready  ');
    expect('reviewReturnReason' in (state.tasks[0] ?? {})).toBe(false);
  });

  test('rejects blank and non-string workReport and reviewSummary on load', () => {
    const task = {
      id: 'a',
      title: 'A',
      description: '',
      columnId: 'review',
      createdAtIso: 'created',
      updatedAtIso: 'updated',
    };
    for (const bad of [
      { reviewSummary: null },
      { reviewSummary: '   ' },
      { reviewSummary: 1 },
      { workReport: null },
      { workReport: '   ' },
      { workReport: 1 },
    ]) {
      expect(() =>
        deserializeBoardState({
          tasks: [{ ...task, ...bad }],
        } as never),
      ).toThrow('Invalid task record: malformed fields');
    }
  });

  test('preserves a review requested event and strips unknown keys', () => {
    const events = [
      {
        kind: 'card.review_requested',
        cardId: 'a',
        summary: '  ready  ',
        timestamp: 'time',
        seq: 1,
        unknown: true,
      },
    ] as never;
    expect(deserializeEventLog(serializeEventLog(events))).toEqual([
      {
        kind: 'card.review_requested',
        cardId: 'a',
        summary: '  ready  ',
        timestamp: 'time',
        seq: 1,
      },
    ]);
  });
});
