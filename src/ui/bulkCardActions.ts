import {
  columnTitle,
  type BoardState,
  type ColumnId,
  type TaskCard,
  visibleCardsInColumn,
  visibleColumns,
} from '../domain/index.ts';

export const BULK_HIDDEN_BY_FILTERS = 'Hidden by filters';
export const BULK_CYCLE_REFUSE = 'Cannot bulk-move cards that form a dependency cycle';
export const BULK_SAME_SUMMARY_REFUSE = 'Cannot complete multiple cards with the same summary';
export const BULK_REVIEW_REFUSE = 'Use card detail to request or move to review';
export const BULK_RUNNING_REFUSE = 'Start and dispatcher own running';
export const BULK_BLOCKED_REFUSE = 'Unblock from card detail first';
export const BULK_ALREADY_UNASSIGNED = 'Already unassigned';

export const BULK_CHECKBOX_CLASS = 'board-card-select';
export const BOARD_COLUMN_SELECT_ALL_CLASS = 'board-column-select-all';
export const BULK_BAR_CLASS = 'board-bulk-bar';

export type BulkFailure = { readonly cardId: string; readonly message: string };

export type ColumnSelectAllState = 'none' | 'some' | 'all';

export class BulkSelection {
  private readonly selected = new Set<string>();

  toggle(id: string): void {
    if (this.selected.has(id)) {
      this.selected.delete(id);
    } else {
      this.selected.add(id);
    }
  }

  addAll(ids: readonly string[]): void {
    for (const id of ids) {
      this.selected.add(id);
    }
  }

  removeAll(ids: readonly string[]): void {
    for (const id of ids) {
      this.selected.delete(id);
    }
  }

  has(id: string): boolean {
    return this.selected.has(id);
  }

  clear(): void {
    this.selected.clear();
  }

  remove(id: string): void {
    this.selected.delete(id);
  }

  size(): number {
    return this.selected.size;
  }

  listIds(): readonly string[] {
    return [...this.selected];
  }
}

export function columnSelectAllState(
  board: BoardState,
  columnId: ColumnId,
  selected: ReadonlySet<string>,
): ColumnSelectAllState {
  const visibleIds = visibleCardsInColumn(board, columnId).map((card) => card.id);
  if (visibleIds.length === 0) {
    return 'none';
  }
  let selectedCount = 0;
  for (const id of visibleIds) {
    if (selected.has(id)) {
      selectedCount += 1;
    }
  }
  if (selectedCount === 0) {
    return 'none';
  }
  if (selectedCount === visibleIds.length) {
    return 'all';
  }
  return 'some';
}

export function toggleColumnSelectAll(
  board: BoardState,
  columnId: ColumnId,
  selected: ReadonlySet<string>,
): Set<string> {
  const visibleIds = visibleCardsInColumn(board, columnId).map((card) => card.id);
  const next = new Set(selected);
  if (visibleIds.length === 0) {
    return next;
  }
  const allSelected = visibleIds.every((id) => next.has(id));
  if (allSelected) {
    for (const id of visibleIds) {
      next.delete(id);
    }
  } else {
    for (const id of visibleIds) {
      next.add(id);
    }
  }
  return next;
}

export function visibleCardIdSet(board: BoardState): Set<string> {
  const visible = new Set<string>();
  for (const column of visibleColumns(board)) {
    for (const card of visibleCardsInColumn(board, column.id)) {
      visible.add(card.id);
    }
  }
  return visible;
}

export function freezeBulkTargets(
  board: BoardState,
  selected: ReadonlySet<string>,
): { readonly targets: readonly string[]; readonly failures: readonly BulkFailure[] } {
  const visible = visibleCardIdSet(board);
  const failures: BulkFailure[] = [];
  const targets: string[] = [];
  for (const id of selected) {
    if (visible.has(id)) {
      targets.push(id);
    } else {
      failures.push({ cardId: id, message: BULK_HIDDEN_BY_FILTERS });
    }
  }
  return { targets: bulkTargetsInTasksOrder(board, targets), failures };
}

export function bulkTargetsInTasksOrder(board: BoardState, targetIds: readonly string[]): string[] {
  const wanted = new Set(targetIds);
  return board.tasks.filter((task) => wanted.has(task.id)).map((task) => task.id);
}

export function hiddenSelectedCount(board: BoardState, selected: ReadonlySet<string>): number {
  const visible = visibleCardIdSet(board);
  let hidden = 0;
  for (const id of selected) {
    if (!visible.has(id)) {
      hidden += 1;
    }
  }
  return hidden;
}

export function bulkMoveHasCycle(board: BoardState, targetIds: readonly string[]): boolean {
  const set = new Set(targetIds);
  const byId = new Map(board.tasks.map((task) => [task.id, task]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function dfs(id: string): boolean {
    if (visiting.has(id)) {
      return true;
    }
    if (visited.has(id)) {
      return false;
    }
    visiting.add(id);
    const task = byId.get(id);
    if (task !== undefined) {
      for (const parentId of task.parentIds ?? []) {
        if (!set.has(parentId)) {
          continue;
        }
        if (dfs(parentId)) {
          return true;
        }
      }
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  }
  for (const id of targetIds) {
    if (dfs(id)) {
      return true;
    }
  }
  return false;
}

export function bulkMoveTopoOrder(board: BoardState, targetIds: readonly string[]): string[] {
  const set = new Set(targetIds);
  const byId = new Map(board.tasks.map((task) => [task.id, task]));
  const orderIndex = new Map(board.tasks.map((task, index) => [task.id, index]));
  const indegree = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const id of targetIds) {
    indegree.set(id, 0);
    children.set(id, []);
  }
  for (const id of targetIds) {
    const task = byId.get(id);
    if (task === undefined) {
      continue;
    }
    for (const parentId of task.parentIds ?? []) {
      if (!set.has(parentId)) {
        continue;
      }
      indegree.set(id, (indegree.get(id) ?? 0) + 1);
      const list = children.get(parentId) ?? [];
      list.push(id);
      children.set(parentId, list);
    }
  }
  const ready = [...targetIds]
    .filter((id) => (indegree.get(id) ?? 0) === 0)
    .sort((a, b) => (orderIndex.get(a) ?? 0) - (orderIndex.get(b) ?? 0));
  const out: string[] = [];
  while (ready.length > 0) {
    const id = ready.shift();
    if (id === undefined) {
      break;
    }
    out.push(id);
    for (const childId of children.get(id) ?? []) {
      const next = (indegree.get(childId) ?? 0) - 1;
      indegree.set(childId, next);
      if (next === 0) {
        ready.push(childId);
        ready.sort((a, b) => (orderIndex.get(a) ?? 0) - (orderIndex.get(b) ?? 0));
      }
    }
  }
  return out.length === targetIds.length ? out : bulkTargetsInTasksOrder(board, targetIds);
}

export function isBulkBlockedSource(card: TaskCard, targetColumnId: ColumnId): boolean {
  return card.columnId === 'blocked' && targetColumnId !== 'blocked';
}

export function bulkStatusRefuseWholeAction(targetColumnId: ColumnId): string | undefined {
  if (targetColumnId === 'review') {
    return BULK_REVIEW_REFUSE;
  }
  if (targetColumnId === 'running') {
    return BULK_RUNNING_REFUSE;
  }
  return undefined;
}

export function formatBulkSelectionLabel(selectedCount: number, hiddenCount: number): string {
  if (hiddenCount > 0) {
    return `${String(selectedCount)} selected (${String(hiddenCount)} hidden)`;
  }
  return `${String(selectedCount)} selected`;
}

export function columnPickerLabel(columnId: ColumnId): string {
  return columnTitle(columnId);
}
