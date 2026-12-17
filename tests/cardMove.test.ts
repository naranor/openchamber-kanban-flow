import { describe, expect, test } from 'bun:test';
import {
  BOARD_COLUMNS,
  CONFIRMED_MOVE_COLUMNS,
  type ColumnId,
  cardsInColumn,
  completeCard,
  moveCard,
  moveNeedsConfirmation,
  type TaskCard,
} from '../src/domain/index.ts';
import { boardOf, seedCard } from './support/host.ts';

const MOVE_ISO = '2026-12-04T05:00:00.000Z';
const UNKNOWN_COLUMN = 'backlog' as unknown as ColumnId;
const OUTSIDE_COLUMN = 'nope' as unknown as ColumnId;

function card(
  id: string,
  columnId: ColumnId,
  extra: Partial<TaskCard> & { readonly parentIds?: readonly string[] } = {},
): TaskCard {
  return { ...seedCard(id, columnId), ...extra } as unknown as TaskCard;
}

function createdAt(hour: string): string {
  return `2026-12-04T${hour}:00:00.000Z`;
}

describe('moveCard', () => {
  test('moves the column and the time and keeps the other keys', () => {
    const old = { ...card('a', 'todo'), title: 'Title', description: 'Body' };

    const result = moveCard(boardOf(old), { id: 'a', columnId: 'ready', nowIso: MOVE_ISO });

    expect(result.tasks).toEqual([{ ...old, columnId: 'ready', updatedAtIso: MOVE_ISO }]);
    expect(result.columns).toEqual(BOARD_COLUMNS);
  });

  test('keeps the index in tasks and the other objects', () => {
    const first = card('a', 'todo');
    const middle = card('b', 'todo');
    const last = card('c', 'todo');

    const result = moveCard(boardOf(first, middle, last), {
      id: 'b',
      columnId: 'ready',
      nowIso: MOVE_ISO,
    });

    expect(result.tasks).toHaveLength(3);
    expect(result.tasks.map((task) => task.id)).toEqual(['a', 'b', 'c']);
    expect(result.tasks[0]).toBe(first);
    expect(result.tasks[1]?.columnId).toBe('ready');
    expect(result.tasks[2]).toBe(last);
  });

  test('keeps the priority key or leaves it absent', () => {
    const prioritized = card('p', 'todo', { priority: 3 });
    const plain = card('q', 'todo');

    const movedPrioritized = moveCard(boardOf(prioritized), {
      id: 'p',
      columnId: 'ready',
      nowIso: MOVE_ISO,
    });
    const movedPlain = moveCard(boardOf(plain), { id: 'q', columnId: 'ready', nowIso: MOVE_ISO });

    expect(movedPrioritized.tasks[0]?.priority).toBe(3);
    expect(Object.keys(movedPlain.tasks[0] ?? {})).not.toContain('priority');
  });

  test('a move out of running changes only the column and the time', () => {
    const old = card('a', 'running');

    const result = moveCard(boardOf(old), { id: 'a', columnId: 'todo', nowIso: MOVE_ISO });
    const moved = result.tasks[0];

    expect(moved).toEqual({ ...old, columnId: 'todo', updatedAtIso: MOVE_ISO });
    expect(Object.keys(moved ?? {}).sort()).toEqual(Object.keys(old).sort());
  });

  test('rejects an unknown column', () => {
    expect(() =>
      moveCard(boardOf(card('a', 'todo')), { id: 'a', columnId: UNKNOWN_COLUMN, nowIso: MOVE_ISO }),
    ).toThrow('Unknown column: backlog');
  });

  test('rejects a missing card', () => {
    expect(() =>
      moveCard(boardOf(card('a', 'todo')), { id: 'zzz', columnId: 'ready', nowIso: MOVE_ISO }),
    ).toThrow('Card not found: zzz');
  });

  test('rejects a move into the same column', () => {
    expect(() =>
      moveCard(boardOf(card('a', 'todo')), { id: 'a', columnId: 'todo', nowIso: MOVE_ISO }),
    ).toThrow('Card already in column: todo');
  });

  test('checks the column, the card, then the same column', () => {
    const board = boardOf(card('a', 'todo'));

    expect(() =>
      moveCard(board, { id: 'nope', columnId: UNKNOWN_COLUMN, nowIso: MOVE_ISO }),
    ).toThrow('Unknown column: backlog');
    expect(() => moveCard(board, { id: 'nope', columnId: 'ready', nowIso: MOVE_ISO })).toThrow(
      'Card not found: nope',
    );
    expect(() => moveCard(board, { id: 'a', columnId: 'todo', nowIso: MOVE_ISO })).toThrow(
      'Card already in column: todo',
    );
  });

  test('does not mutate the input, also when it throws', () => {
    const board = boardOf(card('a', 'todo'), card('b', 'ready', { priority: 2 }));
    const copy = structuredClone(board);

    moveCard(board, { id: 'a', columnId: 'ready', nowIso: MOVE_ISO });
    expect(board).toEqual(copy);

    const failing: Array<{ id: string; columnId: ColumnId }> = [
      { id: 'a', columnId: UNKNOWN_COLUMN },
      { id: 'nope', columnId: 'ready' },
      { id: 'a', columnId: 'todo' },
    ];
    for (const attempt of failing) {
      expect(() => moveCard(board, { ...attempt, nowIso: MOVE_ISO })).toThrow();
      expect(board).toEqual(copy);
    }
  });
});

describe('confirmation columns', () => {
  test('lists blocked, done, and archived and nothing else', () => {
    expect(CONFIRMED_MOVE_COLUMNS).toEqual(['done', 'archived']);

    const confirmed = BOARD_COLUMNS.filter((column) => moveNeedsConfirmation(column.id));
    const direct = BOARD_COLUMNS.filter((column) => !moveNeedsConfirmation(column.id));

    expect(confirmed.map((column) => column.id)).toEqual(['done', 'archived']);
    expect(moveNeedsConfirmation('blocked')).toBe(false);
    expect(direct).toHaveLength(6);
    expect(moveNeedsConfirmation(OUTSIDE_COLUMN)).toBe(false);
  });
});

describe('place in the target column', () => {
  test('is chosen by creation time', () => {
    const board = boardOf(
      card('t1', 'todo', { createdAtIso: createdAt('01') }),
      card('t3', 'todo', { createdAtIso: createdAt('03') }),
      card('t5', 'todo', { createdAtIso: createdAt('05') }),
      card('m', 'ready', { createdAtIso: createdAt('02') }),
    );

    const result = moveCard(board, { id: 'm', columnId: 'todo', nowIso: MOVE_ISO });

    expect(cardsInColumn(result, 'todo').map((task) => task.createdAtIso)).toEqual([
      '2026-12-04T01:00:00.000Z',
      '2026-12-04T02:00:00.000Z',
      '2026-12-04T03:00:00.000Z',
      '2026-12-04T05:00:00.000Z',
    ]);
  });

  test('is chosen by priority, ties keep the tasks order', () => {
    const board = boardOf(
      card('x', 'todo', { priority: 1 }),
      card('m', 'ready', { priority: 1 }),
      card('z', 'todo', { priority: 1 }),
    );

    const result = moveCard(board, { id: 'm', columnId: 'todo', nowIso: MOVE_ISO });

    expect(cardsInColumn(result, 'todo').map((task) => task.id)).toEqual(['x', 'm', 'z']);
  });

  test('a prioritized card is listed before unprioritized ones', () => {
    const board = boardOf(
      card('u', 'todo', { createdAtIso: createdAt('01') }),
      card('v', 'todo', { createdAtIso: createdAt('02') }),
      card('p', 'ready', { priority: 5, createdAtIso: createdAt('09') }),
    );

    const result = moveCard(board, { id: 'p', columnId: 'todo', nowIso: MOVE_ISO });

    expect(cardsInColumn(result, 'todo').map((task) => task.id)).toEqual(['p', 'u', 'v']);
  });
});

describe('moveCard parent independence', () => {
  test('allows done and review while direct parents stay open', () => {
    const gated = boardOf(
      card('p1', 'todo', { title: 'P1' }),
      card('p2', 'running', { title: 'P2' }),
      card('c', 'todo', { parentIds: ['p1', 'p2'] }),
    );
    expect(
      moveCard(gated, { id: 'c', columnId: 'done', nowIso: MOVE_ISO }).tasks[2]?.columnId,
    ).toBe('done');
    expect(
      moveCard(gated, { id: 'c', columnId: 'review', nowIso: MOVE_ISO }).tasks[2]?.columnId,
    ).toBe('review');
  });

  test('allows moves to archived, ready, todo, triage, blocked, and running with an open direct parent', () => {
    for (const target of ['archived', 'ready', 'triage', 'blocked', 'running'] as const) {
      const board = boardOf(
        card('p', 'todo', { title: 'P' }),
        card('c', 'todo', { parentIds: ['p'] }),
      );
      const snap = structuredClone(board);
      const next = moveCard(board, { id: 'c', columnId: target, nowIso: MOVE_ISO });
      expect(next.tasks[1]?.columnId).toBe(target);
      expect(board).toEqual(snap);
    }
    const fromReady = boardOf(card('p', 'todo'), card('c', 'ready', { parentIds: ['p'] }));
    expect(
      moveCard(fromReady, { id: 'c', columnId: 'todo', nowIso: MOVE_ISO }).tasks[1]?.columnId,
    ).toBe('todo');
  });

  test('does not cascade children on parent close or reopen', () => {
    const closeBoard = boardOf(
      card('p', 'todo'),
      card('cEligible', 'todo', { parentIds: ['p'] }),
      card('cReady', 'ready', { parentIds: ['p'] }),
    );
    const closeSnap = structuredClone(closeBoard);
    const closed = completeCard(closeBoard, { id: 'p', summary: 'Closed', nowIso: MOVE_ISO });
    expect(closeBoard).toEqual(closeSnap);
    expect(closed.tasks[1]?.columnId).toBe('todo');
    expect(closed.tasks[2]?.columnId).toBe('ready');

    const reopenBoard = boardOf(
      card('p', 'done'),
      card('cReady', 'ready', { parentIds: ['p'] }),
      card('cRunning', 'running', { parentIds: ['p'] }),
    );
    const reopenSnap = structuredClone(reopenBoard);
    const reopened = moveCard(reopenBoard, { id: 'p', columnId: 'todo', nowIso: MOVE_ISO });
    expect(reopenBoard).toEqual(reopenSnap);
    expect(reopened.tasks[1]?.columnId).toBe('ready');
    expect(reopened.tasks[2]?.columnId).toBe('running');
  });
});
