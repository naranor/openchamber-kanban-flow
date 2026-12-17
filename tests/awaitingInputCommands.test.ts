import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  type BoardState,
  blockAwaitingInput,
  completeCard,
  resumeBlockedSession,
  type TaskCard,
  unblockCard,
} from '../src/domain/index.ts';
import { boardOf, NOW_ISO, seedCard } from './support/host.ts';

const T1 = '2026-12-15T00:00:00.000Z';
const T2 = '2026-12-15T00:05:00.000Z';
const T3 = '2026-12-15T00:10:00.000Z';

function runningCard(extra: Partial<TaskCard> = {}): TaskCard {
  return {
    ...seedCard('c', 'running', 'c', undefined, 'proj', undefined, 'ses-1'),
    runAttempts: [{ startedAtIso: NOW_ISO, sessionId: 'ses-1' }],
    ...extra,
  };
}

function awaiting(kind: 'question' | 'permission' = 'question'): BoardState {
  return blockAwaitingInput(boardOf(runningCard()), { id: 'c', kind, nowIso: T1 });
}

function firstCard(board: BoardState): TaskCard {
  const card = board.tasks[0];
  if (card === undefined) throw new Error('missing card');
  return card;
}

describe('blockAwaitingInput', () => {
  test('blocks a running card, closes the attempt, keeps the session', () => {
    const card = firstCard(awaiting());
    expect(card.columnId).toBe('blocked');
    expect(card.blockType).toBe('needs_input');
    expect(card.awaitingInput).toBe('question');
    expect(card.assigneeSessionId).toBe('ses-1');
    expect(card.runAttempts?.[0]).toMatchObject({
      outcome: 'blocked',
      endedAtIso: T1,
      summary: 'Waiting for user input: question',
    });
  });

  test('unknown kind blocks with the matching summary', () => {
    const next = blockAwaitingInput(boardOf(runningCard()), {
      id: 'c',
      kind: 'unknown',
      nowIso: T1,
    });
    expect(firstCard(next).awaitingInput).toBe('unknown');
    expect(firstCard(next).runAttempts?.[0]?.summary).toBe('Waiting for user input: unknown');
  });

  test('leaves block memory untouched', () => {
    const board = boardOf(runningCard({ blockReason: 'r', blockRetryCount: 2 }));
    const next = blockAwaitingInput(board, { id: 'c', kind: 'permission', nowIso: T1 });
    expect(firstCard(next)).toMatchObject({ blockReason: 'r', blockRetryCount: 2 });
  });

  test('refuses missing card, blank time, non-running and missing session', () => {
    const input = { id: 'c', kind: 'question' as const, nowIso: T1 };
    expect(() => blockAwaitingInput(boardOf(runningCard()), { ...input, id: 'x' })).toThrow(
      'Card not found: x',
    );
    expect(() => blockAwaitingInput(boardOf(runningCard()), { ...input, nowIso: ' ' })).toThrow(
      'Timestamp is required',
    );
    expect(() => blockAwaitingInput(boardOf(seedCard('c', 'ready')), input)).toThrow(
      'Card must be in Running to await input',
    );
    expect(() => blockAwaitingInput(boardOf(seedCard('c', 'running')), input)).toThrow(
      'Card has no session to await input',
    );
  });

  test('event order is run_ended, awaiting_input, moved', () => {
    const result = applyBoardCommand(
      boardOf(runningCard()),
      { type: 'blockAwaitingInput', input: { id: 'c', kind: 'question', nowIso: T1 } },
      0,
    );
    expect(result.events.map((event) => event.kind)).toEqual([
      'card.run_ended',
      'card.awaiting_input',
      'card.moved',
    ]);
  });
});

describe('resumeBlockedSession', () => {
  test('returns to running on the same session with a new open attempt', () => {
    const card = firstCard(resumeBlockedSession(awaiting(), { id: 'c', nowIso: T2 }));
    expect(card.columnId).toBe('running');
    expect(card.blockType).toBeUndefined();
    expect(card.awaitingInput).toBeUndefined();
    expect(card.assigneeSessionId).toBe('ses-1');
    expect(card.runAttempts).toHaveLength(2);
    expect(card.runAttempts?.[1]).toEqual({ startedAtIso: T2, sessionId: 'ses-1' });
  });

  test('ignores maxConcurrentRunning', () => {
    const base = awaiting();
    const other = seedCard('o', 'running', 'o', undefined, 'proj', undefined, 'ses-2');
    const board: BoardState = { ...base, tasks: [...base.tasks, other], maxConcurrentRunning: 1 };
    const next = resumeBlockedSession(board, { id: 'c', nowIso: T2 });
    expect(next.tasks.filter((task) => task.columnId === 'running')).toHaveLength(2);
  });

  test('repeated waits stay blocked and never route to triage', () => {
    const resumed = resumeBlockedSession(awaiting(), { id: 'c', nowIso: T2 });
    const again = blockAwaitingInput(resumed, { id: 'c', kind: 'question', nowIso: T3 });
    expect(firstCard(again).columnId).toBe('blocked');
    expect(firstCard(again).runAttempts).toHaveLength(2);
  });

  test('refuses missing card, blank time, plain blocked card and missing session', () => {
    const plain = boardOf({
      ...seedCard('c', 'blocked', 'c', undefined, 'proj', undefined, 'ses-1'),
      blockType: 'needs_input',
    });
    expect(() => resumeBlockedSession(plain, { id: 'c', nowIso: T2 })).toThrow(
      'Card is not awaiting input',
    );
    expect(() => resumeBlockedSession(awaiting(), { id: 'x', nowIso: T2 })).toThrow(
      'Card not found: x',
    );
    expect(() => resumeBlockedSession(awaiting(), { id: 'c', nowIso: ' ' })).toThrow(
      'Timestamp is required',
    );
    const { assigneeSessionId: _session, ...noSession } = firstCard(awaiting());
    expect(() => resumeBlockedSession(boardOf(noSession), { id: 'c', nowIso: T2 })).toThrow(
      'Card has no session to resume',
    );
  });

  test('events are session_resumed then moved', () => {
    const result = applyBoardCommand(
      awaiting(),
      { type: 'resumeBlockedSession', input: { id: 'c', nowIso: T2 } },
      0,
    );
    expect(result.events.map((event) => event.kind)).toEqual([
      'card.session_resumed',
      'card.moved',
    ]);
  });

  test('raw moveCard cannot take an awaiting card to running', () => {
    expect(() =>
      applyBoardCommand(
        awaiting(),
        { type: 'moveCard', input: { id: 'c', columnId: 'running', nowIso: T2 } },
        0,
      ),
    ).toThrow('Cannot move card out of Blocked until the error is resolved');
  });
});

describe('leaving blocked clears the marker', () => {
  test('unblockCard drops awaitingInput and blockType', () => {
    const card = firstCard(unblockCard(awaiting('permission'), { id: 'c', nowIso: T2 }));
    expect(card.awaitingInput).toBeUndefined();
    expect(card.blockType).toBeUndefined();
  });

  test('raw move to triage drops awaitingInput', () => {
    const result = applyBoardCommand(
      awaiting(),
      { type: 'moveCard', input: { id: 'c', columnId: 'triage', nowIso: T2 } },
      0,
    );
    expect(firstCard(result.board).awaitingInput).toBeUndefined();
  });

  test('completeCard drops awaitingInput', () => {
    const card = firstCard(completeCard(awaiting(), { id: 'c', summary: 'done', nowIso: T2 }));
    expect(card.columnId).toBe('done');
    expect(card.awaitingInput).toBeUndefined();
  });
});
