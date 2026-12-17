import { describe, expect, test } from 'bun:test';
import {
  BOARD_COLUMNS,
  type BoardState,
  createCard,
  requestTriage,
  startCardSession,
  type TaskCard,
  validateCardReadyToStart,
} from '../src/domain/index.ts';
import { applyBoardCommand } from '../src/domain/events.ts';

const NOW = '2026-12-14T00:00:00.000Z';

function board(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

function baseCard(
  id: string,
  columnId: TaskCard['columnId'],
  extra: Partial<TaskCard> = {},
): TaskCard {
  return {
    id,
    title: id,
    description: '',
    columnId,
    createdAtIso: NOW,
    updatedAtIso: NOW,
    ...extra,
  };
}

describe('requestTriage and ready without triage gate', () => {
  test('unmarked ready card validates and starts', () => {
    const source = board(baseCard('a', 'ready', { assigneeProjectId: 'p1', title: 'Ship it' }));
    expect(() => validateCardReadyToStart(source, 'a')).not.toThrow();
    const started = startCardSession(source, {
      id: 'a',
      projectId: 'p1',
      sessionId: 'ses-1',
      nowIso: NOW,
    });
    expect(started.tasks[0]?.columnId).toBe('running');
  });

  test('create in ready then request triage with reason', () => {
    const created = createCard(board(), {
      id: 'a',
      title: 'Idea',
      columnId: 'ready',
      nowIso: NOW,
    });
    expect(created.tasks[0]?.triageSpecified).toBeUndefined();
    const next = requestTriage(created, { id: 'a', reason: 'needs rewrite', nowIso: NOW });
    expect(next.tasks[0]?.columnId).toBe('triage');
    expect(next.tasks[0]?.blockReason).toBe('needs rewrite');
    expect(next.tasks[0]?.triageSpecified).toBeUndefined();
  });

  test('blank reason refuses', () => {
    const source = board(baseCard('a', 'ready'));
    expect(() => requestTriage(source, { id: 'a', reason: '  ', nowIso: NOW })).toThrow(
      'Block reason is required',
    );
  });

  test('review card must use rejectReview', () => {
    const source = board(baseCard('a', 'review'));
    const snap = structuredClone(source);
    expect(() => requestTriage(source, { id: 'a', reason: 'needs rewrite', nowIso: NOW })).toThrow(
      'Use rejectReview to send a card in Review to triage',
    );
    expect(source).toEqual(snap);
  });

  test('apply emits triage_requested then moved', () => {
    const source = board(baseCard('a', 'todo'));
    const result = applyBoardCommand(source, {
      type: 'requestTriage',
      input: { id: 'a', reason: 'Ambiguous scope', nowIso: NOW },
    });
    expect(result.events.map((event) => event.kind)).toEqual([
      'card.triage_requested',
      'card.moved',
    ]);
    expect(result.events[0]).toMatchObject({
      kind: 'card.triage_requested',
      cardId: 'a',
      reason: 'Ambiguous scope',
    });
  });

  test('same-column requestTriage emits triage_requested only', () => {
    const source = board(baseCard('a', 'triage', { triageSpecified: true }));
    const result = applyBoardCommand(source, {
      type: 'requestTriage',
      input: { id: 'a', reason: 'again', nowIso: NOW },
    });
    expect(result.events.map((event) => event.kind)).toEqual(['card.triage_requested']);
    expect(result.board.tasks[0]?.triageSpecified).toBeUndefined();
    expect(result.board.tasks[0]?.blockReason).toBe('again');
  });
});
