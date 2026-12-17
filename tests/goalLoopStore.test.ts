import { describe, expect, test } from 'bun:test';
import type { JsonValue } from '@openchamber/sdk';
import {
  BOARD_COLUMNS,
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
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

function goalCard(): TaskCard {
  return {
    id: 'goal',
    title: 'Goal',
    description: 'Reach the goal.',
    columnId: 'running',
    createdAtIso: NOW,
    updatedAtIso: NOW,
    tenant: 'acme',
    skills: ['skill'],
    model: 'model',
    modelProvider: 'provider',
    goal: true,
    goalMoveLimit: 3,
    goalMoveCount: 2,
    goalJudgeStatus: 'pending',
    goalLastJudgedReplyHash: HASH_A,
    goalContinueFailedReplyHash: HASH_B,
  };
}

function boardOf(task: TaskCard): BoardState {
  return { columns: BOARD_COLUMNS, tasks: [task] };
}

describe('goal loop board persistence', () => {
  test('round-trips goal fields after runtime pin in canonical order', () => {
    const raw = serializeBoardState(boardOf(goalCard())) as {
      tasks: Array<Record<string, JsonValue>>;
    };
    const task = raw.tasks[0];

    expect(task).toBeDefined();
    expect(Object.keys(task ?? {})).toEqual([
      'id',
      'title',
      'description',
      'columnId',
      'createdAtIso',
      'updatedAtIso',
      'tenant',
      'skills',
      'model',
      'modelProvider',
      'goal',
      'goalMoveLimit',
      'goalMoveCount',
      'goalJudgeStatus',
      'goalLastJudgedReplyHash',
      'goalContinueFailedReplyHash',
    ]);
    expect(deserializeBoardState(raw as unknown as JsonValue).tasks[0]).toEqual(goalCard());
  });

  test('rejects malformed goal fields with the task record error', () => {
    const raw = serializeBoardState(boardOf(goalCard())) as {
      tasks: Array<Record<string, JsonValue>>;
    };
    const malformed = {
      ...raw,
      tasks: [{ ...raw.tasks[0], goalMoveLimit: 0 }],
    };

    expect(() => deserializeBoardState(malformed as unknown as JsonValue)).toThrow(
      'Invalid task record: malformed fields',
    );
  });

  test('round-trips goal event payloads with contiguous sequence numbers', () => {
    const events: BoardEvent[] = [
      {
        kind: 'card.goal_judge_pending',
        cardId: 'goal',
        timestamp: NOW,
        seq: 1,
      },
      {
        kind: 'card.goal_judged',
        cardId: 'goal',
        verdict: 'continue',
        reason: 'Keep working.',
        replyHash: HASH_A,
        timestamp: NOW,
        seq: 2,
      },
      {
        kind: 'card.goal_continue_failed',
        cardId: 'goal',
        replyHash: HASH_A,
        timestamp: NOW,
        seq: 3,
      },
    ];

    const roundTrip = deserializeEventLog(serializeEventLog(events));
    expect(roundTrip).toEqual(events);
  });
});
