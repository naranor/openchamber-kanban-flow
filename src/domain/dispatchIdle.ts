import { type BoardState, cardsInColumn, type TaskCard } from './board.ts';
import { resourceWaitCycle } from './resourceLocks.ts';

export const DISPATCHER_OFF_MESSAGE = 'Dispatcher is off: maxConcurrentRunning is unset';
export const LIMIT_UNSET_MESSAGE = 'limit unset';
export const MISSING_PROJECT_MESSAGE = 'Project is required to start';
export const FUTURE_SCHEDULE_MESSAGE = 'Scheduled start is in the future';
export const BLOCKED_NEEDS_INPUT_MESSAGE = 'Blocked needs input';
export const BLOCKED_DEPENDENCY_MESSAGE = 'Blocked on a dependency';
export const BLOCKED_CAPABILITY_MESSAGE = 'Blocked on capability';

export type DispatchIdleCode =
  | 'dispatcher_off'
  | 'failure_limit_unset'
  | 'missing_project'
  | 'future_schedule'
  | 'blocked_needs_input'
  | 'blocked_dependency'
  | 'blocked_capability'
  | 'resource_wait'
  | 'resource_wait_cycle';

export interface DispatchIdleReason {
  readonly code: DispatchIdleCode;
  readonly message: string;
  readonly cardId?: string;
}

function defaultProjectFills(board: BoardState): boolean {
  return board.defaultProjectId !== undefined && board.defaultProjectId.trim() !== '';
}

export function explainDispatchIdle(
  board: BoardState,
  nowIso: string,
): { readonly reasons: readonly DispatchIdleReason[] } {
  const reasons: DispatchIdleReason[] = [];
  if (board.maxConcurrentRunning === undefined) {
    reasons.push({ code: 'dispatcher_off', message: DISPATCHER_OFF_MESSAGE });
  }
  if (board.dispatchFailureLimit === undefined) {
    reasons.push({ code: 'failure_limit_unset', message: LIMIT_UNSET_MESSAGE });
  }
  const fills = defaultProjectFills(board);
  for (const card of cardsInColumn(board, 'ready')) {
    if (card.assigneeProjectId === undefined && !fills) {
      reasons.push({
        code: 'missing_project',
        message: MISSING_PROJECT_MESSAGE,
        cardId: card.id,
      });
    }
    if (card.scheduledAtIso !== undefined && card.scheduledAtIso > nowIso) {
      reasons.push({
        code: 'future_schedule',
        message: FUTURE_SCHEDULE_MESSAGE,
        cardId: card.id,
      });
    }
  }
  for (const card of cardsInColumn(board, 'blocked')) {
    const reason = blockedReason(card);
    if (reason !== undefined) {
      reasons.push(reason);
    }
  }
  for (const card of cardsInColumn(board, 'todo')) {
    const wait = card.resourceWait;
    if (wait === undefined) {
      continue;
    }
    reasons.push({
      code: 'resource_wait',
      message: `Waiting for resource ${wait.resource} held by ${wait.ownerCardId}`,
      cardId: card.id,
    });
  }
  const cycle = resourceWaitCycle(board);
  if (cycle !== undefined) {
    reasons.push({ code: 'resource_wait_cycle', message: cycle });
  }
  return { reasons };
}

function blockedReason(card: TaskCard): DispatchIdleReason | undefined {
  if (card.blockType === 'needs_input') {
    return {
      code: 'blocked_needs_input',
      message:
        card.awaitingInput === undefined
          ? BLOCKED_NEEDS_INPUT_MESSAGE
          : `${BLOCKED_NEEDS_INPUT_MESSAGE}: ${card.awaitingInput}`,
      cardId: card.id,
    };
  }
  if (card.blockType === 'dependency') {
    return {
      code: 'blocked_dependency',
      message: BLOCKED_DEPENDENCY_MESSAGE,
      cardId: card.id,
    };
  }
  if (card.blockType === 'capability') {
    const cause =
      card.blockReason === undefined || card.blockReason.trim() === ''
        ? BLOCKED_CAPABILITY_MESSAGE
        : `${BLOCKED_CAPABILITY_MESSAGE}: ${card.blockReason}`;
    return {
      code: 'blocked_capability',
      message: cause,
      cardId: card.id,
    };
  }
  return undefined;
}
