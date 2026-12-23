import { GUEST_STORAGE_VALUE_BYTES, type HostClient, type JsonValue } from '@openchamber/sdk';
import {
  type BoardEventDraft,
  isContiguousEventSeq,
  renumberEventSeqs,
  stampEventSeqs,
} from '../domain/eventSeq.ts';
import {
  AWAITING_INPUT_KINDS,
  type AwaitingInputKind,
  type BlockType,
  BOARD_COLUMNS,
  type BoardCatalog,
  type BoardCatalogEntry,
  type BoardEvent,
  type BoardFilters,
  type BoardState,
  CARD_UPDATED_FIELDS,
  type CardAttachment,
  type CardComment,
  type CardRunAttempt,
  type CardUpdatedField,
  type ColumnId,
  type CompletionHandoff,
  createEmptyBoard,
  findDependencyCycle,
  type GraphIdempotencyPair,
  isValidBoardSlug,
  type RepairReceipt,
  type RunOutcome,
  repairIdentityKey,
  type TaskCard,
} from '../domain/index.ts';

export const BOARD_STORAGE_KEY = 'kanban-flow.board';
export const EVENT_LOG_STORAGE_KEY = 'kanban-flow.events';

export interface SaveBoardEventsOptions {
  readonly eventsKey: string;
  readonly appendedEvents: readonly BoardEvent[] | readonly BoardEventDraft[];
}

export interface BoardRepository {
  loadBoard(storageKey: string): Promise<BoardState>;
  loadEvents(eventsKey: string): Promise<readonly BoardEvent[]>;
  saveBoard(
    storageKey: string,
    state: BoardState,
    eventsOptions?: SaveBoardEventsOptions,
  ): Promise<readonly BoardEvent[] | undefined>;
}

const VALID_COLUMNS = new Set<string>(BOARD_COLUMNS.map((column) => column.id));

function isColumnId(value: unknown): value is ColumnId {
  return typeof value === 'string' && VALID_COLUMNS.has(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCardComment(raw: unknown): CardComment {
  if (!isRecord(raw)) {
    throw new Error('Invalid task record: malformed fields');
  }
  const { author, text, createdAtIso } = raw;
  const authorKind = raw.authorKind === undefined ? 'human' : raw.authorKind;
  if (
    typeof author !== 'string' ||
    author.trim() === '' ||
    (authorKind !== 'human' && authorKind !== 'agent') ||
    typeof text !== 'string' ||
    text.trim() === '' ||
    typeof createdAtIso !== 'string'
  ) {
    throw new Error('Invalid task record: malformed fields');
  }
  return { author, authorKind, text, createdAtIso };
}

function parseComments(raw: unknown): readonly CardComment[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('Invalid task record: malformed fields');
  }
  return raw.map((item) => parseCardComment(item));
}

function parseParentIds(raw: unknown, selfId: string, errorMessage: string): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(errorMessage);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || item.trim() === '' || item === selfId || seen.has(item)) {
      throw new Error(errorMessage);
    }
    seen.add(item);
    out.push(item);
  }
  return out;
}

function validateDependencyGraph(tasks: readonly TaskCard[]): void {
  const ids = new Set<string>();
  for (const task of tasks) {
    if (ids.has(task.id)) {
      throw new Error('Invalid board payload in storage');
    }
    ids.add(task.id);
  }
  for (const task of tasks) {
    for (const pid of task.parentIds ?? []) {
      if (!ids.has(pid)) {
        throw new Error('Invalid board payload in storage');
      }
    }
  }
  if (findDependencyCycle(tasks) !== null) {
    throw new Error('Invalid board payload in storage');
  }
}

const RUN_OUTCOMES: readonly RunOutcome[] = ['completed', 'blocked', 'abandoned'];
const BLOCK_TYPES: readonly BlockType[] = ['needs_input', 'dependency', 'capability'];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseHandoff(raw: unknown, errorMessage: string): CompletionHandoff {
  if (!isPlainObject(raw)) {
    throw new Error(errorMessage);
  }
  return raw;
}

function handoffAsJson(handoff: CompletionHandoff): { [key: string]: JsonValue } {
  const serialized: { [key: string]: JsonValue } = {};
  for (const [key, value] of Object.entries(handoff)) {
    if (typeof value === 'string') {
      serialized[key] = value;
    }
  }
  return serialized;
}

function parseRunAttempts(raw: unknown): readonly CardRunAttempt[] {
  const errorMessage = 'Invalid task record: malformed fields';
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(errorMessage);
  }
  const attempts: CardRunAttempt[] = [];
  let openCount = 0;
  for (const item of raw) {
    if (!isPlainObject(item)) {
      throw new Error(errorMessage);
    }
    const startedAtIso = item.startedAtIso;
    if (typeof startedAtIso !== 'string' || startedAtIso.trim() === '') {
      throw new Error(errorMessage);
    }
    const endedAtIso =
      'endedAtIso' in item
        ? typeof item.endedAtIso === 'string' && item.endedAtIso.trim() !== ''
          ? item.endedAtIso
          : undefined
        : undefined;
    if ('endedAtIso' in item && endedAtIso === undefined) {
      throw new Error(errorMessage);
    }
    const open = endedAtIso === undefined;
    if (open) {
      openCount += 1;
    }
    let outcome: RunOutcome | undefined;
    if ('outcome' in item) {
      if (typeof item.outcome !== 'string' || !RUN_OUTCOMES.includes(item.outcome as RunOutcome)) {
        throw new Error(errorMessage);
      }
      outcome = item.outcome as RunOutcome;
    }
    let summary: string | undefined;
    if ('summary' in item) {
      if (typeof item.summary !== 'string' || item.summary.trim() === '') {
        throw new Error(errorMessage);
      }
      summary = item.summary;
    }
    let sessionId: string | undefined;
    if ('sessionId' in item) {
      if (typeof item.sessionId !== 'string' || item.sessionId.trim() === '') {
        throw new Error(errorMessage);
      }
      sessionId = item.sessionId;
    }
    let handoff: CompletionHandoff | undefined;
    if ('handoff' in item) {
      handoff = parseHandoff(item.handoff, errorMessage);
    }
    if (open) {
      if (outcome !== undefined || summary !== undefined || handoff !== undefined) {
        throw new Error(errorMessage);
      }
    } else {
      if (outcome === undefined) {
        throw new Error(errorMessage);
      }
      if (handoff !== undefined && outcome !== 'completed') {
        throw new Error(errorMessage);
      }
    }
    attempts.push({
      startedAtIso,
      ...(endedAtIso === undefined ? {} : { endedAtIso }),
      ...(outcome === undefined ? {} : { outcome }),
      ...(summary === undefined ? {} : { summary }),
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(handoff === undefined ? {} : { handoff }),
    });
  }
  if (openCount > 1) {
    throw new Error(errorMessage);
  }
  if (openCount === 1 && attempts[attempts.length - 1]?.endedAtIso !== undefined) {
    throw new Error(errorMessage);
  }
  return attempts;
}

const GOAL_HASH_PATTERN = /^[0-9a-f]{64}$/;

function isGoalHash(value: unknown): value is string {
  return typeof value === 'string' && GOAL_HASH_PATTERN.test(value);
}

function parseGoalFields(
  raw: Record<string, unknown>,
  fieldError: string,
): Pick<
  TaskCard,
  | 'goal'
  | 'goalMoveLimit'
  | 'goalMoveCount'
  | 'goalJudgeStatus'
  | 'goalLastJudgedReplyHash'
  | 'goalContinueFailedReplyHash'
  | 'goalAwaitingJudge'
  | 'goalPendingReply'
  | 'goalJudgePending'
  | 'goalJudgeSessionId'
> {
  let goal: true | undefined;
  if ('goal' in raw) {
    if (raw.goal !== true) {
      throw new Error(fieldError);
    }
    goal = true;
  }

  let goalMoveLimit: number | undefined;
  if ('goalMoveLimit' in raw) {
    if (
      typeof raw.goalMoveLimit !== 'number' ||
      !Number.isFinite(raw.goalMoveLimit) ||
      !Number.isInteger(raw.goalMoveLimit) ||
      raw.goalMoveLimit < 1 ||
      goal !== true
    ) {
      throw new Error(fieldError);
    }
    goalMoveLimit = raw.goalMoveLimit;
  }

  let goalMoveCount: number | undefined;
  if ('goalMoveCount' in raw) {
    if (
      typeof raw.goalMoveCount !== 'number' ||
      !Number.isFinite(raw.goalMoveCount) ||
      !Number.isInteger(raw.goalMoveCount) ||
      raw.goalMoveCount < 0 ||
      goal !== true
    ) {
      throw new Error(fieldError);
    }
    goalMoveCount = raw.goalMoveCount;
  }

  let goalJudgeStatus: TaskCard['goalJudgeStatus'];
  if ('goalJudgeStatus' in raw) {
    if ((raw.goalJudgeStatus !== 'match' && raw.goalJudgeStatus !== 'pending') || goal !== true) {
      throw new Error(fieldError);
    }
    goalJudgeStatus = raw.goalJudgeStatus;
  }

  let goalLastJudgedReplyHash: string | undefined;
  if ('goalLastJudgedReplyHash' in raw) {
    if (!isGoalHash(raw.goalLastJudgedReplyHash) || goal !== true) {
      throw new Error(fieldError);
    }
    goalLastJudgedReplyHash = raw.goalLastJudgedReplyHash;
  }

  let goalContinueFailedReplyHash: string | undefined;
  if ('goalContinueFailedReplyHash' in raw) {
    if (!isGoalHash(raw.goalContinueFailedReplyHash) || goal !== true) {
      throw new Error(fieldError);
    }
    goalContinueFailedReplyHash = raw.goalContinueFailedReplyHash;
  }

  let goalAwaitingJudge: true | undefined;
  if ('goalAwaitingJudge' in raw) {
    if (raw.goalAwaitingJudge !== true || goal !== true) {
      throw new Error(fieldError);
    }
    goalAwaitingJudge = true;
  }
  let goalPendingReply: string | undefined;
  if ('goalPendingReply' in raw) {
    if (
      typeof raw.goalPendingReply !== 'string' ||
      raw.goalPendingReply.trim() === '' ||
      goal !== true
    ) {
      throw new Error(fieldError);
    }
    goalPendingReply = raw.goalPendingReply;
  }
  let goalJudgePending: true | undefined;
  if ('goalJudgePending' in raw) {
    if (raw.goalJudgePending !== true || goal !== true) {
      throw new Error(fieldError);
    }
    goalJudgePending = true;
  }
  let goalJudgeSessionId: string | undefined;
  if ('goalJudgeSessionId' in raw) {
    if (
      typeof raw.goalJudgeSessionId !== 'string' ||
      raw.goalJudgeSessionId.trim() === '' ||
      goal !== true
    ) {
      throw new Error(fieldError);
    }
    goalJudgeSessionId = raw.goalJudgeSessionId;
  }

  return {
    ...(goal === undefined ? {} : { goal }),
    ...(goalMoveLimit === undefined ? {} : { goalMoveLimit }),
    ...(goalMoveCount === undefined ? {} : { goalMoveCount }),
    ...(goalJudgeStatus === undefined ? {} : { goalJudgeStatus }),
    ...(goalLastJudgedReplyHash === undefined ? {} : { goalLastJudgedReplyHash }),
    ...(goalContinueFailedReplyHash === undefined ? {} : { goalContinueFailedReplyHash }),
    ...(goalAwaitingJudge === undefined ? {} : { goalAwaitingJudge }),
    ...(goalPendingReply === undefined ? {} : { goalPendingReply }),
    ...(goalJudgePending === undefined ? {} : { goalJudgePending }),
    ...(goalJudgeSessionId === undefined ? {} : { goalJudgeSessionId }),
  };
}

function parseTaskCard(raw: unknown): TaskCard {
  if (!isRecord(raw)) {
    throw new Error('Invalid task record: expected object');
  }

  const { id, title, description, columnId, createdAtIso, updatedAtIso } = raw;

  if (
    typeof id !== 'string' ||
    typeof title !== 'string' ||
    typeof description !== 'string' ||
    !isColumnId(columnId) ||
    typeof createdAtIso !== 'string' ||
    typeof updatedAtIso !== 'string'
  ) {
    throw new Error('Invalid task record: malformed fields');
  }

  let priority: number | undefined;
  if ('priority' in raw) {
    if (typeof raw.priority !== 'number' || !Number.isInteger(raw.priority)) {
      throw new Error('Invalid task record: malformed fields');
    }
    priority = raw.priority;
  }

  let comments: readonly CardComment[] | undefined;
  if ('comments' in raw) {
    comments = parseComments(raw.comments);
  }

  let assigneeProjectId: string | undefined;
  if ('assigneeProjectId' in raw) {
    if (typeof raw.assigneeProjectId !== 'string' || raw.assigneeProjectId.trim() === '') {
      throw new Error('Invalid task record: malformed fields');
    }
    assigneeProjectId = raw.assigneeProjectId;
  }

  let assigneeSessionId: string | undefined;
  if ('assigneeSessionId' in raw) {
    if (
      typeof raw.assigneeSessionId !== 'string' ||
      raw.assigneeSessionId.trim() === '' ||
      assigneeProjectId === undefined
    ) {
      throw new Error('Invalid task record: malformed fields');
    }
    assigneeSessionId = raw.assigneeSessionId;
  }

  let completionSummary: string | undefined;
  if ('completionSummary' in raw) {
    if (typeof raw.completionSummary !== 'string' || raw.completionSummary.trim() === '') {
      throw new Error('Invalid task record: malformed fields');
    }
    completionSummary = raw.completionSummary;
  }

  let reviewSummary: string | undefined;
  if ('reviewSummary' in raw) {
    if (typeof raw.reviewSummary !== 'string' || raw.reviewSummary.trim() === '') {
      throw new Error('Invalid task record: malformed fields');
    }
    reviewSummary = raw.reviewSummary;
  }

  let workReport: string | undefined;
  if ('workReport' in raw) {
    if (typeof raw.workReport !== 'string' || raw.workReport.trim() === '') {
      throw new Error('Invalid task record: malformed fields');
    }
    workReport = raw.workReport;
  }

  let runAttempts: readonly CardRunAttempt[] | undefined;
  if ('runAttempts' in raw) {
    runAttempts = parseRunAttempts(raw.runAttempts);
  }

  const fieldError = 'Invalid task record: malformed fields';
  let blockType: BlockType | undefined;
  if ('blockType' in raw) {
    if (typeof raw.blockType !== 'string' || !BLOCK_TYPES.includes(raw.blockType as BlockType)) {
      throw new Error(fieldError);
    }
    blockType = raw.blockType as BlockType;
  }
  let blockReason: string | undefined;
  if ('blockReason' in raw) {
    if (typeof raw.blockReason !== 'string' || raw.blockReason.trim() === '') {
      throw new Error(fieldError);
    }
    blockReason = raw.blockReason;
  }
  let blockRetryCount: number | undefined;
  if ('blockRetryCount' in raw) {
    const value = raw.blockRetryCount;
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      !Number.isInteger(value) ||
      value < 0
    ) {
      throw new Error(fieldError);
    }
    if (value === 0) {
      throw new Error(fieldError);
    }
    blockRetryCount = value;
  }
  let blockedFromReview: true | undefined;
  if ('blockedFromReview' in raw) {
    if (raw.blockedFromReview !== true) {
      throw new Error(fieldError);
    }
    blockedFromReview = true;
  }
  let awaitingInput: AwaitingInputKind | undefined;
  if ('awaitingInput' in raw) {
    if (
      typeof raw.awaitingInput !== 'string' ||
      !AWAITING_INPUT_KINDS.includes(raw.awaitingInput as AwaitingInputKind)
    ) {
      throw new Error(fieldError);
    }
    awaitingInput = raw.awaitingInput as AwaitingInputKind;
  }
  if (blockReason !== undefined && (blockRetryCount === undefined || blockRetryCount < 1)) {
    throw new Error(fieldError);
  }
  if (blockRetryCount !== undefined && blockRetryCount >= 1 && blockReason === undefined) {
    throw new Error(fieldError);
  }
  if (
    columnId !== 'blocked' &&
    (blockType !== undefined || blockedFromReview !== undefined || awaitingInput !== undefined)
  ) {
    throw new Error(fieldError);
  }

  let parentIds: readonly string[] | undefined;
  if ('parentIds' in raw) {
    parentIds = parseParentIds(raw.parentIds, id, 'Invalid task record: malformed fields');
  }

  let triageDecomposedChildIds: readonly string[] | undefined;
  if ('triageDecomposedChildIds' in raw) {
    if (!Array.isArray(raw.triageDecomposedChildIds) || raw.triageDecomposedChildIds.length === 0) {
      throw new Error(fieldError);
    }
    const childIds: string[] = [];
    for (const entry of raw.triageDecomposedChildIds) {
      if (typeof entry !== 'string' || entry.trim() === '') {
        throw new Error(fieldError);
      }
      childIds.push(entry);
    }
    triageDecomposedChildIds = childIds;
  }

  let triageAgentError: string | undefined;
  if ('triageAgentError' in raw) {
    if (typeof raw.triageAgentError !== 'string' || raw.triageAgentError.trim() === '') {
      throw new Error(fieldError);
    }
    triageAgentError = raw.triageAgentError;
  }
  let triageAgentPending: true | undefined;
  if ('triageAgentPending' in raw) {
    if (raw.triageAgentPending !== true) {
      throw new Error(fieldError);
    }
    triageAgentPending = true;
  }
  let reviewAgentError: string | undefined;
  if ('reviewAgentError' in raw) {
    if (typeof raw.reviewAgentError !== 'string' || raw.reviewAgentError.trim() === '') {
      throw new Error(fieldError);
    }
    reviewAgentError = raw.reviewAgentError;
  }
  let reviewAgentPending: true | undefined;
  if ('reviewAgentPending' in raw) {
    if (raw.reviewAgentPending !== true) {
      throw new Error(fieldError);
    }
    reviewAgentPending = true;
  }
  let lastTurnFinishedAtIso: string | undefined;
  if ('lastTurnFinishedAtIso' in raw) {
    if (
      typeof raw.lastTurnFinishedAtIso !== 'string' ||
      Number.isNaN(Date.parse(raw.lastTurnFinishedAtIso))
    ) {
      throw new Error(fieldError);
    }
    lastTurnFinishedAtIso = raw.lastTurnFinishedAtIso;
  }

  let triageSpecified: true | undefined;
  if ('triageSpecified' in raw) {
    if (raw.triageSpecified !== true) {
      throw new Error(fieldError);
    }
    triageSpecified = true;
  }

  let scheduledAtIso: string | undefined;
  if ('scheduledAtIso' in raw) {
    if (typeof raw.scheduledAtIso !== 'string' || Number.isNaN(Date.parse(raw.scheduledAtIso))) {
      throw new Error(fieldError);
    }
    scheduledAtIso = raw.scheduledAtIso;
  }

  let dispatchFailureCount: number | undefined;
  if ('dispatchFailureCount' in raw) {
    const value = raw.dispatchFailureCount;
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      !Number.isInteger(value) ||
      value <= 0
    ) {
      throw new Error(fieldError);
    }
    dispatchFailureCount = value;
  }

  let attachments: readonly CardAttachment[] | undefined;
  if ('attachments' in raw) {
    if (!Array.isArray(raw.attachments) || raw.attachments.length === 0) {
      throw new Error(fieldError);
    }
    attachments = raw.attachments.map((item) => parseCardAttachment(item, fieldError));
  }

  let tenant: string | undefined;
  if ('tenant' in raw) {
    if (typeof raw.tenant !== 'string' || raw.tenant.trim() === '') {
      throw new Error(fieldError);
    }
    tenant = raw.tenant;
  }

  let skills: readonly string[] | undefined;
  if ('skills' in raw) {
    if (!Array.isArray(raw.skills) || raw.skills.length === 0) {
      throw new Error(fieldError);
    }
    for (const name of raw.skills) {
      if (
        typeof name !== 'string' ||
        name.trim() === '' ||
        name.includes('\n') ||
        name.includes('\r')
      ) {
        throw new Error(fieldError);
      }
    }
    skills = raw.skills as readonly string[];
  }

  let model: string | undefined;
  if ('model' in raw) {
    if (typeof raw.model !== 'string' || raw.model.trim() === '') {
      throw new Error(fieldError);
    }
    model = raw.model;
  }

  let modelProvider: string | undefined;
  if ('modelProvider' in raw) {
    if (typeof raw.modelProvider !== 'string' || raw.modelProvider.trim() === '') {
      throw new Error(fieldError);
    }
    modelProvider = raw.modelProvider;
  }
  if (modelProvider !== undefined && model === undefined) {
    throw new Error(fieldError);
  }
  if (modelProvider !== undefined && model?.includes('/')) {
    throw new Error(fieldError);
  }
  const goalFields = parseGoalFields(raw, fieldError);

  let prCompletionContract: string | undefined;
  if ('prCompletionContract' in raw) {
    if (typeof raw.prCompletionContract !== 'string' || raw.prCompletionContract.trim() === '') {
      throw new Error(fieldError);
    }
    prCompletionContract = raw.prCompletionContract;
  }

  let prBoundUrl: string | undefined;
  if ('prBoundUrl' in raw) {
    if (typeof raw.prBoundUrl !== 'string' || raw.prBoundUrl.trim() === '') {
      throw new Error(fieldError);
    }
    prBoundUrl = raw.prBoundUrl;
  }

  let originSessionId: string | undefined;
  if ('originSessionId' in raw) {
    if (typeof raw.originSessionId !== 'string' || raw.originSessionId.trim() === '') {
      throw new Error(fieldError);
    }
    originSessionId = raw.originSessionId;
  }

  let blockOccurrenceId: string | undefined;
  if ('blockOccurrenceId' in raw) {
    if (typeof raw.blockOccurrenceId !== 'string' || raw.blockOccurrenceId.trim() === '') {
      throw new Error(fieldError);
    }
    blockOccurrenceId = raw.blockOccurrenceId;
  }
  let triageClaimId: string | undefined;
  if ('triageClaimId' in raw) {
    if (typeof raw.triageClaimId !== 'string' || raw.triageClaimId.trim() === '') {
      throw new Error(fieldError);
    }
    triageClaimId = raw.triageClaimId;
  }
  let triageClaimDisposition: 'settled' | undefined;
  if ('triageClaimDisposition' in raw) {
    if (raw.triageClaimDisposition !== 'settled') {
      throw new Error(fieldError);
    }
    triageClaimDisposition = 'settled';
  }
  let resourceWait: TaskCard['resourceWait'];
  if ('resourceWait' in raw) {
    if (!isRecord(raw.resourceWait)) {
      throw new Error(fieldError);
    }
    resourceWait = {
      resource: requireNonBlankString(raw.resourceWait.resource, fieldError),
      ownerCardId: requireNonBlankString(raw.resourceWait.ownerCardId, fieldError),
    };
  }
  let worktreeRequested: true | undefined;
  if ('worktreeRequested' in raw) {
    if (raw.worktreeRequested !== true) {
      throw new Error(fieldError);
    }
    worktreeRequested = true;
  }
  let worktreeDirectory: string | undefined;
  if ('worktreeDirectory' in raw) {
    worktreeDirectory = requireNonBlankString(raw.worktreeDirectory, fieldError);
  }
  let worktreeProjectId: string | undefined;
  if ('worktreeProjectId' in raw) {
    worktreeProjectId = requireNonBlankString(raw.worktreeProjectId, fieldError);
  }
  if (
    (worktreeDirectory !== undefined || worktreeProjectId !== undefined) &&
    worktreeRequested !== true
  ) {
    throw new Error(fieldError);
  }
  if ((worktreeDirectory === undefined) !== (worktreeProjectId === undefined)) {
    throw new Error(fieldError);
  }

  return {
    id,
    title,
    description,
    columnId,
    createdAtIso,
    updatedAtIso,
    ...(priority === undefined ? {} : { priority }),
    ...(comments === undefined ? {} : { comments }),
    ...(assigneeProjectId === undefined ? {} : { assigneeProjectId }),
    ...(assigneeSessionId === undefined ? {} : { assigneeSessionId }),
    ...(completionSummary === undefined ? {} : { completionSummary }),
    ...(reviewSummary === undefined ? {} : { reviewSummary }),
    ...(workReport === undefined ? {} : { workReport }),
    ...(runAttempts === undefined ? {} : { runAttempts }),
    ...(blockType === undefined ? {} : { blockType }),
    ...(blockReason === undefined ? {} : { blockReason }),
    ...(blockRetryCount === undefined ? {} : { blockRetryCount }),
    ...(blockedFromReview === undefined ? {} : { blockedFromReview }),
    ...(awaitingInput === undefined ? {} : { awaitingInput }),
    ...(parentIds === undefined ? {} : { parentIds }),
    ...(triageDecomposedChildIds === undefined ? {} : { triageDecomposedChildIds }),
    ...(triageSpecified === undefined ? {} : { triageSpecified }),
    ...(triageAgentError === undefined ? {} : { triageAgentError }),
    ...(triageAgentPending === undefined ? {} : { triageAgentPending }),
    ...(reviewAgentError === undefined ? {} : { reviewAgentError }),
    ...(reviewAgentPending === undefined ? {} : { reviewAgentPending }),
    ...(lastTurnFinishedAtIso === undefined ? {} : { lastTurnFinishedAtIso }),
    ...(scheduledAtIso === undefined ? {} : { scheduledAtIso }),
    ...(dispatchFailureCount === undefined ? {} : { dispatchFailureCount }),
    ...(attachments === undefined ? {} : { attachments }),
    ...(tenant === undefined ? {} : { tenant }),
    ...(skills === undefined ? {} : { skills }),
    ...(model === undefined ? {} : { model }),
    ...(modelProvider === undefined ? {} : { modelProvider }),
    ...goalFields,
    ...(prCompletionContract === undefined ? {} : { prCompletionContract }),
    ...(prBoundUrl === undefined ? {} : { prBoundUrl }),
    ...(originSessionId === undefined ? {} : { originSessionId }),
    ...(blockOccurrenceId === undefined ? {} : { blockOccurrenceId }),
    ...(triageClaimId === undefined ? {} : { triageClaimId }),
    ...(triageClaimDisposition === undefined ? {} : { triageClaimDisposition }),
    ...(resourceWait === undefined ? {} : { resourceWait }),
    ...(worktreeRequested === undefined ? {} : { worktreeRequested }),
    ...(worktreeDirectory === undefined ? {} : { worktreeDirectory }),
    ...(worktreeProjectId === undefined ? {} : { worktreeProjectId }),
  };
}

const ATTACHMENT_KEYS = new Set(['id', 'name', 'relativePath', 'byteLength']);

function parseCardAttachment(raw: unknown, fieldError: string): CardAttachment {
  if (!isRecord(raw)) {
    throw new Error(fieldError);
  }
  const keys = Object.keys(raw);
  if (keys.length !== 4 || keys.some((key) => !ATTACHMENT_KEYS.has(key))) {
    throw new Error(fieldError);
  }
  const id = raw.id;
  const name = raw.name;
  const relativePath = raw.relativePath;
  const byteLength = raw.byteLength;
  if (typeof id !== 'string' || id.trim() === '' || id.includes('/') || id.includes('\\')) {
    throw new Error(fieldError);
  }
  if (typeof name !== 'string' || name.trim() === '') {
    throw new Error(fieldError);
  }
  if (typeof relativePath !== 'string' || relativePath !== `attachments/${id}`) {
    throw new Error(fieldError);
  }
  if (
    typeof byteLength !== 'number' ||
    !Number.isFinite(byteLength) ||
    !Number.isInteger(byteLength) ||
    byteLength < 0
  ) {
    throw new Error(fieldError);
  }
  return { id, name, relativePath, byteLength };
}

const FILTER_KEYS = new Set<string>(['search', 'assigneeProjectId', 'showArchived', 'tenant']);

function parseBoardFilters(raw: unknown): BoardFilters {
  if (!isRecord(raw)) {
    throw new Error('Invalid board payload in storage');
  }
  const keys = Object.keys(raw);
  if (keys.length === 0 || keys.some((key) => !FILTER_KEYS.has(key))) {
    throw new Error('Invalid board payload in storage');
  }

  let search: string | undefined;
  if ('search' in raw) {
    if (typeof raw.search !== 'string' || raw.search === '') {
      throw new Error('Invalid board payload in storage');
    }
    search = raw.search;
  }

  let assigneeProjectId: string | undefined;
  if ('assigneeProjectId' in raw) {
    if (typeof raw.assigneeProjectId !== 'string' || raw.assigneeProjectId.trim() === '') {
      throw new Error('Invalid board payload in storage');
    }
    assigneeProjectId = raw.assigneeProjectId;
  }

  let showArchived: boolean | undefined;
  if ('showArchived' in raw) {
    if (raw.showArchived !== true) {
      throw new Error('Invalid board payload in storage');
    }
    showArchived = true;
  }

  let tenant: string | undefined;
  if ('tenant' in raw) {
    if (typeof raw.tenant !== 'string') {
      throw new Error('Invalid board payload in storage');
    }
    tenant = raw.tenant;
  }

  return {
    ...(search === undefined ? {} : { search }),
    ...(assigneeProjectId === undefined ? {} : { assigneeProjectId }),
    ...(showArchived === undefined ? {} : { showArchived }),
    ...(tenant === undefined ? {} : { tenant }),
  };
}

export function deserializeBoardState(raw: JsonValue | undefined): BoardState {
  if (raw === undefined) {
    return createEmptyBoard();
  }

  if (!isRecord(raw) || !Array.isArray(raw.tasks)) {
    throw new Error('Invalid board payload in storage');
  }
  const record: Record<string, unknown> = raw;

  // Validate tasks before graph integrity, userLabel, and filters so task errors win when multiple fields fail.
  const tasks = (record.tasks as unknown[]).map((item) => parseTaskCard(item));
  validateDependencyGraph(tasks);

  let userLabel: string | undefined;
  if ('userLabel' in record) {
    if (typeof record.userLabel !== 'string' || record.userLabel.trim() === '') {
      throw new Error('Invalid board payload in storage');
    }
    userLabel = record.userLabel;
  }

  let filters: BoardFilters | undefined;
  if ('filters' in record) {
    filters = parseBoardFilters(record.filters);
  }

  let autoDecompose: true | undefined;
  if ('autoDecompose' in record) {
    if (record.autoDecompose !== true) {
      throw new Error('Invalid board payload in storage');
    }
    autoDecompose = true;
  }

  function parsePositiveBoardInt(key: string): number | undefined {
    if (!(key in record)) {
      return undefined;
    }
    const value = record[key];
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      !Number.isInteger(value) ||
      value <= 0
    ) {
      throw new Error('Invalid board payload in storage');
    }
    return value;
  }

  const maxConcurrentRunning = parsePositiveBoardInt('maxConcurrentRunning');
  const maxConcurrentRunningPerProject = parsePositiveBoardInt('maxConcurrentRunningPerProject');
  const dispatchFailureLimit = parsePositiveBoardInt('dispatchFailureLimit');
  // Legacy claimTtlMs is ignored so old documents load and the key is omitted on the next save.
  const waitingInputPollSeconds = parsePositiveBoardInt('waitingInputPollSeconds');
  const idleTicksBeforeReview = parsePositiveBoardInt('idleTicksBeforeReview');
  const hostCallTimeoutMs = parsePositiveBoardInt('hostCallTimeoutMs');
  const nudgeMaxAttempts = parsePositiveBoardInt('nudgeMaxAttempts');
  let defaultProjectId: string | undefined;
  if ('defaultProjectId' in record) {
    const value = record.defaultProjectId;
    if (typeof value !== 'string' || value.trim() === '') {
      throw new Error('Invalid board payload in storage');
    }
    defaultProjectId = value;
  }
  let reviewPolicy: BoardState['reviewPolicy'];
  if ('reviewPolicy' in record) {
    const value = record.reviewPolicy;
    if (value !== 'human' && value !== 'auto-approve' && value !== 'agent-review') {
      throw new Error('Invalid board payload in storage');
    }
    reviewPolicy = value;
  }
  let agentAskPolicy: BoardState['agentAskPolicy'];
  let agentPermissionDecision: BoardState['agentPermissionDecision'];
  let agentQuestionMessage: string | undefined;
  if ('agentAskPolicy' in record) {
    const value = record.agentAskPolicy;
    if (value !== 'stop' && value !== 'auto-answer') {
      throw new Error('Invalid board payload in storage');
    }
    agentAskPolicy = value;
  }
  if ('agentPermissionDecision' in record) {
    const value = record.agentPermissionDecision;
    if (value !== 'allow' && value !== 'deny') {
      throw new Error('Invalid board payload in storage');
    }
    agentPermissionDecision = value;
  }
  if ('agentQuestionMessage' in record) {
    const value = record.agentQuestionMessage;
    if (typeof value !== 'string' || value.trim() === '') {
      throw new Error('Invalid board payload in storage');
    }
    agentQuestionMessage = value;
  }
  if (agentAskPolicy === 'auto-answer') {
    if (agentPermissionDecision === undefined || agentQuestionMessage === undefined) {
      throw new Error('Invalid board payload in storage');
    }
  } else if (agentPermissionDecision !== undefined || agentQuestionMessage !== undefined) {
    throw new Error('Invalid board payload in storage');
  }
  const maxAttachmentBytes = parsePositiveBoardInt('maxAttachmentBytes');

  let idempotencyKeys: Record<string, string> | undefined;
  if ('idempotencyKeys' in record) {
    const rawKeys = record.idempotencyKeys;
    if (rawKeys === null || typeof rawKeys !== 'object' || Array.isArray(rawKeys)) {
      throw new Error('Invalid board payload in storage');
    }
    const nextKeys = Object.create(null) as Record<string, string>;
    for (const key of Object.keys(rawKeys as Record<string, unknown>)) {
      if (key.trim() === '' || key !== key.trim()) {
        throw new Error('Invalid board payload in storage');
      }
      const value = (rawKeys as Record<string, unknown>)[key];
      if (typeof value !== 'string' || value.trim() === '' || value !== value.trim()) {
        throw new Error('Invalid board payload in storage');
      }
      nextKeys[key] = value;
    }
    if (Object.keys(nextKeys).length > 0) {
      idempotencyKeys = nextKeys;
    }
  }

  let graphIdempotencyKeys: Record<string, readonly GraphIdempotencyPair[]> | undefined;
  if ('graphIdempotencyKeys' in record) {
    const rawGraph = record.graphIdempotencyKeys;
    if (rawGraph === null || typeof rawGraph !== 'object' || Array.isArray(rawGraph)) {
      throw new Error('Invalid board payload in storage');
    }
    const nextGraph = Object.create(null) as Record<string, readonly GraphIdempotencyPair[]>;
    for (const key of Object.keys(rawGraph as Record<string, unknown>)) {
      if (key.trim() === '' || key !== key.trim()) {
        throw new Error('Invalid board payload in storage');
      }
      const layout = (rawGraph as Record<string, unknown>)[key];
      if (!Array.isArray(layout) || layout.length === 0) {
        throw new Error('Invalid board payload in storage');
      }
      const pairs: GraphIdempotencyPair[] = [];
      for (const pair of layout) {
        if (pair === null || typeof pair !== 'object' || Array.isArray(pair)) {
          throw new Error('Invalid board payload in storage');
        }
        const tempId = (pair as Record<string, unknown>).tempId;
        const cardId = (pair as Record<string, unknown>).cardId;
        if (
          typeof tempId !== 'string' ||
          tempId.trim() === '' ||
          tempId !== tempId.trim() ||
          typeof cardId !== 'string' ||
          cardId.trim() === '' ||
          cardId !== cardId.trim()
        ) {
          throw new Error('Invalid board payload in storage');
        }
        pairs.push({ tempId, cardId });
      }
      nextGraph[key] = pairs;
    }
    if (Object.keys(nextGraph).length > 0) {
      graphIdempotencyKeys = nextGraph;
    }
  }

  let originSubscriptions: BoardState['originSubscriptions'];
  if ('originSubscriptions' in record) {
    const rawRows = record.originSubscriptions;
    if (!Array.isArray(rawRows) || rawRows.length === 0) {
      throw new Error('Invalid board payload in storage');
    }
    const rows: NonNullable<BoardState['originSubscriptions']>[number][] = [];
    const roots = new Set<string>();
    for (const item of rawRows) {
      if (!isRecord(item)) {
        throw new Error('Invalid board payload in storage');
      }
      const originSessionId = item.originSessionId;
      const rootCardId = item.rootCardId;
      if (
        typeof originSessionId !== 'string' ||
        originSessionId.trim() === '' ||
        typeof rootCardId !== 'string' ||
        rootCardId.trim() === '' ||
        roots.has(rootCardId)
      ) {
        throw new Error('Invalid board payload in storage');
      }
      roots.add(rootCardId);
      rows.push({ originSessionId, rootCardId });
    }
    originSubscriptions = rows;
  }

  let originDeliveredSeqs: number[] | undefined;
  if ('originDeliveredSeqs' in record) {
    const rawSeqs = record.originDeliveredSeqs;
    if (!Array.isArray(rawSeqs) || rawSeqs.length === 0) {
      throw new Error('Invalid board payload in storage');
    }
    const seqs: number[] = [];
    const seen = new Set<number>();
    for (const item of rawSeqs) {
      if (typeof item !== 'number' || !Number.isInteger(item) || item < 1 || seen.has(item)) {
        throw new Error('Invalid board payload in storage');
      }
      seen.add(item);
      seqs.push(item);
    }
    originDeliveredSeqs = seqs;
  }

  const state: BoardState = {
    columns: BOARD_COLUMNS,
    tasks,
    ...(userLabel === undefined ? {} : { userLabel }),
    ...(filters === undefined ? {} : { filters }),
    ...(autoDecompose === undefined ? {} : { autoDecompose }),
    ...(maxConcurrentRunning === undefined ? {} : { maxConcurrentRunning }),
    ...(maxConcurrentRunningPerProject === undefined ? {} : { maxConcurrentRunningPerProject }),
    ...(dispatchFailureLimit === undefined ? {} : { dispatchFailureLimit }),
    ...(waitingInputPollSeconds === undefined ? {} : { waitingInputPollSeconds }),
    ...(idleTicksBeforeReview === undefined ? {} : { idleTicksBeforeReview }),
    ...(hostCallTimeoutMs === undefined ? {} : { hostCallTimeoutMs }),
    ...(nudgeMaxAttempts === undefined ? {} : { nudgeMaxAttempts }),
    ...(defaultProjectId === undefined ? {} : { defaultProjectId }),
    ...(reviewPolicy === undefined ? {} : { reviewPolicy }),
    ...(agentAskPolicy === undefined ? {} : { agentAskPolicy }),
    ...(agentPermissionDecision === undefined ? {} : { agentPermissionDecision }),
    ...(agentQuestionMessage === undefined ? {} : { agentQuestionMessage }),
    ...(maxAttachmentBytes === undefined ? {} : { maxAttachmentBytes }),
    ...(idempotencyKeys === undefined ? {} : { idempotencyKeys }),
    ...(graphIdempotencyKeys === undefined ? {} : { graphIdempotencyKeys }),
    ...(originSubscriptions === undefined ? {} : { originSubscriptions }),
    ...(originDeliveredSeqs === undefined ? {} : { originDeliveredSeqs }),
    ...parsedRepairReceipts(record, tasks),
    ...parsedResourceLocks(record, tasks),
  };
  validateResourceWaits(state.tasks, state.resourceLocks);
  return state;
}

function validateResourceWaits(
  tasks: readonly TaskCard[],
  locks: BoardState['resourceLocks'],
): void {
  const ids = new Set(tasks.map((task) => task.id));
  for (const task of tasks) {
    const wait = task.resourceWait;
    if (wait === undefined) {
      continue;
    }
    const lock = locks?.find((item) => item.resource === wait.resource);
    if (lock === undefined || lock.ownerCardId !== wait.ownerCardId || !ids.has(wait.ownerCardId)) {
      throw new Error('Invalid board payload in storage');
    }
  }
}

function parsedResourceLocks(
  record: Record<string, unknown>,
  tasks: readonly TaskCard[],
): { resourceLocks?: readonly { resource: string; ownerCardId: string }[] } {
  if (!('resourceLocks' in record)) {
    return {};
  }
  const raw = record.resourceLocks;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('Invalid board payload in storage');
  }
  const ids = new Set(tasks.map((task) => task.id));
  const seen = new Set<string>();
  const locks = raw.map((item) => {
    if (!isRecord(item)) {
      throw new Error('Invalid board payload in storage');
    }
    const resource = requireNonBlankString(item.resource, 'Invalid board payload in storage');
    const ownerCardId = requireNonBlankString(item.ownerCardId, 'Invalid board payload in storage');
    if (!ids.has(ownerCardId) || seen.has(resource)) {
      throw new Error('Invalid board payload in storage');
    }
    seen.add(resource);
    return { resource, ownerCardId };
  });
  return { resourceLocks: locks };
}

function parsedRepairReceipts(
  record: Record<string, unknown>,
  tasks: readonly TaskCard[],
): { repairReceipts?: readonly RepairReceipt[] } {
  if (!('repairReceipts' in record)) {
    return {};
  }
  const receipts = parseRepairReceipts(
    record.repairReceipts,
    tasks,
    'Invalid board payload in storage',
  );
  return { repairReceipts: receipts };
}

function serializeBoardFilters(filters: BoardFilters): JsonValue | undefined {
  if (filters.assigneeProjectId !== undefined && filters.assigneeProjectId.trim() === '') {
    throw new Error('Invalid board payload in storage');
  }
  const normalized: Record<string, JsonValue> = {
    ...(filters.search === undefined || filters.search === '' ? {} : { search: filters.search }),
    ...(filters.assigneeProjectId === undefined
      ? {}
      : { assigneeProjectId: filters.assigneeProjectId }),
    ...(filters.showArchived === true ? { showArchived: true } : {}),
    ...(filters.tenant === undefined ? {} : { tenant: filters.tenant }),
  };
  return Object.keys(normalized).length === 0 ? undefined : normalized;
}

function serializeTaskParentIds(task: TaskCard): readonly string[] | undefined {
  if (task.parentIds === undefined) {
    return undefined;
  }
  if (!Array.isArray(task.parentIds)) {
    throw new Error('Invalid board payload in storage');
  }
  if (task.parentIds.length === 0) {
    return undefined;
  }
  return parseParentIds(task.parentIds, task.id, 'Invalid board payload in storage');
}

function serializeGoalFields(task: TaskCard): Record<string, JsonValue> {
  const fieldError = 'Invalid board payload in storage';
  if (task.goal !== undefined && task.goal !== true) {
    throw new Error(fieldError);
  }
  const runtimePresent =
    task.goalMoveLimit !== undefined ||
    task.goalMoveCount !== undefined ||
    task.goalJudgeStatus !== undefined ||
    task.goalLastJudgedReplyHash !== undefined ||
    task.goalContinueFailedReplyHash !== undefined ||
    task.goalAwaitingJudge !== undefined ||
    task.goalPendingReply !== undefined ||
    task.goalJudgePending !== undefined ||
    task.goalJudgeSessionId !== undefined;
  if (task.goal !== true && runtimePresent) {
    throw new Error(fieldError);
  }
  if (
    task.goalMoveLimit !== undefined &&
    (!Number.isFinite(task.goalMoveLimit) ||
      !Number.isInteger(task.goalMoveLimit) ||
      task.goalMoveLimit < 1)
  ) {
    throw new Error(fieldError);
  }
  if (
    task.goalMoveCount !== undefined &&
    (!Number.isFinite(task.goalMoveCount) ||
      !Number.isInteger(task.goalMoveCount) ||
      task.goalMoveCount < 0)
  ) {
    throw new Error(fieldError);
  }
  if (
    task.goalJudgeStatus !== undefined &&
    task.goalJudgeStatus !== 'match' &&
    task.goalJudgeStatus !== 'pending'
  ) {
    throw new Error(fieldError);
  }
  if (
    (task.goalLastJudgedReplyHash !== undefined && !isGoalHash(task.goalLastJudgedReplyHash)) ||
    (task.goalContinueFailedReplyHash !== undefined &&
      !isGoalHash(task.goalContinueFailedReplyHash))
  ) {
    throw new Error(fieldError);
  }
  return {
    ...(task.goal === undefined ? {} : { goal: task.goal }),
    ...(task.goalMoveLimit === undefined ? {} : { goalMoveLimit: task.goalMoveLimit }),
    ...(task.goalMoveCount === undefined ? {} : { goalMoveCount: task.goalMoveCount }),
    ...(task.goalJudgeStatus === undefined ? {} : { goalJudgeStatus: task.goalJudgeStatus }),
    ...(task.goalLastJudgedReplyHash === undefined
      ? {}
      : { goalLastJudgedReplyHash: task.goalLastJudgedReplyHash }),
    ...(task.goalContinueFailedReplyHash === undefined
      ? {}
      : { goalContinueFailedReplyHash: task.goalContinueFailedReplyHash }),
    ...(task.goalAwaitingJudge === true ? { goalAwaitingJudge: true } : {}),
    ...(task.goalPendingReply === undefined ? {} : { goalPendingReply: task.goalPendingReply }),
    ...(task.goalJudgePending === true ? { goalJudgePending: true } : {}),
    ...(task.goalJudgeSessionId === undefined
      ? {}
      : { goalJudgeSessionId: task.goalJudgeSessionId }),
  };
}

function serializedDefaultProject(
  value: string | undefined,
): { readonly defaultProjectId: string } | Record<string, never> {
  if (value === undefined) {
    return {};
  }
  if (value.trim() === '') {
    throw new Error('Invalid board payload in storage');
  }
  return { defaultProjectId: value };
}

export function serializeBoardState(state: BoardState): JsonValue {
  validateResourceWaits(state.tasks, state.resourceLocks);
  const serializedFilters =
    state.filters === undefined ? undefined : serializeBoardFilters(state.filters);
  const serializedTasks = state.tasks.map((task) => {
    if (task.assigneeProjectId !== undefined && task.assigneeProjectId.trim() === '') {
      throw new Error('Invalid board payload in storage');
    }
    if (
      task.assigneeSessionId !== undefined &&
      (typeof task.assigneeSessionId !== 'string' ||
        task.assigneeSessionId.trim() === '' ||
        task.assigneeProjectId === undefined)
    ) {
      throw new Error('Invalid board payload in storage');
    }
    if (
      task.completionSummary !== undefined &&
      (typeof task.completionSummary !== 'string' || task.completionSummary.trim() === '')
    ) {
      throw new Error('Invalid board payload in storage');
    }
    if (
      task.reviewSummary !== undefined &&
      (typeof task.reviewSummary !== 'string' || task.reviewSummary.trim() === '')
    ) {
      throw new Error('Invalid board payload in storage');
    }
    if (
      task.workReport !== undefined &&
      (typeof task.workReport !== 'string' || task.workReport.trim() === '')
    ) {
      throw new Error('Invalid board payload in storage');
    }
    if ('triageSpecified' in task && task.triageSpecified !== true) {
      throw new Error('Invalid board payload in storage');
    }
    if (
      task.originSessionId !== undefined &&
      (typeof task.originSessionId !== 'string' || task.originSessionId.trim() === '')
    ) {
      throw new Error('Invalid board payload in storage');
    }
    if (
      task.blockOccurrenceId !== undefined &&
      (typeof task.blockOccurrenceId !== 'string' || task.blockOccurrenceId.trim() === '')
    ) {
      throw new Error('Invalid board payload in storage');
    }
    if (
      task.triageClaimId !== undefined &&
      (typeof task.triageClaimId !== 'string' || task.triageClaimId.trim() === '')
    ) {
      throw new Error('Invalid board payload in storage');
    }
    if (task.triageClaimDisposition !== undefined && task.triageClaimDisposition !== 'settled') {
      throw new Error('Invalid board payload in storage');
    }
    if (task.worktreeRequested !== undefined && task.worktreeRequested !== true) {
      throw new Error('Invalid board payload in storage');
    }
    if (
      task.worktreeDirectory !== undefined &&
      (typeof task.worktreeDirectory !== 'string' || task.worktreeDirectory.trim() === '')
    ) {
      throw new Error('Invalid board payload in storage');
    }
    if (
      task.worktreeProjectId !== undefined &&
      (typeof task.worktreeProjectId !== 'string' || task.worktreeProjectId.trim() === '')
    ) {
      throw new Error('Invalid board payload in storage');
    }
    if (
      (task.worktreeDirectory !== undefined || task.worktreeProjectId !== undefined) &&
      task.worktreeRequested !== true
    ) {
      throw new Error('Invalid board payload in storage');
    }
    if ((task.worktreeDirectory === undefined) !== (task.worktreeProjectId === undefined)) {
      throw new Error('Invalid board payload in storage');
    }
    const parentIds = serializeTaskParentIds(task);
    return {
      id: task.id,
      title: task.title,
      description: task.description,
      columnId: task.columnId,
      createdAtIso: task.createdAtIso,
      updatedAtIso: task.updatedAtIso,
      ...(task.priority === undefined ? {} : { priority: task.priority }),
      ...(task.comments === undefined || task.comments.length === 0
        ? {}
        : {
            comments: task.comments.map((comment) => ({
              author: comment.author,
              authorKind: comment.authorKind,
              text: comment.text,
              createdAtIso: comment.createdAtIso,
            })),
          }),
      ...(task.assigneeProjectId === undefined
        ? {}
        : { assigneeProjectId: task.assigneeProjectId }),
      ...(task.assigneeSessionId === undefined
        ? {}
        : { assigneeSessionId: task.assigneeSessionId }),
      ...(task.completionSummary === undefined
        ? {}
        : { completionSummary: task.completionSummary }),
      ...(task.reviewSummary === undefined ? {} : { reviewSummary: task.reviewSummary }),
      ...(task.workReport === undefined ? {} : { workReport: task.workReport }),
      ...(task.runAttempts === undefined || task.runAttempts.length === 0
        ? {}
        : {
            runAttempts: task.runAttempts.map((attempt) => ({
              startedAtIso: attempt.startedAtIso,
              ...(attempt.endedAtIso === undefined ? {} : { endedAtIso: attempt.endedAtIso }),
              ...(attempt.outcome === undefined ? {} : { outcome: attempt.outcome }),
              ...(attempt.summary === undefined ? {} : { summary: attempt.summary }),
              ...(attempt.sessionId === undefined ? {} : { sessionId: attempt.sessionId }),
              ...(attempt.handoff === undefined ? {} : { handoff: handoffAsJson(attempt.handoff) }),
            })),
          }),
      ...(task.columnId === 'blocked' && task.blockType !== undefined
        ? { blockType: task.blockType }
        : {}),
      ...(task.blockReason === undefined ? {} : { blockReason: task.blockReason }),
      ...(task.blockRetryCount === undefined ? {} : { blockRetryCount: task.blockRetryCount }),
      ...(task.columnId === 'blocked' && task.blockedFromReview === true
        ? { blockedFromReview: true }
        : {}),
      ...(task.columnId === 'blocked' && task.awaitingInput !== undefined
        ? { awaitingInput: task.awaitingInput }
        : {}),
      ...(parentIds === undefined ? {} : { parentIds: [...parentIds] }),
      ...(task.triageDecomposedChildIds === undefined || task.triageDecomposedChildIds.length === 0
        ? {}
        : { triageDecomposedChildIds: [...task.triageDecomposedChildIds] }),
      ...(task.triageSpecified === true ? { triageSpecified: true } : {}),
      ...(task.triageAgentError === undefined ? {} : { triageAgentError: task.triageAgentError }),
      ...(task.triageAgentPending === true ? { triageAgentPending: true } : {}),
      ...(task.reviewAgentError === undefined ? {} : { reviewAgentError: task.reviewAgentError }),
      ...(task.reviewAgentPending === true ? { reviewAgentPending: true } : {}),
      ...(task.lastTurnFinishedAtIso === undefined
        ? {}
        : { lastTurnFinishedAtIso: task.lastTurnFinishedAtIso }),
      ...(task.scheduledAtIso === undefined ? {} : { scheduledAtIso: task.scheduledAtIso }),
      ...(task.dispatchFailureCount === undefined
        ? {}
        : { dispatchFailureCount: task.dispatchFailureCount }),
      ...(task.attachments === undefined || task.attachments.length === 0
        ? {}
        : {
            attachments: task.attachments.map((item) => ({
              id: item.id,
              name: item.name,
              relativePath: item.relativePath,
              byteLength: item.byteLength,
            })),
          }),
      ...(task.tenant === undefined ? {} : { tenant: task.tenant }),
      ...(task.skills === undefined || task.skills.length === 0
        ? {}
        : { skills: [...task.skills] }),
      ...(task.model === undefined ? {} : { model: task.model }),
      ...(task.modelProvider === undefined ? {} : { modelProvider: task.modelProvider }),
      ...serializeGoalFields(task),
      ...(task.prCompletionContract === undefined
        ? {}
        : { prCompletionContract: task.prCompletionContract }),
      ...(task.prBoundUrl === undefined ? {} : { prBoundUrl: task.prBoundUrl }),
      ...(task.originSessionId === undefined ? {} : { originSessionId: task.originSessionId }),
      ...(task.blockOccurrenceId === undefined
        ? {}
        : { blockOccurrenceId: task.blockOccurrenceId }),
      ...(task.triageClaimId === undefined ? {} : { triageClaimId: task.triageClaimId }),
      ...(task.triageClaimDisposition === undefined
        ? {}
        : { triageClaimDisposition: task.triageClaimDisposition }),
      ...(task.resourceWait === undefined ? {} : { resourceWait: { ...task.resourceWait } }),
      ...(task.worktreeRequested === true ? { worktreeRequested: true } : {}),
      ...(task.worktreeDirectory === undefined
        ? {}
        : { worktreeDirectory: task.worktreeDirectory }),
      ...(task.worktreeProjectId === undefined
        ? {}
        : { worktreeProjectId: task.worktreeProjectId }),
    };
  });
  validateDependencyGraph(state.tasks);
  if (state.originSubscriptions !== undefined) {
    if (state.originSubscriptions.length === 0) {
      throw new Error('Invalid board payload in storage');
    }
    const roots = new Set<string>();
    for (const row of state.originSubscriptions) {
      if (
        row.originSessionId.trim() === '' ||
        row.rootCardId.trim() === '' ||
        roots.has(row.rootCardId)
      ) {
        throw new Error('Invalid board payload in storage');
      }
      roots.add(row.rootCardId);
    }
  }
  if (state.originDeliveredSeqs !== undefined) {
    if (state.originDeliveredSeqs.length === 0) {
      throw new Error('Invalid board payload in storage');
    }
    const seen = new Set<number>();
    for (const seq of state.originDeliveredSeqs) {
      if (!Number.isInteger(seq) || seq < 1 || seen.has(seq)) {
        throw new Error('Invalid board payload in storage');
      }
      seen.add(seq);
    }
  }
  return {
    tasks: serializedTasks,
    ...(state.userLabel === undefined ? {} : { userLabel: state.userLabel }),
    ...(serializedFilters === undefined ? {} : { filters: serializedFilters }),
    ...(state.autoDecompose === true ? { autoDecompose: true } : {}),
    ...(state.maxConcurrentRunning === undefined
      ? {}
      : { maxConcurrentRunning: state.maxConcurrentRunning }),
    ...(state.maxConcurrentRunningPerProject === undefined
      ? {}
      : { maxConcurrentRunningPerProject: state.maxConcurrentRunningPerProject }),
    ...(state.dispatchFailureLimit === undefined
      ? {}
      : { dispatchFailureLimit: state.dispatchFailureLimit }),
    ...(state.waitingInputPollSeconds === undefined
      ? {}
      : { waitingInputPollSeconds: state.waitingInputPollSeconds }),
    ...(state.idleTicksBeforeReview === undefined
      ? {}
      : { idleTicksBeforeReview: state.idleTicksBeforeReview }),
    ...(state.hostCallTimeoutMs === undefined
      ? {}
      : { hostCallTimeoutMs: state.hostCallTimeoutMs }),
    ...(state.nudgeMaxAttempts === undefined ? {} : { nudgeMaxAttempts: state.nudgeMaxAttempts }),
    ...serializedDefaultProject(state.defaultProjectId),
    ...(state.maxAttachmentBytes === undefined
      ? {}
      : { maxAttachmentBytes: state.maxAttachmentBytes }),
    ...(state.reviewPolicy === undefined ? {} : { reviewPolicy: state.reviewPolicy }),
    ...(state.agentAskPolicy === undefined ? {} : { agentAskPolicy: state.agentAskPolicy }),
    ...(state.agentPermissionDecision === undefined
      ? {}
      : { agentPermissionDecision: state.agentPermissionDecision }),
    ...(state.agentQuestionMessage === undefined
      ? {}
      : { agentQuestionMessage: state.agentQuestionMessage }),
    ...((): { idempotencyKeys?: Record<string, string> } => {
      if (state.idempotencyKeys === undefined || Object.keys(state.idempotencyKeys).length === 0) {
        return {};
      }
      const serializedKeys = Object.create(null) as Record<string, string>;
      for (const key of Object.keys(state.idempotencyKeys)) {
        const value = state.idempotencyKeys[key];
        if (
          key.trim() === '' ||
          key !== key.trim() ||
          typeof value !== 'string' ||
          value.trim() === '' ||
          value !== value.trim()
        ) {
          throw new Error('Invalid board payload in storage');
        }
        serializedKeys[key] = value;
      }
      return { idempotencyKeys: serializedKeys };
    })(),
    ...((): {
      graphIdempotencyKeys?: Record<string, { tempId: string; cardId: string }[]>;
    } => {
      if (
        state.graphIdempotencyKeys === undefined ||
        Object.keys(state.graphIdempotencyKeys).length === 0
      ) {
        return {};
      }
      const serialized = Object.create(null) as Record<
        string,
        { tempId: string; cardId: string }[]
      >;
      for (const key of Object.keys(state.graphIdempotencyKeys)) {
        const layout = state.graphIdempotencyKeys[key];
        if (
          key.trim() === '' ||
          key !== key.trim() ||
          layout === undefined ||
          !Array.isArray(layout) ||
          layout.length === 0
        ) {
          throw new Error('Invalid board payload in storage');
        }
        const pairs: { tempId: string; cardId: string }[] = [];
        for (const pair of layout) {
          if (
            pair.tempId.trim() === '' ||
            pair.tempId !== pair.tempId.trim() ||
            pair.cardId.trim() === '' ||
            pair.cardId !== pair.cardId.trim()
          ) {
            throw new Error('Invalid board payload in storage');
          }
          pairs.push({ tempId: pair.tempId, cardId: pair.cardId });
        }
        serialized[key] = pairs;
      }
      return { graphIdempotencyKeys: serialized };
    })(),
    ...(state.originSubscriptions === undefined
      ? {}
      : {
          originSubscriptions: state.originSubscriptions.map((row) => ({
            originSessionId: row.originSessionId,
            rootCardId: row.rootCardId,
          })),
        }),
    ...(state.originDeliveredSeqs === undefined
      ? {}
      : { originDeliveredSeqs: [...state.originDeliveredSeqs] }),
    ...((): { resourceLocks?: { resource: string; ownerCardId: string }[] } => {
      if (state.resourceLocks === undefined) {
        return {};
      }
      const locks = parsedResourceLocks(
        { resourceLocks: state.resourceLocks },
        state.tasks,
      ).resourceLocks;
      if (locks === undefined) {
        throw new Error('Invalid board payload in storage');
      }
      return {
        resourceLocks: locks.map((lock) => ({
          resource: lock.resource,
          ownerCardId: lock.ownerCardId,
        })),
      };
    })(),
    ...(state.repairReceipts === undefined
      ? {}
      : {
          repairReceipts: parseRepairReceipts(
            state.repairReceipts,
            state.tasks,
            'Invalid board payload in storage',
          ).map((receipt) => ({
            boardSlug: receipt.boardSlug,
            cardId: receipt.cardId,
            claimId: receipt.claimId,
            operationId: receipt.operationId,
            callerSessionId: receipt.callerSessionId,
            createdIds: [...receipt.createdIds],
            observed: receipt.observed.map((row) => ({
              cardId: row.cardId,
              columnId: row.columnId,
              parentIds: [...row.parentIds],
            })),
            acceptedInput: receipt.acceptedInput,
          })),
        }),
  };
}

function parseRepairReceipts(
  raw: unknown,
  tasks: readonly TaskCard[],
  errorMessage: string,
): readonly RepairReceipt[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(errorMessage);
  }
  const ids = new Set(tasks.map((task) => task.id));
  const seen = new Set<string>();
  const receipts: RepairReceipt[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) {
      throw new Error(errorMessage);
    }
    const receipt = {
      boardSlug: requireNonBlankString(item.boardSlug, errorMessage),
      cardId: requireNonBlankString(item.cardId, errorMessage),
      claimId: requireNonBlankString(item.claimId, errorMessage),
      operationId: requireNonBlankString(item.operationId, errorMessage),
      callerSessionId: requireNonBlankString(item.callerSessionId, errorMessage),
      createdIds: parseIdList(item.createdIds, errorMessage),
      observed: parseObservedCards(item.observed, errorMessage),
      acceptedInput: requireNonBlankString(item.acceptedInput, errorMessage),
    };
    if (!ids.has(receipt.cardId)) {
      throw new Error(errorMessage);
    }
    for (const createdId of receipt.createdIds) {
      if (!ids.has(createdId)) {
        throw new Error(errorMessage);
      }
    }
    for (const observed of receipt.observed) {
      if (!ids.has(observed.cardId)) {
        throw new Error(errorMessage);
      }
    }
    const key = repairIdentityKey(receipt);
    if (seen.has(key)) {
      throw new Error(errorMessage);
    }
    seen.add(key);
    receipts.push(receipt);
  }
  return receipts;
}

function parseIdList(raw: unknown, errorMessage: string): readonly string[] {
  if (!Array.isArray(raw)) {
    throw new Error(errorMessage);
  }
  const ids: string[] = [];
  for (const item of raw) {
    ids.push(requireNonBlankString(item, errorMessage));
  }
  return ids;
}

function parseObservedCards(raw: unknown, errorMessage: string): RepairReceipt['observed'] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(errorMessage);
  }
  return raw.map((item) => {
    if (!isPlainObject(item)) {
      throw new Error(errorMessage);
    }
    return {
      cardId: requireNonBlankString(item.cardId, errorMessage),
      columnId: requireNonBlankString(item.columnId, errorMessage),
      parentIds: parseIdList(item.parentIds, errorMessage),
    };
  });
}

function requireNonBlankString(value: unknown, errorMessage: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(errorMessage);
  }
  return value;
}

function requireColumn(value: unknown, errorMessage: string): ColumnId {
  if (!isColumnId(value)) {
    throw new Error(errorMessage);
  }
  return value;
}

function parseChangedFields(rawValue: unknown, errorMessage: string): readonly CardUpdatedField[] {
  if (!Array.isArray(rawValue) || rawValue.length === 0) {
    throw new Error(errorMessage);
  }
  let lastIndex = -1;
  const out: CardUpdatedField[] = [];
  for (const item of rawValue) {
    const idx =
      typeof item === 'string' ? CARD_UPDATED_FIELDS.indexOf(item as CardUpdatedField) : -1;
    const matched = idx >= 0 ? CARD_UPDATED_FIELDS[idx] : undefined;
    if (matched === undefined || idx <= lastIndex) {
      throw new Error(errorMessage);
    }
    lastIndex = idx;
    out.push(matched);
  }
  return out;
}

function parseBoardEventDraft(
  raw: unknown,
  recordError: string,
  fieldError: string,
  treatUndefinedAsAbsent: boolean,
): BoardEventDraft {
  if (!isRecord(raw)) {
    throw new Error(recordError);
  }
  const hasOptional = (key: string): boolean =>
    treatUndefinedAsAbsent ? raw[key] !== undefined : key in raw;

  switch (raw.kind) {
    case 'card.created': {
      return {
        kind: 'card.created',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        columnId: requireColumn(raw.columnId, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    }
    case 'card.updated': {
      const cardId = requireNonBlankString(raw.cardId, fieldError);
      const changedFields = hasOptional('changedFields')
        ? parseChangedFields(raw.changedFields, fieldError)
        : undefined;
      const timestamp = requireNonBlankString(raw.timestamp, fieldError);
      return {
        kind: 'card.updated',
        cardId,
        ...(changedFields === undefined ? {} : { changedFields }),
        timestamp,
      };
    }
    case 'card.moved': {
      const cardId = requireNonBlankString(raw.cardId, fieldError);
      const fromColumnId = requireColumn(raw.fromColumnId, fieldError);
      const toColumnId = requireColumn(raw.toColumnId, fieldError);
      if (fromColumnId === toColumnId) {
        throw new Error(fieldError);
      }
      let cascade: true | undefined;
      if (hasOptional('cascade')) {
        const isCascadePair =
          (fromColumnId === 'todo' && toColumnId === 'ready') ||
          (fromColumnId === 'ready' && toColumnId === 'todo');
        if (raw.cascade !== true || !isCascadePair) {
          throw new Error(fieldError);
        }
        cascade = true;
      }
      const timestamp = requireNonBlankString(raw.timestamp, fieldError);
      return {
        kind: 'card.moved',
        cardId,
        fromColumnId,
        toColumnId,
        ...(cascade === true ? { cascade: true } : {}),
        timestamp,
      };
    }
    case 'card.commented': {
      let authorKind: 'human' | 'agent' | undefined;
      if (hasOptional('authorKind')) {
        if (raw.authorKind !== 'human' && raw.authorKind !== 'agent') {
          throw new Error(fieldError);
        }
        authorKind = raw.authorKind;
      }
      return {
        kind: 'card.commented',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        author: requireNonBlankString(raw.author, fieldError),
        ...(authorKind === undefined ? {} : { authorKind }),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    }
    case 'card.assigned': {
      const cardId = requireNonBlankString(raw.cardId, fieldError);
      const projectId = requireNonBlankString(raw.projectId, fieldError);
      let previousProjectId: string | undefined;
      if (hasOptional('previousProjectId')) {
        previousProjectId = requireNonBlankString(raw.previousProjectId, fieldError);
        if (previousProjectId === projectId) {
          throw new Error(fieldError);
        }
      }
      const timestamp = requireNonBlankString(raw.timestamp, fieldError);
      return {
        kind: 'card.assigned',
        cardId,
        projectId,
        ...(previousProjectId === undefined ? {} : { previousProjectId }),
        timestamp,
      };
    }
    case 'card.unassigned': {
      const cardId = requireNonBlankString(raw.cardId, fieldError);
      const previousProjectId = requireNonBlankString(raw.previousProjectId, fieldError);
      const previousSessionId = hasOptional('previousSessionId')
        ? requireNonBlankString(raw.previousSessionId, fieldError)
        : undefined;
      const timestamp = requireNonBlankString(raw.timestamp, fieldError);
      return {
        kind: 'card.unassigned',
        cardId,
        previousProjectId,
        ...(previousSessionId === undefined ? {} : { previousSessionId }),
        timestamp,
      };
    }
    case 'card.session_started': {
      return {
        kind: 'card.session_started',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        sessionId: requireNonBlankString(raw.sessionId, fieldError),
        projectId: requireNonBlankString(raw.projectId, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    }
    case 'card.linked':
    case 'card.unlinked': {
      const kind = raw.kind;
      const cardId = requireNonBlankString(raw.cardId, fieldError);
      const parentId = requireNonBlankString(raw.parentId, fieldError);
      if (parentId === cardId) {
        throw new Error(fieldError);
      }
      const timestamp = requireNonBlankString(raw.timestamp, fieldError);
      return { kind, cardId, parentId, timestamp };
    }
    case 'card.completed':
      return {
        kind: 'card.completed',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        summary: requireNonBlankString(raw.summary, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    case 'card.review_requested':
      return {
        kind: 'card.review_requested',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        summary: requireNonBlankString(raw.summary, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    case 'card.review_approved': {
      const summary = hasOptional('summary')
        ? requireNonBlankString(raw.summary, fieldError)
        : undefined;
      return {
        kind: 'card.review_approved',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        ...(summary === undefined ? {} : { summary }),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    }
    case 'card.review_rejected':
      return {
        kind: 'card.review_rejected',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        reason: requireNonBlankString(raw.reason, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    case 'card.heartbeat': {
      const note = hasOptional('note') ? requireNonBlankString(raw.note, fieldError) : undefined;
      return {
        kind: 'card.heartbeat',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
        ...(note === undefined ? {} : { note }),
      };
    }
    case 'card.run_started':
      return {
        kind: 'card.run_started',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        sessionId: requireNonBlankString(raw.sessionId, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    case 'card.blocked': {
      const blockType = raw.blockType;
      const destination = raw.destination;
      if (
        typeof blockType !== 'string' ||
        !BLOCK_TYPES.includes(blockType as BlockType) ||
        (destination !== 'blocked' && destination !== 'triage')
      ) {
        throw new Error(fieldError);
      }
      let blockOccurrenceId: string | undefined;
      if (hasOptional('blockOccurrenceId')) {
        blockOccurrenceId = requireNonBlankString(raw.blockOccurrenceId, fieldError);
      }
      return {
        kind: 'card.blocked',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        reason: requireNonBlankString(raw.reason, fieldError),
        blockType: blockType as BlockType,
        destination,
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
        ...(blockOccurrenceId === undefined ? {} : { blockOccurrenceId }),
      };
    }
    case 'card.unblocked':
      return {
        kind: 'card.unblocked',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        columnId: requireColumn(raw.columnId, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    case 'card.awaiting_input': {
      const kind = raw.awaitingInput;
      if (typeof kind !== 'string' || !AWAITING_INPUT_KINDS.includes(kind as AwaitingInputKind)) {
        throw new Error(fieldError);
      }
      const parsed = {
        kind: 'card.awaiting_input' as const,
        cardId: requireNonBlankString(raw.cardId, fieldError),
        awaitingInput: kind as AwaitingInputKind,
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
      if (!hasOptional('questionText')) {
        return parsed;
      }
      if (kind !== 'question') {
        throw new Error(fieldError);
      }
      return {
        ...parsed,
        questionText: requireNonBlankString(raw.questionText, fieldError),
      };
    }
    case 'card.session_resumed':
      return {
        kind: 'card.session_resumed',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        sessionId: requireNonBlankString(raw.sessionId, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    case 'card.triage_specified':
      return {
        kind: 'card.triage_specified',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    case 'card.triage_requested':
      return {
        kind: 'card.triage_requested',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        reason: requireNonBlankString(raw.reason, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    case 'card.triage_decomposed': {
      if (!Array.isArray(raw.childIds) || raw.childIds.length === 0) {
        throw new Error(fieldError);
      }
      const childIds: string[] = [];
      for (const entry of raw.childIds) {
        if (typeof entry !== 'string' || entry.trim() === '') {
          throw new Error(fieldError);
        }
        childIds.push(entry);
      }
      return {
        kind: 'card.triage_decomposed',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        childIds,
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    }
    case 'card.swarm_template_applied': {
      if (!Array.isArray(raw.workerIds) || raw.workerIds.length === 0) {
        throw new Error(fieldError);
      }
      const workerIds: string[] = [];
      for (const entry of raw.workerIds) {
        if (typeof entry !== 'string' || entry.trim() === '') {
          throw new Error(fieldError);
        }
        workerIds.push(entry);
      }
      return {
        kind: 'card.swarm_template_applied',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        workerIds,
        verifierId: requireNonBlankString(raw.verifierId, fieldError),
        assemblerId: requireNonBlankString(raw.assemblerId, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    }
    case 'card.pr_completion_rejected': {
      const reason = raw.reason;
      if (typeof reason !== 'string' || reason.trim() === '') {
        throw new Error(fieldError);
      }
      if (!Array.isArray(raw.checkLinks)) {
        throw new Error(fieldError);
      }
      const checkLinks: Array<{ name: string; url: string; state: string }> = [];
      for (const entry of raw.checkLinks) {
        if (!isRecord(entry)) {
          throw new Error(fieldError);
        }
        if (
          typeof entry.name !== 'string' ||
          typeof entry.url !== 'string' ||
          typeof entry.state !== 'string'
        ) {
          throw new Error(fieldError);
        }
        checkLinks.push({ name: entry.name, url: entry.url, state: entry.state });
      }
      return {
        kind: 'card.pr_completion_rejected',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        reason,
        checkLinks,
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    }
    case 'board.auto_decompose_set': {
      if (typeof raw.enabled !== 'boolean') {
        throw new Error(fieldError);
      }
      if ('cardId' in raw) {
        throw new Error(fieldError);
      }
      return {
        kind: 'board.auto_decompose_set',
        enabled: raw.enabled,
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    }
    case 'board.dispatcher_settings_set': {
      if ('cardId' in raw) {
        throw new Error(fieldError);
      }
      return {
        kind: 'board.dispatcher_settings_set',
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    }
    case 'card.schedule_set':
      return {
        kind: 'card.schedule_set',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    case 'card.attachment_added':
    case 'card.attachment_removed': {
      const byteLength = raw.byteLength;
      if (
        typeof byteLength !== 'number' ||
        !Number.isFinite(byteLength) ||
        !Number.isInteger(byteLength) ||
        byteLength < 0
      ) {
        throw new Error(fieldError);
      }
      return {
        kind: raw.kind,
        cardId: requireNonBlankString(raw.cardId, fieldError),
        attachmentId: requireNonBlankString(raw.attachmentId, fieldError),
        name: requireNonBlankString(raw.name, fieldError),
        relativePath: requireNonBlankString(raw.relativePath, fieldError),
        byteLength,
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    }
    case 'card.goal_judge_pending':
    case 'card.goal_judge_pending_cleared':
      return {
        kind: raw.kind,
        cardId: requireNonBlankString(raw.cardId, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    case 'card.goal_judged': {
      const verdict = raw.verdict;
      if (verdict !== 'match' && verdict !== 'continue' && verdict !== 'unreachable') {
        throw new Error(fieldError);
      }
      return {
        kind: 'card.goal_judged',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        verdict,
        reason: requireNonBlankString(raw.reason, fieldError),
        replyHash: requireNonBlankString(raw.replyHash, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    }
    case 'card.goal_continue_failed':
      return {
        kind: 'card.goal_continue_failed',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        replyHash: requireNonBlankString(raw.replyHash, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    case 'board.max_attachment_bytes_set': {
      if ('cardId' in raw) {
        throw new Error(fieldError);
      }
      const value = raw.maxAttachmentBytes;
      if (
        value !== null &&
        (typeof value !== 'number' ||
          !Number.isFinite(value) ||
          !Number.isInteger(value) ||
          value <= 0)
      ) {
        throw new Error(fieldError);
      }
      return {
        kind: 'board.max_attachment_bytes_set',
        maxAttachmentBytes: value as number | null,
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    }
    case 'card.run_ended': {
      if ('handoff' in raw) {
        throw new Error(fieldError);
      }
      const outcome = raw.outcome;
      if (typeof outcome !== 'string' || !RUN_OUTCOMES.includes(outcome as RunOutcome)) {
        throw new Error(fieldError);
      }
      const summary = hasOptional('summary')
        ? requireNonBlankString(raw.summary, fieldError)
        : undefined;
      return {
        kind: 'card.run_ended',
        cardId: requireNonBlankString(raw.cardId, fieldError),
        outcome: outcome as RunOutcome,
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
        ...(summary === undefined ? {} : { summary }),
      };
    }
    case 'board.user_label_set': {
      if ('cardId' in raw) {
        throw new Error(fieldError);
      }
      return {
        kind: 'board.user_label_set',
        userLabel: requireNonBlankString(raw.userLabel, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    }
    case 'board.created':
      return {
        kind: 'board.created',
        slug: requireNonBlankString(raw.slug, fieldError),
        name: requireNonBlankString(raw.name, fieldError),
        description:
          typeof raw.description === 'string'
            ? raw.description
            : (() => {
                throw new Error(fieldError);
              })(),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    case 'board.archived':
    case 'board.restored':
      return {
        kind: raw.kind,
        slug: requireNonBlankString(raw.slug, fieldError),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    case 'board.renamed':
      return {
        kind: 'board.renamed',
        slug: requireNonBlankString(raw.slug, fieldError),
        name: requireNonBlankString(raw.name, fieldError),
        description:
          typeof raw.description === 'string'
            ? raw.description
            : (() => {
                throw new Error(fieldError);
              })(),
        timestamp: requireNonBlankString(raw.timestamp, fieldError),
      };
    default:
      throw new Error(fieldError);
  }
}

function eventToJson(event: BoardEvent): Record<string, JsonValue> {
  switch (event.kind) {
    case 'card.created':
      return {
        kind: event.kind,
        cardId: event.cardId,
        columnId: event.columnId,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.updated':
      return {
        kind: event.kind,
        cardId: event.cardId,
        ...(event.changedFields === undefined ? {} : { changedFields: [...event.changedFields] }),
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.moved':
      return {
        kind: event.kind,
        cardId: event.cardId,
        fromColumnId: event.fromColumnId,
        toColumnId: event.toColumnId,
        ...(event.cascade === true ? { cascade: true } : {}),
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.commented':
      return {
        kind: event.kind,
        cardId: event.cardId,
        author: event.author,
        ...(event.authorKind === undefined || event.authorKind === 'human'
          ? {}
          : { authorKind: event.authorKind }),
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'board.user_label_set':
      return {
        kind: event.kind,
        userLabel: event.userLabel,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'board.created':
      return {
        kind: event.kind,
        slug: event.slug,
        name: event.name,
        description: event.description,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'board.archived':
    case 'board.restored':
      return {
        kind: event.kind,
        slug: event.slug,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'board.renamed':
      return {
        kind: event.kind,
        slug: event.slug,
        name: event.name,
        description: event.description,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.assigned':
      return {
        kind: event.kind,
        cardId: event.cardId,
        projectId: event.projectId,
        ...(event.previousProjectId === undefined
          ? {}
          : { previousProjectId: event.previousProjectId }),
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.unassigned':
      return {
        kind: event.kind,
        cardId: event.cardId,
        previousProjectId: event.previousProjectId,
        ...(event.previousSessionId === undefined
          ? {}
          : { previousSessionId: event.previousSessionId }),
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.session_started':
      return {
        kind: event.kind,
        cardId: event.cardId,
        sessionId: event.sessionId,
        projectId: event.projectId,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.linked':
    case 'card.unlinked':
      return {
        kind: event.kind,
        cardId: event.cardId,
        parentId: event.parentId,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.completed':
      return {
        kind: event.kind,
        cardId: event.cardId,
        summary: event.summary,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.review_requested':
      return {
        kind: event.kind,
        cardId: event.cardId,
        summary: event.summary,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.review_approved':
      return {
        kind: event.kind,
        cardId: event.cardId,
        ...(event.summary === undefined ? {} : { summary: event.summary }),
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.review_rejected':
      return {
        kind: event.kind,
        cardId: event.cardId,
        reason: event.reason,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.heartbeat':
      return {
        kind: event.kind,
        cardId: event.cardId,
        timestamp: event.timestamp,
        ...(event.note === undefined ? {} : { note: event.note }),
        seq: event.seq,
      };
    case 'card.run_started':
      return {
        kind: event.kind,
        cardId: event.cardId,
        sessionId: event.sessionId,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.run_ended':
      return {
        kind: event.kind,
        cardId: event.cardId,
        outcome: event.outcome,
        timestamp: event.timestamp,
        seq: event.seq,
        ...(event.summary === undefined ? {} : { summary: event.summary }),
      };
    case 'card.blocked':
      return {
        kind: event.kind,
        cardId: event.cardId,
        reason: event.reason,
        blockType: event.blockType,
        destination: event.destination,
        timestamp: event.timestamp,
        seq: event.seq,
        ...(event.blockOccurrenceId === undefined
          ? {}
          : { blockOccurrenceId: event.blockOccurrenceId }),
      };
    case 'card.unblocked':
      return {
        kind: event.kind,
        cardId: event.cardId,
        columnId: event.columnId,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.awaiting_input':
      return {
        kind: event.kind,
        cardId: event.cardId,
        awaitingInput: event.awaitingInput,
        timestamp: event.timestamp,
        seq: event.seq,
        ...(event.questionText === undefined ? {} : { questionText: event.questionText }),
      };
    case 'card.session_resumed':
      return {
        kind: event.kind,
        cardId: event.cardId,
        sessionId: event.sessionId,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.triage_specified':
      return {
        kind: event.kind,
        cardId: event.cardId,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.triage_requested':
      return {
        kind: event.kind,
        cardId: event.cardId,
        reason: event.reason,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.triage_decomposed':
      return {
        kind: event.kind,
        cardId: event.cardId,
        childIds: [...event.childIds],
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.swarm_template_applied':
      return {
        kind: event.kind,
        cardId: event.cardId,
        workerIds: [...event.workerIds],
        verifierId: event.verifierId,
        assemblerId: event.assemblerId,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.pr_completion_rejected':
      return {
        kind: event.kind,
        cardId: event.cardId,
        reason: event.reason,
        checkLinks: event.checkLinks.map((link) => ({
          name: link.name,
          url: link.url,
          state: link.state,
        })),
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'board.auto_decompose_set':
      return {
        kind: event.kind,
        enabled: event.enabled,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'board.dispatcher_settings_set':
      return {
        kind: event.kind,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.schedule_set':
      return {
        kind: event.kind,
        cardId: event.cardId,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.attachment_added':
    case 'card.attachment_removed':
      return {
        kind: event.kind,
        cardId: event.cardId,
        attachmentId: event.attachmentId,
        name: event.name,
        relativePath: event.relativePath,
        byteLength: event.byteLength,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.goal_judge_pending':
    case 'card.goal_judge_pending_cleared':
      return {
        kind: event.kind,
        cardId: event.cardId,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.goal_judged':
      return {
        kind: event.kind,
        cardId: event.cardId,
        verdict: event.verdict,
        reason: event.reason,
        replyHash: event.replyHash,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'card.goal_continue_failed':
      return {
        kind: event.kind,
        cardId: event.cardId,
        replyHash: event.replyHash,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    case 'board.max_attachment_bytes_set':
      return {
        kind: event.kind,
        maxAttachmentBytes: event.maxAttachmentBytes,
        timestamp: event.timestamp,
        seq: event.seq,
      };
    default: {
      const _never: never = event;
      void _never;
      throw new Error('Invalid event log in storage');
    }
  }
}

export function deserializeEventLog(
  raw: JsonValue | undefined,
  _options?: { readonly upgradeMissingSeq?: boolean },
): readonly BoardEvent[] {
  if (!isRecord(raw) || !Array.isArray(raw.events)) {
    return [];
  }
  const fieldError = 'Invalid event record: malformed fields';
  const drafts: BoardEventDraft[] = [];
  for (const item of raw.events) {
    try {
      drafts.push(
        parseBoardEventDraft(item, 'Invalid event record: expected object', fieldError, false),
      );
    } catch (skipped) {
      // Unknown kind, non-object, and malformed fields are dropped.
      void skipped;
    }
  }
  return renumberEventSeqs(drafts);
}

export function serializeEventLog(
  events: readonly BoardEvent[] | readonly BoardEventDraft[],
): JsonValue {
  if (!Array.isArray(events)) {
    throw new Error('Invalid event log in storage');
  }
  let drafts: BoardEventDraft[];
  try {
    drafts = events.map((item) =>
      parseBoardEventDraft(
        item,
        'Invalid event log in storage',
        'Invalid event log in storage',
        true,
      ),
    );
  } catch {
    throw new Error('Invalid event log in storage');
  }
  const keepSeq =
    events.length > 0 &&
    events.every(
      (item) =>
        isRecord(item) &&
        typeof item.seq === 'number' &&
        Number.isInteger(item.seq) &&
        item.seq >= 1,
    ) &&
    isContiguousEventSeq(
      drafts.map((draft, index) => ({
        ...draft,
        seq: (events[index] as BoardEvent).seq,
      })),
    );
  const stamped: readonly BoardEvent[] = keepSeq
    ? drafts.map((draft, index) => ({
        ...draft,
        seq: (events[index] as BoardEvent).seq,
      }))
    : renumberEventSeqs(drafts);
  if (!isContiguousEventSeq(stamped)) {
    throw new Error('Invalid event log in storage');
  }
  return { events: stamped.map((item) => eventToJson(item)) };
}

function catalogEntry(raw: unknown): BoardCatalogEntry {
  if (!isPlainObject(raw)) {
    throw new Error('Invalid board catalog');
  }
  const name = raw.name;
  const description = raw.description;
  const slug = raw.slug;
  if (
    typeof slug !== 'string' ||
    slug.trim() === '' ||
    !isValidBoardSlug(slug) ||
    typeof name !== 'string' ||
    name.trim() === '' ||
    typeof description !== 'string' ||
    (Object.hasOwn(raw, 'archived') && raw.archived !== true)
  ) {
    throw new Error('Invalid board catalog');
  }
  const board = deserializeBoardState(raw.board as JsonValue);
  const events = deserializeEventLog({ events: raw.events } as JsonValue, {
    upgradeMissingSeq: true,
  });
  return {
    slug,
    name: name.trim(),
    description,
    ...(raw.archived === true ? { archived: true } : {}),
    board,
    events,
  };
}

export function catalogNeedsSeqUpgrade(parsed: unknown): boolean {
  if (!isPlainObject(parsed) || !Array.isArray(parsed.boards)) {
    return false;
  }
  for (const entry of parsed.boards) {
    if (!isPlainObject(entry) || !Array.isArray(entry.events)) {
      continue;
    }
    for (let index = 0; index < entry.events.length; index += 1) {
      const item = entry.events[index];
      if (!isRecord(item)) {
        return true;
      }
      const seq = item.seq;
      if (typeof seq !== 'number' || !Number.isInteger(seq) || seq !== index + 1) {
        return true;
      }
    }
  }
  return false;
}

export function deserializeBoardCatalog(raw: JsonValue | undefined): BoardCatalog {
  if (!isPlainObject(raw) || !Array.isArray(raw.boards) || raw.boards.length === 0) {
    throw new Error('Invalid board catalog');
  }
  const boards = raw.boards.map((entry) => catalogEntry(entry));
  const slugs = new Set<string>();
  for (const entry of boards) {
    if (slugs.has(entry.slug)) {
      throw new Error('Invalid board catalog');
    }
    slugs.add(entry.slug);
  }
  const defaults = boards.filter((entry) => entry.slug === 'default');
  if (defaults.length !== 1 || defaults[0]?.archived === true) {
    throw new Error('Invalid board catalog');
  }
  return { boards };
}

export function serializeBoardCatalog(catalog: BoardCatalog): JsonValue {
  return {
    boards: catalog.boards.map((entry) => ({
      slug: entry.slug,
      name: entry.name,
      description: entry.description,
      ...(entry.archived === true ? { archived: true } : {}),
      board: serializeBoardState(entry.board),
      events: [...(serializeEventLog(entry.events) as unknown as { events: JsonValue[] }).events],
    })),
  };
}

function jsonValuesEqual(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
  if (a === b) {
    return true;
  }
  if (a === undefined || b === undefined || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    return a.every((entry, index) => jsonValuesEqual(entry, b[index]));
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) {
      return false;
    }
    return keysA.every((key) => Object.hasOwn(b, key) && jsonValuesEqual(a[key], b[key]));
  }
  return false;
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function utf8ByteLength(value: JsonValue): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

export function createHostBoardRepository(storage: HostClient['storage']): BoardRepository {
  return {
    async loadBoard(storageKey: string): Promise<BoardState> {
      const raw = await storage.get(storageKey);
      return deserializeBoardState(raw);
    },
    async loadEvents(eventsKey: string): Promise<readonly BoardEvent[]> {
      const raw = await storage.get(eventsKey);
      return deserializeEventLog(raw);
    },
    async saveBoard(
      storageKey: string,
      state: BoardState,
      eventsOptions?: SaveBoardEventsOptions,
    ): Promise<readonly BoardEvent[] | undefined> {
      if (eventsOptions !== undefined) {
        if (
          typeof eventsOptions.eventsKey !== 'string' ||
          eventsOptions.eventsKey.trim() === '' ||
          eventsOptions.eventsKey === storageKey
        ) {
          throw new Error('Invalid event log storage key');
        }
        serializeEventLog(eventsOptions.appendedEvents);
      }

      const boardValue = serializeBoardState(state);
      const boardBytes = utf8ByteLength(boardValue);
      if (boardBytes > GUEST_STORAGE_VALUE_BYTES) {
        throw new Error(
          `Board is too large for host storage: ${String(boardBytes)} bytes, limit ${String(GUEST_STORAGE_VALUE_BYTES)}`,
        );
      }

      if (eventsOptions === undefined || eventsOptions.appendedEvents.length === 0) {
        await storage.set(storageKey, boardValue);
        return undefined;
      }

      const priorEventsRaw = await storage.get(eventsOptions.eventsKey);
      const priorEvents = deserializeEventLog(priorEventsRaw);
      const appendedDrafts: BoardEventDraft[] = eventsOptions.appendedEvents.map((event) => {
        if ('seq' in event) {
          const { seq: _seq, ...draft } = event;
          return draft as BoardEventDraft;
        }
        return event;
      });
      const nextEvents = [...priorEvents, ...stampEventSeqs(priorEvents.length, appendedDrafts)];
      const eventsValue = serializeEventLog(nextEvents);
      const eventsBytes = utf8ByteLength(eventsValue);
      if (eventsBytes > GUEST_STORAGE_VALUE_BYTES) {
        throw new Error(
          `Event log is too large for host storage: ${String(eventsBytes)} bytes, limit ${String(GUEST_STORAGE_VALUE_BYTES)}`,
        );
      }

      await storage.set(eventsOptions.eventsKey, eventsValue);
      try {
        await storage.set(storageKey, boardValue);
      } catch (boardError) {
        try {
          const currentEventsRaw = await storage.get(eventsOptions.eventsKey);
          // Restore only if no concurrent writer altered the events key between our two writes.
          if (jsonValuesEqual(currentEventsRaw, eventsValue)) {
            if (priorEventsRaw === undefined) {
              await storage.delete(eventsOptions.eventsKey);
            } else {
              await storage.set(eventsOptions.eventsKey, priorEventsRaw);
            }
          }
        } catch (rollbackError) {
          throw new Error(
            `Board write failed: ${messageOf(boardError)}; event log rollback failed: ${messageOf(rollbackError)}`,
          );
        }
        throw boardError;
      }

      return nextEvents;
    },
  };
}
