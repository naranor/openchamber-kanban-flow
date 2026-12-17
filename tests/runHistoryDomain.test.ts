import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  BOARD_COLUMNS,
  type BoardState,
  buildSessionStartPrompt,
  cardHasOpenRunAttempt,
  clearCardAssignee,
  completeCard,
  lastCompletedRunForCard,
  moveCard,
  type TaskCard,
  validateCardReadyToStart,
} from '../src/domain/index.ts';

const NOW = '2026-12-05T12:00:00.000Z';

function card(id: string, columnId: TaskCard['columnId'], extra: Partial<TaskCard> = {}): TaskCard {
  return {
    id,
    title: id,
    description: '',
    columnId,
    createdAtIso: '2026-12-04T00:00:00.000Z',
    updatedAtIso: '2026-12-04T01:00:00.000Z',
    triageSpecified: true,
    assigneeProjectId: 'proj',
    assigneeSessionId: 'ses-1',
    ...extra,
  };
}

function withoutSession(task: TaskCard): TaskCard {
  const { assigneeSessionId: _omitted, ...rest } = task;
  return rest as TaskCard;
}

function withoutRunAttempts(task: TaskCard): TaskCard {
  const { runAttempts: _omitted, ...rest } = task;
  return rest as TaskCard;
}

function board(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

describe('run history domain', () => {
  test('startCardSession appends open attempt and emits session_started run_started moved', () => {
    const before = board(withoutSession(card('c', 'ready')));
    const result = applyBoardCommand(before, {
      type: 'startCardSession',
      input: { id: 'c', projectId: 'proj', sessionId: 'ses-new', nowIso: NOW },
    });
    const updated = result.board.tasks[0];
    expect(updated?.runAttempts).toEqual([{ startedAtIso: NOW, sessionId: 'ses-new' }]);
    expect(cardHasOpenRunAttempt(updated as TaskCard)).toBe(true);
    expect(result.events.map((event) => event.kind)).toEqual([
      'card.session_started',
      'card.run_started',
      'card.moved',
    ]);
  });

  test('plain moveCard into running does not append runAttempts', () => {
    const before = board(withoutSession(card('c', 'todo')));
    const next = moveCard(before, { id: 'c', columnId: 'running', nowIso: NOW });
    expect(next.tasks[0]?.runAttempts).toBeUndefined();
  });

  test('leave running to blocked closes as blocked without summary', () => {
    const before = board(
      card('c', 'running', {
        runAttempts: [{ startedAtIso: 'T0', sessionId: 'ses-1' }],
      }),
    );
    const result = applyBoardCommand(before, {
      type: 'moveCard',
      input: { id: 'c', columnId: 'blocked', nowIso: NOW },
    });
    const last = result.board.tasks[0]?.runAttempts?.[0];
    expect(last).toMatchObject({ outcome: 'blocked', endedAtIso: NOW });
    expect(last).not.toHaveProperty('summary');
    expect(result.events.map((event) => event.kind)).toEqual(['card.run_ended', 'card.moved']);
  });

  test('leave running without open attempt is silent', () => {
    const before = board(withoutRunAttempts(withoutSession(card('c', 'running'))));
    const result = applyBoardCommand(before, {
      type: 'moveCard',
      input: { id: 'c', columnId: 'todo', nowIso: NOW },
    });
    expect(result.board.tasks[0]?.runAttempts).toBeUndefined();
    expect(result.events.map((event) => event.kind)).toEqual(['card.moved']);
  });

  test('raw move running to done closes abandoned without completionSummary', () => {
    const before = board(
      card('c', 'running', { runAttempts: [{ startedAtIso: 'T0', sessionId: 's' }] }),
    );
    const next = moveCard(before, { id: 'c', columnId: 'done', nowIso: NOW });
    expect(next.tasks[0]).toMatchObject({
      columnId: 'done',
      runAttempts: [{ startedAtIso: 'T0', sessionId: 's', endedAtIso: NOW, outcome: 'abandoned' }],
    });
    expect(next.tasks[0]).not.toHaveProperty('completionSummary');
  });

  test('requestReview closes open attempt abandoned with review summary', () => {
    const before = board(
      card('c', 'running', { runAttempts: [{ startedAtIso: 'T0', sessionId: 's' }] }),
    );
    const result = applyBoardCommand(before, {
      type: 'requestReview',
      input: { id: 'c', summary: 'Ship it', nowIso: NOW },
    });
    expect(result.board.tasks[0]?.runAttempts?.[0]).toMatchObject({
      outcome: 'abandoned',
      summary: 'Ship it',
    });
    expect(result.events.map((event) => event.kind)).toEqual([
      'card.run_ended',
      'card.review_requested',
      'card.moved',
    ]);
  });

  test('requestReview without open attempt emits review_requested and moved only', () => {
    const before = board(card('c', 'running'));
    const result = applyBoardCommand(before, {
      type: 'requestReview',
      input: { id: 'c', summary: 'Ship it', nowIso: NOW },
    });
    expect(result.events.map((event) => event.kind)).toEqual([
      'card.review_requested',
      'card.moved',
    ]);
  });

  test('completeCard closes open attempt with handoff and ordered events', () => {
    const before = board(
      card('c', 'running', { runAttempts: [{ startedAtIso: 'T0', sessionId: 's' }] }),
    );
    const result = applyBoardCommand(before, {
      type: 'completeCard',
      input: {
        id: 'c',
        summary: 'Done',
        nowIso: NOW,
        handoff: { changedFiles: 'a.ts' },
      },
    });
    expect(result.board.tasks[0]?.runAttempts?.[0]).toMatchObject({
      outcome: 'completed',
      summary: 'Done',
      handoff: { changedFiles: 'a.ts' },
    });
    expect(result.events.map((event) => event.kind)).toEqual([
      'card.completed',
      'card.run_ended',
      'card.moved',
    ]);
  });

  test('re-complete patches last completed without run_ended', () => {
    const doneCard = card('c', 'done', {
      completionSummary: 'Old',
      runAttempts: [
        {
          startedAtIso: 'T0',
          endedAtIso: 'T1',
          outcome: 'completed',
          summary: 'Old',
          handoff: { x: 1 },
        },
      ],
    });
    const result = applyBoardCommand(board(doneCard), {
      type: 'completeCard',
      input: { id: 'c', summary: 'New', nowIso: NOW },
    });
    const attempt = result.board.tasks[0]?.runAttempts?.[0];
    expect(attempt).toMatchObject({ summary: 'New', outcome: 'completed' });
    expect(attempt).not.toHaveProperty('handoff');
    expect(result.events.map((event) => event.kind)).toEqual(['card.completed', 'card.moved']);
  });

  test('completeCard rejects non-object handoff', () => {
    const before = board(card('c', 'running'));
    expect(() =>
      completeCard(before, {
        id: 'c',
        summary: 'Done',
        nowIso: NOW,
        handoff: [] as unknown as Record<string, unknown>,
      }),
    ).toThrow('Completion handoff must be an object');
  });

  test('restart gate uses open run attempt not session id', () => {
    const readyWithSession = card('c', 'ready', {
      assigneeSessionId: 'ses-old',
      assigneeProjectId: 'proj',
    });
    expect(() => validateCardReadyToStart(board(readyWithSession), 'c')).not.toThrow();
    const withOpen = card('c', 'ready', {
      assigneeProjectId: 'proj',
      runAttempts: [{ startedAtIso: 'T0', sessionId: 's' }],
    });
    expect(() => validateCardReadyToStart(board(withOpen), 'c')).toThrow(
      'Card already has an open run attempt',
    );
  });

  test('clearCardAssignee rejects while open attempt', () => {
    const before = board(
      card('c', 'running', { runAttempts: [{ startedAtIso: 'T0', sessionId: 's' }] }),
    );
    expect(() => clearCardAssignee(before, { id: 'c', nowIso: NOW })).toThrow(
      'Card has an open run attempt; leave running first',
    );
  });

  test('buildSessionStartPrompt includes parent last completed run', () => {
    const parent = card('p', 'todo', {
      title: 'Parent',
      runAttempts: [
        {
          startedAtIso: 'A',
          endedAtIso: 'B',
          outcome: 'abandoned',
        },
        {
          startedAtIso: 'C',
          endedAtIso: 'D',
          outcome: 'completed',
          summary: 'First',
          handoff: { k: 1 },
        },
      ],
    });
    const child = withoutSession(card('c', 'ready', { parentIds: ['p'] }));
    const prompt = buildSessionStartPrompt(board(parent, child), child, 'default');
    expect(prompt).toContain('Parent run (p "Parent"):');
    expect(prompt).toContain('Summary: First');
    expect(prompt).toContain('Handoff:\n{\n  "k": 1\n}');
  });

  test('lastCompletedRunForCard uses completionSummary fallback for done parent', () => {
    const parent = withoutRunAttempts(card('p', 'done', { completionSummary: 'Legacy' }));
    expect(lastCompletedRunForCard(parent)).toEqual({ summary: 'Legacy' });
  });
});
