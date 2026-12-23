import {
  type BoardState,
  childCardsOf,
  createCard,
  findDependencyCycle,
  isClosedColumn,
  type TaskCard,
} from './board.ts';
import { assignOriginToNewCards, inheritOriginOnLink } from './originSession.ts';
import type { ExistingEdge } from './recovery.ts';

export type RepairChildInput = Readonly<{
  title: string;
  description?: string;
  assigneeProjectId?: string;
}>;

export type RepairChildLink = Readonly<{
  childIndex: number;
  parentCardId?: string;
  parentChildIndex?: number;
}>;

export type GraphRepairInput = Readonly<{
  remove: readonly ExistingEdge[];
  add: readonly ExistingEdge[];
  children?: readonly RepairChildInput[];
  childLinks?: readonly RepairChildLink[];
  childIds?: readonly string[];
  newId?: () => string;
  nowIso: string;
}>;

function edgeKey(edge: ExistingEdge): string {
  return `${edge.childId}\u0000${edge.parentId}`;
}

function requireTask(board: BoardState, cardId: string): TaskCard {
  const card = board.tasks.find((task) => task.id === cardId);
  if (card === undefined) {
    throw new Error(`Card not found: ${cardId}`);
  }
  return card;
}

function withParents(card: TaskCard, parentIds: readonly string[], nowIso: string): TaskCard {
  const { parentIds: _previous, ...rest } = card;
  if (parentIds.length === 0) {
    return { ...rest, updatedAtIso: nowIso };
  }
  return { ...rest, parentIds: [...parentIds], updatedAtIso: nowIso };
}

function resolveChildId(createdIds: readonly string[], index: number, label: string): string {
  if (!Number.isInteger(index) || index < 0 || index >= createdIds.length) {
    throw new Error(label);
  }
  const id = createdIds[index];
  if (id === undefined) {
    throw new Error(label);
  }
  return id;
}

function stageNewChildren(
  board: BoardState,
  input: GraphRepairInput,
): { board: BoardState; createdIds: readonly string[] } {
  const children = input.children ?? [];
  const childLinks = input.childLinks ?? [];
  if (children.length === 0) {
    if (childLinks.length > 0) {
      throw new Error('Invalid repair child index');
    }
    return { board, createdIds: [] };
  }
  if (input.childIds === undefined && input.newId === undefined) {
    throw new Error('New card id source is required');
  }
  if (input.childIds !== undefined && input.childIds.length !== children.length) {
    throw new Error('Repair child ids must match children');
  }
  const createdIds: string[] = [];
  let next = board;
  let childIndex = 0;
  for (const child of children) {
    const title = child.title.trim();
    if (title === '') {
      throw new Error('Card title is required');
    }
    const allocated = input.childIds?.[childIndex];
    const id = allocated ?? input.newId?.() ?? '';
    childIndex += 1;
    if (id.trim() === '' || createdIds.includes(id) || next.tasks.some((task) => task.id === id)) {
      throw new Error(`Card id already exists: ${id}`);
    }
    createdIds.push(id);
    const description = child.description?.trim() ?? '';
    next = createCard(next, {
      id,
      title,
      columnId: 'todo',
      nowIso: input.nowIso,
      ...(description === '' ? {} : { description }),
      ...(child.assigneeProjectId === undefined || child.assigneeProjectId.trim() === ''
        ? {}
        : { assigneeProjectId: child.assigneeProjectId }),
    });
  }
  const parentsByChild = new Map<string, string[]>();
  for (const id of createdIds) {
    parentsByChild.set(id, []);
  }
  for (const link of childLinks) {
    const childId = resolveChildId(createdIds, link.childIndex, 'Invalid repair child index');
    const parentCardPresent = link.parentCardId !== undefined;
    const parentChildPresent = link.parentChildIndex !== undefined;
    if (parentCardPresent === parentChildPresent) {
      throw new Error('Invalid repair link endpoint');
    }
    const parentId = parentCardPresent
      ? link.parentCardId
      : resolveChildId(
          createdIds,
          link.parentChildIndex ?? -1,
          'Invalid repair parent child index',
        );
    if (parentId === undefined) {
      throw new Error('Invalid repair link endpoint');
    }
    if (parentId === childId) {
      throw new Error(`Card cannot depend on itself: ${childId}`);
    }
    requireTask(next, parentId);
    const parents = parentsByChild.get(childId);
    if (parents === undefined) {
      throw new Error('Invalid repair child index');
    }
    if (parents.includes(parentId)) {
      throw new Error(`Parent link already exists: ${parentId}`);
    }
    parents.push(parentId);
  }
  for (const id of createdIds) {
    const parents = parentsByChild.get(id) ?? [];
    if (parents.length === 0) {
      throw new Error('Each repair child must have a parent link');
    }
    next = {
      ...next,
      tasks: next.tasks.map((task) =>
        task.id === id ? withParents(task, parents, input.nowIso) : task,
      ),
    };
  }
  return { board: assignOriginToNewCards(next, createdIds, undefined), createdIds };
}

export function applyGraphRepair(board: BoardState, input: GraphRepairInput): BoardState {
  if (input.nowIso.trim() === '') {
    throw new Error('Timestamp is required');
  }
  const removeKeys = new Set<string>();
  for (const edge of input.remove) {
    if (edge.childId === edge.parentId) {
      throw new Error(`Card cannot depend on itself: ${edge.childId}`);
    }
    requireTask(board, edge.childId);
    requireTask(board, edge.parentId);
    const child = requireTask(board, edge.childId);
    if (!(child.parentIds?.includes(edge.parentId) ?? false)) {
      throw new Error(`Parent link not found: ${edge.parentId}`);
    }
    const key = edgeKey(edge);
    if (removeKeys.has(key)) {
      throw new Error(`Parent link not found: ${edge.parentId}`);
    }
    removeKeys.add(key);
  }
  const addKeys = new Set<string>();
  for (const edge of input.add) {
    if (edge.childId === edge.parentId) {
      throw new Error(`Card cannot depend on itself: ${edge.childId}`);
    }
    requireTask(board, edge.childId);
    requireTask(board, edge.parentId);
    const key = edgeKey(edge);
    if (removeKeys.has(key)) {
      throw new Error(`Conflicting parent link edit: ${edge.parentId}`);
    }
    if (addKeys.has(key)) {
      throw new Error(`Parent link already exists: ${edge.parentId}`);
    }
    const child = requireTask(board, edge.childId);
    if (child.parentIds?.includes(edge.parentId) ?? false) {
      throw new Error(`Parent link already exists: ${edge.parentId}`);
    }
    addKeys.add(key);
  }

  const nextTasks = board.tasks.map((task) => {
    const kept = (task.parentIds ?? []).filter(
      (parentId) => !removeKeys.has(edgeKey({ childId: task.id, parentId })),
    );
    const added = input.add.filter((edge) => edge.childId === task.id).map((edge) => edge.parentId);
    if (kept.length === (task.parentIds?.length ?? 0) && added.length === 0) {
      return task;
    }
    return withParents(task, [...kept, ...added], input.nowIso);
  });
  const staged = stageNewChildren({ ...board, tasks: nextTasks }, input);
  const cycle = findDependencyCycle(staged.board.tasks);
  if (cycle !== null) {
    throw new Error(
      `Dependency cycle detected: ${cycle.map((card) => `"${card.title}" (${card.id})`).join(' -> ')}`,
    );
  }

  let candidate = staged.board;
  const linkedChildren = new Set<string>();
  for (const edge of input.add) {
    linkedChildren.add(edge.childId);
  }
  for (const id of staged.createdIds) {
    linkedChildren.add(id);
  }
  for (const childId of linkedChildren) {
    candidate = inheritOriginOnLink(candidate, childId);
  }

  const affected = new Set<string>(staged.createdIds);
  for (const edge of [...input.remove, ...input.add]) {
    affected.add(edge.childId);
    affected.add(edge.parentId);
  }
  for (const link of input.childLinks ?? []) {
    if (link.parentCardId !== undefined) {
      affected.add(link.parentCardId);
    }
  }
  const placed = candidate.tasks.map((task) => {
    if (!affected.has(task.id)) {
      return task;
    }
    if (task.columnId === 'running' || task.columnId === 'review') {
      throw new Error(`Cannot repair links of active card: ${task.id}`);
    }
    if (task.columnId !== 'todo' && task.columnId !== 'ready') {
      return task;
    }
    const openChildren = childCardsOf(candidate, task.id).filter(
      (child) => !isClosedColumn(child.columnId),
    );
    if (openChildren.length > 0) {
      return task.columnId === 'ready'
        ? { ...task, columnId: 'todo' as const, updatedAtIso: input.nowIso }
        : task;
    }
    if (task.columnId === 'todo') {
      return { ...task, columnId: 'ready' as const, updatedAtIso: input.nowIso };
    }
    return task;
  });
  return { ...candidate, tasks: placed };
}
