import { BOARD_COLUMNS, type BoardState, isClosedColumn, type TaskCard } from './board.ts';

export type ResourceLockResult = {
  readonly status: 'granted' | 'waiting';
  readonly ownerCardId: string;
  readonly board: BoardState;
};

export interface AcquireResourceLockInput {
  readonly callerCardId: string;
  readonly parentCardId: string;
  readonly resource: string;
  readonly nowIso: string;
}

export const RESOURCE_WAIT_START = 'Card is waiting for a resource';
export const RESOURCE_LOCK_ORPHANED = 'Resource lock would be orphaned';
export const RESOURCE_OWNER_HELD = 'Lock owner cannot be deleted while the lock is held';

function cardOf(board: BoardState, id: string): TaskCard {
  const card = board.tasks.find((task) => task.id === id);
  if (card === undefined) {
    throw new Error(`Card not found: ${id}`);
  }
  return card;
}

export function isAncestor(board: BoardState, ancestorId: string, cardId: string): boolean {
  if (ancestorId === cardId) {
    return true;
  }
  const seen = new Set<string>();
  const stack = [...(cardOf(board, cardId).parentIds ?? [])];
  while (stack.length > 0) {
    const id = stack.pop();
    if (id === undefined || seen.has(id)) {
      continue;
    }
    if (id === ancestorId) {
      return true;
    }
    seen.add(id);
    const parent = board.tasks.find((task) => task.id === id);
    for (const parentId of parent?.parentIds ?? []) {
      stack.push(parentId);
    }
  }
  return false;
}

function lockOf(
  board: BoardState,
  resource: string,
): { resource: string; ownerCardId: string } | undefined {
  return board.resourceLocks?.find((lock) => lock.resource === resource);
}

export function cardIsActive(card: TaskCard): boolean {
  return !isClosedColumn(card.columnId);
}

export function groupHasActiveCard(board: BoardState, ownerCardId: string): boolean {
  return board.tasks.some((card) => cardIsActive(card) && isAncestor(board, ownerCardId, card.id));
}

export function assertResourceGroupsIntact(board: BoardState): void {
  for (const lock of board.resourceLocks ?? []) {
    if (!board.tasks.some((card) => card.id === lock.ownerCardId)) {
      throw new Error(RESOURCE_LOCK_ORPHANED);
    }
    if (!groupHasActiveCard(board, lock.ownerCardId)) {
      throw new Error(RESOURCE_LOCK_ORPHANED);
    }
  }
}

export function resourceWaitCycle(board: BoardState): string | undefined {
  const waiters = board.tasks.filter((card) => card.resourceWait !== undefined);
  for (const start of waiters) {
    const seen = new Set<string>();
    const queue: TaskCard[] = [start];
    while (queue.length > 0) {
      const current = queue.pop();
      if (current === undefined) {
        continue;
      }
      const wait = current.resourceWait;
      if (wait === undefined) {
        continue;
      }
      if (seen.has(current.id)) {
        return `Circular resource wait: ${start.id}`;
      }
      seen.add(current.id);
      const ownerId = wait.ownerCardId;
      for (const card of board.tasks) {
        if (
          card.resourceWait !== undefined &&
          !seen.has(card.id) &&
          isAncestor(board, ownerId, card.id)
        ) {
          queue.push(card);
        }
      }
    }
  }
  return undefined;
}

function withoutWait(card: TaskCard): TaskCard {
  if (card.resourceWait === undefined) {
    return card;
  }
  const { resourceWait: _wait, ...rest } = card;
  return rest;
}

function closeOpenAttempt(card: TaskCard, nowIso: string, summary: string): TaskCard {
  const attempts = [...(card.runAttempts ?? [])];
  const openIndex = attempts.findIndex((attempt) => attempt.endedAtIso === undefined);
  if (openIndex < 0) {
    if (card.assigneeSessionId === undefined) {
      return card;
    }
    return {
      ...card,
      runAttempts: [
        ...attempts,
        {
          startedAtIso: nowIso,
          endedAtIso: nowIso,
          outcome: 'abandoned',
          summary,
          sessionId: card.assigneeSessionId,
        },
      ],
    };
  }
  const open = attempts[openIndex];
  if (open === undefined) {
    return card;
  }
  attempts[openIndex] = {
    startedAtIso: open.startedAtIso,
    endedAtIso: nowIso,
    outcome: 'abandoned',
    summary,
    ...(open.sessionId === undefined
      ? card.assigneeSessionId === undefined
        ? {}
        : { sessionId: card.assigneeSessionId }
      : { sessionId: open.sessionId }),
  };
  return { ...card, runAttempts: attempts };
}

function yieldWaitingCaller(
  card: TaskCard,
  nowIso: string,
  resource: string,
  ownerCardId: string,
): TaskCard {
  const summary = `resource wait for ${resource} held by ${ownerCardId}`;
  const closed = closeOpenAttempt(card, nowIso, summary);
  const { assigneeSessionId: _session, ...withoutSession } = closed;
  return {
    ...withoutSession,
    columnId: 'todo',
    updatedAtIso: nowIso,
    resourceWait: { resource, ownerCardId },
  };
}

export function acquireResourceLock(
  board: BoardState,
  input: AcquireResourceLockInput,
): ResourceLockResult {
  if (input.resource.trim() === '') {
    throw new Error('Resource key is required');
  }
  if (input.nowIso.trim() === '') {
    throw new Error('Timestamp is required');
  }
  const caller = cardOf(board, input.callerCardId);
  cardOf(board, input.parentCardId);
  if (!isAncestor(board, input.parentCardId, caller.id)) {
    throw new Error('Lock owner is not an ancestor');
  }
  const resource = input.resource.trim();
  if (caller.resourceWait?.resource === resource && caller.columnId !== 'running') {
    return {
      status: 'waiting',
      ownerCardId: caller.resourceWait.ownerCardId,
      board,
    };
  }
  if (caller.columnId !== 'running') {
    throw new Error('Lock acquisition requires an active worker');
  }
  const existing = lockOf(board, resource);
  if (existing === undefined) {
    return {
      status: 'granted',
      ownerCardId: input.parentCardId,
      board: {
        ...board,
        columns: BOARD_COLUMNS,
        resourceLocks: [
          ...(board.resourceLocks ?? []),
          { resource, ownerCardId: input.parentCardId },
        ],
      },
    };
  }
  if (isAncestor(board, existing.ownerCardId, caller.id)) {
    return { status: 'granted', ownerCardId: existing.ownerCardId, board };
  }
  return {
    status: 'waiting',
    ownerCardId: existing.ownerCardId,
    board: {
      ...board,
      columns: BOARD_COLUMNS,
      tasks: board.tasks.map((task) =>
        task.id === caller.id
          ? yieldWaitingCaller(task, input.nowIso, resource, existing.ownerCardId)
          : task,
      ),
    },
  };
}

export function settleResourceLocks(board: BoardState, nowIso: string): BoardState {
  if (nowIso.trim() === '') {
    throw new Error('Timestamp is required');
  }
  if (
    (board.resourceLocks === undefined || board.resourceLocks.length === 0) &&
    board.tasks.every((task) => task.resourceWait === undefined)
  ) {
    return board;
  }
  const remaining = (board.resourceLocks ?? []).filter((lock) =>
    groupHasActiveCard(board, lock.ownerCardId),
  );
  const released = new Set(
    (board.resourceLocks ?? [])
      .filter((lock) => !remaining.some((kept) => kept.resource === lock.resource))
      .map((lock) => lock.resource),
  );
  const tasks = board.tasks.map((task) => {
    const wait = task.resourceWait;
    if (wait === undefined) {
      return task;
    }
    const lock = remaining.find((item) => item.resource === wait.resource);
    if (lock !== undefined) {
      return task;
    }
    if (!released.has(wait.resource) && lockOf(board, wait.resource) !== undefined) {
      return task;
    }
    const cleared = withoutWait(task);
    const unfinished = board.tasks.filter(
      (child) => (child.parentIds?.includes(task.id) ?? false) && cardIsActive(child),
    );
    if (
      cleared.columnId === 'todo' &&
      cleared.triageSpecified === true &&
      unfinished.length === 0
    ) {
      return { ...cleared, columnId: 'ready' as const, updatedAtIso: nowIso };
    }
    return { ...cleared, updatedAtIso: nowIso };
  });
  const { resourceLocks: _prior, ...rest } = board;
  return {
    ...rest,
    columns: BOARD_COLUMNS,
    tasks,
    ...(remaining.length === 0 ? {} : { resourceLocks: remaining }),
  };
}

export function assertOwnerDeleteAllowed(board: BoardState, cardId: string): void {
  const owned = (board.resourceLocks ?? []).filter((lock) => lock.ownerCardId === cardId);
  if (owned.length === 0) {
    return;
  }
  const remainingActive = board.tasks.some(
    (card) => card.id !== cardId && cardIsActive(card) && isAncestor(board, cardId, card.id),
  );
  if (remainingActive) {
    throw new Error(RESOURCE_OWNER_HELD);
  }
}

export function waitingCardForSession(
  board: BoardState,
  sessionId: string,
  resource: string,
): TaskCard | undefined {
  return board.tasks.find((card) => {
    if (card.resourceWait?.resource !== resource) {
      return false;
    }
    const attempts = card.runAttempts ?? [];
    const last = attempts[attempts.length - 1];
    return last?.sessionId === sessionId;
  });
}
