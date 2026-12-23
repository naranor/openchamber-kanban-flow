import { type GuestSessionEventRequest, SESSION_EVENTS_PATH } from '@openchamber/sdk';
import type { CardAttachment } from '../domain/index.ts';
import {
  AMBIGUOUS_WORKER,
  acquireResourceLock,
  applyBoardCatalogCommand,
  applyBoardCommand,
  applyBoardCommandChain,
  assertGoalTransitionAllowed,
  BOARD_COLUMNS,
  type BoardCatalog,
  type BoardCatalogCommand,
  type BoardCommand,
  type BoardEvent,
  type BoardState,
  boardDocumentResponse,
  boardsListResponse,
  beginTriageAgentClaim,
  buildGoalContinuePrompt,
  buildSessionStartPromptWithPin,
  buildSpecifyTriageAgentPrompt,
  buildTriageAgentPrompt,
  type ColumnId,
  type CompletionHandoff,
  cardHasPrGate,
  childCardsOf,
  classifySessionRole,
  clearGoalJudgeLease,
  createEmptyBoard,
  explainDispatchIdle,
  findBoardEntry,
  findHotspotFileCardId,
  finishReviewAgentTurn,
  isPrCompletionContractUrl,
  isValidPrCompletionContract,
  lastCompletedRunForCard,
  markGoalAwaitingJudge,
  type ObservedCard,
  parsePrCompletionRepo,
  type RepairReceipt,
  recordReviewTurnFinished,
  recordTriageAgentFailure,
  repairIdentityKey,
  requireActiveBoardEntry,
  resolveReviewPolicy,
  resolveRootWorktree,
  resolveSessionStartModel,
  setCardAssignee,
  type SetBoardFiltersInput,
  stampEventSeqs,
  type TaskCard,
  triageWriteRefusal,
  validateCardReadyToStart,
  verifyReturnedWorktreeDirectory,
  type WorkerWrite,
  waitingCardForSession,
  workerWriteRefusal,
  wrapLegacyDocument,
} from '../domain/index.ts';
import {
  catalogNeedsSeqUpgrade,
  deserializeBoardCatalog,
  deserializeBoardState,
  deserializeEventLog,
  serializeBoardCatalog,
} from '../store/index.ts';
import {
  cardListItem,
  graphReplayLayout,
  type ProjectCatalogSnapshot,
  projectCatalogUnavailableMessage,
  readCreateCardAgentFields,
  readEditCardFieldsWire,
  readGraphWire,
  readProjectCatalogPost,
} from './agentIntake.ts';
import {
  attachmentAbsolutePath,
  attachmentFilePath,
  decodeContentBase64,
  encodeContentBase64,
  isSafeAttachmentBasename,
} from './attachmentFs.ts';
import {
  applyHostStartFailure,
  coalesceDispatcherMode,
  commitClaimAfterStart,
  type DispatcherPassMode,
  noteDispatchFailure,
  ORPHAN_SESSION_GONE_REASON,
  type PreparedClaim,
  prepareNextClaim,
  reclaimNoSessionOrphans,
  reclaimRunningCard,
  wakeModeAfterApply,
} from './dispatcher.ts';
import type { StartServiceSession } from './hostSessions.ts';
import {
  assertGuestStartBounds,
  isSessionGone,
  type ServiceSessionControl,
  type ServiceSessionStatus,
} from './hostSessions.ts';
import { expandEnsureHotspotFileCard } from './hotspotWire.ts';
import { planOriginCatalog } from './originDelivery.ts';
import {
  PR_CHECKS_INACCESSIBLE_REASON,
  PR_CHECKS_UNAVAILABLE_REASON,
  type PrChecksQuery,
  type PrChecksRead,
  type PrCompletionChecksPort,
} from './prCompletionChecks.ts';
import {
  commandsForPlan,
  findSessionCards,
  IDLE_REVIEW_SUMMARY,
  isHandledEventType,
  parseSessionEvent,
  planSessionEvent,
  RECOVERY_NUDGE_TEXT,
  type SessionEventPlan,
  STOP_NUDGE_TEXT,
  sessionEventScope,
} from './sessionEvents.ts';
import { sha256HexLower } from './sha256.ts';
import { expandApplySwarmTemplate, parseApplySwarmTemplateWire } from './swarmWire.ts';
import {
  expandDecomposeTriageCard,
  expandRepairTriageCard,
  expandSpecifyTriageCard,
  type RepairChildWire,
} from './triageWire.ts';

interface ServiceRequest {
  readonly method: string;
  readonly path: string;
  readonly headers: Record<string, string | undefined>;
  readonly body?: unknown;
  readonly query?: Record<string, string | undefined>;
}

interface ServiceResponse {
  readonly status: number;
  readonly body: unknown;
}

interface ServiceAppOptions {
  readonly dataDir: string;
  readonly token: string;
  readonly port: number;
  readonly nowIso: () => string;
  readonly newId: () => string;
  readonly emit: (topic: string, data: { readonly at: string }) => Promise<void>;
  readonly readFile: (path: string) => Promise<string | undefined>;
  readonly writeFile: (path: string, content: string, exclusive: boolean) => Promise<void>;
  readonly renameFile: (from: string, to: string) => Promise<void>;
  // Present when a board sets hostCallTimeoutMs. main.ts owns the real timer.
  readonly raceHostCall?: <T>(timeoutMs: number, run: () => Promise<T>) => Promise<T>;
  readonly readBytes?: (path: string) => Promise<Uint8Array | undefined>;
  readonly writeBytes?: (path: string, data: Uint8Array) => Promise<void>;
  readonly unlinkFile?: (path: string) => Promise<void>;
  readonly listAttachmentBasenames?: () => Promise<readonly string[]>;
  readonly startServiceSession?: StartServiceSession;
  readonly sessionStatus?: (sessionId: string) => Promise<ServiceSessionStatus>;
  readonly sessionControl?: ServiceSessionControl;
  readonly prCompletionChecks: PrCompletionChecksPort;
  // Fire-and-forget notification after the board document is written (never awaited).
  readonly onCatalogWritten?: () => void;
}

// One card the poller watches on a board that polls: parked in Blocked while its session awaits
// user input, or live in Running (to catch a wait whose ask event was never seen).
export interface WaitingInputTarget {
  readonly slug: string;
  readonly cardId: string;
  readonly sessionId: string;
  readonly pollSeconds: number;
  readonly column: 'blocked' | 'running' | 'review';
  readonly idleTicksBeforeReview?: number;
  readonly hostCallTimeoutMs?: number;
  readonly resumeOnBusy?: boolean;
  // Review only: true after a turn-finished was recorded for this claim.
  readonly hasTurnFinished?: true;
}

export type WaitingInputRef = Pick<WaitingInputTarget, 'slug' | 'cardId' | 'sessionId'>;

export interface ServiceApp {
  handle(request: ServiceRequest): Promise<ServiceResponse>;
  flushDispatcherPasses(): Promise<void>;
  listWaitingInputTargets(): Promise<readonly WaitingInputTarget[]>;
  resumeWaitingInput(target: WaitingInputRef): Promise<boolean>;
  blockWaitingSession(target: WaitingInputRef): Promise<boolean>;
  reviewIdleSession(target: WaitingInputRef): Promise<boolean>;
  finishReviewAgentIdle(target: WaitingInputRef): Promise<boolean>;
  setIdleCardIds(slug: string, cardIds: readonly string[]): void;
  scheduleStartupClaims(): Promise<void>;
  enqueueClaim(slug: string): void;
  reclaimGoneSession(target: WaitingInputRef): Promise<boolean>;
  listPollBoards(): Promise<readonly { readonly slug: string; readonly pollSeconds: number }[]>;
}

const BOARD_DOCUMENT_NAME = 'board-document.json';
const CHANGE_TOPIC = 'kanban-flow.board-changed';
const MISSING_DOCUMENT = 'Board document is missing; open the board once to migrate';
const APPLY_TYPES = [
  'createCard',
  'createCardGraph',
  'editCardFields',
  'updateCard',
  'moveCard',
  'leaveTriageToTodo',
  'addComment',
  'addAgentComment',
  'setUserLabel',
  'setCardAssignee',
  'clearCardAssignee',
  'startCardSession',
  'linkCardParent',
  'unlinkCardParent',
  'setBoardFilters',
  'completeCard',
  'heartbeatCard',
  'requestReview',
  'approveReview',
  'rejectReview',
  'blockCard',
  'requestTriage',
  'unblockCard',
  'resolveBlockedCard',
  'setBoardAutoDecompose',
  'specifyTriageCard',
  'decomposeTriageCard',
  'setBoardDispatcherSettings',
  'applyAutonomyProfile',
  'setCardSchedule',
  'createBoard',
  'archiveBoard',
  'restoreBoard',
  'renameBoard',
  'deleteCard',
  'deleteCards',
  'setMaxAttachmentBytes',
  'removeCardAttachment',
  'applyGoalJudge',
  'recordGoalJudgePending',
  'retryGoalContinue',
  'clearGoalJudgePending',
  'judgeGoalVerdict',
  'applySwarmTemplate',
  'ensureHotspotFileCard',
] as const;

type ApplyType = (typeof APPLY_TYPES)[number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function response(status: number, body: unknown): ServiceResponse {
  return { status, body };
}

function errorResponse(status: number, message: string): ServiceResponse {
  return response(status, { error: message });
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function distinctAssigneeSessionIds(
  board: BoardState,
  cardIds: readonly string[],
): readonly string[] {
  const sessionIds: string[] = [];
  const seen = new Set<string>();
  for (const cardId of cardIds) {
    const card = board.tasks.find((task) => task.id === cardId);
    const sessionId = card?.assigneeSessionId;
    if (sessionId === undefined || seen.has(sessionId)) {
      continue;
    }
    seen.add(sessionId);
    sessionIds.push(sessionId);
  }
  return sessionIds;
}

function isExistsError(reason: unknown): boolean {
  return isRecord(reason) && reason.code === 'EEXIST';
}

function hasKey(value: Record<string, unknown>, key: string): boolean {
  return Object.hasOwn(value, key);
}

function buildPrChecksQuery(card: TaskCard): PrChecksQuery | undefined {
  if (card.prBoundUrl !== undefined) {
    return { kind: 'bound-url', url: card.prBoundUrl };
  }
  const contract = card.prCompletionContract;
  if (contract === undefined) {
    return undefined;
  }
  if (isPrCompletionContractUrl(contract)) {
    return { kind: 'contract-url', url: contract.trim() };
  }
  const repo = parsePrCompletionRepo(contract);
  if (repo === undefined) {
    return undefined;
  }
  return { kind: 'repo', owner: repo.owner, repo: repo.repo };
}

function normalizePrChecksRead(raw: PrChecksRead): PrChecksRead {
  if (raw.status !== 'green') {
    return raw;
  }
  if (!isValidPrCompletionContract(raw.prUrl) || !isPrCompletionContractUrl(raw.prUrl)) {
    return {
      status: 'inaccessible',
      reason: PR_CHECKS_INACCESSIBLE_REASON,
      checkLinks: [],
    };
  }
  return raw;
}

function withAutoApprove(
  board: BoardState,
  events: readonly BoardEvent[],
  cardId: string,
  nowIso: string,
  priorEventCount: number,
): { readonly board: BoardState; readonly events: BoardEvent[] } {
  const card = board.tasks.find((task) => task.id === cardId);
  if (
    card === undefined ||
    card.columnId !== 'review' ||
    resolveReviewPolicy(board) !== 'auto-approve' ||
    cardHasPrGate(card)
  ) {
    return { board, events: [...events] };
  }
  // Stamp after the full log. `events` is only the suffix from this command.
  const step = applyBoardCommand(
    board,
    { type: 'approveReview', input: { id: cardId, nowIso } },
    priorEventCount,
  );
  return { board: step.board, events: [...events, ...step.events] };
}

function assertDoneEligible(card: TaskCard): void {
  assertGoalTransitionAllowed(card, 'done');
}

function invalidRuntimePinWire(input: Record<string, unknown>): boolean {
  if (hasKey(input, 'skills')) {
    if (input.skills !== null && !Array.isArray(input.skills)) {
      return true;
    }
    if (Array.isArray(input.skills) && input.skills.some((name) => typeof name !== 'string')) {
      return true;
    }
  }
  if (hasKey(input, 'model') && input.model !== null && typeof input.model !== 'string') {
    return true;
  }
  if (
    hasKey(input, 'modelProvider') &&
    input.modelProvider !== null &&
    typeof input.modelProvider !== 'string'
  ) {
    return true;
  }
  return false;
}

function invalidGoalWire(input: Record<string, unknown>): boolean {
  if (hasKey(input, 'goal') && input.goal !== true && input.goal !== false && input.goal !== null) {
    return true;
  }
  if (
    hasKey(input, 'goalMoveLimit') &&
    input.goalMoveLimit !== null &&
    (typeof input.goalMoveLimit !== 'number' ||
      !Number.isFinite(input.goalMoveLimit) ||
      !Number.isInteger(input.goalMoveLimit) ||
      input.goalMoveLimit < 1)
  ) {
    return true;
  }
  return false;
}

function hasNowIso(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some((entry) => hasNowIso(entry));
  }
  if (!isRecord(value)) {
    return false;
  }
  return Object.entries(value).some(([key, entry]) => key === 'nowIso' || hasNowIso(entry));
}

function parseApplyType(value: unknown): ApplyType {
  if (typeof value !== 'string') {
    throw new Error('Unknown command type');
  }
  if (!APPLY_TYPES.includes(value as ApplyType)) {
    throw new Error(value);
  }
  return value as ApplyType;
}

function callerSessionFromBody(body: Record<string, unknown>): string | undefined | 'invalid' {
  if (!('callerSessionId' in body)) {
    return undefined;
  }
  if (typeof body.callerSessionId !== 'string' || body.callerSessionId.trim() === '') {
    return 'invalid';
  }
  return body.callerSessionId.trim();
}

function workerWriteFromApply(type: string, input: Record<string, unknown>): WorkerWrite {
  if (type === 'unblockCard') {
    return { kind: 'unblock' };
  }
  if (type === 'resolveBlockedCard') {
    return { kind: 'resolve' };
  }
  if (type === 'moveCard') {
    return { kind: 'move', cardId: typeof input.id === 'string' ? input.id : '' };
  }
  if (type === 'blockCard') {
    return { kind: 'block', cardId: typeof input.id === 'string' ? input.id : '' };
  }
  if (type === 'specifyTriageCard' || type === 'decomposeTriageCard') {
    return { kind: 'triage', cardId: typeof input.cardId === 'string' ? input.cardId : '' };
  }
  if (
    type === 'addAgentComment' ||
    type === 'addComment' ||
    type === 'completeCard' ||
    type === 'requestReview' ||
    type === 'heartbeatCard' ||
    type === 'editCardFields'
  ) {
    return { kind: 'own', cardId: typeof input.id === 'string' ? input.id : '' };
  }
  if (type === 'createCard') {
    const parentIds = Array.isArray(input.parentIds)
      ? input.parentIds.filter((id): id is string => typeof id === 'string')
      : [];
    return { kind: 'create', parentIds };
  }
  if (type === 'createCardGraph' && Array.isArray(input.nodes)) {
    const nodes = input.nodes.flatMap((node) => {
      if (node === null || typeof node !== 'object') {
        return [];
      }
      const record = node as { tempId?: unknown; parentTempIds?: unknown };
      if (typeof record.tempId !== 'string') {
        return [];
      }
      const parentTempIds = Array.isArray(record.parentTempIds)
        ? record.parentTempIds.filter((id): id is string => typeof id === 'string')
        : [];
      return [{ tempId: record.tempId, parentTempIds }];
    });
    return { kind: 'graph', nodes };
  }
  if (type === 'linkCardParent' || type === 'unlinkCardParent') {
    return {
      kind: 'link',
      parentId: typeof input.parentId === 'string' ? input.parentId : '',
    };
  }
  return { kind: 'other' };
}

function assertObservedRepair(board: BoardState, observed: unknown): void {
  if (!Array.isArray(observed) || observed.length === 0) {
    throw new Error('Repair proposal is stale');
  }
  for (const row of observed) {
    if (row === null || typeof row !== 'object') {
      throw new Error('Repair proposal is stale');
    }
    const snapshot = row as { cardId?: unknown; columnId?: unknown; parentIds?: unknown };
    if (typeof snapshot.cardId !== 'string' || typeof snapshot.columnId !== 'string') {
      throw new Error('Repair proposal is stale');
    }
    const card = board.tasks.find((task) => task.id === snapshot.cardId);
    if (card === undefined || card.columnId !== snapshot.columnId) {
      throw new Error('Repair proposal is stale');
    }
    const expected = Array.isArray(snapshot.parentIds)
      ? snapshot.parentIds.filter((id): id is string => typeof id === 'string')
      : [];
    const actual = [...(card.parentIds ?? [])];
    if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
      throw new Error('Repair proposal is stale');
    }
  }
}

function wireCommand(
  type: ApplyType,
  input: Record<string, unknown>,
  nowIso: string,
  newId: () => string,
  originSessionId?: string,
): BoardCommand {
  switch (type) {
    case 'createCard': {
      const rawKey = input.idempotencyKey;
      const trimmedKey =
        typeof rawKey === 'string' && rawKey.trim() !== '' ? rawKey.trim() : undefined;
      return {
        type,
        input: {
          id: newId(),
          title: input.title as string,
          columnId: input.columnId as ColumnId,
          nowIso,
          ...(trimmedKey === undefined ? {} : { idempotencyKey: trimmedKey }),
          ...('tenant' in input ? { tenant: input.tenant as string | null } : {}),
          ...(Array.isArray(input.parentIds)
            ? { parentIds: input.parentIds as readonly string[] }
            : {}),
          ...('skills' in input ? { skills: input.skills as readonly string[] | null } : {}),
          ...('model' in input ? { model: input.model as string | null } : {}),
          ...('modelProvider' in input
            ? { modelProvider: input.modelProvider as string | null }
            : {}),
          ...('goal' in input ? { goal: input.goal as boolean | null } : {}),
          ...('goalMoveLimit' in input
            ? { goalMoveLimit: input.goalMoveLimit as number | null }
            : {}),
          ...readCreateCardAgentFields(input),
          ...(originSessionId === undefined ? {} : { originSessionId }),
        },
      };
    }
    case 'createCardGraph': {
      const wired = readGraphWire(input);
      const ids = wired.nodes.map((node) => ({ tempId: node.tempId, cardId: newId() }));
      return {
        type,
        input: {
          nodes: wired.nodes,
          ids,
          nowIso,
          ...(wired.idempotencyKey === undefined ? {} : { idempotencyKey: wired.idempotencyKey }),
          ...(originSessionId === undefined ? {} : { originSessionId }),
        },
      };
    }
    case 'editCardFields':
      return {
        type,
        input: { ...readEditCardFieldsWire(input), nowIso },
      };
    case 'updateCard':
      return {
        type,
        input: {
          id: input.id as string,
          title: input.title as string,
          description: input.description as string,
          priorityText: input.priorityText as string,
          nowIso,
          ...('tenant' in input ? { tenant: input.tenant as string | null } : {}),
          ...('skills' in input ? { skills: input.skills as readonly string[] | null } : {}),
          ...('model' in input ? { model: input.model as string | null } : {}),
          ...('modelProvider' in input
            ? { modelProvider: input.modelProvider as string | null }
            : {}),
          ...('goal' in input ? { goal: input.goal as boolean | null } : {}),
          ...('goalMoveLimit' in input
            ? { goalMoveLimit: input.goalMoveLimit as number | null }
            : {}),
          ...('prCompletionContract' in input
            ? { prCompletionContract: input.prCompletionContract as string | null }
            : {}),
        },
      };
    case 'moveCard':
      return {
        type,
        input: { id: input.id as string, columnId: input.columnId as ColumnId, nowIso },
      };
    case 'leaveTriageToTodo':
      return {
        type,
        input: { id: input.id as string, nowIso },
      };
    case 'addComment':
      return { type, input: { id: input.id as string, text: input.text as string, nowIso } };
    case 'addAgentComment':
      return {
        type,
        input: {
          id: input.id as string,
          author: input.author as string,
          text: input.text as string,
          nowIso,
        },
      };
    case 'setUserLabel':
      return { type, input: { label: input.label as string, nowIso } };
    case 'setCardAssignee':
      return {
        type,
        input: { id: input.id as string, projectId: input.projectId as string, nowIso },
      };
    case 'clearCardAssignee':
      return { type, input: { id: input.id as string, nowIso } };
    case 'startCardSession':
      return {
        type,
        input: {
          id: input.id as string,
          projectId: input.projectId as string,
          sessionId: input.sessionId as string,
          nowIso,
          ...(typeof input.directory === 'string' ? { directory: input.directory } : {}),
        },
      };
    case 'linkCardParent':
      return {
        type,
        input: { childId: input.childId as string, parentId: input.parentId as string, nowIso },
      };
    case 'unlinkCardParent':
      return {
        type,
        input: { childId: input.childId as string, parentId: input.parentId as string, nowIso },
      };
    case 'setBoardFilters':
      return { type, input: input as SetBoardFiltersInput };
    case 'completeCard':
      return {
        type,
        input: {
          id: input.id as string,
          summary: input.summary as string,
          nowIso,
          ...(hasKey(input, 'handoff') ? { handoff: input.handoff as CompletionHandoff } : {}),
        },
      };
    case 'heartbeatCard': {
      if (hasKey(input, 'note') && typeof input.note !== 'string') {
        throw new Error('Invalid apply wire');
      }
      const note = typeof input.note === 'string' ? input.note.trim() : '';
      return {
        type,
        input: {
          id: input.id as string,
          nowIso,
          ...(note === '' ? {} : { note }),
        },
      };
    }
    case 'requestReview':
      return {
        type,
        input: { id: input.id as string, summary: input.summary as string, nowIso },
      };
    case 'approveReview':
      return {
        type,
        input: {
          id: input.id as string,
          nowIso,
          ...(hasKey(input, 'summary') ? { summary: input.summary as string } : {}),
        },
      };
    case 'rejectReview':
      return {
        type,
        input: {
          id: input.id as string,
          columnId: input.columnId as 'triage' | 'todo' | 'ready',
          reason: input.reason as string,
          nowIso,
        },
      };
    case 'blockCard':
      return {
        type,
        input: {
          id: input.id as string,
          reason: input.reason as string,
          nowIso,
          ...(hasKey(input, 'blockType') ? { blockType: input.blockType as never } : {}),
        },
      };
    case 'requestTriage':
      return {
        type,
        input: {
          id: input.id as string,
          reason: input.reason as string,
          nowIso,
        },
      };
    case 'unblockCard':
      return { type, input: { id: input.id as string, nowIso } };
    case 'resolveBlockedCard':
      return {
        type,
        input: {
          id: input.id as string,
          decision: input.decision as string,
          nowIso,
          ...(hasKey(input, 'assigneeProjectId')
            ? { assigneeProjectId: input.assigneeProjectId as string | null }
            : {}),
        },
      };
    case 'setBoardDispatcherSettings':
      return {
        type,
        input: {
          nowIso,
          ...(hasKey(input, 'maxConcurrentRunning')
            ? { maxConcurrentRunning: input.maxConcurrentRunning as number | null }
            : {}),
          ...(hasKey(input, 'maxConcurrentRunningPerProject')
            ? {
                maxConcurrentRunningPerProject: input.maxConcurrentRunningPerProject as
                  | number
                  | null,
              }
            : {}),
          ...(hasKey(input, 'dispatchFailureLimit')
            ? { dispatchFailureLimit: input.dispatchFailureLimit as number | null }
            : {}),
          ...(hasKey(input, 'waitingInputPollSeconds')
            ? { waitingInputPollSeconds: input.waitingInputPollSeconds as number | null }
            : {}),
          ...(hasKey(input, 'idleTicksBeforeReview')
            ? { idleTicksBeforeReview: input.idleTicksBeforeReview as number | null }
            : {}),
          ...(hasKey(input, 'hostCallTimeoutMs')
            ? { hostCallTimeoutMs: input.hostCallTimeoutMs as number | null }
            : {}),
          ...(hasKey(input, 'nudgeMaxAttempts')
            ? { nudgeMaxAttempts: input.nudgeMaxAttempts as number | null }
            : {}),
          ...(hasKey(input, 'defaultProjectId')
            ? { defaultProjectId: input.defaultProjectId as string | null }
            : {}),
          ...(hasKey(input, 'reviewPolicy')
            ? {
                reviewPolicy: input.reviewPolicy as
                  | 'human'
                  | 'auto-approve'
                  | 'agent-review'
                  | null,
              }
            : {}),
          ...(hasKey(input, 'agentAskPolicy')
            ? {
                agentAskPolicy: input.agentAskPolicy as 'stop' | 'auto-answer' | null,
              }
            : {}),
          ...(hasKey(input, 'agentPermissionDecision')
            ? {
                agentPermissionDecision: input.agentPermissionDecision as 'allow' | 'deny' | null,
              }
            : {}),
          ...(hasKey(input, 'agentQuestionMessage')
            ? { agentQuestionMessage: input.agentQuestionMessage as string | null }
            : {}),
        },
      };
    case 'applyAutonomyProfile':
      return { type, input: { nowIso } };
    case 'setCardSchedule':
      return {
        type,
        input: {
          id: input.id as string,
          scheduledAtIso: input.scheduledAtIso as string | null,
          nowIso,
        },
      };
    case 'deleteCard':
      return { type, input: { id: input.id as string, nowIso } };
    case 'deleteCards': {
      const uniqueIds: string[] = [];
      const seen = new Set<string>();
      for (const id of input.ids as readonly string[]) {
        if (seen.has(id)) {
          continue;
        }
        seen.add(id);
        uniqueIds.push(id);
      }
      return { type, input: { ids: uniqueIds, nowIso } };
    }
    case 'setMaxAttachmentBytes':
      return {
        type,
        input: {
          maxAttachmentBytes: input.maxAttachmentBytes as number | null,
          nowIso,
        },
      };
    case 'removeCardAttachment':
      return {
        type,
        input: {
          id: input.id as string,
          attachmentId: input.attachmentId as string,
          nowIso,
        },
      };
    case 'recordGoalJudgePending':
    case 'clearGoalJudgePending':
      return {
        type,
        input: { cardId: input.cardId as string, nowIso },
      };
    case 'applyGoalJudge':
      return {
        type,
        input: {
          cardId: input.cardId as string,
          verdict: input.verdict as 'match' | 'continue' | 'unreachable',
          reason: input.reason as string,
          replyText: input.replyText as string,
          replyHash: sha256HexLower(input.replyText as string),
          nowIso,
        },
      };
    case 'retryGoalContinue':
      return {
        type,
        input: {
          cardId: input.cardId as string,
          replyText: input.replyText as string,
          replyHash: sha256HexLower(input.replyText as string),
          nowIso,
        },
      };
  }
  throw new Error('Unknown command type');
}

function isGoalApplyType(type: ApplyType): boolean {
  return (
    type === 'applyGoalJudge' ||
    type === 'recordGoalJudgePending' ||
    type === 'retryGoalContinue' ||
    type === 'clearGoalJudgePending' ||
    type === 'judgeGoalVerdict'
  );
}

function validGoalApplyWire(type: ApplyType, input: Record<string, unknown>): boolean {
  const keys = Object.keys(input);
  if (type === 'recordGoalJudgePending' || type === 'clearGoalJudgePending') {
    return (
      keys.length === 1 &&
      keys[0] === 'cardId' &&
      typeof input.cardId === 'string' &&
      input.cardId.trim() !== ''
    );
  }
  if (type === 'retryGoalContinue') {
    return (
      keys.length === 2 &&
      keys.includes('cardId') &&
      keys.includes('replyText') &&
      typeof input.cardId === 'string' &&
      input.cardId.trim() !== '' &&
      typeof input.replyText === 'string'
    );
  }
  if (type === 'judgeGoalVerdict') {
    return (
      keys.length === 3 &&
      keys.every((key) => key === 'cardId' || key === 'verdict' || key === 'reason') &&
      typeof input.cardId === 'string' &&
      input.cardId.trim() !== '' &&
      (input.verdict === 'match' ||
        input.verdict === 'continue' ||
        input.verdict === 'unreachable') &&
      typeof input.reason === 'string' &&
      input.reason.trim() !== ''
    );
  }
  return (
    keys.length === 4 &&
    keys.every((key) => ['cardId', 'verdict', 'reason', 'replyText'].includes(key)) &&
    typeof input.cardId === 'string' &&
    input.cardId.trim() !== '' &&
    (input.verdict === 'match' ||
      input.verdict === 'continue' ||
      input.verdict === 'unreachable') &&
    typeof input.reason === 'string' &&
    typeof input.replyText === 'string'
  );
}

export function createServiceApp(options: ServiceAppOptions): ServiceApp {
  const documentPath = `${options.dataDir}/${BOARD_DOCUMENT_NAME}`;
  const { readFile, writeFile, renameFile } = options;
  const nudgeAttempts = new Map<string, number>();
  const idleCardKeys = new Set<string>();
  let projectCatalog: ProjectCatalogSnapshot = { status: 'unpublished' };
  const binaryStore = new Map<string, Uint8Array>();
  const readBytes =
    options.readBytes ??
    (async (filePath: string) => {
      const found = binaryStore.get(filePath);
      return found === undefined ? undefined : found;
    });
  const writeBytes =
    options.writeBytes ??
    (async (filePath: string, data: Uint8Array) => {
      binaryStore.set(filePath, data);
    });
  const unlinkFile =
    options.unlinkFile ??
    (async (filePath: string) => {
      binaryStore.delete(filePath);
    });
  const listAttachmentBasenames =
    options.listAttachmentBasenames ??
    (async () =>
      [...binaryStore.keys()]
        .map((filePath) => filePath.replace(/\\/g, '/').split('/').pop() ?? '')
        .filter(isSafeAttachmentBasename));
  let tail: Promise<unknown> = Promise.resolve();
  let passesTail: Promise<void> = Promise.resolve();
  const pendingPasses = new Map<string, DispatcherPassMode>();
  const inFlightClaimIds = new Set<string>();

  function collectAttachmentRefs(catalog: BoardCatalog): Set<string> {
    const ids = new Set<string>();
    for (const entry of catalog.boards) {
      for (const task of entry.board.tasks) {
        for (const item of task.attachments ?? []) {
          ids.add(item.id);
        }
      }
    }
    return ids;
  }

  async function gcAttachments(
    catalog: BoardCatalog,
    candidates: readonly CardAttachment[],
  ): Promise<string | undefined> {
    const remaining = collectAttachmentRefs(catalog);
    let warning: string | undefined;
    for (const item of candidates) {
      if (remaining.has(item.id)) {
        continue;
      }
      if (item.relativePath !== `attachments/${item.id}`) {
        warning = `Attachment path mismatch for ${item.id}`;
        continue;
      }
      let absolutePath: string;
      try {
        absolutePath = attachmentFilePath(options.dataDir, item.id);
      } catch (reason) {
        warning = messageOf(reason);
        continue;
      }
      try {
        const existing = await readBytes(absolutePath);
        if (existing === undefined) {
          continue;
        }
        await unlinkFile(absolutePath);
      } catch (reason) {
        warning = messageOf(reason);
      }
    }
    return warning;
  }

  async function orphanGcPass(catalog: BoardCatalog): Promise<void> {
    const remaining = collectAttachmentRefs(catalog);
    let names: readonly string[];
    try {
      names = await listAttachmentBasenames();
    } catch {
      return;
    }
    for (const name of names) {
      if (!isSafeAttachmentBasename(name) || remaining.has(name)) {
        continue;
      }
      try {
        const absolutePath = attachmentFilePath(options.dataDir, name);
        await unlinkFile(absolutePath);
      } catch {
        // best-effort startup orphan GC
      }
    }
  }

  async function hostCall<T>(timeoutMs: number | undefined, run: () => Promise<T>): Promise<T> {
    if (timeoutMs === undefined) {
      return run();
    }
    const race = options.raceHostCall;
    if (race === undefined) {
      throw new Error('Host call timeout is unavailable');
    }
    return race(timeoutMs, run);
  }

  async function bestEffortStop(
    sessionId: string,
    timeoutMs: number | undefined,
    label: string,
  ): Promise<void> {
    const control = options.sessionControl;
    if (control === undefined) {
      console.error(`sessions.stop unavailable ${label}`);
      return;
    }
    try {
      await hostCall(timeoutMs, () => control.stop(sessionId));
    } catch (reason) {
      console.error(`sessions.stop failed ${label}`, messageOf(reason));
    }
  }

  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = tail.then(operation);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function emitBoardChanged(): Promise<void> {
    try {
      await options.emit(CHANGE_TOPIC, { at: options.nowIso() });
    } catch (reason) {
      console.error('board-changed emit failed', messageOf(reason));
    }
  }

  async function writeBoardEntry(
    slug: string,
    board: BoardState,
    events: readonly BoardEvent[],
  ): Promise<void> {
    const catalog = await openCatalog();
    if (catalog === undefined) {
      return;
    }
    const nextCatalog: BoardCatalog = {
      boards: catalog.boards.map((entry) =>
        entry.slug === slug ? { ...entry, board, events: [...events] } : entry,
      ),
    };
    await writeDocument(nextCatalog, false);
    await emitBoardChanged();
  }

  async function executeDispatcherPass(slug: string): Promise<void> {
    const modeToRun = pendingPasses.get(slug);
    pendingPasses.delete(slug);
    if (modeToRun === undefined) {
      return;
    }

    if (options.startServiceSession === undefined) {
      return;
    }

    const skipCardIds = new Set<string>();
    const startServiceSession = options.startServiceSession;
    for (;;) {
      const prepared = await enqueue(async (): Promise<PreparedClaim | undefined> => {
        const catalog = await openCatalog();
        if (catalog === undefined) {
          return undefined;
        }
        const entry = catalog.boards.find(
          (board) => board.slug === slug && board.archived !== true,
        );
        if (entry === undefined) {
          return undefined;
        }
        const reclaimed = reclaimNoSessionOrphans({
          board: entry.board,
          events: entry.events,
          nowIso: options.nowIso(),
          skipCardIds: new Set([...skipCardIds, ...inFlightClaimIds]),
        });
        for (const parkedId of reclaimed.parkedIds) {
          skipCardIds.add(parkedId);
        }
        const baseBoard = reclaimed.board;
        const baseEvents = reclaimed.events;
        const next = prepareNextClaim({
          board: baseBoard,
          events: baseEvents,
          nowIso: options.nowIso(),
          skipCardIds,
          boardSlug: slug,
        });
        if (reclaimed.mutated || next.mutated) {
          await writeBoardEntry(slug, next.board, next.events);
        }
        return next.prepared;
      });
      if (prepared === undefined) {
        break;
      }
      skipCardIds.add(prepared.cardId);
      inFlightClaimIds.add(prepared.cardId);

      let started: { readonly sessionId: string; readonly directory: string | null };
      try {
        try {
          started = await hostCall(prepared.hostCallTimeoutMs, () =>
            startServiceSession({
              prompt: prepared.prompt,
              projectId: prepared.projectId,
              title: prepared.title,
              ...(prepared.model === undefined ? {} : { model: prepared.model }),
              ...(prepared.directory === undefined ? {} : { directory: prepared.directory }),
            }),
          );
        } catch (reason) {
          await enqueue(async () => {
            const catalog = await openCatalog();
            if (catalog === undefined) {
              return;
            }
            const entry = catalog.boards.find(
              (board) => board.slug === slug && board.archived !== true,
            );
            if (entry === undefined) {
              return;
            }
            const failed = applyHostStartFailure(
              entry.board,
              entry.events,
              prepared.cardId,
              reason,
              options.nowIso(),
            );
            if (failed.mutated) {
              await writeBoardEntry(slug, failed.board, failed.events);
            }
          });
          continue;
        }

        let raceSkipped = false;
        await enqueue(async () => {
          const catalog = await openCatalog();
          if (catalog === undefined) {
            return;
          }
          const entry = catalog.boards.find(
            (board) => board.slug === slug && board.archived !== true,
          );
          if (entry === undefined) {
            return;
          }
          const committed = commitClaimAfterStart({
            board: entry.board,
            events: entry.events,
            prepared,
            started,
            nowIso: options.nowIso(),
          });
          raceSkipped = committed.raceSkipped;
          if (committed.mutated) {
            await writeBoardEntry(slug, committed.board, committed.events);
          }
        });
        if (raceSkipped) {
          await bestEffortStop(
            started.sessionId,
            prepared.hostCallTimeoutMs,
            'after dispatcher race skip',
          );
        }
      } finally {
        inFlightClaimIds.delete(prepared.cardId);
      }
    }
  }

  function schedulePass(slug: string, mode: DispatcherPassMode): void {
    pendingPasses.set(slug, coalesceDispatcherMode(pendingPasses.get(slug), mode));
    passesTail = passesTail.then(() =>
      executeDispatcherPass(slug).catch((reason) => {
        console.error('Dispatcher pass failed', reason);
      }),
    );
  }

  let deliveringOrigin = false;

  async function persistCatalog(catalog: BoardCatalog, exclusive: boolean): Promise<void> {
    const payload = JSON.stringify(serializeBoardCatalog(catalog));
    const tempPath = `${documentPath}.tmp`;
    if (exclusive) {
      const existing = await readFile(documentPath);
      if (existing !== undefined) {
        const error = new Error('exists') as Error & { code: string };
        error.code = 'EEXIST';
        throw error;
      }
    }
    await writeFile(tempPath, payload, false);
    await renameFile(tempPath, documentPath);
    options.onCatalogWritten?.();
  }

  async function writeDocument(catalog: BoardCatalog, exclusive: boolean): Promise<BoardCatalog> {
    const control = options.sessionControl;
    if (control === undefined || deliveringOrigin) {
      await persistCatalog(catalog, exclusive);
      return catalog;
    }
    const planned = planOriginCatalog(catalog, options.dataDir);
    const saving = planned.turns.length === 0 ? catalog : planned.catalog;
    deliveringOrigin = true;
    try {
      await persistCatalog(saving, exclusive);
      for (const turn of planned.turns) {
        try {
          await control.send(turn.sessionId, turn.prompt);
        } catch (reason) {
          console.error('Origin delivery failed', reason);
        }
      }
      return saving;
    } finally {
      deliveringOrigin = false;
    }
  }

  let startupOrphanDone = false;

  async function openCatalog(): Promise<BoardCatalog | undefined> {
    const raw = await readFile(documentPath);
    if (raw === undefined) return undefined;
    const parsed = JSON.parse(raw) as unknown;
    let catalog: BoardCatalog;
    if (
      isRecord(parsed) &&
      !hasKey(parsed, 'boards') &&
      hasKey(parsed, 'board') &&
      hasKey(parsed, 'events')
    ) {
      catalog = wrapLegacyDocument(
        deserializeBoardState(parsed.board as never),
        deserializeEventLog({ events: parsed.events } as never, { upgradeMissingSeq: true }),
      );
      await writeDocument(catalog, false);
      await emitBoardChanged();
    } else {
      const needsSeqUpgrade = catalogNeedsSeqUpgrade(parsed);
      catalog = deserializeBoardCatalog(parsed as never);
      if (needsSeqUpgrade) {
        await writeDocument(catalog, false);
        await emitBoardChanged();
      }
    }
    if (!startupOrphanDone) {
      startupOrphanDone = true;
      await orphanGcPass(catalog);
    }
    if (options.sessionControl !== undefined) {
      const latest = await readFile(documentPath);
      if (latest !== undefined) {
        const parsed = JSON.parse(latest) as unknown;
        if (isRecord(parsed) && hasKey(parsed, 'boards')) {
          catalog = deserializeBoardCatalog(parsed as never);
        }
      }
      const planned = planOriginCatalog(catalog, options.dataDir);
      if (planned.turns.length > 0) {
        catalog = await writeDocument(catalog, false);
      }
    }
    return catalog;
  }

  function lastContinueReason(events: readonly BoardEvent[], cardId: string): string {
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index];
      if (
        event?.kind === 'card.goal_judged' &&
        event.cardId === cardId &&
        event.verdict === 'continue'
      ) {
        return event.reason;
      }
    }
    throw new Error('Goal continue reason is unavailable');
  }

  async function persistGoalContinueFailure(
    boardSlug: string,
    cardId: string,
    replyHash: string,
  ): Promise<ServiceResponse> {
    return enqueue(async () => {
      const catalog = await openCatalog();
      if (catalog === undefined) {
        return errorResponse(404, MISSING_DOCUMENT);
      }
      const target = requireActiveBoardEntry(catalog, boardSlug);
      const card = target.board.tasks.find((task) => task.id === cardId);
      if (card === undefined) {
        return errorResponse(404, `Card not found: ${cardId}`);
      }
      if (card.goalLastJudgedReplyHash !== replyHash) {
        return response(200, boardDocumentResponse(target));
      }
      const { goalLastJudgedReplyHash: _lastHash, ...withoutLastHash } = card;
      const nextCard = {
        ...withoutLastHash,
        goalContinueFailedReplyHash: replyHash,
        updatedAtIso: options.nowIso(),
      };
      const nextBoard: BoardState = {
        ...target.board,
        tasks: target.board.tasks.map((task) => (task.id === cardId ? nextCard : task)),
      };
      const stamped = stampEventSeqs(target.events.length, [
        {
          kind: 'card.goal_continue_failed',
          cardId,
          replyHash,
          timestamp: options.nowIso(),
        },
      ]);
      const nextEvents = [...target.events, ...stamped];
      const nextCatalog: BoardCatalog = {
        boards: catalog.boards.map((entry) =>
          entry.slug === boardSlug ? { ...entry, board: nextBoard, events: nextEvents } : entry,
        ),
      };
      await writeDocument(nextCatalog, false);
      await emitBoardChanged();
      return response(
        200,
        boardDocumentResponse({ ...target, board: nextBoard, events: nextEvents }),
      );
    });
  }

  async function persistGoalContinueSuccess(
    boardSlug: string,
    cardId: string,
    replyHash: string,
  ): Promise<ServiceResponse> {
    return enqueue(async () => {
      const catalog = await openCatalog();
      if (catalog === undefined) {
        return errorResponse(404, MISSING_DOCUMENT);
      }
      const target = requireActiveBoardEntry(catalog, boardSlug);
      const card = target.board.tasks.find((task) => task.id === cardId);
      if (card === undefined) {
        return errorResponse(404, `Card not found: ${cardId}`);
      }
      if (
        card.goalLastJudgedReplyHash !== replyHash ||
        card.goalContinueFailedReplyHash === undefined
      ) {
        return response(200, boardDocumentResponse(target));
      }
      const { goalContinueFailedReplyHash: _failedHash, ...withoutFailedHash } = card;
      const nextCard = { ...withoutFailedHash, updatedAtIso: options.nowIso() };
      const nextBoard: BoardState = {
        ...target.board,
        tasks: target.board.tasks.map((task) => (task.id === cardId ? nextCard : task)),
      };
      const nextCatalog: BoardCatalog = {
        boards: catalog.boards.map((entry) =>
          entry.slug === boardSlug ? { ...entry, board: nextBoard } : entry,
        ),
      };
      await writeDocument(nextCatalog, false);
      await emitBoardChanged();
      return response(200, boardDocumentResponse({ ...target, board: nextBoard }));
    });
  }

  async function applyGoalCommand(
    boardSlug: string,
    type: ApplyType,
    input: Record<string, unknown>,
  ): Promise<ServiceResponse> {
    const reserved = await enqueue(async () => {
      const current = await openCatalog();
      if (current === undefined) {
        return { response: errorResponse(404, MISSING_DOCUMENT), send: undefined };
      }
      const target = requireActiveBoardEntry(current, boardSlug);
      const before = target.board;
      const nowIso = options.nowIso();
      let commandType = type;
      let commandInput = input;
      const cardBefore = before.tasks.find((task) => task.id === input.cardId);
      if (type === 'judgeGoalVerdict') {
        if (
          cardBefore?.goalPendingReply === undefined ||
          cardBefore.goalPendingReply.trim() === ''
        ) {
          throw new Error('Goal reply is required');
        }
        commandType = 'applyGoalJudge';
        commandInput = {
          cardId: input.cardId,
          verdict: input.verdict,
          reason: input.reason,
          replyText: cardBefore.goalPendingReply,
        };
      }
      let outcome = applyBoardCommand(
        before,
        wireCommand(commandType, commandInput, nowIso, options.newId),
        target.events.length,
      );
      const judgedEvent = outcome.events.some((event) => event.kind === 'card.goal_judged');
      const judgedMatch =
        commandType === 'applyGoalJudge' &&
        commandInput.verdict === 'match' &&
        outcome.events.some(
          (event) => event.kind === 'card.goal_judged' && event.verdict === 'match',
        );
      if (type === 'judgeGoalVerdict' && judgedEvent && !judgedMatch) {
        outcome = {
          ...outcome,
          board: clearGoalJudgeLease(outcome.board, { id: input.cardId as string, nowIso }),
        };
      }
      if (judgedMatch && type === 'judgeGoalVerdict') {
        const card = outcome.board.tasks.find((task) => task.id === input.cardId);
        const pr = card !== undefined && cardHasPrGate(card);
        const reason = commandInput.reason as string;
        if (resolveReviewPolicy(outcome.board) === 'auto-approve' && !pr) {
          const step = applyBoardCommand(
            outcome.board,
            {
              type: 'completeCard',
              input: { id: input.cardId as string, summary: reason, nowIso },
            },
            target.events.length + outcome.events.length,
          );
          outcome = { board: step.board, events: [...outcome.events, ...step.events] };
        } else {
          const step = applyBoardCommand(
            outcome.board,
            {
              type: 'requestReview',
              input: { id: input.cardId as string, summary: reason, nowIso },
            },
            target.events.length + outcome.events.length,
          );
          const approved = withAutoApprove(
            step.board,
            [...outcome.events, ...step.events],
            input.cardId as string,
            nowIso,
            target.events.length + outcome.events.length + step.events.length,
          );
          outcome = { board: approved.board, events: approved.events };
        }
      }
      const nextEvents = [...target.events, ...outcome.events];
      const nextCatalog: BoardCatalog = {
        boards: current.boards.map((entry) =>
          entry.slug === boardSlug ? { ...entry, board: outcome.board, events: nextEvents } : entry,
        ),
      };
      await writeDocument(nextCatalog, false);
      await emitBoardChanged();
      const wake = wakeModeAfterApply(commandType, before, outcome.board);
      if (wake !== undefined || (type === 'judgeGoalVerdict' && judgedMatch)) {
        schedulePass(boardSlug, 'claim');
      }
      const after = outcome.board.tasks.find((task) => task.id === (input.cardId as string));
      const shouldSend =
        after !== undefined &&
        after.columnId === 'running' &&
        after.assigneeSessionId !== undefined &&
        (type === 'retryGoalContinue' ||
          (commandType === 'applyGoalJudge' &&
            commandInput.verdict === 'continue' &&
            outcome.events.some(
              (event) => event.kind === 'card.goal_judged' && event.verdict === 'continue',
            )));
      const send =
        shouldSend && after !== undefined && after.assigneeSessionId !== undefined
          ? {
              cardId: after.id,
              sessionId: after.assigneeSessionId,
              replyHash:
                type === 'retryGoalContinue' || commandType === 'applyGoalJudge'
                  ? sha256HexLower(commandInput.replyText as string)
                  : '',
              prompt: buildGoalContinuePrompt(
                after,
                type === 'retryGoalContinue'
                  ? lastContinueReason(nextEvents, after.id)
                  : (commandInput.reason as string),
              ),
              ...(before.hostCallTimeoutMs === undefined
                ? {}
                : { timeoutMs: before.hostCallTimeoutMs }),
            }
          : undefined;
      const stops: string[] = [];
      if (
        type === 'judgeGoalVerdict' &&
        judgedEvent &&
        cardBefore?.goalJudgeSessionId !== undefined
      ) {
        stops.push(cardBefore.goalJudgeSessionId);
      }
      if (judgedMatch && cardBefore?.assigneeSessionId !== undefined) {
        stops.push(cardBefore.assigneeSessionId);
      }
      return {
        response: response(
          200,
          boardDocumentResponse({ ...target, board: outcome.board, events: nextEvents }),
        ),
        send,
        stops,
        timeoutMs: before.hostCallTimeoutMs,
      };
    });

    for (const sessionId of reserved.stops ?? []) {
      await bestEffortStop(sessionId, reserved.timeoutMs, 'after goal verdict');
    }
    const pendingSend = reserved.send;
    if (pendingSend === undefined) {
      return reserved.response;
    }
    try {
      const control = options.sessionControl;
      if (control === undefined) {
        throw new Error('Session control is unavailable');
      }
      await hostCall(pendingSend.timeoutMs, () =>
        control.send(pendingSend.sessionId, pendingSend.prompt),
      );
    } catch {
      return persistGoalContinueFailure(boardSlug, pendingSend.cardId, pendingSend.replyHash);
    }
    return persistGoalContinueSuccess(boardSlug, pendingSend.cardId, pendingSend.replyHash);
  }

  type SessionHostFollowUp =
    | { readonly kind: 'none' }
    | {
        readonly kind: 'nudge';
        readonly sessionId: string;
        readonly text: string;
        readonly timeoutMs?: number;
      }
    | {
        readonly kind: 'stop';
        readonly sessionId: string;
        readonly timeoutMs?: number;
      };

  function noneFollowUp(): SessionHostFollowUp {
    return { kind: 'none' };
  }

  async function autoAnswerOrReason(
    event: GuestSessionEventRequest,
    board: BoardState,
  ): Promise<string> {
    const decision = board.agentPermissionDecision;
    const message = board.agentQuestionMessage;
    const control = options.sessionControl;
    const sessionId = event.event.session.id;
    if (event.event.type === 'permission-asked') {
      const requestId = event.event.permission?.requestId;
      if (requestId === undefined || requestId.trim() === '') {
        return 'Auto-answer has no permission request id';
      }
      if (
        control?.answerPermission === undefined ||
        (decision !== 'allow' && decision !== 'deny') ||
        message === undefined ||
        message.trim() === ''
      ) {
        return 'Auto-answer failed: Session answers are unavailable';
      }
      try {
        await control.answerPermission(sessionId, requestId, decision, message);
        return 'ok';
      } catch (reason) {
        return `Auto-answer failed: ${messageOf(reason)}`;
      }
    }
    const question = event.event.question;
    if (question === undefined || question.kind !== 'form' || question.id.trim() === '') {
      return 'Auto-answer cannot answer this question';
    }
    if (
      control?.answerForm === undefined ||
      (decision !== 'allow' && decision !== 'deny') ||
      message === undefined ||
      message.trim() === ''
    ) {
      return 'Auto-answer failed: Session answers are unavailable';
    }
    try {
      await control.answerForm(sessionId, question.id, message);
      return 'ok';
    } catch (reason) {
      return `Auto-answer failed: ${messageOf(reason)}`;
    }
  }

  function stopFollowUp(sessionId: string, timeoutMs: number | undefined): SessionHostFollowUp {
    if (timeoutMs === undefined) {
      return { kind: 'stop', sessionId };
    }
    return { kind: 'stop', sessionId, timeoutMs };
  }

  // Reserves one stop or recovery nudge for this open attempt. Unset budget skips the loop.
  function nudgeFollowUp(
    slug: string,
    board: BoardState,
    card: TaskCard,
    eventType: string,
    plan: SessionEventPlan,
  ): Extract<SessionHostFollowUp, { kind: 'nudge' }> | undefined {
    const sessionId = card.assigneeSessionId;
    const budget = board.nudgeMaxAttempts;
    if (options.sessionControl === undefined || sessionId === undefined || budget === undefined) {
      return undefined;
    }
    const kind =
      eventType === 'turn-failed' && plan.kind === 'block' && plan.blockType !== 'capability'
        ? 'recovery'
        : eventType === 'turn-finished' && (plan.kind === 'review' || plan.kind === 'block')
          ? 'stop'
          : undefined;
    if (kind === undefined) {
      return undefined;
    }
    const openStarted = card.runAttempts?.find((attempt) => attempt.endedAtIso === undefined);
    const key = `${slug}\0${card.id}\0${openStarted?.startedAtIso ?? ''}\0${kind}`;
    const used = nudgeAttempts.get(key) ?? 0;
    if (used >= budget) {
      return undefined;
    }
    nudgeAttempts.set(key, used + 1);
    return {
      kind: 'nudge',
      sessionId,
      text: kind === 'stop' ? STOP_NUDGE_TEXT : RECOVERY_NUDGE_TEXT,
      ...(board.hostCallTimeoutMs === undefined ? {} : { timeoutMs: board.hostCallTimeoutMs }),
    };
  }

  async function deliverSessionFollowUp(followUp: SessionHostFollowUp): Promise<void> {
    if (followUp.kind === 'none') {
      return;
    }
    if (followUp.kind === 'stop') {
      await bestEffortStop(followUp.sessionId, followUp.timeoutMs, 'after leaving running');
      return;
    }
    const control = options.sessionControl;
    if (control === undefined) {
      console.error('nudge send unavailable');
      return;
    }
    try {
      await hostCall(followUp.timeoutMs, () => control.send(followUp.sessionId, followUp.text));
    } catch (reason) {
      console.error('nudge send failed', messageOf(reason));
    }
  }

  // Handles one host session event. Storage failures are logged and answered `{ ok: true }`
  // so the host does not mute later deliveries. Unparsable bodies stay HTTP 400.
  async function handleSessionEvent(body: unknown): Promise<ServiceResponse> {
    const event = parseSessionEvent(body);
    if (event === undefined) return errorResponse(400, 'Invalid session event');
    const ack = response(200, { ok: true });
    if (!isHandledEventType(event.event.type) || event.event.session.parentId !== null) {
      return ack;
    }
    try {
      const settled = await enqueue(async () => {
        const catalog = await openCatalog();
        if (catalog === undefined) return { response: ack, followUp: noneFollowUp() };
        const matches = findSessionCards(
          catalog,
          event.event.session.id,
          sessionEventScope(event.event.type),
        );
        const [match] = matches;
        if (match === undefined) return { response: ack, followUp: noneFollowUp() };
        if (matches.length > 1) {
          console.error(`Session event ${event.event.id}: session matches several running cards`);
          return { response: ack, followUp: noneFollowUp() };
        }
        if (
          match.card.goal === true &&
          match.card.assigneeSessionId === event.event.session.id &&
          match.card.goalJudgeSessionId !== event.event.session.id
        ) {
          if (event.event.type !== 'turn-finished') {
            return { response: ack, followUp: noneFollowUp() };
          }
          const content: unknown = event.content;
          const reply =
            isRecord(content) && typeof content.reply === 'string' ? content.reply : undefined;
          if (reply === undefined || reply.trim() === '') {
            return { response: ack, followUp: noneFollowUp() };
          }
          const marked = markGoalAwaitingJudge(match.entry.board, {
            cardId: match.card.id,
            reply,
            nowIso: options.nowIso(),
          });
          const nextCatalog: BoardCatalog = {
            boards: catalog.boards.map((entry) =>
              entry.slug === match.entry.slug ? { ...entry, board: marked } : entry,
            ),
          };
          await writeDocument(nextCatalog, false);
          await emitBoardChanged();
          schedulePass(match.entry.slug, 'claim');
          return { response: ack, followUp: noneFollowUp() };
        }
        if (
          match.card.columnId === 'review' &&
          match.card.assigneeSessionId === event.event.session.id
        ) {
          if (event.event.type !== 'turn-finished' && event.event.type !== 'turn-failed') {
            return { response: ack, followUp: noneFollowUp() };
          }
          const nowIso = options.nowIso();
          if (event.event.type === 'turn-finished') {
            const recorded = recordReviewTurnFinished(match.entry.board, {
              id: match.card.id,
              nowIso,
            });
            const nextCatalog: BoardCatalog = {
              boards: catalog.boards.map((entry) =>
                entry.slug === match.entry.slug ? { ...entry, board: recorded } : entry,
              ),
            };
            await writeDocument(nextCatalog, false);
            await emitBoardChanged();
            return { response: ack, followUp: noneFollowUp() };
          }
          const reason = 'Agent turn failed';
          const noted = noteDispatchFailure(
            match.entry.board,
            match.entry.events,
            match.card.id,
            reason,
            nowIso,
          );
          let board = noted.board;
          if (!noted.parked) {
            const current = board.tasks.find((task) => task.id === match.card.id);
            if (
              current !== undefined &&
              current.columnId === 'review' &&
              current.assigneeSessionId !== undefined
            ) {
              board = finishReviewAgentTurn(board, { id: match.card.id, nowIso });
            }
          }
          const nextCatalog: BoardCatalog = {
            boards: catalog.boards.map((entry) =>
              entry.slug === match.entry.slug
                ? { ...entry, board, events: [...noted.events] }
                : entry,
            ),
          };
          await writeDocument(nextCatalog, false);
          await emitBoardChanged();
          if (!noted.parked) {
            schedulePass(match.entry.slug, 'claim');
          }
          return {
            response: ack,
            followUp: stopFollowUp(event.event.session.id, match.entry.board.hostCallTimeoutMs),
          };
        }
        if (match.card.goalJudgeSessionId === event.event.session.id) {
          const nowIso = options.nowIso();
          const cleared = clearGoalJudgeLease(match.entry.board, { id: match.card.id, nowIso });
          const nextCatalog: BoardCatalog = {
            boards: catalog.boards.map((entry) =>
              entry.slug === match.entry.slug ? { ...entry, board: cleared } : entry,
            ),
          };
          await writeDocument(nextCatalog, false);
          await emitBoardChanged();
          schedulePass(match.entry.slug, 'claim');
          return {
            response: ack,
            followUp: stopFollowUp(event.event.session.id, match.entry.board.hostCallTimeoutMs),
          };
        }
        let moved:
          | { readonly type: string; readonly outcome: ReturnType<typeof applyBoardCommand> }
          | undefined;
        let followUp: SessionHostFollowUp = noneFollowUp();
        try {
          const plan = planSessionEvent(event, match.entry.board, match.card);
          if (plan.kind === 'ignore-logged') {
            console.error(plan.message);
          } else {
            const nudge = nudgeFollowUp(
              match.entry.slug,
              match.entry.board,
              match.card,
              event.event.type,
              plan,
            );
            if (nudge !== undefined) {
              return { response: ack, followUp: nudge };
            }
            if (plan.kind === 'triage-retry' || plan.kind === 'triage-settled') {
              let board = recordTriageAgentFailure(match.entry.board, {
                id: match.card.id,
                reason: plan.reason,
                nowIso: options.nowIso(),
                ...(plan.kind === 'triage-settled' ? { settle: true as const } : {}),
              });
              let failureEvents: BoardEvent[] = [];
              if (event.event.type === 'turn-failed') {
                const noted = noteDispatchFailure(
                  board,
                  match.entry.events,
                  match.card.id,
                  plan.reason,
                  options.nowIso(),
                );
                board = noted.board;
                failureEvents = [...noted.events.slice(match.entry.events.length)];
              }
              moved = {
                type: failureEvents.length > 0 ? 'blockCard' : 'recordTriageAgentFailure',
                outcome: { board, events: failureEvents },
              };
              if (match.card.assigneeSessionId !== undefined) {
                followUp = {
                  kind: 'stop',
                  sessionId: match.card.assigneeSessionId,
                  ...(match.entry.board.hostCallTimeoutMs === undefined
                    ? {}
                    : { timeoutMs: match.entry.board.hostCallTimeoutMs }),
                };
              }
            } else if (
              plan.kind === 'block' &&
              event.event.type === 'turn-failed' &&
              match.card.columnId === 'running' &&
              plan.blockType !== 'capability'
            ) {
              const nowIso = options.nowIso();
              const limit = match.entry.board.dispatchFailureLimit;
              const nextCount = (match.card.dispatchFailureCount ?? 0) + 1;
              const park = limit !== undefined && nextCount >= limit;
              const settled = park
                ? noteDispatchFailure(
                    match.entry.board,
                    match.entry.events,
                    match.card.id,
                    plan.reason,
                    nowIso,
                  )
                : limit === undefined
                  ? undefined
                  : reclaimRunningCard(
                      match.entry.board,
                      match.entry.events,
                      match.card.id,
                      plan.reason,
                      nowIso,
                    );
              if (settled === undefined) {
                const commands = commandsForPlan(plan, match.card, nowIso);
                let board = match.entry.board;
                const events: BoardEvent[] = [];
                for (const command of commands) {
                  const step = applyBoardCommand(
                    board,
                    command,
                    match.entry.events.length + events.length,
                  );
                  board = step.board;
                  events.push(...step.events);
                }
                const last = commands[commands.length - 1];
                if (last !== undefined) {
                  moved = { type: last.type, outcome: { board, events } };
                }
              } else {
                const prior = match.entry.events.length;
                moved = {
                  type: settled.parked ? 'blockCard' : 'reclaimOrphanRunning',
                  outcome: {
                    board: settled.board,
                    events: settled.events.slice(prior),
                  },
                };
              }
              if (match.card.assigneeSessionId !== undefined) {
                followUp = {
                  kind: 'stop',
                  sessionId: match.card.assigneeSessionId,
                  ...(match.entry.board.hostCallTimeoutMs === undefined
                    ? {}
                    : { timeoutMs: match.entry.board.hostCallTimeoutMs }),
                };
              }
            } else {
              if (
                plan.kind === 'await-input' &&
                match.entry.board.agentAskPolicy === 'auto-answer'
              ) {
                const answered = await autoAnswerOrReason(event, match.entry.board);
                if (answered === 'ok') {
                  return { response: ack, followUp: noneFollowUp() };
                }
                const nowIso = options.nowIso();
                const commands = [
                  ...commandsForPlan(plan, match.card, nowIso),
                  {
                    type: 'addAgentComment' as const,
                    input: {
                      id: match.card.id,
                      author: 'orchestrator',
                      text: answered,
                      nowIso,
                    },
                  },
                ];
                let board = match.entry.board;
                const events: BoardEvent[] = [];
                for (const command of commands) {
                  const step = applyBoardCommand(
                    board,
                    command,
                    match.entry.events.length + events.length,
                  );
                  board = step.board;
                  events.push(...step.events);
                }
                const last = commands[commands.length - 1];
                if (last !== undefined) {
                  moved = { type: last.type, outcome: { board, events } };
                }
                if (match.card.assigneeSessionId !== undefined) {
                  followUp = {
                    kind: 'stop',
                    sessionId: match.card.assigneeSessionId,
                    ...(match.entry.board.hostCallTimeoutMs === undefined
                      ? {}
                      : { timeoutMs: match.entry.board.hostCallTimeoutMs }),
                  };
                }
              } else {
                const commands = commandsForPlan(plan, match.card, options.nowIso());
                let board = match.entry.board;
                const events: BoardEvent[] = [];
                for (const command of commands) {
                  const step = applyBoardCommand(
                    board,
                    command,
                    match.entry.events.length + events.length,
                  );
                  board = step.board;
                  events.push(...step.events);
                }
                const last = commands[commands.length - 1];
                if (plan.kind === 'review' && last !== undefined) {
                  const approved = withAutoApprove(
                    board,
                    events,
                    match.card.id,
                    options.nowIso(),
                    match.entry.events.length + events.length,
                  );
                  board = approved.board;
                  events.splice(0, events.length, ...approved.events);
                }
                if (last !== undefined) {
                  moved = { type: last.type, outcome: { board, events } };
                }
                if (
                  (plan.kind === 'review' || plan.kind === 'block') &&
                  match.card.assigneeSessionId !== undefined
                ) {
                  followUp = {
                    kind: 'stop',
                    sessionId: match.card.assigneeSessionId,
                    ...(match.entry.board.hostCallTimeoutMs === undefined
                      ? {}
                      : { timeoutMs: match.entry.board.hostCallTimeoutMs }),
                  };
                }
              }
            }
          }
        } catch (reason) {
          console.error(`Session event ${event.event.id}: ${messageOf(reason)}`);
          return { response: ack, followUp: noneFollowUp() };
        }
        if (moved === undefined) return { response: ack, followUp: noneFollowUp() };
        const nextCatalog: BoardCatalog = {
          boards: catalog.boards.map((entry) =>
            entry.slug === match.entry.slug
              ? {
                  ...entry,
                  board: moved.outcome.board,
                  events: [...entry.events, ...moved.outcome.events],
                }
              : entry,
          ),
        };
        await writeDocument(nextCatalog, false);
        await emitBoardChanged();
        const wake = wakeModeAfterApply(moved.type, match.entry.board, moved.outcome.board);
        if (wake !== undefined) {
          schedulePass(match.entry.slug, wake);
        }
        return { response: ack, followUp };
      });
      await deliverSessionFollowUp(settled.followUp);
      return settled.response;
    } catch (reason) {
      console.error(`Session event failed: ${messageOf(reason)}`);
      return ack;
    }
  }

  function authorized(request: ServiceRequest): boolean {
    return request.headers.authorization === `Bearer ${options.token}`;
  }

  async function migrate(body: unknown): Promise<ServiceResponse> {
    if (!isRecord(body)) {
      return errorResponse(400, 'Invalid migrate payload');
    }
    const boardPresent = hasKey(body, 'board');
    const eventsPresent = hasKey(body, 'events');
    if (boardPresent && !eventsPresent) {
      return errorResponse(400, 'Board and events must be migrated together');
    }
    if (!boardPresent && eventsPresent && body.events !== null) {
      if (!Array.isArray(body.events) || body.events.length !== 0) {
        return errorResponse(400, 'Board and events must be migrated together');
      }
    }
    let board: BoardState = createEmptyBoard();
    let events: readonly BoardEvent[] = [];
    try {
      if (boardPresent) {
        board = deserializeBoardState(body.board as never);
      }
      if (eventsPresent && body.events !== null) {
        events = Array.isArray(body.events)
          ? deserializeEventLog({ events: body.events } as never, { upgradeMissingSeq: true })
          : deserializeEventLog(body.events as never, { upgradeMissingSeq: true });
      }
    } catch (reason) {
      return errorResponse(400, messageOf(reason));
    }
    return enqueue(async () => {
      const current = await openCatalog();
      if (current !== undefined) {
        return response(
          200,
          boardDocumentResponse(current.boards[0] as BoardCatalog['boards'][number]),
        );
      }
      const catalog = wrapLegacyDocument(board, events);
      try {
        await writeDocument(catalog, true);
      } catch (reason) {
        if (isExistsError(reason)) {
          const winner = await openCatalog();
          return response(
            200,
            boardDocumentResponse(
              (winner?.boards[0] ?? catalog.boards[0]) as BoardCatalog['boards'][number],
            ),
          );
        }
        throw reason;
      }
      await emitBoardChanged();
      return response(
        200,
        boardDocumentResponse(catalog.boards[0] as BoardCatalog['boards'][number]),
      );
    });
  }

  async function apply(body: unknown): Promise<ServiceResponse> {
    if (!isRecord(body) || !isRecord(body.command) || !isRecord(body.command.input)) {
      return errorResponse(400, 'Invalid apply payload');
    }
    const type = (() => {
      try {
        return parseApplyType(body.command.type);
      } catch (reason) {
        return messageOf(reason);
      }
    })();
    if (typeof type !== 'string' || !APPLY_TYPES.includes(type as ApplyType)) {
      return errorResponse(400, typeof type === 'string' ? type : 'Unknown command type');
    }
    const input = body.command.input;
    // createCard: guest id/nowIso checked after board resolution (idempotency order).
    if (type !== 'createCard' && hasNowIso(input)) {
      return errorResponse(400, 'Invalid apply wire');
    }
    if (type === 'requestReview') {
      const keys = Object.keys(input);
      if (
        keys.length !== 2 ||
        !keys.includes('id') ||
        !keys.includes('summary') ||
        typeof input.id !== 'string' ||
        typeof input.summary !== 'string'
      ) {
        return errorResponse(400, 'Invalid apply wire');
      }
    }
    if (type === 'approveReview') {
      const keys = Object.keys(input);
      if (
        keys.some((key) => key !== 'id' && key !== 'summary') ||
        !keys.includes('id') ||
        keys.length > 2 ||
        typeof input.id !== 'string' ||
        (keys.includes('summary') && typeof input.summary !== 'string')
      ) {
        return errorResponse(400, 'Invalid apply wire');
      }
    }
    if (type === 'rejectReview') {
      const keys = Object.keys(input);
      const columnId = input.columnId;
      if (
        keys.length !== 3 ||
        !keys.includes('id') ||
        !keys.includes('columnId') ||
        !keys.includes('reason') ||
        typeof input.id !== 'string' ||
        typeof columnId !== 'string' ||
        typeof input.reason !== 'string' ||
        !['triage', 'todo', 'ready'].includes(columnId)
      ) {
        return errorResponse(400, 'Invalid apply wire');
      }
    }
    if (type === 'blockCard') {
      const keys = Object.keys(input);
      const allowed = keys.every((key) => key === 'id' || key === 'reason' || key === 'blockType');
      if (
        !allowed ||
        keys.length < 2 ||
        keys.length > 3 ||
        !keys.includes('id') ||
        !keys.includes('reason') ||
        typeof input.id !== 'string' ||
        typeof input.reason !== 'string' ||
        (hasKey(input, 'blockType') &&
          (typeof input.blockType !== 'string' ||
            !['needs_input', 'dependency', 'capability'].includes(input.blockType)))
      ) {
        return errorResponse(400, 'Invalid apply wire');
      }
    }
    if (type === 'requestTriage') {
      const keys = Object.keys(input);
      if (
        keys.length !== 2 ||
        !keys.includes('id') ||
        !keys.includes('reason') ||
        typeof input.id !== 'string' ||
        typeof input.reason !== 'string'
      ) {
        return errorResponse(400, 'Invalid apply wire');
      }
    }
    if (type === 'setMaxAttachmentBytes') {
      const keys = Object.keys(input);
      if (
        keys.length !== 1 ||
        !keys.includes('maxAttachmentBytes') ||
        (input.maxAttachmentBytes !== null &&
          (typeof input.maxAttachmentBytes !== 'number' ||
            !Number.isFinite(input.maxAttachmentBytes) ||
            !Number.isInteger(input.maxAttachmentBytes) ||
            input.maxAttachmentBytes <= 0))
      ) {
        return errorResponse(400, 'Invalid apply wire');
      }
    }
    if (type === 'removeCardAttachment') {
      const keys = Object.keys(input);
      if (
        keys.length !== 2 ||
        !keys.includes('id') ||
        !keys.includes('attachmentId') ||
        typeof input.id !== 'string' ||
        typeof input.attachmentId !== 'string'
      ) {
        return errorResponse(400, 'Invalid apply wire');
      }
    }
    if (type === 'unblockCard' || type === 'deleteCard') {
      const keys = Object.keys(input);
      if (keys.length !== 1 || !keys.includes('id') || typeof input.id !== 'string') {
        return errorResponse(400, 'Invalid apply wire');
      }
    }
    if (type === 'resolveBlockedCard') {
      const keys = Object.keys(input);
      const allowed = keys.every(
        (key) => key === 'id' || key === 'decision' || key === 'assigneeProjectId',
      );
      if (
        !allowed ||
        !keys.includes('id') ||
        !keys.includes('decision') ||
        keys.length < 2 ||
        keys.length > 3 ||
        typeof input.id !== 'string' ||
        typeof input.decision !== 'string' ||
        (hasKey(input, 'assigneeProjectId') &&
          input.assigneeProjectId !== null &&
          typeof input.assigneeProjectId !== 'string')
      ) {
        return errorResponse(400, 'Invalid apply wire');
      }
    }
    if (type === 'deleteCards') {
      const keys = Object.keys(input);
      if (
        keys.length !== 1 ||
        !keys.includes('ids') ||
        !Array.isArray(input.ids) ||
        input.ids.length === 0 ||
        input.ids.some((id) => typeof id !== 'string')
      ) {
        return errorResponse(400, 'Invalid apply wire');
      }
    }
    if (type === 'completeCard') {
      const keys = Object.keys(input);
      if (
        keys.length < 2 ||
        keys.length > 3 ||
        !keys.includes('id') ||
        !keys.includes('summary') ||
        typeof input.id !== 'string' ||
        typeof input.summary !== 'string' ||
        keys.some((key) => key !== 'id' && key !== 'summary' && key !== 'handoff')
      ) {
        return errorResponse(400, 'Invalid apply wire');
      }
      if (hasKey(input, 'handoff') && !isRecord(input.handoff)) {
        return errorResponse(400, 'Invalid apply wire');
      }
    }
    if (type === 'setBoardDispatcherSettings') {
      const allowed = new Set([
        'maxConcurrentRunning',
        'maxConcurrentRunningPerProject',
        'dispatchFailureLimit',
        'waitingInputPollSeconds',
        'idleTicksBeforeReview',
        'hostCallTimeoutMs',
        'nudgeMaxAttempts',
        'defaultProjectId',
        'reviewPolicy',
        'agentAskPolicy',
        'agentPermissionDecision',
        'agentQuestionMessage',
      ]);
      const keys = Object.keys(input);
      if (keys.length === 0 || keys.some((key) => !allowed.has(key))) {
        return errorResponse(400, 'Invalid apply wire');
      }
      for (const key of keys) {
        const value = input[key];
        if (key === 'defaultProjectId') {
          if (value !== null && (typeof value !== 'string' || value.trim() === '')) {
            return errorResponse(400, 'Invalid apply wire');
          }
          continue;
        }
        if (key === 'reviewPolicy') {
          if (
            value !== null &&
            value !== 'human' &&
            value !== 'auto-approve' &&
            value !== 'agent-review'
          ) {
            return errorResponse(400, 'Invalid apply wire');
          }
          continue;
        }
        if (key === 'agentAskPolicy') {
          if (value !== null && value !== 'stop' && value !== 'auto-answer') {
            return errorResponse(400, 'Invalid apply wire');
          }
          continue;
        }
        if (key === 'agentPermissionDecision') {
          if (value !== null && value !== 'allow' && value !== 'deny') {
            return errorResponse(400, 'Invalid apply wire');
          }
          continue;
        }
        if (key === 'agentQuestionMessage') {
          if (value !== null && typeof value !== 'string') {
            return errorResponse(400, 'Invalid apply wire');
          }
          continue;
        }
        if (
          value !== null &&
          (typeof value !== 'number' || !Number.isInteger(value) || value < 1)
        ) {
          return errorResponse(400, 'Invalid apply wire');
        }
      }
    }
    if (type === 'applyAutonomyProfile') {
      if (Object.keys(input).length !== 0) {
        return errorResponse(400, 'Invalid apply wire');
      }
    }
    if (type === 'setCardSchedule') {
      const keys = Object.keys(input);
      if (
        keys.length !== 2 ||
        !keys.includes('id') ||
        !keys.includes('scheduledAtIso') ||
        typeof input.id !== 'string' ||
        !(typeof input.scheduledAtIso === 'string' || input.scheduledAtIso === null)
      ) {
        return errorResponse(400, 'Invalid apply wire');
      }
    }
    const boardSlug = typeof body.boardSlug === 'string' ? body.boardSlug.trim() : '';
    if (type !== 'createBoard' && boardSlug === '') {
      return errorResponse(400, 'boardSlug is required');
    }
    if (type === 'createBoard' && hasKey(body, 'boardSlug')) {
      return errorResponse(400, 'Invalid apply wire');
    }
    if (isGoalApplyType(type as ApplyType)) {
      if (!validGoalApplyWire(type as ApplyType, input)) {
        return errorResponse(400, 'Invalid apply wire');
      }
      return applyGoalCommand(boardSlug, type as ApplyType, input).catch((reason) =>
        errorResponse(
          messageOf(reason).startsWith('Board not found:') ? 404 : 400,
          messageOf(reason),
        ),
      );
    }
    const hostAfterApply: {
      goalReply?: {
        readonly boardSlug: string;
        readonly cardId: string;
        readonly sessionId: string;
        readonly timeoutMs?: number;
      };
      stopIds: string[];
      timeoutMs?: number;
    } = { stopIds: [] };
    const applied = await enqueue(async () => {
      const current = await openCatalog();
      if (current === undefined) {
        return errorResponse(404, MISSING_DOCUMENT);
      }
      if (type === 'createBoard') {
        const keys = Object.keys(input);
        if (
          keys.length !== 3 ||
          keys.some((key) => !['slug', 'name', 'description'].includes(key)) ||
          typeof input.slug !== 'string' ||
          typeof input.name !== 'string' ||
          typeof input.description !== 'string'
        )
          return errorResponse(400, 'Invalid apply wire');
        try {
          const result = applyBoardCatalogCommand(current, {
            type,
            input: {
              slug: input.slug,
              name: input.name,
              description: input.description,
              nowIso: options.nowIso(),
            },
          });
          await writeDocument(result.catalog, false);
          await emitBoardChanged();
          return response(200, boardDocumentResponse(result.entry));
        } catch (reason) {
          return errorResponse(400, messageOf(reason));
        }
      }
      const target = findBoardEntry(current, boardSlug);
      if (target === undefined || (target.archived === true && type !== 'restoreBoard')) {
        return errorResponse(404, `Board not found: ${boardSlug}`);
      }
      if (type === 'archiveBoard' || type === 'restoreBoard' || type === 'renameBoard') {
        try {
          const command: BoardCatalogCommand =
            type === 'renameBoard'
              ? {
                  type,
                  input: {
                    slug: boardSlug,
                    nowIso: options.nowIso(),
                    ...(hasKey(input, 'name') ? { name: input.name as string } : {}),
                    ...(hasKey(input, 'description')
                      ? { description: input.description as string }
                      : {}),
                  },
                }
              : { type, input: { slug: boardSlug, nowIso: options.nowIso() } };
          if (
            (type !== 'renameBoard' && Object.keys(input).length !== 0) ||
            (type === 'renameBoard' &&
              (Object.keys(input).some((key) => key !== 'name' && key !== 'description') ||
                Object.keys(input).length === 0 ||
                (hasKey(input, 'name') && typeof input.name !== 'string') ||
                (hasKey(input, 'description') && typeof input.description !== 'string')))
          )
            return errorResponse(400, 'Invalid apply wire');
          const result = applyBoardCatalogCommand(current, command);
          await writeDocument(result.catalog, false);
          await emitBoardChanged();
          if (type === 'restoreBoard') {
            schedulePass(boardSlug, 'claim');
          }
          return response(200, boardDocumentResponse(result.entry));
        } catch (reason) {
          const message = messageOf(reason);
          return errorResponse(message.startsWith('Board not found:') ? 404 : 400, message);
        }
      }
      let outcome: { readonly board: BoardState; readonly events: readonly BoardEvent[] };
      let repairReceipt: RepairReceipt | undefined;
      let repairReplay = false;
      let beforeBoard: BoardState = createEmptyBoard();
      let createCardId: string | undefined;
      let graphCards: readonly { readonly tempId: string; readonly cardId: string }[] | undefined;
      const stampedIso = options.nowIso();
      try {
        const active = requireActiveBoardEntry(current, boardSlug);
        beforeBoard = active.board;
        const caller = callerSessionFromBody(body);
        if (caller === 'invalid') {
          return errorResponse(400, 'Invalid apply wire');
        }
        if (typeof caller === 'string') {
          const role = classifySessionRole(current, caller);
          if (role.kind === 'ambiguous') {
            return errorResponse(400, AMBIGUOUS_WORKER);
          }
          if (role.kind === 'worker') {
            const refusal = workerWriteRefusal(
              role.cardId,
              role.boardSlug === boardSlug,
              workerWriteFromApply(type, input),
            );
            if (refusal !== undefined) {
              return errorResponse(400, refusal);
            }
          }
          if (role.kind === 'triage') {
            const refusal = triageWriteRefusal(
              role.cardId,
              role.boardSlug === boardSlug,
              workerWriteFromApply(type, input),
            );
            if (refusal !== undefined) {
              return errorResponse(400, refusal);
            }
          }
        }
        if (type === 'createCard') {
          if (hasNowIso(input) || hasKey(input, 'id') || hasKey(input, 'originSessionId')) {
            return errorResponse(400, 'Invalid apply wire');
          }
          if (hasKey(input, 'idempotencyKey') && input.idempotencyKey !== null) {
            if (typeof input.idempotencyKey !== 'string') {
              return errorResponse(400, 'Invalid apply wire');
            }
          }
          const titleValue = typeof input.title === 'string' ? input.title : '';
          if (titleValue.trim() === '') {
            throw new Error('Card title is required');
          }
          if (
            typeof input.columnId !== 'string' ||
            !BOARD_COLUMNS.some((column) => column.id === input.columnId)
          ) {
            throw new Error(`Unknown column: ${String(input.columnId)}`);
          }
          const rawKey = input.idempotencyKey;
          const trimmedKey =
            typeof rawKey === 'string' && rawKey.trim() !== '' ? rawKey.trim() : undefined;
          if (trimmedKey !== undefined) {
            const mappedId = active.board.idempotencyKeys?.[trimmedKey];
            if (mappedId !== undefined && active.board.tasks.some((task) => task.id === mappedId)) {
              return response(200, {
                ...boardDocumentResponse(target),
                cardId: mappedId,
              });
            }
          }
          if (
            hasKey(input, 'tenant') &&
            input.tenant !== null &&
            typeof input.tenant !== 'string'
          ) {
            return errorResponse(400, 'Invalid apply wire');
          }
          if (hasKey(input, 'parentIds') && !Array.isArray(input.parentIds)) {
            return errorResponse(400, 'Invalid apply wire');
          }
          if (
            Array.isArray(input.parentIds) &&
            input.parentIds.some((id) => typeof id !== 'string')
          ) {
            return errorResponse(400, 'Invalid apply wire');
          }
          if (invalidRuntimePinWire(input)) {
            return errorResponse(400, 'Invalid apply wire');
          }
          if (invalidGoalWire(input)) {
            return errorResponse(400, 'Invalid apply wire');
          }
          if (hasKey(input, 'prCompletionContract') || hasKey(input, 'prBoundUrl')) {
            return errorResponse(400, 'Invalid apply wire');
          }
        }
        if (type === 'updateCard') {
          if (
            hasKey(input, 'tenant') &&
            input.tenant !== null &&
            typeof input.tenant !== 'string'
          ) {
            return errorResponse(400, 'Invalid apply wire');
          }
          if (invalidRuntimePinWire(input)) {
            return errorResponse(400, 'Invalid apply wire');
          }
          if (invalidGoalWire(input)) {
            return errorResponse(400, 'Invalid apply wire');
          }
          if (hasKey(input, 'prBoundUrl')) {
            return errorResponse(400, 'Invalid apply wire');
          }
          if (
            hasKey(input, 'prCompletionContract') &&
            input.prCompletionContract !== null &&
            typeof input.prCompletionContract !== 'string'
          ) {
            return errorResponse(400, 'Invalid apply wire');
          }
          if (
            hasKey(input, 'prCompletionContract') &&
            typeof input.prCompletionContract === 'string' &&
            input.prCompletionContract.trim() !== '' &&
            options.prCompletionChecks.acceptsContracts === false
          ) {
            return errorResponse(400, PR_CHECKS_UNAVAILABLE_REASON);
          }
        }
        if (type === 'setBoardFilters') {
          if (
            hasKey(input, 'tenant') &&
            input.tenant !== null &&
            typeof input.tenant !== 'string'
          ) {
            return errorResponse(400, 'Invalid apply wire');
          }
        }
        if (type === 'createCardGraph') {
          if (hasKey(input, 'originSessionId')) {
            return errorResponse(400, 'Invalid apply wire');
          }
          const wired = readGraphWire(input);
          const replay = graphReplayLayout(
            active.board.tasks,
            active.board.graphIdempotencyKeys,
            wired.idempotencyKey,
          );
          if (replay !== undefined) {
            return response(200, {
              ...boardDocumentResponse(target),
              graphCards: replay,
            });
          }
        }
        const nowIso = stampedIso;
        if (type === 'ensureHotspotFileCard') {
          if (
            Object.keys(input).length !== 1 ||
            typeof input.path !== 'string' ||
            input.path === ''
          ) {
            return errorResponse(400, 'Invalid apply wire');
          }
          const path = input.path;
          const existingFileCardId = findHotspotFileCardId(active.board, path);
          if (existingFileCardId !== undefined) {
            return response(200, {
              ...boardDocumentResponse(target),
              cardId: existingFileCardId,
            });
          }
        }
        if (type === 'decomposeTriageCard' && input.kind === 'decompose') {
          const cardId = input.cardId as string;
          const existing = active.board.tasks.find((task) => task.id === cardId);
          if (existing === undefined) {
            throw new Error(`Card not found: ${cardId}`);
          }
          if (
            existing.triageDecomposedChildIds !== undefined &&
            existing.triageDecomposedChildIds.length > 0
          ) {
            return response(200, {
              ...boardDocumentResponse(target),
              notice: 'triage_children_already_created',
            });
          }
        }
        if (
          type === 'specifyTriageCard' ||
          type === 'decomposeTriageCard' ||
          type === 'setBoardAutoDecompose' ||
          type === 'applySwarmTemplate' ||
          type === 'ensureHotspotFileCard'
        ) {
          let commands: BoardCommand[];
          if (type === 'ensureHotspotFileCard') {
            commands = expandEnsureHotspotFileCard(
              active.board,
              input.path as string,
              nowIso,
              options.newId,
            );
          } else if (type === 'applySwarmTemplate') {
            commands = expandApplySwarmTemplate(
              parseApplySwarmTemplateWire(input),
              nowIso,
              options.newId,
            );
          } else if (type === 'specifyTriageCard') {
            commands = expandSpecifyTriageCard(
              active.board,
              input.cardId as string,
              input.title as string,
              input.description as string,
              nowIso,
            );
          } else if (type === 'setBoardAutoDecompose') {
            if (typeof input.enabled !== 'boolean') {
              throw new Error('Invalid apply wire');
            }
            commands = [
              {
                type: 'setBoardAutoDecompose',
                input: { enabled: input.enabled, nowIso },
              },
            ];
          } else if (input.kind === 'specify') {
            commands = expandSpecifyTriageCard(
              active.board,
              input.cardId as string,
              input.title as string,
              input.description as string,
              nowIso,
            );
          } else if (input.kind === 'repair') {
            const target = active.board.tasks.find((task) => task.id === input.cardId);
            if (target === undefined) {
              throw new Error(`Card not found: ${String(input.cardId)}`);
            }
            if (typeof caller !== 'string') {
              throw new Error('Caller session is required');
            }
            const claimId = typeof input.claimId === 'string' ? input.claimId.trim() : '';
            const operationId =
              typeof input.operationId === 'string' ? input.operationId.trim() : '';
            if (claimId === '' || operationId === '') {
              throw new Error('Repair identity is required');
            }
            const acceptedInput = JSON.stringify({
              cardId: input.cardId,
              kind: 'repair',
              claimId,
              operationId,
              finalize: input.finalize === true,
              title: typeof input.title === 'string' ? input.title : null,
              description: typeof input.description === 'string' ? input.description : null,
              evidence: typeof input.evidence === 'string' ? input.evidence : null,
              observed: input.observed ?? null,
              remove: input.remove ?? [],
              add: input.add ?? [],
              children: input.children ?? [],
              childLinks: input.childLinks ?? [],
            });
            const identity = {
              boardSlug,
              cardId: String(input.cardId),
              claimId,
              operationId,
            };
            const existing = active.board.repairReceipts?.find(
              (receipt) => repairIdentityKey(receipt) === repairIdentityKey(identity),
            );
            if (existing !== undefined) {
              if (existing.callerSessionId !== caller || existing.acceptedInput !== acceptedInput) {
                throw new Error('Repair operation conflict');
              }
              repairReceipt = existing;
              repairReplay = true;
              commands = [];
            } else {
              if (target.assigneeSessionId !== caller || target.triageClaimId !== claimId) {
                throw new Error('Triage claim is not active');
              }
              assertObservedRepair(active.board, input.observed);
              const children = Array.isArray(input.children)
                ? (input.children as RepairChildWire[])
                : [];
              commands = expandRepairTriageCard(
                active.board,
                input.cardId as string,
                typeof input.title === 'string' || typeof input.description === 'string'
                  ? {
                      ...(typeof input.title === 'string' ? { title: input.title } : {}),
                      ...(typeof input.description === 'string'
                        ? { description: input.description }
                        : {}),
                    }
                  : undefined,
                typeof input.evidence === 'string' ? input.evidence : undefined,
                Array.isArray(input.remove)
                  ? (input.remove as Array<{ childId: string; parentId: string }>)
                  : [],
                Array.isArray(input.add)
                  ? (input.add as Array<{ childId: string; parentId: string }>)
                  : [],
                children,
                Array.isArray(input.childLinks)
                  ? (input.childLinks as Array<{
                      childIndex: number;
                      parentCardId?: string;
                      parentChildIndex?: number;
                    }>)
                  : [],
                nowIso,
                options.newId,
              );
            }
          } else if (input.kind === 'decompose') {
            commands = expandDecomposeTriageCard(
              active.board,
              input.cardId as string,
              isRecord(input.parent)
                ? (input.parent as { title?: string; description?: string })
                : undefined,
              Array.isArray(input.children)
                ? (input.children as Array<{
                    title: string;
                    description?: string;
                    assigneeProjectId?: string;
                  }>)
                : [],
              Array.isArray(input.links)
                ? (input.links as Array<{
                    childIndex: number;
                    parentCardId?: string;
                    parentChildIndex?: number;
                  }>)
                : [],
              nowIso,
              options.newId,
            );
          } else {
            throw new Error('Invalid decompose kind');
          }
          outcome = repairReplay
            ? { board: active.board, events: [] }
            : applyBoardCommandChain(active.board, commands, target.events.length);
          if (!repairReplay && type === 'decomposeTriageCard' && input.kind === 'repair') {
            const createdIds = outcome.board.tasks
              .filter((task) => !active.board.tasks.some((before) => before.id === task.id))
              .map((task) => task.id);
            const claimId = typeof input.claimId === 'string' ? input.claimId.trim() : '';
            const operationId =
              typeof input.operationId === 'string' ? input.operationId.trim() : '';
            repairReceipt = {
              boardSlug,
              cardId: String(input.cardId),
              claimId,
              operationId,
              callerSessionId: typeof caller === 'string' ? caller : '',
              createdIds,
              observed: Array.isArray(input.observed) ? (input.observed as ObservedCard[]) : [],
              acceptedInput: JSON.stringify({
                cardId: input.cardId,
                kind: 'repair',
                claimId,
                operationId,
                finalize: input.finalize === true,
                title: typeof input.title === 'string' ? input.title : null,
                description: typeof input.description === 'string' ? input.description : null,
                evidence: typeof input.evidence === 'string' ? input.evidence : null,
                observed: input.observed ?? null,
                remove: input.remove ?? [],
                add: input.add ?? [],
                children: input.children ?? [],
                childLinks: input.childLinks ?? [],
              }),
            };
            outcome = {
              board: {
                ...outcome.board,
                repairReceipts: [...(outcome.board.repairReceipts ?? []), repairReceipt],
              },
              events: outcome.events,
            };
          }
        } else if (type === 'createCardGraph') {
          const command = wireCommand(
            type,
            input,
            nowIso,
            options.newId,
            typeof caller === 'string' ? caller : undefined,
          );
          if (command.type !== 'createCardGraph') {
            throw new Error('Invalid apply wire');
          }
          graphCards = command.input.ids.map((pair) => ({
            tempId: pair.tempId,
            cardId: pair.cardId,
          }));
          outcome = applyBoardCommand(active.board, command, target.events.length);
        } else if (type === 'deleteCard' || type === 'deleteCards') {
          outcome = applyBoardCommand(
            active.board,
            wireCommand(type as ApplyType, input, nowIso, options.newId),
            target.events.length,
            target.events,
          );
        } else {
          const targetsDone =
            type === 'completeCard' ||
            type === 'approveReview' ||
            (type === 'moveCard' && input.columnId === 'done');
          if (targetsDone) {
            const cardId = input.id as string;
            const card = active.board.tasks.find((task) => task.id === cardId);
            if (card === undefined) {
              throw new Error(`Card not found: ${cardId}`);
            }
            if (
              type === 'completeCard' &&
              typeof input.summary === 'string' &&
              input.summary.trim() === ''
            ) {
              throw new Error('Completion summary is required');
            }
            if (type === 'approveReview' && card.columnId !== 'review') {
              throw new Error('Card must be in Review to approve');
            }
            if (
              type === 'approveReview' &&
              hasKey(input, 'summary') &&
              typeof input.summary === 'string' &&
              input.summary.trim() === ''
            ) {
              throw new Error('Review approval summary must not be blank');
            }
            if (type === 'moveCard' && card.columnId === 'done') {
              throw new Error(`Card already in column: done`);
            }
            const query = buildPrChecksQuery(card);
            if (query !== undefined) {
              assertDoneEligible(card);
              let read: PrChecksRead;
              try {
                read = normalizePrChecksRead(
                  await options.prCompletionChecks.readRequiredChecks(query),
                );
              } catch {
                read = {
                  status: 'inaccessible',
                  reason: PR_CHECKS_INACCESSIBLE_REASON,
                  checkLinks: [],
                };
              }
              if (read.status !== 'green') {
                const rejectOutcome = applyBoardCommand(
                  active.board,
                  {
                    type: 'recordPrCompletionRejected',
                    input: {
                      cardId,
                      reason: read.reason,
                      checkLinks: read.checkLinks,
                      nowIso,
                    },
                  },
                  target.events.length,
                );
                const nextEvents = [...target.events, ...rejectOutcome.events];
                const nextCatalog: BoardCatalog = {
                  boards: current.boards.map((entry) =>
                    entry.slug === boardSlug
                      ? { ...entry, board: rejectOutcome.board, events: nextEvents }
                      : entry,
                  ),
                };
                await writeDocument(nextCatalog, false);
                await emitBoardChanged();
                return errorResponse(400, read.reason);
              }
              outcome = applyBoardCommand(
                active.board,
                wireCommand(type as ApplyType, input, nowIso, options.newId),
                target.events.length,
              );
              if (card.prBoundUrl === undefined) {
                const after = outcome.board.tasks.find((task) => task.id === cardId);
                if (after !== undefined) {
                  const bound: TaskCard = { ...after, prBoundUrl: read.prUrl };
                  outcome = {
                    ...outcome,
                    board: {
                      ...outcome.board,
                      tasks: outcome.board.tasks.map((task) => (task.id === cardId ? bound : task)),
                    },
                  };
                }
              }
            } else {
              outcome = applyBoardCommand(
                active.board,
                wireCommand(type as ApplyType, input, nowIso, options.newId),
                target.events.length,
              );
            }
          } else {
            outcome = applyBoardCommand(
              active.board,
              wireCommand(
                type as ApplyType,
                input,
                nowIso,
                options.newId,
                typeof caller === 'string' ? caller : undefined,
              ),
              target.events.length,
            );
          }
        }
      } catch (reason) {
        const message = messageOf(reason);
        return errorResponse(message.startsWith('Card not found:') ? 404 : 400, message);
      }
      if (type === 'updateCard') {
        const beforeCard = beforeBoard.tasks.find((task) => task.id === input.id);
        const afterCard = outcome.board.tasks.find((task) => task.id === input.id);
        if (
          beforeCard?.goal !== true &&
          afterCard?.goal === true &&
          afterCard.columnId === 'running' &&
          afterCard.assigneeSessionId !== undefined &&
          options.sessionControl !== undefined
        ) {
          hostAfterApply.goalReply = {
            boardSlug,
            cardId: afterCard.id,
            sessionId: afterCard.assigneeSessionId,
            ...(beforeBoard.hostCallTimeoutMs === undefined
              ? {}
              : { timeoutMs: beforeBoard.hostCallTimeoutMs }),
          };
        }
      }
      if (type === 'requestReview') {
        const approved = withAutoApprove(
          outcome.board,
          outcome.events,
          input.id as string,
          stampedIso,
          target.events.length + outcome.events.length,
        );
        outcome = { board: approved.board, events: approved.events };
      }
      const deletedCardIds: readonly string[] =
        type === 'deleteCard'
          ? [input.id as string]
          : type === 'deleteCards'
            ? (input.ids as readonly string[])
            : [];
      const deletedStops =
        deletedCardIds.length === 0 ? [] : distinctAssigneeSessionIds(beforeBoard, deletedCardIds);
      // Stop the triage agent only after decompose. specifyTriageCard / kanban_clarify
      // must leave the session alive so the same turn can call kanban_decompose next.
      const triageCardId = type === 'decomposeTriageCard' ? (input.cardId as string) : undefined;
      const triageSessionId =
        triageCardId === undefined || outcome.events.length === 0
          ? undefined
          : beforeBoard.tasks.find((task) => task.id === triageCardId)?.assigneeSessionId;
      const reviewSessionId =
        type === 'approveReview' || type === 'rejectReview'
          ? beforeBoard.tasks.find((task) => task.id === input.id && task.columnId === 'review')
              ?.assigneeSessionId
          : undefined;
      const sessionsToStop = [
        ...deletedStops,
        ...(triageSessionId === undefined ? [] : [triageSessionId]),
        ...(reviewSessionId === undefined ? [] : [reviewSessionId]),
      ];
      const gcCandidates: CardAttachment[] =
        type === 'deleteCard' || type === 'deleteCards'
          ? deletedCardIds.flatMap(
              (cardId) => beforeBoard.tasks.find((task) => task.id === cardId)?.attachments ?? [],
            )
          : type === 'removeCardAttachment'
            ? [
                ...(beforeBoard.tasks
                  .find((task) => task.id === (input.id as string))
                  ?.attachments?.filter((item) => item.id === (input.attachmentId as string)) ??
                  []),
              ]
            : [];
      const nextEvents =
        type === 'deleteCard' || type === 'deleteCards'
          ? outcome.events
          : [...target.events, ...outcome.events];
      if (type === 'createCard') {
        const created = outcome.events.find((event) => event.kind === 'card.created');
        createCardId = created?.cardId;
      } else if (type === 'ensureHotspotFileCard') {
        createCardId = findHotspotFileCardId(outcome.board, input.path as string);
      }
      const nextCatalog: BoardCatalog = {
        boards: current.boards.map((entry) =>
          entry.slug === boardSlug ? { ...entry, board: outcome.board, events: nextEvents } : entry,
        ),
      };
      if (!repairReplay) {
        await writeDocument(nextCatalog, false);
      }
      const gcWarning =
        repairReplay || gcCandidates.length === 0
          ? undefined
          : await gcAttachments(nextCatalog, gcCandidates);
      if (!repairReplay) {
        await emitBoardChanged();
      }
      const wake = repairReplay ? undefined : wakeModeAfterApply(type, beforeBoard, outcome.board);
      if (wake !== undefined) {
        schedulePass(boardSlug, wake);
      }
      if (sessionsToStop.length > 0) {
        hostAfterApply.stopIds = [...sessionsToStop];
        if (beforeBoard.hostCallTimeoutMs !== undefined) {
          hostAfterApply.timeoutMs = beforeBoard.hostCallTimeoutMs;
        }
      }
      return response(200, {
        ...boardDocumentResponse({ ...target, board: outcome.board, events: nextEvents }),
        ...(gcWarning === undefined ? {} : { gcWarning }),
        ...(createCardId === undefined ? {} : { cardId: createCardId }),
        ...(graphCards === undefined ? {} : { graphCards }),
        ...(repairReceipt === undefined ? {} : { receipt: repairReceipt }),
      });
    });
    for (const sessionId of hostAfterApply.stopIds) {
      await bestEffortStop(sessionId, hostAfterApply.timeoutMs, 'after delete');
    }
    const pendingReply = hostAfterApply.goalReply;
    const replyControl = options.sessionControl;
    if (pendingReply === undefined || replyControl === undefined) {
      return applied;
    }
    let reply: string | null;
    try {
      reply = await hostCall(pendingReply.timeoutMs, () =>
        replyControl.lastReply(pendingReply.sessionId),
      );
    } catch {
      // Goal enable remains persisted without a reply stamp when lastReply fails.
      return applied;
    }
    if (reply === null || reply.trim() === '') {
      return applied;
    }
    const replyHash = sha256HexLower(reply);
    return enqueue(async () => {
      const catalog = await openCatalog();
      if (catalog === undefined) {
        return applied;
      }
      const entry = findBoardEntry(catalog, pendingReply.boardSlug);
      const card = entry?.board.tasks.find((task) => task.id === pendingReply.cardId);
      if (
        entry === undefined ||
        entry.archived === true ||
        card === undefined ||
        card.goal !== true ||
        card.columnId !== 'running' ||
        card.assigneeSessionId !== pendingReply.sessionId
      ) {
        return applied;
      }
      const stampedCard = { ...card, goalLastJudgedReplyHash: replyHash };
      const board = {
        ...entry.board,
        tasks: entry.board.tasks.map((task) => (task.id === card.id ? stampedCard : task)),
      };
      await writeDocument(
        {
          boards: catalog.boards.map((item) =>
            item.slug === entry.slug ? { ...item, board } : item,
          ),
        },
        false,
      );
      await emitBoardChanged();
      const createdId =
        typeof applied.body === 'object' &&
        applied.body !== null &&
        'cardId' in applied.body &&
        typeof applied.body.cardId === 'string'
          ? applied.body.cardId
          : undefined;
      return response(200, {
        ...boardDocumentResponse({ ...entry, board }),
        ...(createdId === undefined ? {} : { cardId: createdId }),
      });
    });
  }

  async function acquireLock(body: unknown): Promise<ServiceResponse> {
    if (!isRecord(body)) {
      return errorResponse(400, 'Invalid apply wire');
    }
    const keys = Object.keys(body);
    if (
      keys.length !== 4 ||
      keys.some(
        (key) =>
          key !== 'boardSlug' &&
          key !== 'callerSessionId' &&
          key !== 'resource' &&
          key !== 'parentCardId',
      ) ||
      typeof body.boardSlug !== 'string' ||
      typeof body.callerSessionId !== 'string' ||
      typeof body.resource !== 'string' ||
      typeof body.parentCardId !== 'string'
    ) {
      return errorResponse(400, 'Invalid apply wire');
    }
    const boardSlug = body.boardSlug.trim();
    const callerSessionId = body.callerSessionId.trim();
    const resource = body.resource.trim();
    const parentCardId = body.parentCardId.trim();
    if (boardSlug === '') {
      return errorResponse(400, 'boardSlug is required');
    }
    if (callerSessionId === '') {
      return errorResponse(400, 'Caller session is required');
    }
    if (resource === '') {
      return errorResponse(400, 'Resource key is required');
    }
    if (parentCardId === '') {
      return errorResponse(400, 'parentCardId is required');
    }
    let stopSessionId: string | undefined;
    let timeoutMs: number | undefined;
    const applied = await enqueue(async () => {
      const current = await openCatalog();
      if (current === undefined) {
        return errorResponse(404, MISSING_DOCUMENT);
      }
      const entry = requireActiveBoardEntry(current, boardSlug);
      const replay = waitingCardForSession(entry.board, callerSessionId, resource);
      if (replay !== undefined && replay.resourceWait !== undefined) {
        return response(200, {
          status: 'waiting',
          ownerCardId: replay.resourceWait.ownerCardId,
        });
      }
      const role = classifySessionRole(current, callerSessionId);
      if (role.kind === 'ambiguous') {
        return errorResponse(400, AMBIGUOUS_WORKER);
      }
      if (role.kind !== 'worker' || role.boardSlug !== boardSlug) {
        return errorResponse(400, 'Lock acquisition requires an active worker');
      }
      const caller = entry.board.tasks.find((task) => task.id === role.cardId);
      if (caller === undefined || caller.columnId !== 'running') {
        return errorResponse(400, 'Lock acquisition requires an active worker');
      }
      try {
        const result = acquireResourceLock(entry.board, {
          callerCardId: caller.id,
          parentCardId,
          resource,
          nowIso: options.nowIso(),
        });
        const nextCatalog = {
          boards: current.boards.map((item) =>
            item.slug === boardSlug ? { ...item, board: result.board } : item,
          ),
        };
        await writeDocument(nextCatalog, false);
        await emitBoardChanged();
        if (result.status === 'waiting') {
          stopSessionId = caller.assigneeSessionId;
          timeoutMs = entry.board.hostCallTimeoutMs;
          schedulePass(boardSlug, 'claim');
        }
        return response(200, { status: result.status, ownerCardId: result.ownerCardId });
      } catch (reason) {
        const message = messageOf(reason);
        return errorResponse(message.startsWith('Board not found:') ? 404 : 400, message);
      }
    }).catch((reason) =>
      errorResponse(
        messageOf(reason).startsWith('Board not found:') ? 404 : 400,
        messageOf(reason),
      ),
    );
    if (stopSessionId !== undefined) {
      await bestEffortStop(stopSessionId, timeoutMs, 'after resource wait');
    }
    return applied;
  }

  function triageRunStatus(message: string): number {
    if (message.startsWith('Board not found:') || message.startsWith('Card not found:')) {
      return 404;
    }
    return 400;
  }

  function manualTriageProjectId(board: BoardState, card: TaskCard): string | undefined {
    if (card.assigneeProjectId !== undefined) {
      return card.assigneeProjectId;
    }
    const fallback = board.defaultProjectId;
    if (fallback === undefined || fallback.trim() === '') {
      return undefined;
    }
    return fallback;
  }

  async function handleManualTriageRun(request: ServiceRequest): Promise<ServiceResponse> {
    if (!isRecord(request.body)) {
      return errorResponse(400, 'Invalid apply wire');
    }
    const body = request.body;
    const keys = Object.keys(body);
    if (
      keys.some((key) => key !== 'boardSlug' && key !== 'cardId' && key !== 'mode') ||
      !('boardSlug' in body) ||
      typeof body.boardSlug !== 'string' ||
      !('cardId' in body) ||
      typeof body.cardId !== 'string' ||
      !('mode' in body) ||
      (body.mode !== 'specify' && body.mode !== 'decompose')
    ) {
      if (
        !('boardSlug' in body) ||
        typeof body.boardSlug !== 'string' ||
        body.boardSlug.trim() === ''
      ) {
        return errorResponse(400, 'boardSlug is required');
      }
      return errorResponse(400, 'Invalid apply wire');
    }
    const boardSlug = body.boardSlug.trim();
    if (boardSlug === '') {
      return errorResponse(400, 'boardSlug is required');
    }
    const cardId = body.cardId.trim();
    if (cardId === '') {
      return errorResponse(400, 'Card not found: ');
    }
    const mode = body.mode;
    if (options.startServiceSession === undefined) {
      return errorResponse(500, 'Session start is unavailable');
    }
    const startServiceSession = options.startServiceSession;
    type PreparedManualTriage = {
      readonly prompt: string;
      readonly projectId: string;
      readonly title: string;
      readonly model?: string;
      readonly hostCallTimeoutMs?: number;
      readonly prepared: PreparedClaim;
    };
    let prepared: PreparedManualTriage | ServiceResponse;
    try {
      prepared = await enqueue(async () => {
        const catalog = await openCatalog();
        if (catalog === undefined) {
          return errorResponse(404, MISSING_DOCUMENT);
        }
        const entry = requireActiveBoardEntry(catalog, boardSlug);
        const card = entry.board.tasks.find((task) => task.id === cardId);
        if (card === undefined) {
          throw new Error(`Card not found: ${cardId}`);
        }
        if (card.columnId !== 'triage') {
          throw new Error(`Card is not in triage: ${cardId}`);
        }
        if (card.triageAgentPending === true || card.assigneeSessionId !== undefined) {
          throw new Error(`Triage is already running: ${cardId}`);
        }
        const projectId = manualTriageProjectId(entry.board, card);
        if (projectId === undefined) {
          throw new Error('Project is required to start');
        }
        let board = entry.board;
        let events = [...entry.events];
        if (card.assigneeProjectId === undefined) {
          board = setCardAssignee(board, {
            id: cardId,
            projectId,
            nowIso: options.nowIso(),
          });
          events = [
            ...events,
            ...stampEventSeqs(events.length, [
              {
                kind: 'card.assigned',
                cardId,
                projectId,
                timestamp: options.nowIso(),
              },
            ]),
          ];
        }
        const current = board.tasks.find((task) => task.id === cardId);
        if (current === undefined) {
          throw new Error(`Card not found: ${cardId}`);
        }
        const prompt =
          mode === 'specify'
            ? buildSpecifyTriageAgentPrompt(current, boardSlug)
            : buildTriageAgentPrompt(current, boardSlug);
        const model = resolveSessionStartModel(current);
        assertGuestStartBounds({
          prompt,
          projectId,
          title: current.title,
          ...(model === undefined ? {} : { model }),
        });
        const claimed = beginTriageAgentClaim(board, {
          id: cardId,
          nowIso: options.nowIso(),
        });
        await writeBoardEntry(boardSlug, claimed, events);
        const preparedClaim: PreparedClaim = {
          kind: 'triage',
          cardId,
          projectId,
          title: current.title,
          prompt,
          ...(model === undefined ? {} : { model }),
          ...(board.hostCallTimeoutMs === undefined
            ? {}
            : { hostCallTimeoutMs: board.hostCallTimeoutMs }),
        };
        return {
          prompt,
          projectId,
          title: current.title,
          ...(model === undefined ? {} : { model }),
          ...(board.hostCallTimeoutMs === undefined
            ? {}
            : { hostCallTimeoutMs: board.hostCallTimeoutMs }),
          prepared: preparedClaim,
        };
      });
    } catch (reason) {
      const message = messageOf(reason);
      return errorResponse(triageRunStatus(message), message);
    }
    if ('status' in prepared) {
      return prepared;
    }
    inFlightClaimIds.add(cardId);
    try {
      let started: { readonly sessionId: string; readonly directory: string | null };
      try {
        started = await hostCall(prepared.hostCallTimeoutMs, () =>
          startServiceSession({
            prompt: prepared.prompt,
            projectId: prepared.projectId,
            title: prepared.title,
            ...(prepared.model === undefined ? {} : { model: prepared.model }),
          }),
        );
      } catch (reason) {
        await enqueue(async () => {
          const catalog = await openCatalog();
          if (catalog === undefined) {
            return;
          }
          const entry = catalog.boards.find(
            (board) => board.slug === boardSlug && board.archived !== true,
          );
          if (entry === undefined) {
            return;
          }
          const failed = applyHostStartFailure(
            entry.board,
            entry.events,
            cardId,
            reason,
            options.nowIso(),
          );
          if (failed.mutated) {
            await writeBoardEntry(boardSlug, failed.board, failed.events);
          }
        });
        return errorResponse(400, messageOf(reason));
      }
      let raceSkipped = false;
      await enqueue(async () => {
        const catalog = await openCatalog();
        if (catalog === undefined) {
          return;
        }
        const entry = catalog.boards.find(
          (board) => board.slug === boardSlug && board.archived !== true,
        );
        if (entry === undefined) {
          return;
        }
        const committed = commitClaimAfterStart({
          board: entry.board,
          events: entry.events,
          prepared: prepared.prepared,
          started,
          nowIso: options.nowIso(),
        });
        raceSkipped = committed.raceSkipped;
        if (committed.mutated) {
          await writeBoardEntry(boardSlug, committed.board, committed.events);
        }
      });
      if (raceSkipped) {
        await bestEffortStop(
          started.sessionId,
          prepared.hostCallTimeoutMs,
          'after manual triage race skip',
        );
        return errorResponse(400, `Triage is already running: ${cardId}`);
      }
      const catalog = await enqueue(async () => openCatalog());
      if (catalog === undefined) {
        return errorResponse(404, MISSING_DOCUMENT);
      }
      const entry = requireActiveBoardEntry(catalog, boardSlug);
      return response(200, boardDocumentResponse(entry));
    } finally {
      inFlightClaimIds.delete(cardId);
    }
  }

  async function handle(request: ServiceRequest): Promise<ServiceResponse> {
    if (request.query === undefined && request.path.includes('?')) {
      const [pathValue, queryText] = request.path.split('?', 2);
      const path = pathValue ?? request.path;
      const query = Object.fromEntries(new URLSearchParams(queryText ?? '').entries());
      return handle({ ...request, path, query });
    }
    if (!authorized(request)) {
      return errorResponse(401, 'Unauthorized');
    }
    if (request.method === 'POST' && request.path === SESSION_EVENTS_PATH) {
      return handleSessionEvent(request.body);
    }
    if (request.method === 'GET' && request.path === '/health') {
      return response(200, { ok: true });
    }
    if (request.method === 'GET' && request.path === '/v1/document') {
      const slug = request.query?.boardSlug?.trim() ?? '';
      if (slug === '') return errorResponse(400, 'boardSlug is required');
      return enqueue(async () => {
        const catalog = await openCatalog();
        if (catalog === undefined) return errorResponse(404, MISSING_DOCUMENT);
        const entry = requireActiveBoardEntry(catalog, slug);
        const prefix = `${slug}\0`;
        const idleCardIds = [...idleCardKeys]
          .filter((key) => key.startsWith(prefix))
          .map((key) => key.slice(prefix.length));
        return response(200, {
          ...boardDocumentResponse(entry),
          ...(idleCardIds.length === 0 ? {} : { idleCardIds }),
        });
      }).catch((reason) =>
        errorResponse(
          messageOf(reason).startsWith('Board not found:') ? 404 : 400,
          messageOf(reason),
        ),
      );
    }
    if (request.method === 'GET' && request.path.startsWith('/v1/cards/')) {
      const cardId = decodeURIComponent(request.path.slice('/v1/cards/'.length));
      const slug = request.query?.boardSlug?.trim() ?? '';
      if (slug === '') return errorResponse(400, 'boardSlug is required');
      return enqueue(async () => {
        const catalog = await openCatalog();
        if (catalog === undefined) return errorResponse(404, MISSING_DOCUMENT);
        const entry = requireActiveBoardEntry(catalog, slug);
        const card = entry.board.tasks.find((task) => task.id === cardId);
        if (card === undefined) {
          return errorResponse(404, `Card not found: ${cardId}`);
        }
        const parents = (card.parentIds ?? []).map((parentId) => {
          const parent = entry.board.tasks.find((task) => task.id === parentId);
          if (parent === undefined) {
            throw new Error(`Card not found: ${parentId}`);
          }
          const lastCompletedRun = lastCompletedRunForCard(parent);
          return {
            id: parent.id,
            title: parent.title,
            columnId: parent.columnId,
            ...(parent.completionSummary !== undefined &&
            (parent.columnId === 'done' || parent.columnId === 'archived')
              ? { completionSummary: parent.completionSummary }
              : {}),
            ...(parent.workReport !== undefined &&
            (parent.columnId === 'done' || parent.columnId === 'archived')
              ? { workReport: parent.workReport }
              : {}),
            ...(lastCompletedRun === undefined ? {} : { lastCompletedRun }),
          };
        });
        const children = childCardsOf(entry.board, card.id).map((child) => ({
          id: child.id,
          title: child.title,
          columnId: child.columnId,
        }));
        return response(200, {
          id: card.id,
          title: card.title,
          description: card.description,
          status: card.columnId,
          comments: card.comments ?? [],
          ...(card.runAttempts === undefined ? {} : { runAttempts: card.runAttempts }),
          ...(card.workReport === undefined ? {} : { workReport: card.workReport }),
          ...(card.completionSummary === undefined
            ? {}
            : { completionSummary: card.completionSummary }),
          ...(card.reviewSummary === undefined ? {} : { reviewSummary: card.reviewSummary }),
          ...(card.blockType === undefined ? {} : { blockType: card.blockType }),
          ...(card.blockReason === undefined ? {} : { blockReason: card.blockReason }),
          ...(card.blockRetryCount === undefined ? {} : { blockRetryCount: card.blockRetryCount }),
          ...(card.blockOccurrenceId === undefined
            ? {}
            : { blockOccurrenceId: card.blockOccurrenceId }),
          ...(card.triageClaimId === undefined ? {} : { triageClaimId: card.triageClaimId }),
          ...(card.parentIds === undefined ? {} : { parentIds: [...card.parentIds] }),
          ...(card.resourceWait === undefined
            ? {}
            : {
                resourceWait: {
                  resource: card.resourceWait.resource,
                  ownerCardId: card.resourceWait.ownerCardId,
                },
              }),
          ...(card.worktreeRequested === true ? { worktreeRequested: true } : {}),
          ...(card.worktreeDirectory === undefined
            ? {}
            : { worktreeDirectory: card.worktreeDirectory }),
          ...(card.worktreeProjectId === undefined
            ? {}
            : { worktreeProjectId: card.worktreeProjectId }),
          ...(card.blockedFromReview === undefined
            ? {}
            : { blockedFromReview: card.blockedFromReview }),
          ...(card.triageDecomposedChildIds === undefined ||
          card.triageDecomposedChildIds.length === 0
            ? {}
            : { triageDecomposedChildIds: [...card.triageDecomposedChildIds] }),
          ...(card.scheduledAtIso === undefined ? {} : { scheduledAtIso: card.scheduledAtIso }),
          ...(card.dispatchFailureCount === undefined
            ? {}
            : { dispatchFailureCount: card.dispatchFailureCount }),
          ...(card.attachments === undefined || card.attachments.length === 0
            ? {}
            : {
                attachments: card.attachments.map((item) => ({
                  id: item.id,
                  name: item.name,
                  relativePath: item.relativePath,
                  byteLength: item.byteLength,
                  absolutePath: attachmentAbsolutePath(options.dataDir, item.relativePath),
                })),
              }),
          ...(card.tenant === undefined ? {} : { tenant: card.tenant }),
          ...(card.skills === undefined ? {} : { skills: [...card.skills] }),
          ...(card.model === undefined ? {} : { model: card.model }),
          ...(card.modelProvider === undefined ? {} : { modelProvider: card.modelProvider }),
          ...(card.goal === undefined ? {} : { goal: card.goal }),
          ...(card.goalMoveLimit === undefined ? {} : { goalMoveLimit: card.goalMoveLimit }),
          ...(card.goalMoveCount === undefined ? {} : { goalMoveCount: card.goalMoveCount }),
          ...(card.goalJudgeStatus === undefined ? {} : { goalJudgeStatus: card.goalJudgeStatus }),
          ...(card.goalLastJudgedReplyHash === undefined
            ? {}
            : { goalLastJudgedReplyHash: card.goalLastJudgedReplyHash }),
          ...(card.goalContinueFailedReplyHash === undefined
            ? {}
            : { goalContinueFailedReplyHash: card.goalContinueFailedReplyHash }),
          ...(card.prCompletionContract === undefined
            ? {}
            : { prCompletionContract: card.prCompletionContract }),
          ...(card.prBoundUrl === undefined ? {} : { prBoundUrl: card.prBoundUrl }),
          ...(card.priority === undefined ? {} : { priority: card.priority }),
          ...(card.assigneeProjectId === undefined
            ? {}
            : { assigneeProjectId: card.assigneeProjectId }),
          parents,
          ...(children.length === 0 ? {} : { children }),
        });
      }).catch((reason) =>
        errorResponse(
          messageOf(reason).startsWith('Board not found:') ? 404 : 404,
          messageOf(reason),
        ),
      );
    }
    if (request.method === 'POST' && request.path === '/v1/attachments') {
      return enqueue(async () => {
        if (!isRecord(request.body)) {
          return errorResponse(400, 'Invalid apply wire');
        }
        const body = request.body;
        const keys = Object.keys(body);
        const allowed = new Set([
          'boardSlug',
          'cardId',
          'name',
          'contentBase64',
          'callerSessionId',
        ]);
        if (
          keys.some((key) => !allowed.has(key)) ||
          !keys.includes('boardSlug') ||
          !keys.includes('cardId') ||
          !keys.includes('name') ||
          !keys.includes('contentBase64') ||
          keys.length < 4 ||
          keys.length > 5 ||
          typeof body.boardSlug !== 'string' ||
          typeof body.cardId !== 'string' ||
          typeof body.name !== 'string' ||
          typeof body.contentBase64 !== 'string' ||
          (hasKey(body, 'callerSessionId') &&
            (typeof body.callerSessionId !== 'string' || body.callerSessionId.trim() === '')) ||
          hasKey(body, 'nowIso') ||
          hasKey(body, 'id')
        ) {
          return errorResponse(400, 'Invalid apply wire');
        }
        const boardSlug = body.boardSlug.trim();
        if (boardSlug === '') {
          return errorResponse(400, 'boardSlug is required');
        }
        let bytes: Uint8Array;
        try {
          bytes = decodeContentBase64(body.contentBase64);
        } catch (reason) {
          return errorResponse(400, messageOf(reason));
        }
        const catalog = await openCatalog();
        if (catalog === undefined) {
          return errorResponse(404, MISSING_DOCUMENT);
        }
        const entry = requireActiveBoardEntry(catalog, boardSlug);
        const card = entry.board.tasks.find((task) => task.id === body.cardId);
        if (card === undefined) {
          return errorResponse(404, `Card not found: ${body.cardId}`);
        }
        if (typeof body.callerSessionId === 'string') {
          const role = classifySessionRole(catalog, body.callerSessionId.trim());
          if (role.kind === 'ambiguous') {
            return errorResponse(400, AMBIGUOUS_WORKER);
          }
          if (role.kind === 'worker') {
            const refusal = workerWriteRefusal(role.cardId, role.boardSlug === boardSlug, {
              kind: 'own',
              cardId: body.cardId,
            });
            if (refusal !== undefined) {
              return errorResponse(400, refusal);
            }
          }
          if (role.kind === 'triage') {
            const refusal = triageWriteRefusal(role.cardId, role.boardSlug === boardSlug, {
              kind: 'own',
              cardId: body.cardId,
            });
            if (refusal !== undefined) {
              return errorResponse(400, refusal);
            }
          }
        }
        const limit = entry.board.maxAttachmentBytes;
        if (limit === undefined) {
          return errorResponse(
            400,
            'Board setting maxAttachmentBytes is required before attaching files',
          );
        }
        if (bytes.byteLength > limit) {
          return errorResponse(400, `Attachment exceeds maxAttachmentBytes (${String(limit)})`);
        }
        const attachmentId = options.newId();
        const relativePath = `attachments/${attachmentId}`;
        const absolutePath = attachmentFilePath(options.dataDir, attachmentId);
        await writeBytes(absolutePath, bytes);
        try {
          const outcome = applyBoardCommand(
            entry.board,
            {
              type: 'addCardAttachment',
              input: {
                id: body.cardId,
                attachmentId,
                name: body.name,
                relativePath,
                byteLength: bytes.byteLength,
                nowIso: options.nowIso(),
              },
            },
            entry.events.length,
          );
          const nextEvents = [...entry.events, ...outcome.events];
          const nextCatalog: BoardCatalog = {
            boards: catalog.boards.map((boardEntry) =>
              boardEntry.slug === boardSlug
                ? { ...boardEntry, board: outcome.board, events: nextEvents }
                : boardEntry,
            ),
          };
          try {
            await writeDocument(nextCatalog, false);
          } catch (reason) {
            await unlinkFile(absolutePath);
            throw reason;
          }
          await emitBoardChanged();
          const stored = outcome.board.tasks
            .find((task) => task.id === body.cardId)
            ?.attachments?.find((item) => item.id === attachmentId);
          if (stored === undefined) {
            throw new Error(`Attachment not found: ${attachmentId}`);
          }
          return response(200, {
            attachment: {
              id: stored.id,
              name: stored.name,
              relativePath: stored.relativePath,
              byteLength: stored.byteLength,
              absolutePath,
            },
            ...boardDocumentResponse({ ...entry, board: outcome.board, events: nextEvents }),
          });
        } catch (reason) {
          try {
            await unlinkFile(absolutePath);
          } catch {
            // rollback best-effort
          }
          return errorResponse(400, messageOf(reason));
        }
      }).catch((reason) =>
        errorResponse(
          messageOf(reason).startsWith('Board not found:') ? 404 : 400,
          messageOf(reason),
        ),
      );
    }
    if (request.method === 'GET' && request.path.startsWith('/v1/attachments/')) {
      const attachmentId = decodeURIComponent(request.path.slice('/v1/attachments/'.length));
      const boardSlug = request.query?.boardSlug?.trim() ?? '';
      const cardId = request.query?.cardId?.trim() ?? '';
      if (boardSlug === '') {
        return errorResponse(400, 'boardSlug is required');
      }
      if (cardId === '') {
        return errorResponse(400, 'cardId is required');
      }
      return enqueue(async () => {
        const catalog = await openCatalog();
        if (catalog === undefined) {
          return errorResponse(404, MISSING_DOCUMENT);
        }
        const entry = requireActiveBoardEntry(catalog, boardSlug);
        const card = entry.board.tasks.find((task) => task.id === cardId);
        if (card === undefined) {
          return errorResponse(404, `Card not found: ${cardId}`);
        }
        const item = card.attachments?.find((attachment) => attachment.id === attachmentId);
        if (item === undefined) {
          return errorResponse(404, `Attachment not found: ${attachmentId}`);
        }
        let absolutePath: string;
        try {
          absolutePath = attachmentAbsolutePath(options.dataDir, item.relativePath);
        } catch (reason) {
          return errorResponse(400, messageOf(reason));
        }
        const bytes = await readBytes(absolutePath);
        if (bytes === undefined) {
          return errorResponse(404, `Attachment not found: ${attachmentId}`);
        }
        return response(200, {
          id: item.id,
          name: item.name,
          relativePath: item.relativePath,
          byteLength: item.byteLength,
          absolutePath,
          contentBase64: encodeContentBase64(bytes),
        });
      }).catch((reason) =>
        errorResponse(
          messageOf(reason).startsWith('Board not found:') ? 404 : 400,
          messageOf(reason),
        ),
      );
    }
    if (request.method === 'POST' && request.path === '/v1/locks/acquire') {
      return acquireLock(request.body);
    }
    if (request.method === 'GET' && request.path === '/v1/session-role') {
      const sessionId = request.query?.sessionId?.trim() ?? '';
      if (sessionId === '') {
        return errorResponse(400, 'sessionId is required');
      }
      return enqueue(async () => {
        const catalog = await openCatalog();
        if (catalog === undefined) {
          return errorResponse(404, MISSING_DOCUMENT);
        }
        const role = classifySessionRole(catalog, sessionId);
        if (role.kind === 'worker' || role.kind === 'triage') {
          return response(200, {
            kind: role.kind,
            boardSlug: role.boardSlug,
            cardId: role.cardId,
          });
        }
        return response(200, { kind: role.kind });
      });
    }
    if (request.method === 'GET' && request.path === '/v1/boards') {
      return enqueue(async () => {
        const catalog = await openCatalog();
        return catalog === undefined
          ? errorResponse(404, MISSING_DOCUMENT)
          : response(200, boardsListResponse(catalog));
      });
    }
    if (
      request.method === 'GET' &&
      request.path.startsWith('/v1/boards/') &&
      request.path.endsWith('/dispatch-idle')
    ) {
      const slug = decodeURIComponent(
        request.path.slice('/v1/boards/'.length, request.path.length - '/dispatch-idle'.length),
      );
      return enqueue(async () => {
        const catalog = await openCatalog();
        if (catalog === undefined) return errorResponse(404, MISSING_DOCUMENT);
        const entry = requireActiveBoardEntry(catalog, slug);
        return response(200, explainDispatchIdle(entry.board, options.nowIso()));
      }).catch((reason) =>
        errorResponse(
          messageOf(reason).startsWith('Board not found:') ? 404 : 400,
          messageOf(reason),
        ),
      );
    }
    if (
      request.method === 'GET' &&
      request.path.startsWith('/v1/boards/') &&
      request.path.endsWith('/cards')
    ) {
      const slug = decodeURIComponent(
        request.path.slice('/v1/boards/'.length, request.path.length - '/cards'.length),
      );
      return enqueue(async () => {
        const catalog = await openCatalog();
        if (catalog === undefined) return errorResponse(404, MISSING_DOCUMENT);
        const entry = requireActiveBoardEntry(catalog, slug);
        return response(200, {
          slug: entry.slug,
          name: entry.name,
          columns: BOARD_COLUMNS.map((column) => ({ id: column.id, title: column.title })),
          cards: entry.board.tasks.map((card) => cardListItem(card)),
        });
      }).catch((reason) =>
        errorResponse(
          messageOf(reason).startsWith('Board not found:') ? 404 : 400,
          messageOf(reason),
        ),
      );
    }
    if (request.method === 'POST' && request.path === '/v1/project-catalog') {
      const parsed = readProjectCatalogPost(request.body);
      if (parsed.kind === 'invalid') {
        return errorResponse(400, 'Invalid apply wire');
      }
      if (parsed.kind === 'unavailable') {
        projectCatalog = { status: 'unavailable', message: parsed.message };
      } else {
        projectCatalog = { status: 'ready', projects: parsed.projects };
      }
      return response(200, { ok: true });
    }
    if (request.method === 'GET' && request.path === '/v1/projects') {
      if (projectCatalog.status === 'ready') {
        return response(200, { projects: projectCatalog.projects });
      }
      return errorResponse(
        503,
        projectCatalog.status === 'unavailable'
          ? projectCatalog.message
          : projectCatalogUnavailableMessage(),
      );
    }
    if (request.method === 'POST' && request.path === '/v1/migrate') {
      return migrate(request.body);
    }
    if (request.method === 'POST' && request.path === '/v1/apply') {
      return apply(request.body);
    }
    if (request.method === 'POST' && request.path === '/v1/session/last-reply') {
      if (!isRecord(request.body)) {
        return errorResponse(400, 'Invalid apply wire');
      }
      const body = request.body;
      if (
        Object.keys(body).length !== 2 ||
        typeof body.boardSlug !== 'string' ||
        typeof body.cardId !== 'string' ||
        body.boardSlug.trim() === '' ||
        body.cardId.trim() === ''
      ) {
        return errorResponse(400, 'Invalid apply wire');
      }
      const boardSlug = body.boardSlug.trim();
      const cardId = body.cardId;
      const replyControl = options.sessionControl;
      let preparedReply:
        | { readonly sessionId: string; readonly timeoutMs?: number }
        | ServiceResponse;
      try {
        preparedReply = await enqueue(async () => {
          const catalog = await openCatalog();
          if (catalog === undefined) {
            return errorResponse(404, MISSING_DOCUMENT);
          }
          const entry = requireActiveBoardEntry(catalog, boardSlug);
          const card = entry.board.tasks.find((task) => task.id === cardId);
          if (card === undefined) {
            return errorResponse(404, `Card not found: ${cardId}`);
          }
          if (card.columnId !== 'running' || card.assigneeSessionId === undefined) {
            return errorResponse(400, 'Card must be running with a session');
          }
          if (replyControl === undefined) {
            return errorResponse(500, 'Session control is unavailable');
          }
          return {
            sessionId: card.assigneeSessionId,
            ...(entry.board.hostCallTimeoutMs === undefined
              ? {}
              : { timeoutMs: entry.board.hostCallTimeoutMs }),
          };
        });
      } catch (reason) {
        return errorResponse(
          messageOf(reason).startsWith('Board not found:') ? 404 : 400,
          messageOf(reason),
        );
      }
      if ('status' in preparedReply) {
        return preparedReply;
      }
      if (replyControl === undefined) {
        return errorResponse(500, 'Session control is unavailable');
      }
      try {
        const reply = await hostCall(preparedReply.timeoutMs, () =>
          replyControl.lastReply(preparedReply.sessionId),
        );
        return response(200, { reply });
      } catch (reason) {
        return errorResponse(400, messageOf(reason));
      }
    }
    if (request.method === 'POST' && request.path === '/v1/session/start') {
      if (!isRecord(request.body)) {
        return errorResponse(400, 'Invalid apply wire');
      }
      const body = request.body;
      if (!('boardSlug' in body) || typeof body.boardSlug !== 'string') {
        return errorResponse(400, 'boardSlug is required');
      }
      const boardSlug = body.boardSlug.trim();
      if (boardSlug === '') {
        return errorResponse(400, 'boardSlug is required');
      }
      const cardId = typeof body.cardId === 'string' ? body.cardId : '';
      if (cardId.trim() === '') {
        return errorResponse(400, 'Card not found: ');
      }
      if (options.startServiceSession === undefined) {
        return errorResponse(500, 'Session start is unavailable');
      }
      const startServiceSession = options.startServiceSession;
      type PreparedStart = {
        readonly prompt: string;
        readonly projectId: string;
        readonly title: string;
        readonly model?: string;
        readonly hostCallTimeoutMs?: number;
        readonly directory?: string;
        readonly worktreeRequired: boolean;
      };
      let prepared: PreparedStart | ServiceResponse;
      try {
        prepared = await enqueue(async () => {
          const catalog = await openCatalog();
          if (catalog === undefined) {
            return errorResponse(404, MISSING_DOCUMENT);
          }
          const entry = requireActiveBoardEntry(catalog, boardSlug);
          const ready = validateCardReadyToStart(entry.board, cardId);
          const worktree = resolveRootWorktree(entry.board, cardId);
          const prompt = buildSessionStartPromptWithPin(entry.board, ready, boardSlug);
          const model = resolveSessionStartModel(ready);
          assertGuestStartBounds({
            prompt,
            projectId: ready.assigneeProjectId,
            title: ready.title,
            ...(model === undefined ? {} : { model }),
          });
          return {
            prompt,
            projectId: ready.assigneeProjectId,
            title: ready.title,
            ...(model === undefined ? {} : { model }),
            ...(entry.board.hostCallTimeoutMs === undefined
              ? {}
              : { hostCallTimeoutMs: entry.board.hostCallTimeoutMs }),
            ...(worktree.directory === undefined ? {} : { directory: worktree.directory }),
            worktreeRequired: worktree.required,
          };
        });
      } catch (reason) {
        const message = messageOf(reason);
        return errorResponse(
          message.startsWith('Board not found:') || message.startsWith('Card not found:')
            ? 404
            : 400,
          message,
        );
      }
      if ('status' in prepared) {
        return prepared;
      }
      try {
        const started = await hostCall(prepared.hostCallTimeoutMs, () =>
          startServiceSession({
            prompt: prepared.prompt,
            projectId: prepared.projectId,
            title: prepared.title,
            ...(prepared.model === undefined ? {} : { model: prepared.model }),
            ...(prepared.directory === undefined ? {} : { directory: prepared.directory }),
          }),
        );
        try {
          const catalog = await enqueue(async () => openCatalog());
          const entry =
            catalog === undefined ? undefined : requireActiveBoardEntry(catalog, boardSlug);
          if (entry !== undefined) {
            verifyReturnedWorktreeDirectory(entry.board, cardId, started.directory);
            if (prepared.directory !== undefined && started.directory !== prepared.directory) {
              throw new Error('Host returned a different working directory');
            }
          }
        } catch (reason) {
          await bestEffortStop(
            started.sessionId,
            prepared.hostCallTimeoutMs,
            'after worktree mismatch',
          );
          return errorResponse(400, messageOf(reason));
        }
        return response(200, {
          sessionId: started.sessionId,
          directory: started.directory,
        });
      } catch (reason) {
        return errorResponse(400, messageOf(reason));
      }
    }
    if (request.method === 'POST' && request.path === '/v1/triage/run') {
      return handleManualTriageRun(request);
    }
    if (request.method === 'POST' && request.path === '/v1/dispatcher/tick') {
      const body = isRecord(request.body) ? request.body : {};
      const slugRaw = typeof body.boardSlug === 'string' ? body.boardSlug.trim() : '';
      return enqueue(async () => {
        const catalog = await openCatalog();
        if (catalog === undefined) {
          return errorResponse(404, MISSING_DOCUMENT);
        }
        const slugs =
          slugRaw === ''
            ? catalog.boards.filter((entry) => entry.archived !== true).map((entry) => entry.slug)
            : [slugRaw];
        if (slugRaw !== '') {
          const entry = findBoardEntry(catalog, slugRaw);
          if (entry === undefined || entry.archived === true) {
            return errorResponse(404, `Board not found: ${slugRaw}`);
          }
        }
        for (const slug of slugs) {
          schedulePass(slug, 'claim');
        }
        return response(200, { ok: true });
      });
    }
    return errorResponse(404, 'Not found');
  }

  // Column a card occupies for status polling: Blocked with the marker, live in Running,
  // or a live review-agent session (finish claim only after status becomes idle).
  function waitingInputColumn(card: TaskCard): WaitingInputTarget['column'] | undefined {
    if (card.assigneeSessionId === undefined) return undefined;
    if (card.columnId === 'blocked' && card.awaitingInput !== undefined) return 'blocked';
    if (card.columnId === 'running') return 'running';
    if (card.columnId === 'review') return 'review';
    return undefined;
  }

  // Cards the poller must watch on boards that set a poll interval.
  function listWaitingInputTargets(): Promise<readonly WaitingInputTarget[]> {
    return enqueue(async () => {
      const catalog = await openCatalog();
      if (catalog === undefined) return [];
      return catalog.boards
        .filter((entry) => entry.archived !== true)
        .flatMap((entry) => {
          const pollSeconds = entry.board.waitingInputPollSeconds;
          if (pollSeconds === undefined) return [];
          return entry.board.tasks.flatMap((card) => {
            const column = waitingInputColumn(card);
            if (column === undefined || card.assigneeSessionId === undefined) return [];
            return [
              {
                slug: entry.slug,
                cardId: card.id,
                sessionId: card.assigneeSessionId,
                pollSeconds,
                column,
                ...(entry.board.idleTicksBeforeReview === undefined
                  ? {}
                  : { idleTicksBeforeReview: entry.board.idleTicksBeforeReview }),
                ...(entry.board.hostCallTimeoutMs === undefined
                  ? {}
                  : { hostCallTimeoutMs: entry.board.hostCallTimeoutMs }),
                resumeOnBusy: entry.board.agentAskPolicy === undefined,
                ...(column === 'review' && card.lastTurnFinishedAtIso !== undefined
                  ? { hasTurnFinished: true as const }
                  : {}),
              },
            ];
          });
        });
    });
  }

  // Applies one poller decision to a card. Re-checks the card under the queue, so a card moved,
  // unblocked or re-sessioned meanwhile is left alone (returns false).
  function applyWaitingInputCommand(
    target: WaitingInputRef,
    column: WaitingInputTarget['column'],
    makeCommand: (card: TaskCard, nowIso: string) => BoardCommand,
  ): Promise<{ readonly applied: boolean; readonly hostCallTimeoutMs?: number }> {
    return enqueue(async () => {
      const catalog = await openCatalog();
      if (catalog === undefined) return { applied: false };
      const entry = catalog.boards.find(
        (candidate) => candidate.slug === target.slug && candidate.archived !== true,
      );
      const card = entry?.board.tasks.find((task) => task.id === target.cardId);
      if (
        entry === undefined ||
        card === undefined ||
        waitingInputColumn(card) !== column ||
        card.assigneeSessionId !== target.sessionId
      ) {
        return { applied: false };
      }
      const hostCallTimeoutMs = entry.board.hostCallTimeoutMs;
      const command = makeCommand(card, options.nowIso());
      const applied = applyBoardCommand(entry.board, command, entry.events.length);
      const approved =
        command.type === 'requestReview'
          ? withAutoApprove(
              applied.board,
              applied.events,
              card.id,
              options.nowIso(),
              entry.events.length + applied.events.length,
            )
          : { board: applied.board, events: [...applied.events] };
      await writeDocument(
        {
          boards: catalog.boards.map((candidate) =>
            candidate.slug === entry.slug
              ? {
                  ...candidate,
                  board: approved.board,
                  events: [...candidate.events, ...approved.events],
                }
              : candidate,
          ),
        },
        false,
      );
      await emitBoardChanged();
      const wake = wakeModeAfterApply(command.type, entry.board, approved.board);
      if (wake !== undefined) {
        schedulePass(entry.slug, wake);
      }
      return {
        applied: true,
        ...(hostCallTimeoutMs === undefined ? {} : { hostCallTimeoutMs }),
      };
    });
  }

  // Resumes one awaiting card after the host reported its session busy.
  function resumeWaitingInput(target: WaitingInputRef): Promise<boolean> {
    return applyWaitingInputCommand(target, 'blocked', (card, nowIso) => ({
      type: 'resumeBlockedSession',
      input: { id: card.id, nowIso },
    })).then((result) => result.applied);
  }

  // Parks one running card after the host reported its session waiting for the user. The kind of
  // the wait is unknown here: no ask event was seen.
  function blockWaitingSession(target: WaitingInputRef): Promise<boolean> {
    return applyWaitingInputCommand(target, 'running', (card, nowIso) => ({
      type: 'blockAwaitingInput',
      input: { id: card.id, kind: 'unknown', nowIso },
    })).then((result) => result.applied);
  }

  async function reviewIdleSession(target: WaitingInputRef): Promise<boolean> {
    const result = await applyWaitingInputCommand(target, 'running', (card, nowIso) => ({
      type: 'requestReview',
      input: { id: card.id, summary: IDLE_REVIEW_SUMMARY, nowIso },
    }));
    if (!result.applied) {
      return false;
    }
    await bestEffortStop(target.sessionId, result.hostCallTimeoutMs, 'after idle review');
    return true;
  }

  // Clears a review-agent claim after the host reports the session idle and a turn-finished
  // was recorded. Re-checks under the queue; no-op when the claim moved or has no turn stamp.
  async function finishReviewAgentIdle(target: WaitingInputRef): Promise<boolean> {
    const result = await enqueue(async () => {
      const catalog = await openCatalog();
      if (catalog === undefined) {
        return { applied: false as const };
      }
      const entry = catalog.boards.find(
        (candidate) => candidate.slug === target.slug && candidate.archived !== true,
      );
      const card = entry?.board.tasks.find((task) => task.id === target.cardId);
      if (
        entry === undefined ||
        card === undefined ||
        card.columnId !== 'review' ||
        card.assigneeSessionId !== target.sessionId ||
        card.lastTurnFinishedAtIso === undefined
      ) {
        return { applied: false as const };
      }
      const hostCallTimeoutMs = entry.board.hostCallTimeoutMs;
      const finished = finishReviewAgentTurn(entry.board, {
        id: card.id,
        nowIso: options.nowIso(),
      });
      await writeDocument(
        {
          boards: catalog.boards.map((candidate) =>
            candidate.slug === entry.slug ? { ...candidate, board: finished } : candidate,
          ),
        },
        false,
      );
      await emitBoardChanged();
      return {
        applied: true as const,
        ...(hostCallTimeoutMs === undefined ? {} : { hostCallTimeoutMs }),
      };
    });
    if (!result.applied) {
      return false;
    }
    await bestEffortStop(target.sessionId, result.hostCallTimeoutMs, 'after review idle');
    return true;
  }

  function setIdleCardIds(slug: string, cardIds: readonly string[]): void {
    const prefix = `${slug}\0`;
    for (const key of idleCardKeys) {
      if (key.startsWith(prefix)) {
        idleCardKeys.delete(key);
      }
    }
    for (const cardId of cardIds) {
      idleCardKeys.add(`${prefix}${cardId}`);
    }
  }

  function enqueueClaim(slug: string): void {
    schedulePass(slug, 'claim');
  }

  function listPollBoards(): Promise<
    readonly { readonly slug: string; readonly pollSeconds: number }[]
  > {
    return enqueue(async () => {
      const catalog = await openCatalog();
      if (catalog === undefined) return [];
      const boards: { slug: string; pollSeconds: number }[] = [];
      for (const entry of catalog.boards) {
        if (entry.archived === true) continue;
        const pollSeconds = entry.board.waitingInputPollSeconds;
        if (pollSeconds === undefined) continue;
        boards.push({ slug: entry.slug, pollSeconds });
      }
      return boards;
    });
  }

  async function reclaimGoneSession(target: WaitingInputRef): Promise<boolean> {
    return enqueue(async () => {
      const catalog = await openCatalog();
      if (catalog === undefined) {
        return false;
      }
      const entry = catalog.boards.find(
        (board) => board.slug === target.slug && board.archived !== true,
      );
      const card = entry?.board.tasks.find((task) => task.id === target.cardId);
      if (
        entry === undefined ||
        card === undefined ||
        card.columnId !== 'running' ||
        card.assigneeSessionId !== target.sessionId
      ) {
        return false;
      }
      const next = reclaimRunningCard(
        entry.board,
        entry.events,
        card.id,
        ORPHAN_SESSION_GONE_REASON,
        options.nowIso(),
      );
      await writeBoardEntry(target.slug, next.board, next.events);
      return true;
    });
  }

  async function sweepGoneSessions(): Promise<void> {
    const status = options.sessionStatus;
    if (status === undefined) {
      return;
    }
    const catalog = await enqueue(async () => openCatalog());
    if (catalog === undefined) {
      return;
    }
    const targets: WaitingInputRef[] = [];
    for (const entry of catalog.boards) {
      if (entry.archived === true) continue;
      for (const card of entry.board.tasks) {
        if (card.columnId === 'running' && card.assigneeSessionId !== undefined) {
          targets.push({
            slug: entry.slug,
            cardId: card.id,
            sessionId: card.assigneeSessionId,
          });
        }
      }
    }
    for (const target of targets) {
      const entry = catalog.boards.find((board) => board.slug === target.slug);
      try {
        await hostCall(entry?.board.hostCallTimeoutMs, () => status(target.sessionId));
      } catch (reason) {
        if (!isSessionGone(reason)) {
          console.error(`Session status failed for card ${target.cardId}: ${messageOf(reason)}`);
          continue;
        }
        await reclaimGoneSession(target);
      }
    }
  }

  async function scheduleStartupClaims(): Promise<void> {
    await sweepGoneSessions();
    const catalog = await enqueue(async () => openCatalog());
    if (catalog === undefined) {
      return;
    }
    for (const entry of catalog.boards) {
      if (entry.archived !== true) {
        schedulePass(entry.slug, 'claim');
      }
    }
  }

  return {
    handle,
    flushDispatcherPasses: () => passesTail,
    listWaitingInputTargets,
    resumeWaitingInput,
    blockWaitingSession,
    reviewIdleSession,
    finishReviewAgentIdle,
    setIdleCardIds,
    scheduleStartupClaims,
    enqueueClaim,
    reclaimGoneSession,
    listPollBoards,
  };
}
