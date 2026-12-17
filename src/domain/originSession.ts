import type { BoardState, OriginSubscription, TaskCard } from './board.ts';

export const ORIGIN_SESSIONS_DIFFER = 'Origin sessions differ';

function definedOrigin(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  return value.trim();
}

function cardById(tasks: readonly TaskCard[], id: string): TaskCard | undefined {
  return tasks.find((task) => task.id === id);
}

function cardsUnder(tasks: readonly TaskCard[], rootId: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) {
      break;
    }
    for (const task of tasks) {
      if (seen.has(task.id)) {
        continue;
      }
      if (task.parentIds?.includes(current) === true) {
        seen.add(task.id);
        out.push(task.id);
        queue.push(task.id);
      }
    }
  }
  return out;
}

function withOriginBoard(
  board: BoardState,
  tasks: readonly TaskCard[],
  subscriptions: readonly OriginSubscription[],
): BoardState {
  const { originSubscriptions: _previous, ...rest } = board;
  return {
    ...rest,
    tasks,
    ...(subscriptions.length === 0 ? {} : { originSubscriptions: subscriptions }),
  };
}

// New cards inherit a single parent origin, or the caller when no parent has one.
export function assignOriginToNewCards(
  board: BoardState,
  newCardIds: readonly string[],
  callerOrigin: string | undefined,
): BoardState {
  const caller = definedOrigin(callerOrigin);
  const pending = new Set(newCardIds);
  const ordered: string[] = [];
  while (pending.size > 0) {
    const ready = [...pending].filter((id) => {
      const card = cardById(board.tasks, id);
      return !(card?.parentIds ?? []).some((parentId) => pending.has(parentId));
    });
    if (ready.length === 0) {
      throw new Error('Dependency cycle detected');
    }
    for (const id of ready) {
      ordered.push(id);
      pending.delete(id);
    }
  }

  let tasks = board.tasks;
  const subscriptions = [...(board.originSubscriptions ?? [])];
  for (const id of ordered) {
    const card = cardById(tasks, id);
    if (card === undefined) {
      continue;
    }
    const parentOrigins = new Set<string>();
    for (const parentId of card.parentIds ?? []) {
      const parentOrigin = cardById(tasks, parentId)?.originSessionId;
      if (parentOrigin !== undefined) {
        parentOrigins.add(parentOrigin);
      }
    }
    if (parentOrigins.size > 1) {
      throw new Error(ORIGIN_SESSIONS_DIFFER);
    }
    const inherited = parentOrigins.size === 1 ? [...parentOrigins][0] : undefined;
    const origin = inherited ?? caller;
    if (origin === undefined) {
      continue;
    }
    tasks = tasks.map((task) => (task.id === id ? { ...task, originSessionId: origin } : task));
    if (inherited === undefined && !subscriptions.some((row) => row.rootCardId === id)) {
      subscriptions.push({ originSessionId: origin, rootCardId: id });
    }
  }
  return withOriginBoard(board, tasks, subscriptions);
}

// A new parent link keeps one origin for the child and its descendants.
export function inheritOriginOnLink(board: BoardState, childId: string): BoardState {
  const child = cardById(board.tasks, childId);
  if (child === undefined) {
    throw new Error(`Card not found: ${childId}`);
  }
  const origins = new Set<string>();
  for (const parentId of child.parentIds ?? []) {
    const parentOrigin = cardById(board.tasks, parentId)?.originSessionId;
    if (parentOrigin !== undefined) {
      origins.add(parentOrigin);
    }
  }
  if (origins.size > 1) {
    throw new Error(ORIGIN_SESSIONS_DIFFER);
  }
  if (origins.size === 0) {
    return board;
  }
  const origin = [...origins][0];
  if (origin === undefined) {
    return board;
  }
  const stampIds = new Set([childId, ...cardsUnder(board.tasks, childId)]);
  for (const id of stampIds) {
    const task = cardById(board.tasks, id);
    if (task?.originSessionId !== undefined && task.originSessionId !== origin) {
      throw new Error(ORIGIN_SESSIONS_DIFFER);
    }
  }
  const tasks = board.tasks.map((task) => {
    if (!stampIds.has(task.id) || task.originSessionId === origin) {
      return task;
    }
    return { ...task, originSessionId: origin };
  });
  return { ...board, tasks };
}
