export const WORKTREE_DIRECTORY_REQUIRED = 'Worktree directory is required';
export const WORKTREE_DIRECTORY_MISMATCH = 'Host returned a different working directory';
export const ACTIVE_WORKTREE_REDIRECT = 'Active attempt cannot change worktree';
export const WORKTREE_BINDING_ORPHANED = 'Worktree binding would be orphaned';
export const INVALID_WORKTREE_REQUEST = 'Worktree request must be true';

export type WorktreeCard = {
  readonly id: string;
  readonly columnId: string;
  readonly parentIds?: readonly string[];
  readonly worktreeRequested?: true;
  readonly worktreeDirectory?: string;
  readonly worktreeProjectId?: string;
  readonly awaitingInput?: string;
  readonly updatedAtIso: string;
};

export type WorktreeBoard = {
  readonly tasks: readonly WorktreeCard[];
};

export type RootWorktreeRoute = {
  readonly required: boolean;
  readonly ownerCardId?: string;
  readonly directory?: string;
  readonly otherDirectories: readonly string[];
};

export interface ConfirmRootWorktreeBindingInput {
  readonly cardId: string;
  readonly directory: string;
  readonly projectId: string;
  readonly nowIso: string;
}

function cardOf(board: WorktreeBoard, id: string): WorktreeCard {
  const card = board.tasks.find((task) => task.id === id);
  if (card === undefined) {
    throw new Error(`Card not found: ${id}`);
  }
  return card;
}

function isActiveAttempt(card: WorktreeCard): boolean {
  return (
    card.columnId === 'running' || (card.columnId === 'blocked' && card.awaitingInput !== undefined)
  );
}

function confirmedDirectory(card: WorktreeCard): string | undefined {
  if (card.worktreeDirectory === undefined || card.worktreeDirectory.trim() === '') {
    return undefined;
  }
  return card.worktreeDirectory;
}

function ownRoute(card: WorktreeCard): RootWorktreeRoute | undefined {
  if (card.worktreeRequested !== true) {
    return undefined;
  }
  const directory = confirmedDirectory(card);
  return {
    required: true,
    ownerCardId: card.id,
    ...(directory === undefined ? {} : { directory }),
    otherDirectories: [],
  };
}

function resolveCardRoute(
  board: WorktreeBoard,
  cardId: string,
  seen: Set<string>,
): RootWorktreeRoute {
  if (seen.has(cardId)) {
    return { required: false, otherDirectories: [] };
  }
  seen.add(cardId);
  const card = cardOf(board, cardId);
  const own = ownRoute(card);
  if (own !== undefined) {
    return own;
  }
  const parents = card.parentIds ?? [];
  if (parents.length === 0) {
    return { required: false, otherDirectories: [] };
  }
  const firstId = parents[0];
  if (firstId === undefined) {
    return { required: false, otherDirectories: [] };
  }
  const primary = resolveCardRoute(board, firstId, seen);
  const others: string[] = [];
  for (const parentId of parents.slice(1)) {
    const other = resolveCardRoute(board, parentId, new Set(seen));
    if (other.directory !== undefined && other.directory !== primary.directory) {
      if (!others.includes(other.directory)) {
        others.push(other.directory);
      }
    }
  }
  return {
    ...primary,
    otherDirectories: others,
  };
}

export function resolveRootWorktree(board: WorktreeBoard, cardId: string): RootWorktreeRoute {
  return resolveCardRoute(board, cardId, new Set());
}

export function assertWorktreeRequest(value: unknown): asserts value is true | undefined {
  if (value === undefined) {
    return;
  }
  if (value !== true) {
    throw new Error(INVALID_WORKTREE_REQUEST);
  }
}

export function confirmRootWorktreeBinding<T extends WorktreeBoard>(
  board: T,
  input: ConfirmRootWorktreeBindingInput,
): T {
  const directory = input.directory.trim();
  if (directory === '') {
    throw new Error(WORKTREE_DIRECTORY_REQUIRED);
  }
  if (input.projectId.trim() === '') {
    throw new Error('Project id is required');
  }
  if (input.nowIso.trim() === '') {
    throw new Error('Timestamp is required');
  }
  const route = resolveRootWorktree(board, input.cardId);
  if (!route.required || route.ownerCardId === undefined) {
    throw new Error('Worktree was not requested');
  }
  const owner = cardOf(board, route.ownerCardId);
  if (owner.worktreeDirectory !== undefined && owner.worktreeDirectory !== directory) {
    throw new Error(WORKTREE_DIRECTORY_MISMATCH);
  }
  const nextOwner = {
    ...owner,
    worktreeRequested: true as const,
    worktreeDirectory: directory,
    worktreeProjectId: input.projectId,
    updatedAtIso: input.nowIso,
  };
  return {
    ...board,
    tasks: board.tasks.map((task) => (task.id === owner.id ? nextOwner : task)),
  };
}

export function verifyReturnedWorktreeDirectory(
  board: WorktreeBoard,
  cardId: string,
  returned: string | null | undefined,
): string | undefined {
  const route = resolveRootWorktree(board, cardId);
  if (!route.required) {
    return undefined;
  }
  if (returned === undefined || returned === null || returned.trim() === '') {
    throw new Error(WORKTREE_DIRECTORY_REQUIRED);
  }
  if (route.directory !== undefined && route.directory !== returned) {
    throw new Error(WORKTREE_DIRECTORY_MISMATCH);
  }
  return returned;
}

export function assertActiveWorktreeStable(before: WorktreeBoard, after: WorktreeBoard): void {
  for (const card of before.tasks) {
    if (!isActiveAttempt(card)) {
      continue;
    }
    const next = after.tasks.find((task) => task.id === card.id);
    if (next === undefined) {
      continue;
    }
    const previous = resolveRootWorktree(before, card.id);
    const current = resolveRootWorktree(after, card.id);
    if (
      previous.required !== current.required ||
      previous.directory !== current.directory ||
      previous.ownerCardId !== current.ownerCardId
    ) {
      throw new Error(ACTIVE_WORKTREE_REDIRECT);
    }
  }
}

export function assertWorktreeBindingsIntact(before: WorktreeBoard, after: WorktreeBoard): void {
  for (const card of before.tasks) {
    if (after.tasks.some((task) => task.id === card.id)) {
      continue;
    }
    if (card.worktreeDirectory === undefined) {
      continue;
    }
    for (const remaining of after.tasks) {
      const route = resolveRootWorktree(before, remaining.id);
      if (route.ownerCardId === card.id) {
        throw new Error(WORKTREE_BINDING_ORPHANED);
      }
    }
  }
}
