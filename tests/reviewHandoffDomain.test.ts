import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  BOARD_COLUMNS,
  type BoardState,
  moveCard,
  requestReview,
} from '../src/domain/index.ts';

const card = (
  id: string,
  columnId: 'running' | 'review' | 'done' | 'todo',
  parentIds?: string[],
) => ({
  id,
  title: id,
  description: '',
  columnId,
  createdAtIso: '2026-12-05T00:00:00.000Z',
  updatedAtIso: '2026-12-05T00:00:00.000Z',
  assigneeProjectId: 'project',
  assigneeSessionId: 'session',
  ...(parentIds === undefined ? {} : { parentIds }),
});

function board(tasks: BoardState['tasks']): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

describe('review handoff domain', () => {
  test('requests review with fields and ordered events', () => {
    const before = board([
      {
        ...card('a', 'running'),
        runAttempts: [{ startedAtIso: 'T0', sessionId: 'session' }],
      },
    ]);
    const result = applyBoardCommand(before, {
      type: 'requestReview',
      input: { id: 'a', summary: '  ready for QA  ', nowIso: 'review-time' },
    });
    expect(result.board.tasks[0]).toMatchObject({
      columnId: 'review',
      workReport: '  ready for QA  ',
    });
    expect(result.board.tasks[0]?.reviewSummary).toBeUndefined();
    expect(result.events.map((event) => event.kind)).toEqual([
      'card.run_ended',
      'card.review_requested',
      'card.moved',
    ]);
    expect(before.tasks[0]?.columnId).toBe('running');
  });

  test('validates request order and allows open parents', () => {
    expect(() => requestReview(board([]), { id: 'missing', summary: '', nowIso: 'now' })).toThrow(
      'Card not found: missing',
    );
    expect(() =>
      requestReview(board([card('a', 'todo')]), { id: 'a', summary: '', nowIso: 'now' }),
    ).toThrow('Review summary is required');
    expect(() =>
      requestReview(board([card('a', 'todo')]), { id: 'a', summary: 'x', nowIso: 'now' }),
    ).toThrow('Card must be in Running to request review');
    const withOpenParent = requestReview(board([card('p', 'todo'), card('a', 'running', ['p'])]), {
      id: 'a',
      summary: 'x',
      nowIso: 'now',
    });
    expect(withOpenParent.tasks.find((task) => task.id === 'a')?.columnId).toBe('review');
  });

  test('keeps workReport in archived and drops it elsewhere', () => {
    const doneWithReport = board([
      {
        ...card('a', 'done'),
        workReport: 'built it',
      },
    ]);
    const archived = moveCard(doneWithReport, {
      id: 'a',
      columnId: 'archived',
      nowIso: 'archive-time',
    });
    expect(archived.tasks[0]?.workReport).toBe('built it');

    const reopened = moveCard(doneWithReport, {
      id: 'a',
      columnId: 'todo',
      nowIso: 'reopen-time',
    });
    expect(reopened.tasks[0]?.workReport).toBeUndefined();
  });
});
