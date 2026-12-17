import { describe, expect, test } from 'bun:test';
import {
  BOARD_COLUMNS,
  type BoardState,
  type ColumnId,
  columnPlacementTargets,
  moveCard,
  type TaskCard,
} from '../src/domain/index.ts';

const NOW = '2026-12-13T12:00:00.000Z';
const FREE_COLUMNS: readonly ColumnId[] = BOARD_COLUMNS.map((column) => column.id);

function card(id: string, columnId: ColumnId, extra: Partial<TaskCard> = {}): TaskCard {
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

function board(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

function specified(id: string, columnId: ColumnId, extra: Partial<TaskCard> = {}): TaskCard {
  return card(id, columnId, { triageSpecified: true, ...extra });
}

describe('columnPlacementTargets', () => {
  test('missing card throws and leaves the board unchanged', () => {
    const source = board(specified('a', 'todo'));
    const snap = structuredClone(source);
    expect(() => columnPlacementTargets(source, 'ghost')).toThrow('Card not found: ghost');
    expect(source).toEqual(snap);
  });

  test('specified leaf in To Do may enter every column', () => {
    expect(columnPlacementTargets(board(specified('a', 'todo')), 'a')).toEqual(FREE_COLUMNS);
  });

  test('done and archived free sets stay in board column order', () => {
    expect(columnPlacementTargets(board(specified('a', 'done')), 'a')).toEqual([
      'triage',
      'todo',
      'ready',
      'archived',
    ]);
    expect(columnPlacementTargets(board(specified('a', 'archived')), 'a')).toEqual([
      'triage',
      'todo',
      'ready',
    ]);
  });

  test('unfinished child from To Do allows only Triage', () => {
    const source = board(specified('a', 'todo'), specified('b', 'ready', { parentIds: ['a'] }));
    expect(columnPlacementTargets(source, 'a')).toEqual(['triage']);
  });

  test('unfinished child from any other column allows only To Do', () => {
    const source = board(specified('a', 'ready'), specified('b', 'todo', { parentIds: ['a'] }));
    expect(columnPlacementTargets(source, 'a')).toEqual(['todo']);
  });

  test('active error allows only Triage; review lists the four exits; unmarked todo is free', () => {
    expect(
      columnPlacementTargets(board(card('a', 'blocked', { blockReason: 'wait' })), 'a'),
    ).toEqual(['triage']);
    expect(columnPlacementTargets(board(card('a', 'todo')), 'a')).toEqual([
      'triage',
      'todo',
      'ready',
      'running',
      'blocked',
      'review',
      'done',
      'archived',
    ]);
    expect(columnPlacementTargets(board(specified('a', 'review')), 'a')).toEqual([
      'triage',
      'todo',
      'ready',
      'done',
    ]);
  });

  test('grandchild does not count as a direct child', () => {
    const source = board(
      specified('a', 'todo'),
      specified('b', 'done', { parentIds: ['a'] }),
      specified('c', 'todo', { parentIds: ['b'] }),
    );
    expect(columnPlacementTargets(source, 'a')).toEqual(FREE_COLUMNS);
  });
});

describe('moveCard placement refusals', () => {
  test('Ready is refused while a direct child is open, archived child does not block', () => {
    const openChild = board(
      specified('p', 'todo'),
      specified('b', 'todo', { title: 'Beta', parentIds: ['p'] }),
      specified('a', 'done', { title: 'Alpha', parentIds: ['p'] }),
    );
    const snap = structuredClone(openChild);
    expect(() => moveCard(openChild, { id: 'p', columnId: 'ready', nowIso: NOW })).toThrow(
      'Cannot move card to Ready while direct children are not Done: "Beta" (b)',
    );
    expect(openChild).toEqual(snap);

    const archivedChild = board(
      specified('p', 'todo'),
      specified('a', 'archived', { parentIds: ['p'] }),
    );
    expect(
      moveCard(archivedChild, { id: 'p', columnId: 'ready', nowIso: NOW }).tasks[0]?.columnId,
    ).toBe('ready');
  });

  test('quiet specified card leaves To Do only for Triage', () => {
    const source = board(specified('p', 'todo'), specified('c', 'running', { parentIds: ['p'] }));
    expect(() => moveCard(source, { id: 'p', columnId: 'running', nowIso: NOW })).toThrow(
      'Card belongs in To Do',
    );
    expect(moveCard(source, { id: 'p', columnId: 'triage', nowIso: NOW }).tasks[0]?.columnId).toBe(
      'triage',
    );
  });

  test('active block leaves only to Triage and keeps the reason', () => {
    const source = board(card('a', 'blocked', { blockReason: 'wait', triageSpecified: true }));
    expect(() => moveCard(source, { id: 'a', columnId: 'ready', nowIso: NOW })).toThrow(
      'Cannot move card out of Blocked until the error is resolved',
    );
    const moved = moveCard(source, { id: 'a', columnId: 'triage', nowIso: NOW });
    expect(moved.tasks[0]?.columnId).toBe('triage');
    expect(moved.tasks[0]?.blockReason).toBe('wait');
    expect(moved.tasks[0]).not.toHaveProperty('blockType');
  });

  test('unmarked card may enter Ready and Triage; Triage has no public exit', () => {
    const source = board(card('a', 'todo'));
    expect(moveCard(source, { id: 'a', columnId: 'ready', nowIso: NOW }).tasks[0]?.columnId).toBe(
      'ready',
    );
    expect(moveCard(source, { id: 'a', columnId: 'triage', nowIso: NOW }).tasks[0]?.columnId).toBe(
      'triage',
    );
    const already = board(card('a', 'triage'));
    expect(() => moveCard(already, { id: 'a', columnId: 'todo', nowIso: NOW })).toThrow(
      'Card requires triage',
    );
    const marked = board(specified('a', 'triage'));
    expect(() => moveCard(marked, { id: 'a', columnId: 'ready', nowIso: NOW })).toThrow(
      'Card requires triage',
    );
  });

  test('review raw-moves are refused', () => {
    const source = board(specified('a', 'review'));
    const snap = structuredClone(source);
    expect(() => moveCard(source, { id: 'a', columnId: 'todo', nowIso: NOW })).toThrow(
      'Use approveReview or rejectReview to leave Review',
    );
    expect(() => moveCard(source, { id: 'a', columnId: 'triage', nowIso: NOW })).toThrow(
      'Use approveReview or rejectReview to leave Review',
    );
    expect(source).toEqual(snap);
  });

  test('review leave gate still wins with an open parent', () => {
    const inReview = board(
      card('p', 'todo', { title: 'Parent' }),
      specified('c', 'review', { parentIds: ['p'] }),
    );
    expect(() => moveCard(inReview, { id: 'c', columnId: 'done', nowIso: NOW })).toThrow(
      'Use approveReview or rejectReview to leave Review',
    );
    const specifiedOpen = board(
      specified('p', 'todo', { title: 'Parent' }),
      specified('c', 'todo', { parentIds: ['p'] }),
    );
    expect(
      moveCard(specifiedOpen, { id: 'c', columnId: 'done', nowIso: NOW }).tasks[1]?.columnId,
    ).toBe('done');
  });

  test('same-column refusal still wins', () => {
    const source = board(card('a', 'todo'));
    expect(() => moveCard(source, { id: 'a', columnId: 'todo', nowIso: NOW })).toThrow(
      'Card already in column: todo',
    );
  });
});
