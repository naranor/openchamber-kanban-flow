import {
  applyBoardCommand,
  attachClaimedSession,
  attachGoalJudgeSession,
  attachReviewAgentSession,
  attachTriageAgentSession,
  type BoardEvent,
  type BoardState,
  beginGoalJudgeClaim,
  beginReviewAgentClaim,
  beginTriageAgentClaim,
  buildGoalJudgeSessionPrompt,
  buildReviewAgentPrompt,
  buildSessionStartPromptWithPin,
  buildTriageAgentPrompt,
  cardHasOpenRunAttempt,
  claimCardRunning,
  failGoalJudgeClaim,
  failReviewAgentClaim,
  failTriageAgentClaim,
  listDispatchClaimCandidates,
  listGoalJudgeClaimCandidates,
  listReviewClaimCandidates,
  listTriageClaimCandidates,
  reclaimOrphanRunning,
  resolveSessionStartModel,
  rollbackFailedClaim,
  setCardAssignee,
  stampEventSeqs,
  type TaskCard,
  resolveRootWorktree,
  validateCardReadyToStart,
  verifyReturnedWorktreeDirectory,
  confirmRootWorktreeBinding,
} from '../domain/index.ts';
import { assertGuestStartBounds } from './hostSessions.ts';
import { classifyHostStartUnavailability } from './machineUnavailability.ts';

export type DispatcherPassMode = 'claim';

export type DispatcherPassResult = {
  readonly board: BoardState;
  readonly events: readonly BoardEvent[];
  readonly mutated: boolean;
};

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function claimProjectId(board: BoardState, card: TaskCard): string | undefined {
  if (card.assigneeProjectId !== undefined) {
    return card.assigneeProjectId;
  }
  const fallback = board.defaultProjectId;
  if (fallback === undefined || fallback.trim() === '') {
    return undefined;
  }
  return fallback;
}

function dispatchSlotCount(board: BoardState, projectId?: string): number {
  return board.tasks.filter((task) => {
    const triageInFlight =
      task.columnId === 'triage' &&
      (task.triageAgentPending === true || task.assigneeSessionId !== undefined);
    const reviewInFlight =
      task.columnId === 'review' &&
      (task.reviewAgentPending === true || task.assigneeSessionId !== undefined);
    const judgeInFlight = task.goalJudgePending === true || task.goalJudgeSessionId !== undefined;
    const occupied =
      task.columnId === 'running' || triageInFlight || reviewInFlight || judgeInFlight;
    if (!occupied) {
      return false;
    }
    return projectId === undefined || task.assigneeProjectId === projectId;
  }).length;
}

function appendFailureCount(card: TaskCard): TaskCard {
  const next = (card.dispatchFailureCount ?? 0) + 1;
  return { ...card, dispatchFailureCount: next };
}

export const ORPHAN_NO_SESSION_REASON = 'Running card has no session';
export const ORPHAN_SESSION_GONE_REASON = 'Host session is gone';

export function noteDispatchFailure(
  board: BoardState,
  events: readonly BoardEvent[],
  cardId: string,
  reason: string,
  nowIso: string,
): {
  readonly board: BoardState;
  readonly events: readonly BoardEvent[];
  readonly parked: boolean;
} {
  if (board.dispatchFailureLimit === undefined) {
    return { board, events, parked: false };
  }
  const card = board.tasks.find((task) => task.id === cardId);
  if (card === undefined) {
    return { board, events, parked: false };
  }
  const withCount = appendFailureCount(card);
  const counted = replaceTask(board, withCount);
  if ((withCount.dispatchFailureCount ?? 0) < board.dispatchFailureLimit) {
    return { board: counted, events, parked: false };
  }
  const parked = applyBoardCommand(
    counted,
    {
      type: 'blockCard',
      input: { id: cardId, reason, blockType: 'needs_input', nowIso },
    },
    events.length,
  );
  return { board: parked.board, events: [...events, ...parked.events], parked: true };
}

function reclaimEvents(card: TaskCard, priorLength: number, nowIso: string): readonly BoardEvent[] {
  const moved = {
    kind: 'card.moved' as const,
    cardId: card.id,
    fromColumnId: 'running' as const,
    toColumnId: 'ready' as const,
    timestamp: nowIso,
  };
  if (!cardHasOpenRunAttempt(card)) {
    return stampEventSeqs(priorLength, [moved]);
  }
  return stampEventSeqs(priorLength, [
    {
      kind: 'card.run_ended',
      cardId: card.id,
      outcome: 'abandoned',
      timestamp: nowIso,
    },
    moved,
  ]);
}

export function reclaimRunningCard(
  board: BoardState,
  events: readonly BoardEvent[],
  cardId: string,
  reason: string,
  nowIso: string,
): {
  readonly board: BoardState;
  readonly events: readonly BoardEvent[];
  readonly parked: boolean;
} {
  const card = board.tasks.find((task) => task.id === cardId);
  if (card === undefined || card.columnId !== 'running') {
    return { board, events, parked: false };
  }
  const reclaimed = reclaimOrphanRunning(board, { id: cardId, nowIso });
  const withEvents = [...events, ...reclaimEvents(card, events.length, nowIso)];
  return noteDispatchFailure(reclaimed, withEvents, cardId, reason, nowIso);
}

export function reclaimNoSessionOrphans(options: {
  readonly board: BoardState;
  readonly events: readonly BoardEvent[];
  readonly nowIso: string;
  readonly skipCardIds: ReadonlySet<string>;
}): {
  readonly board: BoardState;
  readonly events: readonly BoardEvent[];
  readonly mutated: boolean;
  readonly parkedIds: readonly string[];
} {
  let board = options.board;
  let events = [...options.events];
  let mutated = false;
  const parkedIds: string[] = [];
  const ids = board.tasks
    .filter(
      (task) =>
        task.columnId === 'running' &&
        task.assigneeSessionId === undefined &&
        !options.skipCardIds.has(task.id),
    )
    .map((task) => task.id);
  for (const cardId of ids) {
    const next = reclaimRunningCard(
      board,
      events,
      cardId,
      ORPHAN_NO_SESSION_REASON,
      options.nowIso,
    );
    board = next.board;
    events = [...next.events];
    mutated = true;
    if (next.parked) {
      parkedIds.push(cardId);
    }
  }
  return { board, events, mutated, parkedIds };
}

function replaceTask(board: BoardState, next: TaskCard): BoardState {
  return {
    ...board,
    tasks: board.tasks.map((task) => (task.id === next.id ? next : task)),
  };
}

export type PreparedClaim = {
  readonly kind: 'ready' | 'triage' | 'review' | 'goal-judge';
  readonly cardId: string;
  readonly projectId: string;
  readonly title: string;
  readonly prompt: string;
  readonly model?: string;
  readonly hostCallTimeoutMs?: number;
  readonly directory?: string;
};

export function prepareNextClaim(options: {
  readonly board: BoardState;
  readonly events: readonly BoardEvent[];
  readonly nowIso: string;
  readonly skipCardIds: Set<string>;
  readonly boardSlug: string;
}): {
  readonly board: BoardState;
  readonly events: readonly BoardEvent[];
  readonly mutated: boolean;
  readonly prepared: PreparedClaim | undefined;
} {
  let board = options.board;
  let events = [...options.events];
  let mutated = false;
  const maxConcurrentRunning = board.maxConcurrentRunning;
  if (maxConcurrentRunning === undefined) {
    return { board, events, mutated, prepared: undefined };
  }
  const candidates = [
    ...listDispatchClaimCandidates(board, options.nowIso),
    ...listTriageClaimCandidates(board),
    ...listReviewClaimCandidates(board),
    ...listGoalJudgeClaimCandidates(board),
  ];
  for (const candidate of candidates) {
    if (options.skipCardIds.has(candidate.id)) {
      continue;
    }
    const reusesOwnRunningSlot =
      candidate.columnId === 'running' &&
      candidate.goalAwaitingJudge === true &&
      candidate.goalJudgeSessionId === undefined &&
      candidate.goalJudgePending !== true;
    const globalSlots = dispatchSlotCount(board) - (reusesOwnRunningSlot ? 1 : 0);
    if (globalSlots >= maxConcurrentRunning) {
      continue;
    }
    const projectId = claimProjectId(board, candidate);
    if (
      board.maxConcurrentRunningPerProject !== undefined &&
      projectId !== undefined &&
      dispatchSlotCount(board, projectId) - (reusesOwnRunningSlot ? 1 : 0) >=
        board.maxConcurrentRunningPerProject
    ) {
      continue;
    }
    if (candidate.assigneeProjectId === undefined && projectId !== undefined) {
      board = setCardAssignee(board, {
        id: candidate.id,
        projectId,
        nowIso: options.nowIso,
      });
      const assigned = stampEventSeqs(events.length, [
        {
          kind: 'card.assigned',
          cardId: candidate.id,
          projectId,
          timestamp: options.nowIso,
        },
      ]);
      events = [...events, ...assigned];
      mutated = true;
    }
    try {
      if (candidate.columnId === 'triage') {
        const current = board.tasks.find((task) => task.id === candidate.id);
        if (current === undefined || current.assigneeProjectId === undefined) {
          throw new Error('Project is required to start');
        }
        const prompt = buildTriageAgentPrompt(current, options.boardSlug);
        const model = resolveSessionStartModel(current);
        assertGuestStartBounds({
          prompt,
          projectId: current.assigneeProjectId,
          title: current.title,
          ...(model === undefined ? {} : { model }),
        });
        const claimed = beginTriageAgentClaim(board, {
          id: candidate.id,
          nowIso: options.nowIso,
        });
        return {
          board: claimed,
          events,
          mutated: true,
          prepared: {
            kind: 'triage',
            cardId: candidate.id,
            projectId: current.assigneeProjectId,
            title: current.title,
            prompt,
            ...(model === undefined ? {} : { model }),
            ...(board.hostCallTimeoutMs === undefined
              ? {}
              : { hostCallTimeoutMs: board.hostCallTimeoutMs }),
          },
        };
      }
      if (candidate.columnId === 'review') {
        const current = board.tasks.find((task) => task.id === candidate.id);
        if (current === undefined) {
          throw new Error('Card not found');
        }
        const projectId = current.assigneeProjectId;
        if (projectId === undefined) {
          throw new Error('Project is required to start');
        }
        const prompt = buildReviewAgentPrompt(current, options.boardSlug);
        const model = resolveSessionStartModel(current);
        assertGuestStartBounds({
          prompt,
          projectId,
          title: current.title,
          ...(model === undefined ? {} : { model }),
        });
        const claimed = beginReviewAgentClaim(board, {
          id: candidate.id,
          nowIso: options.nowIso,
        });
        return {
          board: claimed,
          events,
          mutated: true,
          prepared: {
            kind: 'review',
            cardId: candidate.id,
            projectId,
            title: current.title,
            prompt,
            ...(model === undefined ? {} : { model }),
            ...(board.hostCallTimeoutMs === undefined
              ? {}
              : { hostCallTimeoutMs: board.hostCallTimeoutMs }),
          },
        };
      }
      if (candidate.goalAwaitingJudge === true && candidate.goalPendingReply !== undefined) {
        const current = board.tasks.find((task) => task.id === candidate.id);
        if (
          current === undefined ||
          current.assigneeProjectId === undefined ||
          current.goalPendingReply === undefined
        ) {
          throw new Error('Project is required to start');
        }
        const prompt = buildGoalJudgeSessionPrompt(current, current.goalPendingReply);
        const model = resolveSessionStartModel(current);
        assertGuestStartBounds({
          prompt,
          projectId: current.assigneeProjectId,
          title: current.title,
          ...(model === undefined ? {} : { model }),
        });
        const claimed = beginGoalJudgeClaim(board, {
          id: candidate.id,
          nowIso: options.nowIso,
        });
        return {
          board: claimed,
          events,
          mutated: true,
          prepared: {
            kind: 'goal-judge',
            cardId: candidate.id,
            projectId: current.assigneeProjectId,
            title: current.title,
            prompt,
            ...(model === undefined ? {} : { model }),
            ...(board.hostCallTimeoutMs === undefined
              ? {}
              : { hostCallTimeoutMs: board.hostCallTimeoutMs }),
          },
        };
      }
      const ready = validateCardReadyToStart(board, candidate.id);
      const worktree = resolveRootWorktree(board, candidate.id);
      const prompt = buildSessionStartPromptWithPin(board, ready, options.boardSlug);
      const model = resolveSessionStartModel(ready);
      assertGuestStartBounds({
        prompt,
        projectId: ready.assigneeProjectId,
        title: ready.title,
        ...(model === undefined ? {} : { model }),
      });
      const claimed = claimCardRunning(board, {
        id: candidate.id,
        projectId: ready.assigneeProjectId,
        nowIso: options.nowIso,
      });
      const claimedEvents = stampEventSeqs(events.length, [
        {
          kind: 'card.moved',
          cardId: candidate.id,
          fromColumnId: 'ready',
          toColumnId: 'running',
          timestamp: options.nowIso,
        },
      ]);
      return {
        board: claimed,
        events: [...events, ...claimedEvents],
        mutated: true,
        prepared: {
          kind: 'ready',
          cardId: candidate.id,
          projectId: ready.assigneeProjectId,
          title: ready.title,
          prompt,
          ...(model === undefined ? {} : { model }),
          ...(board.hostCallTimeoutMs === undefined
            ? {}
            : { hostCallTimeoutMs: board.hostCallTimeoutMs }),
          ...(worktree.directory === undefined ? {} : { directory: worktree.directory }),
        },
      };
    } catch (reason) {
      options.skipCardIds.add(candidate.id);
      const failed = recordStartFailure(
        board,
        events,
        candidate.id,
        messageOf(reason),
        options.nowIso,
      );
      board = failed.board;
      events = [...failed.events];
      mutated = true;
    }
  }
  return { board, events, mutated, prepared: undefined };
}

function parkMachineStartFailure(
  board: BoardState,
  priorEvents: readonly BoardEvent[],
  cardId: string,
  errorText: string,
  nowIso: string,
): { readonly board: BoardState; readonly events: readonly BoardEvent[] } {
  let nextBoard = board;
  const claimed = nextBoard.tasks.find((task) => task.id === cardId);
  if (claimed === undefined) {
    return { board, events: priorEvents };
  }
  if (claimed.columnId === 'review' && claimed.reviewAgentPending === true) {
    nextBoard = failReviewAgentClaim(nextBoard, { id: cardId, reason: errorText, nowIso });
  } else if (claimed.goalJudgePending === true) {
    nextBoard = failGoalJudgeClaim(nextBoard, { id: cardId, nowIso });
  } else if (claimed.columnId === 'triage' && claimed.triageAgentPending === true) {
    nextBoard = failTriageAgentClaim(nextBoard, { id: cardId, reason: errorText, nowIso });
  }
  const current = nextBoard.tasks.find((task) => task.id === cardId);
  if (
    current === undefined ||
    current.columnId === 'blocked' ||
    current.columnId === 'done' ||
    current.columnId === 'archived'
  ) {
    return { board: nextBoard, events: priorEvents };
  }
  const parked = applyBoardCommand(
    nextBoard,
    {
      type: 'blockCard',
      input: { id: cardId, reason: errorText, blockType: 'capability', nowIso },
    },
    priorEvents.length,
  );
  return { board: parked.board, events: [...priorEvents, ...parked.events] };
}

export function applyHostStartFailure(
  board: BoardState,
  events: readonly BoardEvent[],
  cardId: string,
  reason: unknown,
  nowIso: string,
): DispatcherPassResult {
  const errorText = messageOf(reason);
  const failed =
    classifyHostStartUnavailability(reason) === undefined
      ? recordStartFailure(board, events, cardId, errorText, nowIso)
      : parkMachineStartFailure(board, events, cardId, errorText, nowIso);
  return {
    board: failed.board,
    events: failed.events,
    mutated: failed.board !== board || failed.events.length !== events.length,
  };
}

export function commitClaimAfterStart(options: {
  readonly board: BoardState;
  readonly events: readonly BoardEvent[];
  readonly prepared: PreparedClaim;
  readonly started: { readonly sessionId: string; readonly directory: string | null };
  readonly nowIso: string;
}): DispatcherPassResult & { readonly raceSkipped: boolean } {
  const { board, events, prepared, started, nowIso } = options;
  const current = board.tasks.find((task) => task.id === prepared.cardId);
  if (prepared.kind === 'triage') {
    if (
      current === undefined ||
      current.columnId !== 'triage' ||
      current.triageAgentPending !== true ||
      current.assigneeSessionId !== undefined
    ) {
      const orphan = `orphan sessionId=${started.sessionId}${
        started.directory === null ? '' : `; directory=${started.directory}`
      }`;
      console.error(`Dispatcher race skip for card ${prepared.cardId}: ${orphan}`);
      return { board, events, mutated: false, raceSkipped: true };
    }
    try {
      const attached = attachTriageAgentSession(board, {
        id: prepared.cardId,
        projectId: prepared.projectId,
        sessionId: started.sessionId,
        nowIso,
      });
      const attachedEvents = stampEventSeqs(events.length, [
        {
          kind: 'card.session_started',
          cardId: prepared.cardId,
          sessionId: started.sessionId,
          projectId: prepared.projectId,
          timestamp: nowIso,
        },
      ]);
      return {
        board: attached,
        events: [...events, ...attachedEvents],
        mutated: true,
        raceSkipped: false,
      };
    } catch (reason) {
      const detail = `${messageOf(reason)}; orphan sessionId=${started.sessionId}${
        started.directory === null ? '' : `; directory=${started.directory}`
      }`;
      const failed = recordStartFailure(board, events, prepared.cardId, detail, nowIso);
      return {
        board: failed.board,
        events: failed.events,
        mutated: true,
        raceSkipped: false,
      };
    }
  }
  if (prepared.kind === 'review' || prepared.kind === 'goal-judge') {
    const reviewOk =
      prepared.kind === 'review' &&
      current !== undefined &&
      current.columnId === 'review' &&
      current.reviewAgentPending === true &&
      current.assigneeSessionId === undefined;
    const judgeOk =
      prepared.kind === 'goal-judge' &&
      current !== undefined &&
      current.columnId === 'running' &&
      current.goalJudgePending === true &&
      current.goalJudgeSessionId === undefined &&
      current.assigneeSessionId !== undefined;
    if (!reviewOk && !judgeOk) {
      const orphan = `orphan sessionId=${started.sessionId}${
        started.directory === null ? '' : `; directory=${started.directory}`
      }`;
      console.error(`Dispatcher race skip for card ${prepared.cardId}: ${orphan}`);
      return { board, events, mutated: false, raceSkipped: true };
    }
    try {
      const attached =
        prepared.kind === 'review'
          ? attachReviewAgentSession(board, {
              id: prepared.cardId,
              projectId: prepared.projectId,
              sessionId: started.sessionId,
              nowIso,
            })
          : attachGoalJudgeSession(board, {
              id: prepared.cardId,
              projectId: prepared.projectId,
              sessionId: started.sessionId,
              nowIso,
            });
      const attachedEvents = stampEventSeqs(events.length, [
        {
          kind: 'card.session_started',
          cardId: prepared.cardId,
          sessionId: started.sessionId,
          projectId: prepared.projectId,
          timestamp: nowIso,
        },
      ]);
      return {
        board: attached,
        events: [...events, ...attachedEvents],
        mutated: true,
        raceSkipped: false,
      };
    } catch (reason) {
      const detail = `${messageOf(reason)}; orphan sessionId=${started.sessionId}${
        started.directory === null ? '' : `; directory=${started.directory}`
      }`;
      const failed = recordStartFailure(board, events, prepared.cardId, detail, nowIso);
      return {
        board: failed.board,
        events: failed.events,
        mutated: true,
        raceSkipped: false,
      };
    }
  }
  if (
    current === undefined ||
    current.columnId !== 'running' ||
    current.assigneeSessionId !== undefined ||
    !cardHasOpenRunAttempt(current)
  ) {
    const orphan = `orphan sessionId=${started.sessionId}${
      started.directory === null ? '' : `; directory=${started.directory}`
    }`;
    console.error(`Dispatcher race skip for card ${prepared.cardId}: ${orphan}`);
    return { board, events, mutated: false, raceSkipped: true };
  }
  try {
    const confirmed = verifyReturnedWorktreeDirectory(board, prepared.cardId, started.directory);
    const currentRoute = resolveRootWorktree(board, prepared.cardId);
    if (
      prepared.directory !== undefined &&
      currentRoute.directory !== undefined &&
      currentRoute.directory !== prepared.directory
    ) {
      throw new Error('Prepared worktree changed during start');
    }
    if (prepared.directory !== undefined && started.directory !== prepared.directory) {
      throw new Error('Host returned a different working directory');
    }
    const bound =
      confirmed === undefined
        ? board
        : confirmRootWorktreeBinding(board, {
            cardId: prepared.cardId,
            directory: confirmed,
            projectId: prepared.projectId,
            nowIso,
          });
    const attached = attachClaimedSession(bound, {
      id: prepared.cardId,
      projectId: prepared.projectId,
      sessionId: started.sessionId,
      nowIso,
    });
    const attachedEvents = stampEventSeqs(events.length, [
      {
        kind: 'card.session_started',
        cardId: prepared.cardId,
        sessionId: started.sessionId,
        projectId: prepared.projectId,
        timestamp: nowIso,
      },
      {
        kind: 'card.run_started',
        cardId: prepared.cardId,
        sessionId: started.sessionId,
        timestamp: nowIso,
      },
    ]);
    return {
      board: attached,
      events: [...events, ...attachedEvents],
      mutated: true,
      raceSkipped: false,
    };
  } catch (reason) {
    const detail = `${messageOf(reason)}; orphan sessionId=${started.sessionId}${
      started.directory === null ? '' : `; directory=${started.directory}`
    }`;
    const failed = recordStartFailure(board, events, prepared.cardId, detail, nowIso);
    return {
      board: failed.board,
      events: failed.events,
      mutated: true,
      raceSkipped: true,
    };
  }
}

function recordStartFailure(
  board: BoardState,
  priorEvents: readonly BoardEvent[],
  cardId: string,
  errorText: string,
  nowIso: string,
): { readonly board: BoardState; readonly events: readonly BoardEvent[] } {
  let nextBoard = board;
  let nextEvents = [...priorEvents];
  const claimed = nextBoard.tasks.find((task) => task.id === cardId);
  if (
    claimed !== undefined &&
    claimed.columnId === 'review' &&
    claimed.reviewAgentPending === true
  ) {
    nextBoard = failReviewAgentClaim(nextBoard, { id: cardId, reason: errorText, nowIso });
  } else if (claimed !== undefined && claimed.goalJudgePending === true) {
    nextBoard = failGoalJudgeClaim(nextBoard, { id: cardId, nowIso });
  } else if (
    claimed !== undefined &&
    claimed.columnId === 'triage' &&
    claimed.triageAgentPending === true
  ) {
    nextBoard = failTriageAgentClaim(nextBoard, { id: cardId, reason: errorText, nowIso });
  } else if (
    claimed !== undefined &&
    claimed.columnId === 'running' &&
    claimed.assigneeSessionId === undefined
  ) {
    nextBoard = rollbackFailedClaim(nextBoard, { id: cardId, nowIso });
    const rolled = stampEventSeqs(nextEvents.length, [
      {
        kind: 'card.run_ended',
        cardId,
        outcome: 'abandoned',
        timestamp: nowIso,
      },
      {
        kind: 'card.moved',
        cardId,
        fromColumnId: 'running',
        toColumnId: 'ready',
        timestamp: nowIso,
      },
    ]);
    nextEvents = [...nextEvents, ...rolled];
  }
  const noted = noteDispatchFailure(nextBoard, nextEvents, cardId, errorText, nowIso);
  return { board: noted.board, events: noted.events };
}

export function coalesceDispatcherMode(
  current: DispatcherPassMode | undefined,
  next: DispatcherPassMode,
): DispatcherPassMode {
  return current ?? next;
}

export function wakeModeAfterApply(
  type: string,
  before: BoardState,
  after: BoardState,
): DispatcherPassMode | undefined {
  if (
    type === 'recordGoalJudgePending' ||
    type === 'clearGoalJudgePending' ||
    type === 'retryGoalContinue'
  ) {
    return undefined;
  }
  if (type === 'applyGoalJudge') {
    const goalBlocked = after.tasks.some((task) => {
      if (task.columnId !== 'blocked') {
        return false;
      }
      return before.tasks.find((prior) => prior.id === task.id)?.columnId === 'running';
    });
    return goalBlocked ? 'claim' : undefined;
  }
  if (type === 'heartbeatCard') {
    return undefined;
  }
  if (
    type === 'addComment' ||
    type === 'addAgentComment' ||
    type === 'setUserLabel' ||
    type === 'setBoardFilters' ||
    type === 'setBoardAutoDecompose' ||
    type === 'setMaxAttachmentBytes' ||
    type === 'removeCardAttachment'
  ) {
    return undefined;
  }
  // Wake matrix: createCard / applySwarmTemplate → claim when newly created ready tasks exist.
  if (type === 'createCard' || type === 'createCardGraph' || type === 'applySwarmTemplate') {
    const beforeIds = new Set(before.tasks.map((task) => task.id));
    const createdReady = after.tasks.some(
      (task) =>
        !beforeIds.has(task.id) && (task.columnId === 'ready' || task.columnId === 'triage'),
    );
    return createdReady ? 'claim' : undefined;
  }
  if (type === 'editCardFields' || type === 'updateCard') {
    const readyFieldChanged = after.tasks.some((task) => {
      if (task.columnId !== 'ready') {
        return false;
      }
      const prior = before.tasks.find((entry) => entry.id === task.id);
      if (prior === undefined) {
        return false;
      }
      if (prior.priority !== task.priority) {
        return true;
      }
      return type === 'editCardFields' && prior.assigneeProjectId !== task.assigneeProjectId;
    });
    return readyFieldChanged ? 'claim' : undefined;
  }
  if (type === 'setCardAssignee' || type === 'clearCardAssignee') {
    const assigneeChangedOnReady = after.tasks.some((task) => {
      if (task.columnId !== 'ready') {
        return false;
      }
      const prior = before.tasks.find((entry) => entry.id === task.id);
      return prior !== undefined && prior.assigneeProjectId !== task.assigneeProjectId;
    });
    return assigneeChangedOnReady ? 'claim' : undefined;
  }
  if (type === 'deleteCard' || type === 'deleteCards') {
    const readyEligible = (state: BoardState): number =>
      state.tasks.filter((task) => task.columnId === 'ready').length;
    const runningCount = (state: BoardState): number =>
      state.tasks.filter((task) => task.columnId === 'running').length;
    if (
      readyEligible(before) !== readyEligible(after) ||
      runningCount(before) !== runningCount(after)
    ) {
      return 'claim';
    }
    return undefined;
  }
  return 'claim';
}
