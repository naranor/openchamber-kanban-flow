import {
  BOARD_COLUMNS,
  type BoardState,
  cardHasOpenRunAttempt,
  cloneGraphIdempotencyKeys,
  cloneIdempotencyKeys,
  settleReadyPlacement,
  type TaskCard,
  withGraphIdempotencyKeys,
  withIdempotencyKeys,
} from './board.ts';
import { asEventDrafts, renumberEventSeqs } from './eventSeq.ts';
import type { BoardCommandResult, BoardEvent, BoardEventDraft } from './events.ts';
import { remapDeliveredSeqs } from './recovery.ts';
import { assertOwnerDeleteAllowed, settleResourceLocks } from './resourceLocks.ts';
import { assertWorktreeBindingsIntact } from './rootWorktree.ts';

export interface DeleteCardInput {
  readonly id: string;
  readonly nowIso: string;
}

export interface DeleteCardsInput {
  readonly ids: readonly string[];
  readonly nowIso: string;
}

function requireTimestamp(nowIso: string): string {
  if (nowIso.trim() === '') {
    throw new Error('Timestamp is required');
  }
  return nowIso;
}

function withoutParentIds(task: TaskCard, ids: readonly string[]): TaskCard {
  if (ids.length === 0) {
    const { parentIds: _parentIds, ...rest } = task;
    return rest;
  }
  return { ...task, parentIds: ids };
}

function withoutTriageDecomposedChildIds(task: TaskCard, ids: readonly string[]): TaskCard {
  if (ids.length === 0) {
    const { triageDecomposedChildIds: _marker, ...rest } = task;
    return rest;
  }
  return { ...task, triageDecomposedChildIds: ids };
}

function pruneEventDraft(draft: BoardEventDraft, deletedId: string): BoardEventDraft | null {
  if (
    draft.kind !== 'board.user_label_set' &&
    draft.kind !== 'board.auto_decompose_set' &&
    draft.kind !== 'board.dispatcher_settings_set' &&
    draft.kind !== 'board.max_attachment_bytes_set' &&
    draft.kind !== 'board.created' &&
    draft.kind !== 'board.archived' &&
    draft.kind !== 'board.restored' &&
    draft.kind !== 'board.renamed' &&
    draft.cardId === deletedId
  ) {
    return null;
  }
  if (
    (draft.kind === 'card.linked' || draft.kind === 'card.unlinked') &&
    draft.parentId === deletedId
  ) {
    return null;
  }
  if (draft.kind === 'card.triage_decomposed') {
    const childIds = draft.childIds.filter((childId) => childId !== deletedId);
    if (childIds.length === 0) {
      return null;
    }
    return { ...draft, childIds };
  }
  if (draft.kind === 'card.swarm_template_applied') {
    if (draft.verifierId === deletedId || draft.assemblerId === deletedId) {
      return null;
    }
    const workerIds = draft.workerIds.filter((workerId) => workerId !== deletedId);
    if (workerIds.length === 0) {
      return null;
    }
    return { ...draft, workerIds };
  }
  return draft;
}

function eventReferencesDeletedId(draft: BoardEventDraft, deletedId: string): boolean {
  if (
    draft.kind !== 'board.user_label_set' &&
    draft.kind !== 'board.auto_decompose_set' &&
    draft.kind !== 'board.dispatcher_settings_set' &&
    draft.kind !== 'board.max_attachment_bytes_set' &&
    draft.kind !== 'board.created' &&
    draft.kind !== 'board.archived' &&
    draft.kind !== 'board.restored' &&
    draft.kind !== 'board.renamed' &&
    draft.cardId === deletedId
  ) {
    return true;
  }
  if (
    (draft.kind === 'card.linked' || draft.kind === 'card.unlinked') &&
    draft.parentId === deletedId
  ) {
    return true;
  }
  if (draft.kind === 'card.triage_decomposed' && draft.childIds.includes(deletedId)) {
    return true;
  }
  if (
    draft.kind === 'card.swarm_template_applied' &&
    (draft.workerIds.includes(deletedId) ||
      draft.verifierId === deletedId ||
      draft.assemblerId === deletedId)
  ) {
    return true;
  }
  return false;
}

export function deleteCard(
  board: BoardState,
  events: readonly BoardEvent[],
  input: DeleteCardInput,
): BoardCommandResult {
  requireTimestamp(input.nowIso);
  const deletedId = input.id;
  const existing = board.tasks.find((task) => task.id === deletedId);
  if (existing === undefined) {
    throw new Error(`Card not found: ${deletedId}`);
  }
  if (existing.columnId === 'running' || cardHasOpenRunAttempt(existing)) {
    // Running deletion closes any open attempt as abandoned without summary (task removed next).
    void existing;
  }
  assertOwnerDeleteAllowed(board, deletedId);
  const previewTasks = board.tasks.filter((task) => task.id !== deletedId);
  assertWorktreeBindingsIntact(board, { tasks: previewTasks });

  const tasks = board.tasks
    .filter((task) => task.id !== deletedId)
    .map((task) => {
      let next = task;
      const parentIds = (task.parentIds ?? []).filter((parentId) => parentId !== deletedId);
      next = withoutParentIds(next, parentIds);
      const triageChildIds = (task.triageDecomposedChildIds ?? []).filter(
        (childId) => childId !== deletedId,
      );
      next = withoutTriageDecomposedChildIds(next, triageChildIds);
      return next;
    });

  const remainingKeys = cloneIdempotencyKeys(board.idempotencyKeys);
  if (remainingKeys !== undefined) {
    for (const key of Object.keys(remainingKeys)) {
      if (remainingKeys[key] === deletedId) {
        delete remainingKeys[key];
      }
    }
  }
  const remainingGraph = cloneGraphIdempotencyKeys(board.graphIdempotencyKeys);
  if (remainingGraph !== undefined) {
    for (const key of Object.keys(remainingGraph)) {
      const layout = remainingGraph[key];
      if (layout?.some((pair) => pair.cardId === deletedId) === true) {
        delete remainingGraph[key];
      }
    }
  }
  const remainingReceipts = board.repairReceipts?.filter(
    (receipt) =>
      receipt.cardId !== deletedId &&
      !receipt.createdIds.includes(deletedId) &&
      receipt.observed.every((row) => row.cardId !== deletedId),
  );
  const { repairReceipts: _priorReceipts, ...boardWithoutReceipts } = board;
  const nextBoard: BoardState = withGraphIdempotencyKeys(
    withIdempotencyKeys(
      {
        ...boardWithoutReceipts,
        columns: BOARD_COLUMNS,
        tasks,
        ...(remainingReceipts === undefined || remainingReceipts.length === 0
          ? {}
          : { repairReceipts: remainingReceipts }),
      },
      remainingKeys,
    ),
    remainingGraph,
  );

  const prunedDrafts: BoardEventDraft[] = [];
  for (const event of events) {
    const draft = asEventDrafts([event])[0];
    if (draft === undefined) {
      continue;
    }
    const pruned = pruneEventDraft(draft, deletedId);
    if (pruned !== null) {
      prunedDrafts.push(pruned);
    }
  }

  const fullJournal = renumberEventSeqs(prunedDrafts);
  for (const event of fullJournal) {
    const draft = asEventDrafts([event])[0];
    if (draft !== undefined && eventReferencesDeletedId(draft, deletedId)) {
      throw new Error(`deleteCard invariant violated for id ${deletedId}`);
    }
  }
  if (fullJournal.length > 0) {
    const seqs = fullJournal.map((event) => event.seq);
    for (let index = 0; index < seqs.length; index += 1) {
      if (seqs[index] !== index + 1) {
        throw new Error('deleteCard invariant violated: non-contiguous seq');
      }
    }
  }

  const remappedSeqs = remapDeliveredSeqs(events, fullJournal, board.originDeliveredSeqs);
  const boardWithSeqs: BoardState =
    remappedSeqs === undefined
      ? omitOriginDeliveredSeqs(nextBoard)
      : { ...nextBoard, originDeliveredSeqs: remappedSeqs };
  return {
    board: settleReadyPlacement(settleResourceLocks(boardWithSeqs, input.nowIso), input.nowIso),
    events: fullJournal,
  };
}

function omitOriginDeliveredSeqs(board: BoardState): BoardState {
  if (board.originDeliveredSeqs === undefined) {
    return board;
  }
  const { originDeliveredSeqs: _dropped, ...rest } = board;
  return rest;
}

// Among selected ids, delete children before parents so a bulk selection cannot leave a
// parent briefly claimable while its selected children are still queued for deletion.
function deleteOrderDescendantsFirst(board: BoardState, ids: readonly string[]): readonly string[] {
  const remaining = new Set(ids);
  const order: string[] = [];
  while (remaining.size > 0) {
    const leaf = [...remaining].find((id) => {
      const card = board.tasks.find((task) => task.id === id);
      if (card === undefined) {
        return false;
      }
      return !board.tasks.some(
        (task) => remaining.has(task.id) && (task.parentIds?.includes(id) ?? false),
      );
    });
    if (leaf === undefined) {
      throw new Error('deleteCards refused: dependency cycle among selected ids');
    }
    order.push(leaf);
    remaining.delete(leaf);
  }
  return order;
}

export function deleteCards(
  board: BoardState,
  events: readonly BoardEvent[],
  input: DeleteCardsInput,
): BoardCommandResult {
  requireTimestamp(input.nowIso);
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of input.ids) {
    if (typeof raw !== 'string' || seen.has(raw)) {
      continue;
    }
    seen.add(raw);
    unique.push(raw);
  }
  if (unique.length === 0) {
    throw new Error('Card ids are required');
  }
  for (const id of unique) {
    if (!board.tasks.some((task) => task.id === id)) {
      throw new Error(`Card not found: ${id}`);
    }
  }
  const ordered = deleteOrderDescendantsFirst(board, unique);
  let currentBoard = board;
  let currentEvents = events;
  for (const id of ordered) {
    const outcome = deleteCard(currentBoard, currentEvents, { id, nowIso: input.nowIso });
    currentBoard = outcome.board;
    currentEvents = outcome.events;
  }
  return { board: currentBoard, events: currentEvents };
}
