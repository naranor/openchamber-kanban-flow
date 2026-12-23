export const WORKER_CANNOT_UNBLOCK = 'Worker cannot unblock a card';
export const WORKER_CANNOT_MOVE = 'Worker cannot move another card';
export const WORKER_CANNOT_COMMAND = 'Worker cannot use this command';
export const CALLER_SESSION_REQUIRED = 'Caller session is required';
export const AMBIGUOUS_WORKER = 'Ambiguous worker session';
export const TRIAGE_CANNOT_COMMAND = 'Triage session cannot use this command';
export const TRIAGE_CANNOT_TARGET = 'Triage session cannot write this card';

export type WorkerWrite =
  | { readonly kind: 'unblock' }
  | { readonly kind: 'resolve' }
  | { readonly kind: 'move'; readonly cardId: string }
  | { readonly kind: 'own'; readonly cardId: string }
  | { readonly kind: 'block'; readonly cardId: string }
  | { readonly kind: 'triage'; readonly cardId: string }
  | { readonly kind: 'create'; readonly parentIds: readonly string[] }
  | {
      readonly kind: 'graph';
      readonly nodes: readonly {
        readonly tempId: string;
        readonly parentTempIds?: readonly string[];
      }[];
    }
  | { readonly kind: 'link'; readonly parentId: string }
  | { readonly kind: 'lock' }
  | { readonly kind: 'other' };

type RoleBody =
  | { readonly kind: 'orchestrator' }
  | { readonly kind: 'worker'; readonly boardSlug: string; readonly cardId: string }
  | { readonly kind: 'triage'; readonly boardSlug: string; readonly cardId: string }
  | { readonly kind: 'ambiguous' };

function graphReaches(
  workerCardId: string,
  nodes: readonly { readonly tempId: string; readonly parentTempIds?: readonly string[] }[],
): boolean {
  if (nodes.length === 0) {
    return false;
  }
  const allowed = new Set<string>([workerCardId]);
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const node of nodes) {
      if (allowed.has(node.tempId)) {
        continue;
      }
      const parents = node.parentTempIds ?? [];
      if (parents.length > 0 && parents.every((parentId) => allowed.has(parentId))) {
        allowed.add(node.tempId);
        progressed = true;
      }
    }
  }
  return nodes.every((node) => allowed.has(node.tempId));
}

export function refusalForRole(
  role: RoleBody,
  boardSlug: string,
  write: WorkerWrite,
): string | undefined {
  if (role.kind === 'ambiguous') {
    return AMBIGUOUS_WORKER;
  }
  if (role.kind === 'orchestrator') {
    return undefined;
  }
  if (role.kind === 'triage') {
    return triageRefusal(role.cardId, role.boardSlug === boardSlug, write);
  }
  return workerRefusal(role.cardId, role.boardSlug === boardSlug, write);
}

function triageRefusal(
  triageCardId: string,
  sameBoard: boolean,
  write: WorkerWrite,
): string | undefined {
  if (!sameBoard) {
    return TRIAGE_CANNOT_TARGET;
  }
  if (write.kind === 'triage' || write.kind === 'block') {
    return write.cardId === triageCardId ? undefined : TRIAGE_CANNOT_TARGET;
  }
  return TRIAGE_CANNOT_COMMAND;
}

function workerRefusal(
  workerCardId: string,
  sameBoard: boolean,
  write: WorkerWrite,
): string | undefined {
  if (write.kind === 'unblock' || write.kind === 'resolve') {
    return WORKER_CANNOT_UNBLOCK;
  }
  if (!sameBoard) {
    return write.kind === 'move' ? WORKER_CANNOT_MOVE : WORKER_CANNOT_COMMAND;
  }
  if (write.kind === 'move') {
    return write.cardId === workerCardId ? undefined : WORKER_CANNOT_MOVE;
  }
  if (write.kind === 'own' || write.kind === 'block') {
    return write.cardId === workerCardId ? undefined : WORKER_CANNOT_COMMAND;
  }
  if (write.kind === 'create') {
    return write.parentIds.includes(workerCardId) ? undefined : WORKER_CANNOT_COMMAND;
  }
  if (write.kind === 'link') {
    return write.parentId === workerCardId ? undefined : WORKER_CANNOT_COMMAND;
  }
  if (write.kind === 'lock') {
    return sameBoard ? undefined : WORKER_CANNOT_COMMAND;
  }
  if (write.kind === 'graph') {
    return graphReaches(workerCardId, write.nodes) ? undefined : WORKER_CANNOT_COMMAND;
  }
  return WORKER_CANNOT_COMMAND;
}
