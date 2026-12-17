import { beforeAll, describe, expect, test } from 'bun:test';
import {
  BULK_ALREADY_UNASSIGNED,
  BULK_BLOCKED_REFUSE,
  BULK_CYCLE_REFUSE,
  BULK_HIDDEN_BY_FILTERS,
  BULK_REVIEW_REFUSE,
  BULK_RUNNING_REFUSE,
  BULK_SAME_SUMMARY_REFUSE,
  bulkMoveHasCycle,
  bulkMoveTopoOrder,
  bulkStatusRefuseWholeAction,
  BulkSelection,
  BOARD_COLUMN_SELECT_ALL_CLASS,
  freezeBulkTargets,
  formatBulkSelectionLabel,
  toggleColumnSelectAll,
  columnSelectAllState,
} from '../src/ui/bulkCardActions.ts';
import { BOARD_COLUMNS, type BoardState, type TaskCard } from '../src/domain/index.ts';
import { installDom } from './support/dom.ts';
import { boardWithFilters, seedCard } from './support/host.ts';

beforeAll(installDom);

function board(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

describe('bulkCardActions helpers', () => {
  test('exact refuse strings', () => {
    expect(BULK_SAME_SUMMARY_REFUSE).toBe('Cannot complete multiple cards with the same summary');
    expect(BULK_CYCLE_REFUSE).toBe('Cannot bulk-move cards that form a dependency cycle');
    expect(BULK_REVIEW_REFUSE).toBe('Use card detail to request or move to review');
    expect(BULK_RUNNING_REFUSE).toBe('Start and dispatcher own running');
    expect(BULK_HIDDEN_BY_FILTERS).toBe('Hidden by filters');
    expect(BULK_ALREADY_UNASSIGNED).toBe('Already unassigned');
    expect(BULK_BLOCKED_REFUSE).toBe('Unblock from card detail first');
  });

  test('freeze intersects visible and records hidden failures', () => {
    const visible = seedCard('a', 'todo', 'visible-a');
    const hidden = seedCard('b', 'archived', 'hidden-b');
    const b = boardWithFilters({ search: 'visible' }, visible, hidden);
    const selection = new BulkSelection();
    selection.toggle('a');
    selection.toggle('b');
    const frozen = freezeBulkTargets(b, new Set(selection.listIds()));
    expect(frozen.targets).toEqual(['a']);
    expect(frozen.failures).toEqual([{ cardId: 'b', message: BULK_HIDDEN_BY_FILTERS }]);
    expect(formatBulkSelectionLabel(2, 1)).toBe('2 selected (1 hidden)');
  });

  test('bulk move topo parents before children; cycle detected', () => {
    const parent = seedCard('p', 'todo');
    const child = seedCard('c', 'todo', 'c', undefined, undefined, ['p']);
    const b = board(parent, child);
    expect(bulkMoveTopoOrder(b, ['c', 'p'])).toEqual(['p', 'c']);
    const cyclicParent = seedCard('x', 'todo', 'x', undefined, undefined, ['y']);
    const cyclicChild = seedCard('y', 'todo', 'y', undefined, undefined, ['x']);
    const cycleBoard = board(cyclicParent, cyclicChild);
    expect(bulkMoveHasCycle(cycleBoard, ['x', 'y'])).toBe(true);
  });

  test('whole-action refuse for review and running', () => {
    expect(bulkStatusRefuseWholeAction('review')).toBe(BULK_REVIEW_REFUSE);
    expect(bulkStatusRefuseWholeAction('running')).toBe(BULK_RUNNING_REFUSE);
    expect(bulkStatusRefuseWholeAction('todo')).toBeUndefined();
  });

  test('select-all class name is stable', () => {
    expect(BOARD_COLUMN_SELECT_ALL_CLASS).toBe('board-column-select-all');
  });

  test('BulkSelection addAll and removeAll leave unrelated ids', () => {
    const selection = new BulkSelection();
    selection.addAll(['a', 'b']);
    selection.addAll(['b', 'c']);
    expect([...selection.listIds()].sort()).toEqual(['a', 'b', 'c']);
    selection.removeAll(['b']);
    expect([...selection.listIds()].sort()).toEqual(['a', 'c']);
  });

  test('toggleColumnSelectAll selects all visible in column', () => {
    const a = seedCard('a', 'ready', 'a');
    const b = seedCard('b', 'ready', 'b');
    const c = seedCard('c', 'todo', 'c');
    const state = board(a, b, c);
    const next = toggleColumnSelectAll(state, 'ready', new Set());
    expect([...next].sort()).toEqual(['a', 'b']);
  });

  test('toggleColumnSelectAll clears only that column when all visible selected', () => {
    const a = seedCard('a', 'ready', 'a');
    const b = seedCard('b', 'ready', 'b');
    const c = seedCard('c', 'todo', 'c');
    const state = board(a, b, c);
    const next = toggleColumnSelectAll(state, 'ready', new Set(['a', 'b', 'c']));
    expect([...next]).toEqual(['c']);
  });

  test('toggleColumnSelectAll ignores filter-hidden cards', () => {
    const visible = seedCard('a', 'todo', 'visible-a');
    const hidden = seedCard('b', 'todo', 'hidden-b');
    const state = boardWithFilters({ search: 'visible' }, visible, hidden);
    const next = toggleColumnSelectAll(state, 'todo', new Set());
    expect([...next]).toEqual(['a']);
  });

  test('toggleColumnSelectAll empty visible column is no-op', () => {
    const state = board(seedCard('a', 'todo', 'a'));
    const selected = new Set(['a']);
    const next = toggleColumnSelectAll(state, 'ready', selected);
    expect([...next]).toEqual(['a']);
  });

  test('columnSelectAllState reports none some all', () => {
    const a = seedCard('a', 'ready', 'a');
    const b = seedCard('b', 'ready', 'b');
    const state = board(a, b);
    expect(columnSelectAllState(state, 'ready', new Set())).toBe('none');
    expect(columnSelectAllState(state, 'ready', new Set(['a']))).toBe('some');
    expect(columnSelectAllState(state, 'ready', new Set(['a', 'b']))).toBe('all');
    expect(columnSelectAllState(state, 'todo', new Set())).toBe('none');
  });
});
