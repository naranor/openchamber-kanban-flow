import {
  BOARD_COLUMNS,
  type BoardState,
  type ColumnId,
  type GraphIdempotencyPair,
  assertAgentCreateColumn,
  cloneGraphIdempotencyKeys,
  resolveAgentAssigneeProject,
  createCard,
  withGraphIdempotencyKeys,
} from './board.ts';
import { assertWorktreeRequest } from './rootWorktree.ts';

export interface GraphNodeInput {
  readonly tempId: string;
  readonly title: string;
  readonly columnId: ColumnId;
  readonly description?: string;
  readonly priority?: number | null;
  readonly assigneeProjectId?: string | null;
  readonly parentTempIds?: readonly string[];
  readonly worktree?: true;
}

export interface CreateCardGraphInput {
  readonly nodes: readonly GraphNodeInput[];
  readonly ids: readonly GraphIdempotencyPair[];
  readonly nowIso: string;
  readonly idempotencyKey?: string;
  // Set by the service from callerSessionId. Not a client-supplied origin.
  readonly originSessionId?: string;
}

function storedPriority(priority: number | null | undefined): number | undefined {
  if (priority === undefined || priority === null) {
    return undefined;
  }
  if (!Number.isInteger(priority)) {
    throw new Error('Priority must be an integer');
  }
  return priority === 0 ? 0 : priority;
}

function findTempCycle(nodes: readonly GraphNodeInput[]): readonly string[] | null {
  const byTemp = new Map(nodes.map((node) => [node.tempId, node]));
  const visiting = new Set<string>();
  const visited = new Set<string>();

  function walk(tempId: string, stack: string[]): readonly string[] | null {
    if (visiting.has(tempId)) {
      const start = stack.indexOf(tempId);
      return [...stack.slice(start), tempId];
    }
    if (visited.has(tempId)) {
      return null;
    }
    visiting.add(tempId);
    stack.push(tempId);
    const node = byTemp.get(tempId);
    for (const parent of node?.parentTempIds ?? []) {
      if (!byTemp.has(parent)) {
        continue;
      }
      const cycle = walk(parent, stack);
      if (cycle !== null) {
        return cycle;
      }
    }
    stack.pop();
    visiting.delete(tempId);
    visited.add(tempId);
    return null;
  }

  for (const node of nodes) {
    const cycle = walk(node.tempId, []);
    if (cycle !== null) {
      return cycle;
    }
  }
  return null;
}

// One pure write of every node. Caller supplies ids. Parents are stamped after create, not via linkCardParent.
export function createCardGraph(board: BoardState, input: CreateCardGraphInput): BoardState {
  const nodes = input.nodes;
  if (nodes.length === 0) {
    throw new Error('Graph nodes are required');
  }
  const seenTemp = new Set<string>();
  for (const node of nodes) {
    if (node.tempId.trim() === '') {
      throw new Error('Temp id is required');
    }
    if (seenTemp.has(node.tempId)) {
      throw new Error(`Duplicate temp id: ${node.tempId}`);
    }
    seenTemp.add(node.tempId);
  }
  if (input.ids.length !== nodes.length) {
    throw new Error('Graph ids must match nodes');
  }
  const cardIdByTemp = new Map<string, string>();
  for (const pair of input.ids) {
    if (!seenTemp.has(pair.tempId) || cardIdByTemp.has(pair.tempId)) {
      throw new Error('Graph ids must match nodes');
    }
    cardIdByTemp.set(pair.tempId, pair.cardId);
  }
  if (cardIdByTemp.size !== nodes.length) {
    throw new Error('Graph ids must match nodes');
  }
  const suppliedCardIds = new Set<string>();
  for (const node of nodes) {
    const cardId = cardIdByTemp.get(node.tempId);
    if (cardId === undefined) {
      throw new Error('Graph ids must match nodes');
    }
    if (board.tasks.some((task) => task.id === node.tempId) || suppliedCardIds.has(node.tempId)) {
      throw new Error(`Temp id collides with a card id: ${node.tempId}`);
    }
    for (const other of nodes) {
      if (other.tempId !== node.tempId && cardIdByTemp.get(other.tempId) === node.tempId) {
        throw new Error(`Temp id collides with a card id: ${node.tempId}`);
      }
    }
    if (board.tasks.some((task) => task.id === cardId) || suppliedCardIds.has(cardId)) {
      throw new Error(`Card id already exists: ${cardId}`);
    }
    suppliedCardIds.add(cardId);
  }
  for (const node of nodes) {
    if (node.title.trim() === '') {
      throw new Error('Card title is required');
    }
    if (!BOARD_COLUMNS.some((column) => column.id === node.columnId)) {
      throw new Error(`Unknown column: ${String(node.columnId)}`);
    }
    storedPriority(node.priority);
    if ('worktree' in node) {
      assertWorktreeRequest(node.worktree);
    }
    assertAgentCreateColumn(
      node.columnId,
      resolveAgentAssigneeProject(board, node.columnId, node.assigneeProjectId),
    );
    if (
      typeof node.assigneeProjectId === 'string' &&
      node.assigneeProjectId.trim() === '' &&
      node.columnId !== 'ready'
    ) {
      throw new Error('Project id is required');
    }
  }
  const existing = new Map(board.tasks.map((task) => [task.id, task]));
  for (const node of nodes) {
    const parents = node.parentTempIds ?? [];
    const seenParents = new Set<string>();
    for (const parentRef of parents) {
      if (parentRef === node.tempId) {
        throw new Error(`Card cannot depend on itself: ${node.tempId}`);
      }
      if (!cardIdByTemp.has(parentRef) && existing.get(parentRef) === undefined) {
        throw new Error(`Card not found: ${parentRef}`);
      }
      if (seenParents.has(parentRef)) {
        throw new Error(`Parent link already exists: ${parentRef}`);
      }
      seenParents.add(parentRef);
    }
  }
  const cycle = findTempCycle(nodes);
  if (cycle !== null) {
    const refs = cycle.map((tempId) => {
      const node = nodes.find((item) => item.tempId === tempId);
      const cardId = cardIdByTemp.get(tempId) ?? tempId;
      return `"${node?.title ?? tempId}" (${cardId})`;
    });
    throw new Error(`Dependency cycle detected: ${refs.join(' -> ')}`);
  }
  let current = board;
  const parentIdsByCard = new Map<string, readonly string[]>();
  for (const node of nodes) {
    const cardId = cardIdByTemp.get(node.tempId);
    if (cardId === undefined) {
      throw new Error('Graph ids must match nodes');
    }
    const priority = storedPriority(node.priority);
    current = createCard(current, {
      id: cardId,
      title: node.title,
      columnId: node.columnId,
      nowIso: input.nowIso,
      agentPlacement: true,
      ...('description' in node ? { description: node.description ?? '' } : {}),
      ...(priority === undefined ? {} : { priority }),
      ...('assigneeProjectId' in node ? { assigneeProjectId: node.assigneeProjectId } : {}),
      ...(node.worktree === true ? { worktree: true as const } : {}),
    });
    const resolved = (node.parentTempIds ?? []).map((parentRef) => {
      const asTemp = cardIdByTemp.get(parentRef);
      return asTemp ?? parentRef;
    });
    if (resolved.length > 0) {
      parentIdsByCard.set(cardId, resolved);
    }
  }
  const withParents: BoardState = {
    ...current,
    columns: BOARD_COLUMNS,
    tasks: current.tasks.map((task) => {
      const parentIds = parentIdsByCard.get(task.id);
      if (parentIds === undefined) {
        return task;
      }
      return { ...task, parentIds };
    }),
  };
  const rawKey = input.idempotencyKey;
  if (rawKey === undefined || rawKey.trim() === '') {
    return withParents;
  }
  const layout: GraphIdempotencyPair[] = nodes.map((node) => {
    const cardId = cardIdByTemp.get(node.tempId);
    if (cardId === undefined) {
      throw new Error('Graph ids must match nodes');
    }
    return { tempId: node.tempId, cardId };
  });
  const nextKeys =
    cloneGraphIdempotencyKeys(withParents.graphIdempotencyKeys) ??
    (Object.create(null) as Record<string, readonly GraphIdempotencyPair[]>);
  nextKeys[rawKey.trim()] = layout;
  return withGraphIdempotencyKeys(withParents, nextKeys);
}
