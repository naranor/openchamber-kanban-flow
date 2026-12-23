import { beforeAll, describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  BOARD_COLUMNS,
  type BoardEvent,
  type BoardState,
  type ColumnId,
  eventsForCard,
  type TaskCard,
} from '../src/domain/index.ts';
import { mountCardEvents } from '../src/ui/cardEvents.ts';
import { installDom } from './support/dom.ts';

beforeAll(installDom);

const NOW = '2026-12-14T12:00:00.000Z';

const card = (id: string, columnId: ColumnId, parentIds?: readonly string[]): TaskCard => ({
  id,
  title: id,
  description: '',
  columnId,
  createdAtIso: '2026-12-05T00:00:00.000Z',
  updatedAtIso: '2026-12-05T00:00:00.000Z',
  assigneeProjectId: 'project',
  assigneeSessionId: 'session',
  ...(parentIds === undefined ? {} : { parentIds: [...parentIds] }),
});

function board(tasks: BoardState['tasks']): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

function timelineLabels(
  state: BoardState,
  events: readonly BoardEvent[],
  cardId: string,
): string[] {
  const task = state.tasks.find((item) => item.id === cardId);
  if (task === undefined) {
    throw new Error(`Card not found: ${cardId}`);
  }
  const host = document.createElement('div');
  mountCardEvents(host, state, task, events);
  return [...host.querySelectorAll('.card-event-summary')].map((node) => node.textContent ?? '');
}

describe('review verdict events', () => {
  test('approve emits review_approved then the card move without releasing children', () => {
    const before = board([card('a', 'review'), card('c', 'todo', ['a'])]);
    const result = applyBoardCommand(before, {
      type: 'approveReview',
      input: { id: 'a', summary: 'ok', nowIso: NOW },
    });
    expect(result.events.map((event) => event.kind)).toEqual([
      'card.review_approved',
      'card.moved',
    ]);
    expect(result.events.map((event) => event.seq)).toEqual([1, 2]);
    expect(result.events[0]).toEqual({
      kind: 'card.review_approved',
      cardId: 'a',
      summary: 'ok',
      timestamp: NOW,
      seq: 1,
    });
    expect(result.events[1]).toMatchObject({
      cardId: 'a',
      fromColumnId: 'review',
      toColumnId: 'done',
      seq: 2,
    });
    expect(result.board.tasks.find((task) => task.id === 'c')?.columnId).toBe('ready');
    expect(eventsForCard(result.events, 'a').map((event) => event.kind)).toContain(
      'card.review_approved',
    );
    expect(timelineLabels(result.board, result.events, 'a')).toContain('Review approved: ok');
  });

  test('approve without a summary omits the summary key', () => {
    const result = applyBoardCommand(board([card('a', 'review')]), {
      type: 'approveReview',
      input: { id: 'a', nowIso: NOW },
    });
    expect(result.events.map((event) => event.kind)).toEqual([
      'card.review_approved',
      'card.moved',
    ]);
    const approved = result.events[0];
    expect(approved).toBeDefined();
    expect(approved !== undefined && 'summary' in approved).toBe(false);
    expect(timelineLabels(result.board, result.events, 'a')).toContain('Review approved');
    expect(timelineLabels(result.board, result.events, 'a')).not.toContain('Review approved:');
  });

  test('reject emits review_rejected then moved to the target without triage_requested', () => {
    const result = applyBoardCommand(board([card('a', 'review')]), {
      type: 'rejectReview',
      input: { id: 'a', columnId: 'todo', reason: 'tests missing', nowIso: NOW },
    });
    expect(result.events.map((event) => event.kind)).toEqual([
      'card.review_rejected',
      'card.moved',
    ]);
    expect(result.events[0]).toEqual({
      kind: 'card.review_rejected',
      cardId: 'a',
      reason: 'tests missing',
      timestamp: NOW,
      seq: 1,
    });
    expect(result.events[1]).toMatchObject({
      cardId: 'a',
      fromColumnId: 'review',
      toColumnId: 'todo',
      seq: 2,
    });
    expect(result.events.some((event) => event.kind === 'card.triage_requested')).toBe(false);
    expect(eventsForCard(result.events, 'a').map((event) => event.kind)).toContain(
      'card.review_rejected',
    );
    expect(timelineLabels(result.board, result.events, 'a')).toContain(
      'Review rejected: tests missing',
    );
  });
});
