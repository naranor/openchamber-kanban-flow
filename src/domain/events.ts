import { type CreateCardGraphInput, createCardGraph } from './agentGraph.ts';
import {
  type AddAgentCommentInput,
  type AddCardAttachmentInput,
  type AddCommentInput,
  type ApplyAutonomyProfileInput,
  type ApproveReviewInput,
  type AwaitingInputKind,
  addAgentComment,
  addCardAttachment,
  addComment,
  applyAutonomyProfile,
  approveReview,
  type BlockAwaitingInputInput,
  type BlockCardInput,
  type BlockType,
  BOARD_COLUMNS,
  type BoardState,
  blockAwaitingInput,
  type CardRunAttempt,
  type ClearCardAssigneeInput,
  type ColumnId,
  type CompleteCardInput,
  type CreateCardInput,
  cardHasOpenRunAttempt,
  clearCardAssignee,
  completeCard,
  createCard,
  type EditCardFieldsInput,
  editCardFields,
  type HeartbeatCardInput,
  heartbeatCard,
  type LeaveTriageToTodoInput,
  type LinkCardParentInput,
  leaveTriageToTodo,
  linkCardParent,
  type MoveCardInput,
  moveCard,
  type PrCheckLink,
  planBlockCard,
  type RecordPrCompletionRejectedInput,
  type RecordSwarmTemplateAppliedInput,
  type RecordTriageDecomposedInput,
  type RecordTriageSpecifiedInput,
  type RejectReviewInput,
  type RemoveCardAttachmentInput,
  type RequestReviewInput,
  type RequestTriageInput,
  type ResolveBlockedCardInput,
  type ResumeBlockedSessionInput,
  type RunOutcome,
  rejectReview,
  removeCardAttachment,
  requestReview,
  requestTriage,
  resolveBlockedCard,
  resumeBlockedSession,
  type SetBoardAutoDecomposeInput,
  type SetBoardDispatcherSettingsInput,
  type SetBoardFiltersInput,
  type SetCardAssigneeInput,
  type SetCardScheduleInput,
  type SetMaxAttachmentBytesInput,
  type SetTriageDecomposedMarkerInput,
  type SetUserLabelInput,
  type StartCardSessionInput,
  setBoardAutoDecompose,
  setBoardDispatcherSettings,
  setBoardFilters,
  setCardAssignee,
  setCardSchedule,
  setMaxAttachmentBytes,
  setTriageDecomposedMarker,
  setUserLabel,
  settleReadyPlacement,
  startCardSession,
  type TaskCard,
  type UnblockCardInput,
  type UnlinkCardParentInput,
  type UpdateCardInput,
  unblockCard,
  unlinkCardParent,
  updateCard,
} from './board.ts';
import {
  type DeleteCardInput,
  type DeleteCardsInput,
  deleteCard,
  deleteCards,
} from './deleteCard.ts';
import { stampEventSeqs } from './eventSeq.ts';
import {
  applyGoalJudge,
  clearGoalJudgePending,
  type GoalJudgeInput,
  type GoalPendingInput,
  type RetryGoalContinueInput,
  recordGoalJudgePending,
  retryGoalContinue,
} from './goalLoop.ts';
import { assignOriginToNewCards, inheritOriginOnLink } from './originSession.ts';
import { assertResourceGroupsIntact, settleResourceLocks } from './resourceLocks.ts';
import { assertActiveWorktreeStable } from './rootWorktree.ts';
import { applyGraphRepair, type GraphRepairInput } from './triageRepair.ts';

export type CardUpdatedField =
  | 'title'
  | 'description'
  | 'priority'
  | 'tenant'
  | 'skills'
  | 'model'
  | 'modelProvider'
  | 'goal'
  | 'goalMoveLimit'
  | 'prCompletionContract';

export const CARD_UPDATED_FIELDS: readonly CardUpdatedField[] = [
  'title',
  'description',
  'priority',
  'tenant',
  'skills',
  'model',
  'modelProvider',
  'goal',
  'goalMoveLimit',
  'prCompletionContract',
];

export type BoardEventDraft =
  | {
      readonly kind: 'card.created';
      readonly cardId: string;
      readonly columnId: ColumnId;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.updated';
      readonly cardId: string;
      readonly changedFields?: readonly CardUpdatedField[];
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.moved';
      readonly cardId: string;
      readonly fromColumnId: ColumnId;
      readonly toColumnId: ColumnId;
      readonly cascade?: true;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.commented';
      readonly cardId: string;
      readonly author: string;
      readonly authorKind?: 'human' | 'agent';
      readonly timestamp: string;
    }
  | {
      readonly kind: 'board.user_label_set';
      readonly userLabel: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.assigned';
      readonly cardId: string;
      readonly projectId: string;
      readonly previousProjectId?: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.unassigned';
      readonly cardId: string;
      readonly previousProjectId: string;
      readonly previousSessionId?: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.session_started';
      readonly cardId: string;
      readonly sessionId: string;
      readonly projectId: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.linked';
      readonly cardId: string;
      readonly parentId: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.unlinked';
      readonly cardId: string;
      readonly parentId: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.completed';
      readonly cardId: string;
      readonly summary: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.review_requested';
      readonly cardId: string;
      readonly summary: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.review_approved';
      readonly cardId: string;
      readonly summary?: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.review_rejected';
      readonly cardId: string;
      readonly reason: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.heartbeat';
      readonly cardId: string;
      readonly timestamp: string;
      readonly note?: string;
    }
  | {
      readonly kind: 'card.run_started';
      readonly cardId: string;
      readonly sessionId: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.run_ended';
      readonly cardId: string;
      readonly outcome: RunOutcome;
      readonly timestamp: string;
      readonly summary?: string;
    }
  | {
      readonly kind: 'card.blocked';
      readonly cardId: string;
      readonly reason: string;
      readonly blockType: BlockType;
      readonly destination: 'blocked' | 'triage';
      readonly timestamp: string;
      readonly blockOccurrenceId?: string;
    }
  | {
      readonly kind: 'card.unblocked';
      readonly cardId: string;
      readonly columnId: ColumnId;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.awaiting_input';
      readonly cardId: string;
      readonly awaitingInput: AwaitingInputKind;
      readonly timestamp: string;
      readonly questionText?: string;
    }
  | {
      readonly kind: 'card.session_resumed';
      readonly cardId: string;
      readonly sessionId: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'board.created';
      readonly slug: string;
      readonly name: string;
      readonly description: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'board.archived';
      readonly slug: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'board.restored';
      readonly slug: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'board.renamed';
      readonly slug: string;
      readonly name: string;
      readonly description: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.triage_specified';
      readonly cardId: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.triage_requested';
      readonly cardId: string;
      readonly reason: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.triage_decomposed';
      readonly cardId: string;
      readonly childIds: readonly string[];
      readonly timestamp: string;
    }
  | {
      readonly kind: 'board.auto_decompose_set';
      readonly enabled: boolean;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'board.dispatcher_settings_set';
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.schedule_set';
      readonly cardId: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.attachment_added';
      readonly cardId: string;
      readonly attachmentId: string;
      readonly name: string;
      readonly relativePath: string;
      readonly byteLength: number;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.attachment_removed';
      readonly cardId: string;
      readonly attachmentId: string;
      readonly name: string;
      readonly relativePath: string;
      readonly byteLength: number;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.goal_judge_pending';
      readonly cardId: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.goal_judge_pending_cleared';
      readonly cardId: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.goal_judged';
      readonly cardId: string;
      readonly verdict: 'match' | 'continue' | 'unreachable';
      readonly reason: string;
      readonly replyHash: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.goal_continue_failed';
      readonly cardId: string;
      readonly replyHash: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.swarm_template_applied';
      readonly cardId: string;
      readonly workerIds: readonly string[];
      readonly verifierId: string;
      readonly assemblerId: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.pr_completion_rejected';
      readonly cardId: string;
      readonly reason: string;
      readonly checkLinks: readonly PrCheckLink[];
      readonly timestamp: string;
    }
  | {
      readonly kind: 'board.max_attachment_bytes_set';
      readonly maxAttachmentBytes: number | null;
      readonly timestamp: string;
    };

export type BoardEvent = BoardEventDraft & { readonly seq: number };

const BOARD_EVENT_KIND_VALUES = [
  'card.created',
  'card.updated',
  'card.moved',
  'card.commented',
  'board.user_label_set',
  'card.assigned',
  'card.unassigned',
  'card.session_started',
  'card.linked',
  'card.unlinked',
  'card.completed',
  'card.review_requested',
  'card.review_approved',
  'card.review_rejected',
  'card.heartbeat',
  'card.run_started',
  'card.run_ended',
  'card.blocked',
  'card.unblocked',
  'card.awaiting_input',
  'card.session_resumed',
  'board.created',
  'board.archived',
  'board.restored',
  'board.renamed',
  'card.triage_specified',
  'card.triage_requested',
  'card.triage_decomposed',
  'board.auto_decompose_set',
  'board.dispatcher_settings_set',
  'card.schedule_set',
  'card.attachment_added',
  'card.attachment_removed',
  'card.goal_judge_pending',
  'card.goal_judge_pending_cleared',
  'card.goal_judged',
  'card.goal_continue_failed',
  'card.swarm_template_applied',
  'card.pr_completion_rejected',
  'board.max_attachment_bytes_set',
] as const satisfies readonly BoardEvent['kind'][];

type MissingBoardEventKind = Exclude<BoardEvent['kind'], (typeof BOARD_EVENT_KIND_VALUES)[number]>;

// Assignment fails when a BoardEvent kind is absent from the list.
export const BOARD_EVENT_KINDS: MissingBoardEventKind extends never
  ? typeof BOARD_EVENT_KIND_VALUES
  : never = BOARD_EVENT_KIND_VALUES;

export type CardEvent = Exclude<
  BoardEvent,
  | { readonly kind: 'board.user_label_set' }
  | { readonly kind: 'board.auto_decompose_set' }
  | { readonly kind: 'board.dispatcher_settings_set' }
  | { readonly kind: 'board.max_attachment_bytes_set' }
  | { readonly kind: 'board.created' }
  | { readonly kind: 'board.archived' }
  | { readonly kind: 'board.restored' }
  | { readonly kind: 'board.renamed' }
>;

export type SetUserLabelCommandInput = SetUserLabelInput & { readonly nowIso: string };

export type BoardCommand =
  | { readonly type: 'createCard'; readonly input: CreateCardInput }
  | { readonly type: 'createCardGraph'; readonly input: CreateCardGraphInput }
  | { readonly type: 'editCardFields'; readonly input: EditCardFieldsInput }
  | { readonly type: 'updateCard'; readonly input: UpdateCardInput }
  | { readonly type: 'moveCard'; readonly input: MoveCardInput }
  | { readonly type: 'leaveTriageToTodo'; readonly input: LeaveTriageToTodoInput }
  | { readonly type: 'addComment'; readonly input: AddCommentInput }
  | { readonly type: 'addAgentComment'; readonly input: AddAgentCommentInput }
  | { readonly type: 'setUserLabel'; readonly input: SetUserLabelCommandInput }
  | { readonly type: 'setCardAssignee'; readonly input: SetCardAssigneeInput }
  | { readonly type: 'clearCardAssignee'; readonly input: ClearCardAssigneeInput }
  | { readonly type: 'startCardSession'; readonly input: StartCardSessionInput }
  | { readonly type: 'linkCardParent'; readonly input: LinkCardParentInput }
  | { readonly type: 'unlinkCardParent'; readonly input: UnlinkCardParentInput }
  | { readonly type: 'setBoardFilters'; readonly input: SetBoardFiltersInput }
  | { readonly type: 'completeCard'; readonly input: CompleteCardInput }
  | { readonly type: 'requestReview'; readonly input: RequestReviewInput }
  | { readonly type: 'approveReview'; readonly input: ApproveReviewInput }
  | { readonly type: 'rejectReview'; readonly input: RejectReviewInput }
  | { readonly type: 'heartbeatCard'; readonly input: HeartbeatCardInput }
  | { readonly type: 'blockCard'; readonly input: BlockCardInput }
  | { readonly type: 'requestTriage'; readonly input: RequestTriageInput }
  | { readonly type: 'unblockCard'; readonly input: UnblockCardInput }
  | { readonly type: 'resolveBlockedCard'; readonly input: ResolveBlockedCardInput }
  | { readonly type: 'blockAwaitingInput'; readonly input: BlockAwaitingInputInput }
  | { readonly type: 'resumeBlockedSession'; readonly input: ResumeBlockedSessionInput }
  | { readonly type: 'setTriageDecomposedMarker'; readonly input: SetTriageDecomposedMarkerInput }
  | { readonly type: 'recordTriageSpecified'; readonly input: RecordTriageSpecifiedInput }
  | { readonly type: 'recordTriageDecomposed'; readonly input: RecordTriageDecomposedInput }
  | { readonly type: 'setBoardAutoDecompose'; readonly input: SetBoardAutoDecomposeInput }
  | { readonly type: 'setBoardDispatcherSettings'; readonly input: SetBoardDispatcherSettingsInput }
  | { readonly type: 'applyAutonomyProfile'; readonly input: ApplyAutonomyProfileInput }
  | { readonly type: 'setCardSchedule'; readonly input: SetCardScheduleInput }
  | { readonly type: 'deleteCard'; readonly input: DeleteCardInput }
  | { readonly type: 'deleteCards'; readonly input: DeleteCardsInput }
  | { readonly type: 'setMaxAttachmentBytes'; readonly input: SetMaxAttachmentBytesInput }
  | { readonly type: 'addCardAttachment'; readonly input: AddCardAttachmentInput }
  | { readonly type: 'removeCardAttachment'; readonly input: RemoveCardAttachmentInput }
  | {
      readonly type: 'recordGoalJudgePending';
      readonly input: GoalPendingInput;
    }
  | {
      readonly type: 'clearGoalJudgePending';
      readonly input: GoalPendingInput;
    }
  | {
      readonly type: 'applyGoalJudge';
      readonly input: GoalJudgeInput;
    }
  | {
      readonly type: 'retryGoalContinue';
      readonly input: RetryGoalContinueInput;
    }
  | {
      readonly type: 'recordSwarmTemplateApplied';
      readonly input: RecordSwarmTemplateAppliedInput;
    }
  | {
      readonly type: 'recordPrCompletionRejected';
      readonly input: RecordPrCompletionRejectedInput;
    }
  | { readonly type: 'applyGraphRepair'; readonly input: GraphRepairInput };

export interface BoardCommandResult {
  readonly board: BoardState;
  readonly events: readonly BoardEvent[];
}

function requireTimestamp(nowIso: string): string {
  if (nowIso.trim() === '') {
    throw new Error('Timestamp is required');
  }
  return nowIso;
}

function requireCard(tasks: readonly TaskCard[], id: string): TaskCard {
  const found = tasks.find((task) => task.id === id);
  if (found === undefined) {
    throw new Error(`Card not found: ${id}`);
  }
  return found;
}

function requireUserLabel(label: string | undefined): string {
  if (label === undefined || label.trim() === '') {
    throw new Error('User label is not set');
  }
  return label;
}

function changedCardFields(prev: TaskCard, next: TaskCard): readonly CardUpdatedField[] {
  const changed: CardUpdatedField[] = [];
  if (prev.title !== next.title) {
    changed.push('title');
  }
  if (prev.description !== next.description) {
    changed.push('description');
  }
  // Strict inequality avoids reporting normalized -0 vs 0 as a change.
  if (prev.priority !== next.priority) {
    changed.push('priority');
  }
  if (prev.tenant !== next.tenant) {
    changed.push('tenant');
  }
  if (!skillsListsEqual(prev.skills, next.skills)) {
    changed.push('skills');
  }
  if (prev.model !== next.model) {
    changed.push('model');
  }
  if (prev.modelProvider !== next.modelProvider) {
    changed.push('modelProvider');
  }
  if (prev.goal !== next.goal) {
    changed.push('goal');
  }
  if (prev.goalMoveLimit !== next.goalMoveLimit) {
    changed.push('goalMoveLimit');
  }
  if (prev.prCompletionContract !== next.prCompletionContract) {
    changed.push('prCompletionContract');
  }
  return changed;
}

function skillsListsEqual(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  if (a === undefined && b === undefined) {
    return true;
  }
  if (a === undefined || b === undefined) {
    return false;
  }
  if (a.length !== b.length) {
    return false;
  }
  return a.every((name, index) => name === b[index]);
}

function cascadeDirectChildren(
  prev: BoardState,
  next: BoardState,
  parentId: string,
  timestamp: string,
): BoardEventDraft[] {
  const prevColumns = new Map<string, ColumnId>(prev.tasks.map((task) => [task.id, task.columnId]));
  const out: BoardEventDraft[] = [];
  for (const task of next.tasks) {
    if (task.id === parentId || !(task.parentIds?.includes(parentId) ?? false)) {
      continue;
    }
    const beforeCol = prevColumns.get(task.id);
    if (beforeCol !== undefined && beforeCol !== task.columnId) {
      out.push({
        kind: 'card.moved',
        cardId: task.id,
        fromColumnId: beforeCol,
        toColumnId: task.columnId,
        cascade: true,
        timestamp,
      });
    }
  }
  return out;
}

function cascadeDecomposeJoin(
  prev: BoardState,
  next: BoardState,
  cardId: string,
  timestamp: string,
): BoardEventDraft[] {
  const closed = next.tasks.find((task) => task.id === cardId);
  const parentIds = closed?.parentIds ?? [];
  const prevColumns = new Map<string, ColumnId>(prev.tasks.map((task) => [task.id, task.columnId]));
  const out: BoardEventDraft[] = [];
  for (const parentId of parentIds) {
    const after = next.tasks.find((task) => task.id === parentId);
    const before = prevColumns.get(parentId);
    if (before === 'todo' && after?.columnId === 'ready') {
      out.push({
        kind: 'card.moved',
        cardId: parentId,
        fromColumnId: 'todo',
        toColumnId: 'ready',
        cascade: true,
        timestamp,
      });
    }
    if (before === 'ready' && after?.columnId === 'todo') {
      out.push({
        kind: 'card.moved',
        cardId: parentId,
        fromColumnId: 'ready',
        toColumnId: 'todo',
        cascade: true,
        timestamp,
      });
    }
  }
  return out;
}

function cascadeChildMoves(
  prev: BoardState,
  next: BoardState,
  cardId: string,
  timestamp: string,
): BoardEventDraft[] {
  return [
    ...cascadeDirectChildren(prev, next, cardId, timestamp),
    ...cascadeDecomposeJoin(prev, next, cardId, timestamp),
  ];
}

function lastRunAttempt(card: TaskCard): CardRunAttempt | undefined {
  const attempts = card.runAttempts;
  if (attempts === undefined || attempts.length === 0) {
    return undefined;
  }
  return attempts[attempts.length - 1];
}

function runEndedEventIfClosed(card: TaskCard, timestamp: string): BoardEventDraft | undefined {
  const last = lastRunAttempt(card);
  if (last?.endedAtIso === undefined || last.outcome === undefined) {
    return undefined;
  }
  return {
    kind: 'card.run_ended',
    cardId: card.id,
    outcome: last.outcome,
    timestamp,
    ...(last.summary === undefined ? {} : { summary: last.summary }),
  };
}

function runEndedOnLeaveRunning(
  before: TaskCard,
  after: TaskCard,
  timestamp: string,
): BoardEventDraft[] {
  if (before.columnId !== 'running' || after.columnId === 'running') {
    return [];
  }
  if (!cardHasOpenRunAttempt(before)) {
    return [];
  }
  const event = runEndedEventIfClosed(after, timestamp);
  return event === undefined ? [] : [event];
}

function shouldEmitRunEndedOnComplete(before: TaskCard, after: TaskCard): boolean {
  if (cardHasOpenRunAttempt(before)) {
    return true;
  }
  const beforeAttempts = before.runAttempts ?? [];
  const afterAttempts = after.runAttempts ?? [];
  if (afterAttempts.length > beforeAttempts.length) {
    return true;
  }
  const beforeLast = beforeAttempts[beforeAttempts.length - 1];
  return beforeLast?.outcome !== 'completed';
}

function cascadeChildColumn(
  prev: BoardState,
  next: BoardState,
  childId: string,
  timestamp: string,
): BoardEventDraft[] {
  const beforeChild = requireCard(prev.tasks, childId);
  const afterChild = requireCard(next.tasks, childId);
  if (beforeChild.columnId === afterChild.columnId) {
    return [];
  }
  return [
    {
      kind: 'card.moved',
      cardId: childId,
      fromColumnId: beforeChild.columnId,
      toColumnId: afterChild.columnId,
      cascade: true,
      timestamp,
    },
  ];
}

function finishCommand(
  board: BoardState,
  drafts: readonly BoardEventDraft[],
  priorEventCount: number,
): BoardCommandResult {
  return { board, events: stampEventSeqs(priorEventCount, drafts) };
}

// Pure dispatcher: runs the matching board transition and derives append-only events from caller timestamps.
export function applyBoardCommand(
  board: BoardState,
  command: BoardCommand,
  priorEventCount = 0,
  priorEvents?: readonly BoardEvent[],
): BoardCommandResult {
  const result = applyBoardCommandBody(board, command, priorEventCount, priorEvents);
  if (
    command.type === 'linkCardParent' ||
    command.type === 'unlinkCardParent' ||
    command.type === 'applyGraphRepair'
  ) {
    assertResourceGroupsIntact(result.board);
    assertActiveWorktreeStable(board, result.board);
  }
  const nowIso =
    'input' in command &&
    command.input !== null &&
    typeof command.input === 'object' &&
    'nowIso' in command.input &&
    typeof command.input.nowIso === 'string'
      ? command.input.nowIso
      : undefined;
  if (nowIso === undefined) {
    return result;
  }
  const locked = settleResourceLocks(result.board, nowIso);
  // A no-op command must keep the stored board, including an idempotent create hit.
  if (locked === board && result.events.length === 0) {
    return result;
  }
  return {
    ...result,
    board: settleReadyPlacement(locked, nowIso),
  };
}

function applyBoardCommandBody(
  board: BoardState,
  command: BoardCommand,
  priorEventCount = 0,
  priorEvents?: readonly BoardEvent[],
): BoardCommandResult {
  switch (command.type) {
    case 'deleteCard': {
      if (priorEvents === undefined) {
        throw new Error('deleteCard requires priorEvents');
      }
      return deleteCard(board, priorEvents, command.input);
    }
    case 'deleteCards': {
      if (priorEvents === undefined) {
        throw new Error('deleteCards requires priorEvents');
      }
      return deleteCards(board, priorEvents, command.input);
    }
    case 'createCardGraph': {
      const created = createCardGraph(board, command.input);
      const next = assignOriginToNewCards(
        created,
        command.input.ids.map((pair) => pair.cardId),
        command.input.originSessionId,
      );
      const timestamp = requireTimestamp(command.input.nowIso);
      const drafts = command.input.nodes.map((node) => {
        const pair = command.input.ids.find((item) => item.tempId === node.tempId);
        if (pair === undefined) {
          throw new Error('Graph ids must match nodes');
        }
        const created = requireCard(next.tasks, pair.cardId);
        return {
          kind: 'card.created' as const,
          cardId: pair.cardId,
          columnId: created.columnId,
          timestamp,
        };
      });
      return finishCommand(next, drafts, priorEventCount);
    }
    case 'editCardFields': {
      const prevCard = requireCard(board.tasks, command.input.id);
      const next = editCardFields(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const nextCard = requireCard(next.tasks, command.input.id);
      const drafts: BoardEventDraft[] = [];
      if (
        'title' in command.input ||
        'description' in command.input ||
        'priority' in command.input
      ) {
        const changed = changedCardFields(prevCard, nextCard).filter(
          (field) => field === 'title' || field === 'description' || field === 'priority',
        );
        drafts.push({
          kind: 'card.updated',
          cardId: command.input.id,
          ...(changed.length === 0 ? {} : { changedFields: changed }),
          timestamp,
        });
      }
      if (
        'assigneeProjectId' in command.input &&
        prevCard.assigneeProjectId !== nextCard.assigneeProjectId
      ) {
        if (nextCard.assigneeProjectId === undefined) {
          if (prevCard.assigneeProjectId !== undefined) {
            drafts.push({
              kind: 'card.unassigned',
              cardId: command.input.id,
              previousProjectId: prevCard.assigneeProjectId,
              ...(prevCard.assigneeSessionId === undefined
                ? {}
                : { previousSessionId: prevCard.assigneeSessionId }),
              timestamp,
            });
          }
        } else {
          drafts.push({
            kind: 'card.assigned',
            cardId: command.input.id,
            projectId: nextCard.assigneeProjectId,
            ...(prevCard.assigneeProjectId === undefined
              ? {}
              : { previousProjectId: prevCard.assigneeProjectId }),
            timestamp,
          });
        }
      }
      return finishCommand(next, drafts, priorEventCount);
    }
    case 'createCard': {
      const title = command.input.title.trim();
      if (title === '') {
        throw new Error('Card title is required');
      }
      if (!BOARD_COLUMNS.some((column) => column.id === command.input.columnId)) {
        throw new Error(`Unknown column: ${String(command.input.columnId)}`);
      }
      const rawKey = command.input.idempotencyKey;
      if (rawKey !== undefined) {
        const trimmedKey = rawKey.trim();
        if (trimmedKey !== '') {
          const mappedId = board.idempotencyKeys?.[trimmedKey];
          if (mappedId !== undefined && board.tasks.some((task) => task.id === mappedId)) {
            return { board, events: [] };
          }
        }
      }
      const createdBoard = createCard(board, command.input);
      const next = assignOriginToNewCards(
        createdBoard,
        [command.input.id],
        command.input.originSessionId,
      );
      if (command.input.id.trim() === '') {
        throw new Error('Card id is required');
      }
      const timestamp = requireTimestamp(command.input.nowIso);
      const created = requireCard(next.tasks, command.input.id);
      return finishCommand(
        next,
        [
          {
            kind: 'card.created',
            cardId: command.input.id,
            columnId: created.columnId,
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'updateCard': {
      const prevCard = requireCard(board.tasks, command.input.id);
      const next = updateCard(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const nextCard = requireCard(next.tasks, command.input.id);
      const changed = changedCardFields(prevCard, nextCard);
      return finishCommand(
        next,
        [
          {
            kind: 'card.updated',
            cardId: command.input.id,
            ...(changed.length === 0 ? {} : { changedFields: changed }),
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'recordGoalJudgePending': {
      const next = recordGoalJudgePending(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        next,
        [{ kind: 'card.goal_judge_pending', cardId: command.input.cardId, timestamp }],
        priorEventCount,
      );
    }
    case 'clearGoalJudgePending': {
      const before = requireCard(board.tasks, command.input.cardId);
      const next = clearGoalJudgePending(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      if (before.goalJudgeStatus !== 'pending') {
        return finishCommand(next, [], priorEventCount);
      }
      return finishCommand(
        next,
        [{ kind: 'card.goal_judge_pending_cleared', cardId: command.input.cardId, timestamp }],
        priorEventCount,
      );
    }
    case 'applyGoalJudge': {
      const before = requireCard(board.tasks, command.input.cardId);
      const transition = applyGoalJudge(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      if (!transition.judged) {
        return finishCommand(transition.board, [], priorEventCount);
      }
      const after = requireCard(transition.board.tasks, command.input.cardId);
      const drafts: BoardEventDraft[] = [
        {
          kind: 'card.goal_judged',
          cardId: command.input.cardId,
          verdict: command.input.verdict,
          reason: command.input.reason,
          replyHash: command.input.replyHash,
          timestamp,
        },
      ];
      if (transition.blocked) {
        drafts.push(...runEndedOnLeaveRunning(before, after, timestamp));
        drafts.push({
          kind: 'card.blocked',
          cardId: command.input.cardId,
          reason: command.input.reason,
          blockType: 'needs_input',
          destination: 'blocked',
          timestamp,
        });
        drafts.push({
          kind: 'card.moved',
          cardId: command.input.cardId,
          fromColumnId: before.columnId,
          toColumnId: after.columnId,
          timestamp,
        });
      }
      return finishCommand(transition.board, drafts, priorEventCount);
    }
    case 'retryGoalContinue': {
      return finishCommand(retryGoalContinue(board, command.input), [], priorEventCount);
    }
    case 'recordSwarmTemplateApplied': {
      requireCard(board.tasks, command.input.rootId);
      if (command.input.workerIds.length === 0) {
        throw new Error('Swarm worker ids are required');
      }
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        board,
        [
          {
            kind: 'card.swarm_template_applied',
            cardId: command.input.rootId,
            workerIds: [...command.input.workerIds],
            verifierId: command.input.verifierId,
            assemblerId: command.input.assemblerId,
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'recordPrCompletionRejected': {
      requireCard(board.tasks, command.input.cardId);
      const reason = command.input.reason.trim();
      if (reason === '') {
        throw new Error('PR completion rejection reason is required');
      }
      if (!Array.isArray(command.input.checkLinks)) {
        throw new Error('PR completion check links are required');
      }
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        board,
        [
          {
            kind: 'card.pr_completion_rejected',
            cardId: command.input.cardId,
            reason,
            checkLinks: command.input.checkLinks.map((link) => ({
              name: link.name,
              url: link.url,
              state: link.state,
            })),
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'moveCard': {
      const prevCard = requireCard(board.tasks, command.input.id);
      const next = moveCard(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const afterCard = requireCard(next.tasks, command.input.id);
      const runEnded = runEndedOnLeaveRunning(prevCard, afterCard, timestamp);
      return finishCommand(
        next,
        [
          ...runEnded,
          {
            kind: 'card.moved',
            cardId: command.input.id,
            fromColumnId: prevCard.columnId,
            toColumnId: command.input.columnId,
            timestamp,
          },
          ...cascadeChildMoves(board, next, command.input.id, timestamp),
        ],
        priorEventCount,
      );
    }
    case 'leaveTriageToTodo': {
      const prevCard = requireCard(board.tasks, command.input.id);
      const next = leaveTriageToTodo(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        next,
        [
          {
            kind: 'card.moved',
            cardId: command.input.id,
            fromColumnId: prevCard.columnId,
            toColumnId: 'todo',
            timestamp,
          },
          ...cascadeChildMoves(board, next, command.input.id, timestamp),
        ],
        priorEventCount,
      );
    }
    case 'addComment': {
      const next = addComment(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        next,
        [
          {
            kind: 'card.commented',
            cardId: command.input.id,
            author: requireUserLabel(board.userLabel),
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'addAgentComment': {
      const next = addAgentComment(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        next,
        [
          {
            kind: 'card.commented',
            cardId: command.input.id,
            author: command.input.author,
            authorKind: 'agent',
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'setUserLabel': {
      const next = setUserLabel(board, { label: command.input.label });
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        next,
        [
          {
            kind: 'board.user_label_set',
            userLabel: requireUserLabel(next.userLabel),
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'setCardAssignee': {
      const prevAssignee = requireCard(board.tasks, command.input.id).assigneeProjectId;
      const next = setCardAssignee(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const nextAssignee = requireCard(next.tasks, command.input.id).assigneeProjectId;
      if (nextAssignee === undefined) {
        throw new Error('Project id is required');
      }
      if (prevAssignee === nextAssignee) {
        return finishCommand(next, [], priorEventCount);
      }
      return finishCommand(
        next,
        [
          {
            kind: 'card.assigned',
            cardId: command.input.id,
            projectId: nextAssignee,
            ...(prevAssignee === undefined ? {} : { previousProjectId: prevAssignee }),
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'clearCardAssignee': {
      const prevCard = requireCard(board.tasks, command.input.id);
      const next = clearCardAssignee(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      if (prevCard.assigneeProjectId === undefined) {
        return finishCommand(next, [], priorEventCount);
      }
      return finishCommand(
        next,
        [
          {
            kind: 'card.unassigned',
            cardId: command.input.id,
            previousProjectId: prevCard.assigneeProjectId,
            ...(prevCard.assigneeSessionId === undefined
              ? {}
              : { previousSessionId: prevCard.assigneeSessionId }),
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'startCardSession': {
      const next = startCardSession(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        next,
        [
          {
            kind: 'card.session_started',
            cardId: command.input.id,
            sessionId: command.input.sessionId,
            projectId: command.input.projectId,
            timestamp,
          },
          {
            kind: 'card.run_started',
            cardId: command.input.id,
            sessionId: command.input.sessionId,
            timestamp,
          },
          {
            kind: 'card.moved',
            cardId: command.input.id,
            fromColumnId: 'ready',
            toColumnId: 'running',
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'linkCardParent': {
      const linked = linkCardParent(board, command.input);
      const next = inheritOriginOnLink(linked, command.input.childId);
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        next,
        [
          {
            kind: 'card.linked',
            cardId: command.input.childId,
            parentId: command.input.parentId,
            timestamp,
          },
          ...cascadeChildColumn(board, next, command.input.childId, timestamp),
        ],
        priorEventCount,
      );
    }
    case 'unlinkCardParent': {
      const next = unlinkCardParent(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        next,
        [
          {
            kind: 'card.unlinked',
            cardId: command.input.childId,
            parentId: command.input.parentId,
            timestamp,
          },
          ...cascadeChildColumn(board, next, command.input.childId, timestamp),
        ],
        priorEventCount,
      );
    }
    case 'setBoardFilters': {
      return finishCommand(setBoardFilters(board, command.input), [], priorEventCount);
    }
    case 'completeCard': {
      const before = requireCard(board.tasks, command.input.id);
      const next = completeCard(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const after = requireCard(next.tasks, command.input.id);
      const runEndedEvents: BoardEventDraft[] = [];
      if (shouldEmitRunEndedOnComplete(before, after)) {
        const ended = runEndedEventIfClosed(after, timestamp);
        if (ended !== undefined) {
          runEndedEvents.push(ended);
        }
      }
      return finishCommand(
        next,
        [
          {
            kind: 'card.completed',
            cardId: command.input.id,
            summary: command.input.summary,
            timestamp,
          },
          ...runEndedEvents,
          {
            kind: 'card.moved',
            cardId: command.input.id,
            fromColumnId: before.columnId,
            toColumnId: 'done',
            timestamp,
          },
          ...cascadeChildMoves(board, next, command.input.id, timestamp),
        ],
        priorEventCount,
      );
    }
    case 'requestReview': {
      const before = requireCard(board.tasks, command.input.id);
      const next = requestReview(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const after = requireCard(next.tasks, command.input.id);
      const runEnded = runEndedOnLeaveRunning(before, after, timestamp);
      return finishCommand(
        next,
        [
          ...runEnded,
          {
            kind: 'card.review_requested',
            cardId: command.input.id,
            summary: command.input.summary,
            timestamp,
          },
          {
            kind: 'card.moved',
            cardId: command.input.id,
            fromColumnId: before.columnId,
            toColumnId: 'review',
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'approveReview': {
      const before = requireCard(board.tasks, command.input.id);
      const next = approveReview(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const summary = command.input.summary;
      return finishCommand(
        next,
        [
          {
            kind: 'card.review_approved',
            cardId: command.input.id,
            timestamp,
            ...(summary === undefined ? {} : { summary }),
          },
          {
            kind: 'card.moved',
            cardId: command.input.id,
            fromColumnId: before.columnId,
            toColumnId: 'done',
            timestamp,
          },
          ...cascadeChildMoves(board, next, command.input.id, timestamp),
        ],
        priorEventCount,
      );
    }
    case 'rejectReview': {
      const before = requireCard(board.tasks, command.input.id);
      const next = rejectReview(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const after = requireCard(next.tasks, command.input.id);
      return finishCommand(
        next,
        [
          {
            kind: 'card.review_rejected',
            cardId: command.input.id,
            reason: command.input.reason,
            timestamp,
          },
          {
            kind: 'card.moved',
            cardId: command.input.id,
            fromColumnId: before.columnId,
            toColumnId: after.columnId,
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'heartbeatCard': {
      const next = heartbeatCard(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const note = command.input.note?.trim();
      return finishCommand(
        next,
        [
          {
            kind: 'card.heartbeat',
            cardId: command.input.id,
            timestamp,
            ...(note === undefined || note === '' ? {} : { note }),
          },
        ],
        priorEventCount,
      );
    }
    case 'blockCard': {
      const prevCard = requireCard(board.tasks, command.input.id);
      const plan = planBlockCard(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const afterCard = requireCard(plan.board.tasks, command.input.id);
      const runEnded = runEndedOnLeaveRunning(prevCard, afterCard, timestamp);
      const blockedEvents: BoardEventDraft[] =
        plan.blockedEvent === undefined
          ? []
          : [
              {
                kind: 'card.blocked',
                cardId: command.input.id,
                reason: plan.blockedEvent.reason,
                blockType: plan.blockedEvent.blockType,
                destination: plan.blockedEvent.destination,
                timestamp,
                blockOccurrenceId: plan.blockedEvent.blockOccurrenceId,
              },
            ];
      return finishCommand(
        plan.board,
        [
          ...runEnded,
          ...blockedEvents,
          {
            kind: 'card.moved',
            cardId: command.input.id,
            fromColumnId: prevCard.columnId,
            toColumnId: afterCard.columnId,
            timestamp,
          },
          ...cascadeChildMoves(board, plan.board, command.input.id, timestamp),
        ],
        priorEventCount,
      );
    }
    case 'blockAwaitingInput': {
      const prevCard = requireCard(board.tasks, command.input.id);
      const next = blockAwaitingInput(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const afterCard = requireCard(next.tasks, command.input.id);
      return finishCommand(
        next,
        [
          ...runEndedOnLeaveRunning(prevCard, afterCard, timestamp),
          {
            kind: 'card.awaiting_input',
            cardId: command.input.id,
            awaitingInput: command.input.kind,
            timestamp,
            ...(command.input.questionText === undefined
              ? {}
              : { questionText: command.input.questionText }),
          },
          {
            kind: 'card.moved',
            cardId: command.input.id,
            fromColumnId: prevCard.columnId,
            toColumnId: afterCard.columnId,
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'resumeBlockedSession': {
      const prevCard = requireCard(board.tasks, command.input.id);
      const next = resumeBlockedSession(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const afterCard = requireCard(next.tasks, command.input.id);
      const sessionId = afterCard.assigneeSessionId;
      if (sessionId === undefined) {
        throw new Error('Card has no session to resume');
      }
      return finishCommand(
        next,
        [
          {
            kind: 'card.session_resumed',
            cardId: command.input.id,
            sessionId,
            timestamp,
          },
          {
            kind: 'card.moved',
            cardId: command.input.id,
            fromColumnId: prevCard.columnId,
            toColumnId: afterCard.columnId,
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'requestTriage': {
      const prevCard = requireCard(board.tasks, command.input.id);
      const next = requestTriage(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const afterCard = requireCard(next.tasks, command.input.id);
      const runEnded = runEndedOnLeaveRunning(prevCard, afterCard, timestamp);
      const drafts: BoardEventDraft[] = [
        ...runEnded,
        {
          kind: 'card.triage_requested',
          cardId: command.input.id,
          reason: command.input.reason,
          timestamp,
        },
      ];
      if (prevCard.columnId !== afterCard.columnId) {
        drafts.push({
          kind: 'card.moved',
          cardId: command.input.id,
          fromColumnId: prevCard.columnId,
          toColumnId: afterCard.columnId,
          timestamp,
        });
      }
      return finishCommand(next, drafts, priorEventCount);
    }
    case 'unblockCard': {
      const prevCard = requireCard(board.tasks, command.input.id);
      const next = unblockCard(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const afterCard = requireCard(next.tasks, command.input.id);
      return finishCommand(
        next,
        [
          {
            kind: 'card.unblocked',
            cardId: command.input.id,
            columnId: afterCard.columnId,
            timestamp,
          },
          {
            kind: 'card.moved',
            cardId: command.input.id,
            fromColumnId: prevCard.columnId,
            toColumnId: afterCard.columnId,
            timestamp,
          },
          ...cascadeChildMoves(board, next, command.input.id, timestamp),
        ],
        priorEventCount,
      );
    }
    case 'resolveBlockedCard': {
      const prevCard = requireCard(board.tasks, command.input.id);
      const next = resolveBlockedCard(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const afterCard = requireCard(next.tasks, command.input.id);
      return finishCommand(
        next,
        [
          {
            kind: 'card.unblocked',
            cardId: command.input.id,
            columnId: afterCard.columnId,
            timestamp,
          },
          {
            kind: 'card.moved',
            cardId: command.input.id,
            fromColumnId: prevCard.columnId,
            toColumnId: afterCard.columnId,
            timestamp,
          },
          ...cascadeChildMoves(board, next, command.input.id, timestamp),
          {
            kind: 'card.commented',
            cardId: command.input.id,
            author: 'orchestrator',
            authorKind: 'agent',
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'setTriageDecomposedMarker': {
      const next = setTriageDecomposedMarker(board, command.input);
      requireTimestamp(command.input.nowIso);
      return finishCommand(next, [], priorEventCount);
    }
    case 'recordTriageSpecified': {
      const card = requireCard(board.tasks, command.input.id);
      const timestamp = requireTimestamp(command.input.nowIso);
      const tasks = board.tasks.map((task) =>
        task.id === card.id
          ? { ...task, triageSpecified: true as const, updatedAtIso: timestamp }
          : task,
      );
      return finishCommand(
        { ...board, columns: BOARD_COLUMNS, tasks },
        [{ kind: 'card.triage_specified', cardId: card.id, timestamp }],
        priorEventCount,
      );
    }
    case 'recordTriageDecomposed': {
      requireCard(board.tasks, command.input.id);
      if (command.input.childIds.length === 0) {
        throw new Error('Triage decomposed child ids are required');
      }
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        board,
        [
          {
            kind: 'card.triage_decomposed',
            cardId: command.input.id,
            childIds: [...command.input.childIds],
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'setBoardAutoDecompose': {
      const next = setBoardAutoDecompose(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        next,
        [
          {
            kind: 'board.auto_decompose_set',
            enabled: command.input.enabled,
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'setBoardDispatcherSettings': {
      const next = setBoardDispatcherSettings(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        next,
        [{ kind: 'board.dispatcher_settings_set', timestamp }],
        priorEventCount,
      );
    }
    case 'applyAutonomyProfile': {
      const next = applyAutonomyProfile(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        next,
        [{ kind: 'board.dispatcher_settings_set', timestamp }],
        priorEventCount,
      );
    }
    case 'setCardSchedule': {
      const next = setCardSchedule(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        next,
        [{ kind: 'card.schedule_set', cardId: command.input.id, timestamp }],
        priorEventCount,
      );
    }
    case 'setMaxAttachmentBytes': {
      const next = setMaxAttachmentBytes(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        next,
        [
          {
            kind: 'board.max_attachment_bytes_set',
            maxAttachmentBytes: command.input.maxAttachmentBytes,
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'addCardAttachment': {
      const next = addCardAttachment(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const attached = requireCard(next.tasks, command.input.id).attachments?.find(
        (item) => item.id === command.input.attachmentId,
      );
      if (attached === undefined) {
        throw new Error(`Attachment not found: ${command.input.attachmentId}`);
      }
      return finishCommand(
        next,
        [
          {
            kind: 'card.attachment_added',
            cardId: command.input.id,
            attachmentId: attached.id,
            name: attached.name,
            relativePath: attached.relativePath,
            byteLength: attached.byteLength,
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'removeCardAttachment': {
      const { board: next, removed } = removeCardAttachment(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return finishCommand(
        next,
        [
          {
            kind: 'card.attachment_removed',
            cardId: command.input.id,
            attachmentId: removed.id,
            name: removed.name,
            relativePath: removed.relativePath,
            byteLength: removed.byteLength,
            timestamp,
          },
        ],
        priorEventCount,
      );
    }
    case 'applyGraphRepair': {
      const timestamp = requireTimestamp(command.input.nowIso);
      const next = applyGraphRepair(board, command.input);
      const drafts: BoardEventDraft[] = [];
      const beforeIds = new Set(board.tasks.map((task) => task.id));
      for (const task of next.tasks) {
        if (!beforeIds.has(task.id)) {
          drafts.push({
            kind: 'card.created',
            cardId: task.id,
            columnId: task.columnId,
            timestamp,
          });
        }
      }
      for (const task of next.tasks) {
        const previous = board.tasks.find((item) => item.id === task.id);
        const beforeParents = previous?.parentIds ?? [];
        const afterParents = task.parentIds ?? [];
        for (const parentId of beforeParents) {
          if (!afterParents.includes(parentId)) {
            drafts.push({
              kind: 'card.unlinked',
              cardId: task.id,
              parentId,
              timestamp,
            });
          }
        }
        for (const parentId of afterParents) {
          if (!beforeParents.includes(parentId)) {
            drafts.push({
              kind: 'card.linked',
              cardId: task.id,
              parentId,
              timestamp,
            });
          }
        }
      }
      for (const task of next.tasks) {
        const previous = board.tasks.find((item) => item.id === task.id);
        if (previous !== undefined && previous.columnId !== task.columnId) {
          drafts.push({
            kind: 'card.moved',
            cardId: task.id,
            fromColumnId: previous.columnId,
            toColumnId: task.columnId,
            cascade: true,
            timestamp,
          });
        }
      }
      return finishCommand(next, drafts, priorEventCount);
    }
  }
}

export function applyBoardCommandChain(
  board: BoardState,
  commands: readonly BoardCommand[],
  priorEventCount = 0,
): BoardCommandResult {
  if (commands.length === 0) {
    throw new Error('Command chain is empty');
  }
  for (const command of commands) {
    if (command.type === 'deleteCard' || command.type === 'deleteCards') {
      throw new Error(`${command.type} is not allowed in command chains`);
    }
  }
  let currentBoard = board;
  const allEvents: BoardEvent[] = [];
  for (const command of commands) {
    const step = applyBoardCommand(currentBoard, command, priorEventCount + allEvents.length);
    currentBoard = step.board;
    allEvents.push(...step.events);
  }
  return { board: currentBoard, events: allEvents };
}

// Preserves journal append order rather than re-sorting by timestamp, so cross-surface clock skew never reorders history.
export function eventsForCard(events: readonly BoardEvent[], cardId: string): readonly CardEvent[] {
  const out: CardEvent[] = [];
  for (const event of events) {
    if (
      event.kind === 'board.user_label_set' ||
      event.kind === 'board.auto_decompose_set' ||
      event.kind === 'board.dispatcher_settings_set' ||
      event.kind === 'board.max_attachment_bytes_set' ||
      event.kind === 'board.created' ||
      event.kind === 'board.archived' ||
      event.kind === 'board.restored' ||
      event.kind === 'board.renamed'
    ) {
      continue;
    }
    if (
      event.cardId === cardId ||
      ((event.kind === 'card.linked' || event.kind === 'card.unlinked') &&
        event.parentId === cardId)
    ) {
      out.push(event);
    }
  }
  return out;
}
