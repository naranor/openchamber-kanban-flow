import type { BoardState, CardRunAttempt, TaskCard } from './board.ts';

export type GoalJudgeStatus = 'match' | 'pending';
export type GoalVerdict = 'match' | 'continue' | 'unreachable';

export interface GoalFieldInput {
  readonly goal?: boolean | null;
  readonly goalMoveLimit?: number | null;
}

const GOAL_JUDGE_OUTCOME_LINES = [
  'unreachable means the goal cannot be met by more work on this card.',
  'needs_input means a human must supply missing information before work can continue. needs_input is not a verdict: choose unreachable and name the missing input in reason.',
] as const;

const GOAL_JUDGE_SYSTEM = [
  'Reply with only a JSON object {"verdict":"match"|"continue"|"unreachable","reason":"..."}. No markdown fences. No other keys. No prose.',
  ...GOAL_JUDGE_OUTCOME_LINES,
].join('\n');

export function buildGoalJudgeSystemPrompt(): string {
  return GOAL_JUDGE_SYSTEM;
}

export function buildGoalJudgeSessionPrompt(card: TaskCard, replyText: string): string {
  return [
    buildGoalJudgeSystemPrompt(),
    buildGoalJudgePrompt(card, replyText),
    'Call kanban_goal_verdict with verdict and reason.',
    'Do not call kanban_complete.',
  ].join('\n\n');
}

export function markGoalAwaitingJudge(
  board: BoardState,
  input: { readonly cardId: string; readonly reply: string; readonly nowIso: string },
): BoardState {
  const card = requireCard(board, input.cardId);
  requireRunningGoalCard(card);
  if (input.reply.trim() === '') {
    throw new Error('Goal reply is required');
  }
  if (input.nowIso.trim() === '') {
    throw new Error('Timestamp is required');
  }
  const next: TaskCard = {
    ...card,
    goalAwaitingJudge: true,
    goalPendingReply: input.reply,
    updatedAtIso: input.nowIso,
  };
  return {
    ...board,
    tasks: board.tasks.map((task) => (task.id === input.cardId ? next : task)),
  };
}

export function buildGoalJudgePrompt(card: TaskCard, replyText: string): string {
  return [
    `Card id: ${card.id}`,
    `Title: ${card.title}`,
    'Description:',
    card.description,
    'Last worker reply:',
    replyText,
    '',
    'Decide whether the worker reply meets the goal in the title and description.',
    ...GOAL_JUDGE_OUTCOME_LINES,
  ].join('\n');
}

export function buildGoalContinuePrompt(card: TaskCard, reason: string): string {
  return [
    'Goal continue.',
    '',
    `Title: ${card.title}`,
    'Description:',
    card.description,
    '',
    `Judge reason: ${reason}`,
    '',
    'Continue working toward the goal. Do not claim the goal is done unless it is fully met.',
  ].join('\n');
}

export interface GoalJudgeInput {
  readonly cardId: string;
  readonly verdict: GoalVerdict;
  readonly reason: string;
  readonly replyText: string;
  readonly replyHash: string;
  readonly nowIso: string;
}

export interface GoalPendingInput {
  readonly cardId: string;
  readonly nowIso: string;
}

export interface RetryGoalContinueInput {
  readonly cardId: string;
  readonly replyText: string;
  readonly replyHash: string;
  readonly nowIso: string;
}

export interface GoalJudgeTransition {
  readonly board: BoardState;
  readonly judged: boolean;
  readonly blocked: boolean;
}

const GOAL_RUNTIME_KEYS = [
  'goalMoveCount',
  'goalJudgeStatus',
  'goalLastJudgedReplyHash',
  'goalContinueFailedReplyHash',
  'goalAwaitingJudge',
  'goalPendingReply',
  'goalJudgePending',
  'goalJudgeSessionId',
] as const;

function withoutGoalRuntime(card: TaskCard): TaskCard {
  const {
    goalMoveCount: _count,
    goalJudgeStatus: _status,
    goalLastJudgedReplyHash: _lastHash,
    goalContinueFailedReplyHash: _failedHash,
    goalAwaitingJudge: _awaiting,
    goalPendingReply: _pendingReply,
    goalJudgePending: _judgePending,
    goalJudgeSessionId: _judgeSession,
    ...rest
  } = card;
  return rest;
}

function withoutAllGoalFields(card: TaskCard): TaskCard {
  const {
    goal: _goal,
    goalMoveLimit: _limit,
    goalMoveCount: _count,
    goalJudgeStatus: _status,
    goalLastJudgedReplyHash: _lastHash,
    goalContinueFailedReplyHash: _failedHash,
    goalAwaitingJudge: _awaiting,
    goalPendingReply: _pendingReply,
    goalJudgePending: _judgePending,
    goalJudgeSessionId: _judgeSession,
    ...rest
  } = card;
  return rest;
}

function requireCard(board: BoardState, cardId: string): TaskCard {
  const card = board.tasks.find((task) => task.id === cardId);
  if (card === undefined) {
    throw new Error(`Card not found: ${cardId}`);
  }
  return card;
}

function requireGoalCard(card: TaskCard): void {
  if (card.goal !== true) {
    throw new Error('Goal card is required');
  }
}

function requireRunningGoalCard(card: TaskCard): void {
  requireGoalCard(card);
  if (card.columnId !== 'running') {
    throw new Error('Goal card must be running');
  }
  if (card.assigneeSessionId === undefined) {
    throw new Error('Goal card session is required');
  }
}

function requireMoveLimit(value: number): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error('Goal move limit must be an integer >= 1');
  }
  return value;
}

function buildGoalFieldsForCreate(input: GoalFieldInput): Pick<TaskCard, 'goal' | 'goalMoveLimit'> {
  if (input.goal === false || input.goal === null) {
    return {};
  }
  const hasLimit = input.goalMoveLimit !== undefined && input.goalMoveLimit !== null;
  if (input.goal !== true && hasLimit) {
    throw new Error('Goal move limit requires goal');
  }
  if (input.goalMoveLimit === undefined || input.goalMoveLimit === null) {
    return input.goal === true ? { goal: true } : {};
  }
  return { goal: true, goalMoveLimit: requireMoveLimit(input.goalMoveLimit) };
}

export function goalFieldsForCreate(
  input: GoalFieldInput,
): Pick<TaskCard, 'goal' | 'goalMoveLimit'> {
  return buildGoalFieldsForCreate(input);
}

export function applyGoalFields(card: TaskCard, input: GoalFieldInput): TaskCard {
  let next = card;
  if ('goal' in input) {
    if (input.goal !== true) {
      next = withoutAllGoalFields(next);
    } else if (next.goal !== true) {
      next = { ...withoutGoalRuntime(next), goal: true };
    }
  }
  if ('goalMoveLimit' in input && input.goal !== false && input.goal !== null) {
    if (input.goalMoveLimit === null) {
      const { goalMoveLimit: _limit, ...rest } = next;
      next = rest;
    } else if (input.goalMoveLimit !== undefined) {
      if (next.goal !== true) {
        throw new Error('Goal move limit requires goal');
      }
      next = { ...next, goalMoveLimit: requireMoveLimit(input.goalMoveLimit) };
    }
  }
  return next;
}

export function clearGoalRuntime(card: TaskCard): TaskCard {
  return withoutGoalRuntime(card);
}

export function assertGoalTransitionAllowed(card: TaskCard, targetColumn: string): void {
  if (
    card.goal === true &&
    card.goalJudgeStatus !== 'match' &&
    (targetColumn === 'done' || targetColumn === 'review')
  ) {
    throw new Error('Goal judge match required');
  }
}

function closeOpenAttempt(card: TaskCard, nowIso: string, reason: string): TaskCard {
  const attempts = card.runAttempts;
  if (attempts === undefined) {
    return card;
  }
  const index = attempts.findIndex((attempt) => attempt.endedAtIso === undefined);
  if (index < 0) {
    return card;
  }
  const open = attempts[index];
  if (open === undefined) {
    return card;
  }
  const closed: CardRunAttempt = {
    startedAtIso: open.startedAtIso,
    endedAtIso: nowIso,
    outcome: 'blocked',
    summary: reason,
    ...(open.sessionId === undefined ? {} : { sessionId: open.sessionId }),
  };
  const nextAttempts = [...attempts];
  nextAttempts[index] = closed;
  return { ...card, runAttempts: nextAttempts };
}

function blockGoalCard(card: TaskCard, input: GoalJudgeInput): TaskCard {
  const reset = withoutGoalRuntime(closeOpenAttempt(card, input.nowIso, input.reason));
  return {
    ...reset,
    columnId: 'blocked',
    blockType: 'needs_input',
    blockReason: input.reason,
    blockRetryCount: 1,
    updatedAtIso: input.nowIso,
  };
}

export function recordGoalJudgePending(board: BoardState, input: GoalPendingInput): BoardState {
  const card = requireCard(board, input.cardId);
  requireRunningGoalCard(card);
  const next: TaskCard = { ...card, goalJudgeStatus: 'pending', updatedAtIso: input.nowIso };
  return {
    ...board,
    tasks: board.tasks.map((task) => (task.id === input.cardId ? next : task)),
  };
}

export function clearGoalJudgePending(board: BoardState, input: GoalPendingInput): BoardState {
  const card = requireCard(board, input.cardId);
  if (card.goalJudgeStatus !== 'pending') {
    return board;
  }
  const { goalJudgeStatus: _status, ...rest } = card;
  const next: TaskCard = { ...rest, updatedAtIso: input.nowIso };
  return {
    ...board,
    tasks: board.tasks.map((task) => (task.id === input.cardId ? next : task)),
  };
}

export function applyGoalJudge(board: BoardState, input: GoalJudgeInput): GoalJudgeTransition {
  const card = requireCard(board, input.cardId);
  requireRunningGoalCard(card);
  if (input.replyText.trim() === '') {
    throw new Error('Goal reply is required');
  }
  if (input.reason.trim() === '') {
    throw new Error('Goal judge reason is required');
  }
  if (card.goalLastJudgedReplyHash === input.replyHash) {
    return { board, judged: false, blocked: false };
  }
  if (card.goalContinueFailedReplyHash === input.replyHash) {
    throw new Error('Use retryGoalContinue');
  }

  const goalMoveCount = (card.goalMoveCount ?? 0) + 1;
  const { goalJudgeStatus: _status, ...withoutPending } = card;
  let next: TaskCard = {
    ...withoutPending,
    goalMoveCount,
    updatedAtIso: input.nowIso,
  };
  if (input.verdict === 'match') {
    next = {
      ...next,
      goalJudgeStatus: 'match',
      goalLastJudgedReplyHash: input.replyHash,
    };
    return {
      board: {
        ...board,
        tasks: board.tasks.map((task) => (task.id === input.cardId ? next : task)),
      },
      judged: true,
      blocked: false,
    };
  }

  const exhausted =
    input.verdict === 'continue' &&
    next.goalMoveLimit !== undefined &&
    goalMoveCount >= next.goalMoveLimit;
  if (input.verdict === 'unreachable' || exhausted) {
    next = blockGoalCard(next, input);
    return {
      board: {
        ...board,
        tasks: board.tasks.map((task) => (task.id === input.cardId ? next : task)),
      },
      judged: true,
      blocked: true,
    };
  }
  next = { ...next, goalLastJudgedReplyHash: input.replyHash };
  return {
    board: {
      ...board,
      tasks: board.tasks.map((task) => (task.id === input.cardId ? next : task)),
    },
    judged: true,
    blocked: false,
  };
}

export function retryGoalContinue(board: BoardState, input: RetryGoalContinueInput): BoardState {
  const card = requireCard(board, input.cardId);
  requireRunningGoalCard(card);
  if (input.replyText.trim() === '') {
    throw new Error('Goal reply is required');
  }
  if (card.goalContinueFailedReplyHash !== input.replyHash) {
    throw new Error('Goal continue retry hash mismatch');
  }
  const { goalContinueFailedReplyHash: _failedHash, ...rest } = card;
  const next: TaskCard = {
    ...rest,
    goalLastJudgedReplyHash: input.replyHash,
    updatedAtIso: input.nowIso,
  };
  return {
    ...board,
    tasks: board.tasks.map((task) => (task.id === input.cardId ? next : task)),
  };
}

export function hasGoalRuntime(card: TaskCard): boolean {
  return GOAL_RUNTIME_KEYS.some((key) => card[key] !== undefined);
}
