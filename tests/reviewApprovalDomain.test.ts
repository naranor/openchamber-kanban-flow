import { describe, expect, test } from 'bun:test';
import {
  approveReview,
  BOARD_COLUMNS,
  type BoardState,
  type CardRunAttempt,
  type ColumnId,
  columnPlacementTargets,
  completeCard,
  moveCard,
  type RejectReviewInput,
  rejectReview,
  requestTriage,
} from '../src/domain/index.ts';

const NOW = '2026-12-14T12:00:00.000Z';

const attempts: CardRunAttempt[] = [
  {
    startedAtIso: 'T0',
    sessionId: 'session',
    endedAtIso: 'T1',
    outcome: 'completed',
    summary: 'built it',
  },
];

const card = (
  id: string,
  columnId: ColumnId,
  extra?: {
    readonly title?: string;
    readonly parentIds?: string[];
    readonly workReport?: string;
    readonly runAttempts?: CardRunAttempt[];
    readonly triageSpecified?: true;
    readonly blockReason?: string;
    readonly blockRetryCount?: number;
    readonly blockedFromReview?: true;
  },
) => ({
  id,
  title: extra?.title ?? id,
  description: '',
  columnId,
  createdAtIso: '2026-12-05T00:00:00.000Z',
  updatedAtIso: '2026-12-05T00:00:00.000Z',
  assigneeProjectId: 'project',
  assigneeSessionId: 'session',
  ...(extra?.parentIds === undefined ? {} : { parentIds: extra.parentIds }),
  ...(extra?.workReport === undefined ? {} : { workReport: extra.workReport }),
  ...(extra?.runAttempts === undefined ? {} : { runAttempts: extra.runAttempts }),
  ...(extra?.triageSpecified === undefined ? {} : { triageSpecified: extra.triageSpecified }),
  ...(extra?.blockReason === undefined ? {} : { blockReason: extra.blockReason }),
  ...(extra?.blockRetryCount === undefined ? {} : { blockRetryCount: extra.blockRetryCount }),
  ...(extra?.blockedFromReview === undefined ? {} : { blockedFromReview: extra.blockedFromReview }),
});

function board(tasks: BoardState['tasks']): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

function expectUnchanged(source: BoardState, run: () => void): void {
  const snap = structuredClone(source);
  run();
  expect(source).toEqual(snap);
}

describe('approveReview', () => {
  test('approves with a verbatim summary and keeps the worker report', () => {
    const before = board([card('a', 'review', { workReport: 'built it', runAttempts: attempts })]);
    const next = approveReview(before, { id: 'a', summary: '  verified  ', nowIso: NOW });
    expect(next.tasks[0]).toMatchObject({
      columnId: 'done',
      reviewSummary: '  verified  ',
      workReport: 'built it',
      updatedAtIso: NOW,
      runAttempts: attempts,
    });
    expect(next.tasks[0]).not.toHaveProperty('completionSummary');
    expect(before.tasks[0]?.columnId).toBe('review');
  });

  test('omits reviewSummary when summary is absent', () => {
    const next = approveReview(board([card('a', 'review', { workReport: 'built it' })]), {
      id: 'a',
      nowIso: NOW,
    });
    expect(next.tasks[0]?.columnId).toBe('done');
    expect(next.tasks[0]).not.toHaveProperty('reviewSummary');
    expect(next.tasks[0]?.workReport).toBe('built it');
    expect(next.tasks[0]).not.toHaveProperty('completionSummary');
  });

  test('validation errors leave the board unchanged', () => {
    const missing = board([]);
    expectUnchanged(missing, () => {
      expect(() => approveReview(missing, { id: 'x', nowIso: NOW })).toThrow('Card not found: x');
    });

    const notReview = board([card('a', 'todo')]);
    expectUnchanged(notReview, () => {
      expect(() => approveReview(notReview, { id: 'a', nowIso: NOW })).toThrow(
        'Card must be in Review to approve',
      );
    });

    const blankSummary = board([card('a', 'review', { workReport: 'built it' })]);
    expectUnchanged(blankSummary, () => {
      expect(() => approveReview(blankSummary, { id: 'a', summary: '   ', nowIso: NOW })).toThrow(
        'Review approval summary must not be blank',
      );
    });

    const blankTime = board([card('a', 'review')]);
    expectUnchanged(blankTime, () => {
      expect(() => approveReview(blankTime, { id: 'a', nowIso: '   ' })).toThrow(
        'Timestamp is required',
      );
    });

    const openParent = board([
      card('p', 'todo', { title: 'Parent' }),
      card('a', 'review', { parentIds: ['p'], workReport: 'built it' }),
    ]);
    expect(approveReview(openParent, { id: 'a', nowIso: NOW }).tasks[1]?.columnId).toBe('done');
  });

  test('does not promote a todo child when the approved card closes', () => {
    const before = board([
      card('a', 'review', { workReport: 'built it' }),
      card('c', 'todo', { parentIds: ['a'] }),
    ]);
    const next = approveReview(before, { id: 'a', nowIso: NOW });
    expect(next.tasks[0]?.columnId).toBe('done');
    expect(next.tasks[1]?.columnId).toBe('todo');
    expect(before.tasks[1]?.columnId).toBe('todo');
  });
});

describe('rejectReview', () => {
  test('rejects to triage with verbatim remarks and drops worker report', () => {
    const before = board([
      card('a', 'review', {
        workReport: 'built it',
        triageSpecified: true,
        blockedFromReview: true,
      }),
    ]);
    const next = rejectReview(before, {
      id: 'a',
      columnId: 'triage',
      reason: 'tests missing',
      nowIso: NOW,
    });
    expect(next.tasks[0]).toMatchObject({
      columnId: 'triage',
      reviewSummary: 'tests missing',
      updatedAtIso: NOW,
    });
    expect(next.tasks[0]).not.toHaveProperty('workReport');
    expect(next.tasks[0]).not.toHaveProperty('triageSpecified');
    expect(next.tasks[0]).not.toHaveProperty('blockReason');
    expect(next.tasks[0]).not.toHaveProperty('blockedFromReview');
    expect(before.tasks[0]?.columnId).toBe('review');
  });

  test('rejects to todo and to ready', () => {
    const toTodo = rejectReview(board([card('a', 'review', { workReport: 'built it' })]), {
      id: 'a',
      columnId: 'todo',
      reason: 'fix tests',
      nowIso: NOW,
    });
    expect(toTodo.tasks[0]).toMatchObject({ columnId: 'todo', reviewSummary: 'fix tests' });
    expect(toTodo.tasks[0]).not.toHaveProperty('workReport');

    const toReady = rejectReview(board([card('b', 'review', { workReport: 'built it' })]), {
      id: 'b',
      columnId: 'ready',
      reason: 'not ready',
      nowIso: NOW,
    });
    expect(toReady.tasks[0]).toMatchObject({ columnId: 'ready', reviewSummary: 'not ready' });
    expect(toReady.tasks[0]).not.toHaveProperty('workReport');
  });

  test('refuses ready while a direct child is unfinished', () => {
    const before = board([
      card('a', 'review', { workReport: 'built it' }),
      card('c', 'todo', { title: 'Child', parentIds: ['a'] }),
    ]);
    expectUnchanged(before, () => {
      expect(() =>
        rejectReview(before, { id: 'a', columnId: 'ready', reason: 'ship', nowIso: NOW }),
      ).toThrow('Cannot move card to Ready while direct children are not Done: "Child" (c)');
    });
  });

  test('keeps block memory', () => {
    const next = rejectReview(
      board([card('a', 'review', { blockReason: 'old', blockRetryCount: 1 })]),
      { id: 'a', columnId: 'todo', reason: 'still blocked', nowIso: NOW },
    );
    expect(next.tasks[0]).toMatchObject({
      columnId: 'todo',
      reviewSummary: 'still blocked',
      blockReason: 'old',
      blockRetryCount: 1,
    });
  });

  test('validation errors leave the board unchanged', () => {
    const missing = board([]);
    expectUnchanged(missing, () => {
      expect(() =>
        rejectReview(missing, { id: 'x', columnId: 'todo', reason: 'x', nowIso: NOW }),
      ).toThrow('Card not found: x');
    });

    const notReview = board([card('a', 'todo')]);
    expectUnchanged(notReview, () => {
      expect(() =>
        rejectReview(notReview, { id: 'a', columnId: 'todo', reason: 'x', nowIso: NOW }),
      ).toThrow('Card must be in Review to reject');
    });

    const badTarget = board([card('a', 'review')]);
    expectUnchanged(badTarget, () => {
      expect(() =>
        rejectReview(badTarget, {
          id: 'a',
          columnId: 'done',
          reason: 'x',
          nowIso: NOW,
        } as unknown as RejectReviewInput),
      ).toThrow('Review can only be rejected to triage, todo, or ready');
    });

    const blankReason = board([card('a', 'review')]);
    expectUnchanged(blankReason, () => {
      expect(() =>
        rejectReview(blankReason, { id: 'a', columnId: 'todo', reason: '   ', nowIso: NOW }),
      ).toThrow('Review remarks are required');
    });

    const blankTime = board([card('a', 'review')]);
    expectUnchanged(blankTime, () => {
      expect(() =>
        rejectReview(blankTime, { id: 'a', columnId: 'todo', reason: 'x', nowIso: '   ' }),
      ).toThrow('Timestamp is required');
    });
  });
});

describe('review exit guards', () => {
  test('requestTriage on review redirects to rejectReview', () => {
    const before = board([card('a', 'review', { workReport: 'built it' })]);
    expectUnchanged(before, () => {
      expect(() =>
        requestTriage(before, { id: 'a', reason: 'needs rewrite', nowIso: NOW }),
      ).toThrow('Use rejectReview to send a card in Review to triage');
    });
  });

  test('completeCard refuses review and still closes running', () => {
    const inReview = board([card('a', 'review', { workReport: 'built it' })]);
    expectUnchanged(inReview, () => {
      expect(() => completeCard(inReview, { id: 'a', summary: 'ship it', nowIso: NOW })).toThrow(
        'Use approveReview to leave Review',
      );
    });

    const next = completeCard(board([card('a', 'running')]), {
      id: 'a',
      summary: 'ship it',
      nowIso: NOW,
    });
    expect(next.tasks[0]).toMatchObject({ columnId: 'done', completionSummary: 'ship it' });
  });

  test('raw move out of review is refused', () => {
    for (const columnId of ['triage', 'todo', 'ready', 'done'] as const) {
      const before = board([card('a', 'review')]);
      expectUnchanged(before, () => {
        expect(() => moveCard(before, { id: 'a', columnId, nowIso: NOW })).toThrow(
          'Use approveReview or rejectReview to leave Review',
        );
      });
    }
  });

  test('placement targets for review follow board column order', () => {
    expect(columnPlacementTargets(board([card('a', 'review')]), 'a')).toEqual([
      'triage',
      'todo',
      'ready',
      'done',
    ]);
    const withChild = board([card('a', 'review'), card('c', 'todo', { parentIds: ['a'] })]);
    expect(columnPlacementTargets(withChild, 'a')).toEqual(['triage', 'todo', 'done']);
  });
});
