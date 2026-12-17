import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  blockAwaitingInput,
  createEmptyBoard,
  rejectReview,
  requestReview,
  startCardSession,
  unblockCard,
  type BoardState,
} from '../src/domain/index.ts';
import { seedCard } from './support/host.ts';

const NOW = '2026-12-15T10:00:00.000Z';

function runningBoard(): BoardState {
  const board: BoardState = {
    ...createEmptyBoard(),
    tasks: [
      {
        ...seedCard('c1', 'ready', 'Work'),
        assigneeProjectId: 'p1',
      },
    ],
  };
  return startCardSession(board, {
    id: 'c1',
    projectId: 'p1',
    sessionId: 'ses-1',
    nowIso: NOW,
  });
}

describe('leave running clears assigneeSessionId', () => {
  test('raw move out of running clears session so redispatch can claim', () => {
    const moved = applyBoardCommand(runningBoard(), {
      type: 'moveCard',
      input: { id: 'c1', columnId: 'ready', nowIso: NOW },
    }).board;
    expect(moved.tasks.find((task) => task.id === 'c1')?.assigneeSessionId).toBeUndefined();
  });

  test('requestReview clears session', () => {
    const reviewed = requestReview(runningBoard(), {
      id: 'c1',
      summary: 'done work',
      nowIso: NOW,
    });
    expect(reviewed.tasks.find((task) => task.id === 'c1')?.assigneeSessionId).toBeUndefined();
  });

  test('rejectReview to ready leaves no session', () => {
    const reviewed = requestReview(runningBoard(), {
      id: 'c1',
      summary: 'done work',
      nowIso: NOW,
    });
    const rejected = rejectReview(reviewed, {
      id: 'c1',
      columnId: 'ready',
      reason: 'fix',
      nowIso: NOW,
    });
    const card = rejected.tasks.find((task) => task.id === 'c1');
    expect(card?.columnId).toBe('ready');
    expect(card?.assigneeSessionId).toBeUndefined();
  });

  test('typed block clears session', () => {
    const blocked = applyBoardCommand(runningBoard(), {
      type: 'blockCard',
      input: { id: 'c1', reason: 'stuck', nowIso: NOW },
    }).board;
    expect(blocked.tasks.find((task) => task.id === 'c1')?.assigneeSessionId).toBeUndefined();
  });

  test('blockAwaitingInput keeps session', () => {
    const waiting = blockAwaitingInput(runningBoard(), {
      id: 'c1',
      kind: 'question',
      nowIso: NOW,
    });
    expect(waiting.tasks.find((task) => task.id === 'c1')?.assigneeSessionId).toBe('ses-1');
  });

  test('unblock after typed block keeps memory but session stays absent', () => {
    const blocked = applyBoardCommand(runningBoard(), {
      type: 'blockCard',
      input: { id: 'c1', reason: 'stuck', nowIso: NOW },
    }).board;
    const unblocked = unblockCard(blocked, { id: 'c1', nowIso: NOW });
    expect(unblocked.tasks.find((task) => task.id === 'c1')?.assigneeSessionId).toBeUndefined();
  });
});
