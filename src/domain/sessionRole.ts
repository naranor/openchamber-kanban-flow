import type { BoardCatalog } from './catalog.ts';

export const WORKER_CANNOT_UNBLOCK = 'Worker cannot unblock a card';
export const WORKER_CANNOT_MOVE = 'Worker cannot move another card';
export const WORKER_CANNOT_COMMAND = 'Worker cannot use this command';
export const CALLER_SESSION_REQUIRED = 'Caller session is required';
export const AMBIGUOUS_WORKER = 'Ambiguous worker session';
export const TRIAGE_CANNOT_COMMAND = 'Triage session cannot use this command';
export const TRIAGE_CANNOT_TARGET = 'Triage session cannot write this card';

export type SessionRole =
  | { readonly kind: 'orchestrator' }
  | { readonly kind: 'worker'; readonly boardSlug: string; readonly cardId: string }
  | { readonly kind: 'triage'; readonly boardSlug: string; readonly cardId: string }
  | { readonly kind: 'ambiguous' };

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

export function classifySessionRole(catalog: BoardCatalog, sessionId: string): SessionRole {
  const trimmed = sessionId.trim();
  if (trimmed === '') {
    return { kind: 'orchestrator' };
  }
  const matches: Array<
    | { kind: 'worker'; boardSlug: string; cardId: string }
    | { kind: 'triage'; boardSlug: string; cardId: string }
  > = [];
  for (const entry of catalog.boards) {
    if (entry.archived === true) {
      continue;
    }
    for (const card of entry.board.tasks) {
      if (card.assigneeSessionId !== trimmed) {
        continue;
      }
      if (card.columnId === 'running') {
        matches.push({ kind: 'worker', boardSlug: entry.slug, cardId: card.id });
      }
      if (card.columnId === 'triage') {
        matches.push({ kind: 'triage', boardSlug: entry.slug, cardId: card.id });
      }
    }
  }
  if (matches.length === 0) {
    return { kind: 'orchestrator' };
  }
  if (matches.length > 1) {
    return { kind: 'ambiguous' };
  }
  const only = matches[0];
  if (only === undefined) {
    return { kind: 'ambiguous' };
  }
  return only;
}

function graphReaches(workerCardId: string, nodes: WorkerWrite & { kind: 'graph' }): boolean {
  if (nodes.nodes.length === 0) {
    return false;
  }
  const allowed = new Set<string>([workerCardId]);
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const node of nodes.nodes) {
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
  return nodes.nodes.every((node) => allowed.has(node.tempId));
}

export function workerWriteRefusal(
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
    return graphReaches(workerCardId, write) ? undefined : WORKER_CANNOT_COMMAND;
  }
  return WORKER_CANNOT_COMMAND;
}

export function triageWriteRefusal(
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
