import {
  type GuestSessionEventRequest,
  type GuestSessionEventType,
  readSessionEventRequest,
} from '@openchamber/sdk';
import type {
  AwaitingInputKind,
  BlockType,
  BoardCatalog,
  BoardCatalogEntry,
  BoardCommand,
  BoardState,
  TaskCard,
} from '../domain/index.ts';
import { classifyTurnUnavailability } from './machineUnavailability.ts';

export const TRIAGE_AGENT_ENDED_REASON = 'Triage agent ended without a decision';
export const EMPTY_REPLY_REASON = 'Agent finished its turn with an empty reply';
export const TURN_FAILED_REASON = 'Agent turn failed';
export const TURN_FAILED_PREFIX = 'Agent turn failed: ';
export const IDLE_REVIEW_SUMMARY = 'Session was idle';
export const STOP_NUDGE_TEXT = [
  'Stop nudge.',
  'Finish the card with one terminal tool: kanban_complete, kanban_request_review, or kanban_block.',
].join('\n');
export const RECOVERY_NUDGE_TEXT = [
  'Recovery nudge.',
  'The previous turn failed. Continue the card or finish with one terminal tool: kanban_complete, kanban_request_review, or kanban_block.',
].join('\n');
export const AUTO_BLOCK_TYPE: BlockType = 'needs_input';

// Terminal turn events and the two "agent waits for the user" events this service reacts to;
// every other host event is ignored.
export const HANDLED_EVENT_TYPES = [
  'turn-finished',
  'turn-failed',
  'permission-asked',
  'question-asked',
] as const satisfies readonly GuestSessionEventType[];

const AWAITING_INPUT_BY_EVENT: Readonly<Partial<Record<string, AwaitingInputKind>>> = {
  'question-asked': 'question',
  'permission-asked': 'permission',
};

export type SessionEventPlan =
  | { readonly kind: 'ignore-logged'; readonly message: string }
  | {
      readonly kind: 'await-input';
      readonly awaitingInput: AwaitingInputKind;
      readonly questionText?: string;
    }
  | { readonly kind: 'review'; readonly summary: string }
  | { readonly kind: 'block'; readonly reason: string; readonly blockType?: BlockType }
  | { readonly kind: 'triage-retry'; readonly reason: string }
  | { readonly kind: 'triage-settled'; readonly reason: string };

export interface RunningCardMatch {
  readonly entry: BoardCatalogEntry;
  readonly card: TaskCard;
}

export function isHandledEventType(type: string): boolean {
  return (HANDLED_EVENT_TYPES as readonly string[]).includes(type);
}

// Parses a host session-event body; undefined means the body is not a valid event.
export function parseSessionEvent(body: unknown): GuestSessionEventRequest | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  return readSessionEventRequest(JSON.stringify(body)) ?? undefined;
}

export type SessionEventScope = 'ask' | 'terminal';

function isAwaitingBlocked(card: TaskCard): boolean {
  return card.columnId === 'blocked' && card.awaitingInput !== undefined;
}

// Cards pinned to the session on non-archived boards; the session id is the only key.
// `ask` matches running cards only; `terminal` also matches cards parked in Blocked while
// they await user input.
export function findSessionCards(
  catalog: BoardCatalog,
  sessionId: string,
  scope: SessionEventScope,
): RunningCardMatch[] {
  return catalog.boards
    .filter((entry) => entry.archived !== true)
    .flatMap((entry) =>
      entry.board.tasks
        .filter(
          (card) =>
            card.goalJudgeSessionId === sessionId ||
            (card.assigneeSessionId === sessionId &&
              (card.columnId === 'running' ||
                card.columnId === 'review' ||
                (scope === 'terminal' && (card.columnId === 'triage' || isAwaitingBlocked(card))))),
        )
        .map((card) => ({ entry, card })),
    );
}

export function sessionEventScope(type: string): SessionEventScope {
  return AWAITING_INPUT_BY_EVENT[type] === undefined ? 'terminal' : 'ask';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function keptAskPiece(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  return value;
}

// Builds the lead-facing question text from question-asked content only.
export function questionTextFromAsk(content: unknown): string | undefined {
  if (!isRecord(content) || content.type !== 'question-asked' || !isRecord(content.ask)) {
    return undefined;
  }
  const ask = content.ask;
  if (ask.kind === 'page') {
    return keptAskPiece(ask.title);
  }
  if (ask.kind !== 'form' || !Array.isArray(ask.fields)) {
    return undefined;
  }
  const pieces: string[] = [];
  const title = keptAskPiece(ask.title);
  if (title !== undefined) pieces.push(title);
  for (const field of ask.fields) {
    if (!isRecord(field)) continue;
    const fieldTitle = keptAskPiece(field.title);
    if (fieldTitle !== undefined) pieces.push(fieldTitle);
    const description = keptAskPiece(field.description);
    if (description !== undefined) pieces.push(description);
    if (!Array.isArray(field.options)) continue;
    for (const option of field.options) {
      if (!isRecord(option)) continue;
      const label = keptAskPiece(option.label);
      if (label !== undefined) pieces.push(label);
    }
  }
  if (pieces.length === 0) return undefined;
  return pieces.join('\n');
}

function failedReason(content: unknown): string {
  if (!isRecord(content) || !isRecord(content.error)) return TURN_FAILED_REASON;
  const parts = [content.error.type, content.error.message]
    .filter((part): part is string => typeof part === 'string')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  return parts.length === 0 ? TURN_FAILED_REASON : `${TURN_FAILED_PREFIX}${parts.join(': ')}`;
}

// Decides what a terminal turn event does to its card. Callers pass handled event types only.
export function planSessionEvent(
  event: GuestSessionEventRequest,
  _board: BoardState,
  card: TaskCard,
): SessionEventPlan {
  const content: unknown = event.content;
  if (event.event.type === 'turn-failed' && classifyTurnUnavailability(content) !== undefined) {
    return { kind: 'block', reason: failedReason(content), blockType: 'capability' };
  }
  if (card.columnId === 'triage') {
    if (event.event.type === 'turn-failed') {
      return { kind: 'triage-retry', reason: failedReason(content) };
    }
    if (event.event.type === 'turn-finished') {
      return { kind: 'triage-settled', reason: TRIAGE_AGENT_ENDED_REASON };
    }
  }
  const awaitingInput = AWAITING_INPUT_BY_EVENT[event.event.type];
  if (awaitingInput !== undefined) {
    if (event.event.type !== 'question-asked') {
      return { kind: 'await-input', awaitingInput };
    }
    const questionText = questionTextFromAsk(content);
    if (questionText === undefined) {
      return { kind: 'await-input', awaitingInput };
    }
    return { kind: 'await-input', awaitingInput, questionText };
  }
  if (event.event.type === 'turn-failed') {
    return { kind: 'block', reason: failedReason(content) };
  }
  if (!isRecord(content) || typeof content.reply !== 'string') {
    return {
      kind: 'ignore-logged',
      message: `turn-finished event ${event.event.id} has no usable reply content`,
    };
  }
  if (content.reply.trim() === '') {
    return { kind: 'block', reason: EMPTY_REPLY_REASON };
  }
  return { kind: 'review', summary: content.reply };
}

export function commandForPlan(
  plan: Exclude<SessionEventPlan, { kind: 'ignore-logged' }>,
  cardId: string,
  nowIso: string,
): BoardCommand {
  if (plan.kind === 'await-input') {
    return {
      type: 'blockAwaitingInput',
      input: {
        id: cardId,
        kind: plan.awaitingInput,
        nowIso,
        ...(plan.questionText === undefined ? {} : { questionText: plan.questionText }),
      },
    };
  }
  if (plan.kind === 'review') {
    return { type: 'requestReview', input: { id: cardId, summary: plan.summary, nowIso } };
  }
  const blockType = plan.kind === 'block' ? (plan.blockType ?? AUTO_BLOCK_TYPE) : AUTO_BLOCK_TYPE;
  return {
    type: 'blockCard',
    input: {
      id: cardId,
      reason: plan.reason,
      blockType,
      nowIso,
    },
  };
}

// Commands for one planned event. A card parked in Blocked while awaiting input is resumed
// first (the session is evidently running again), then the plan is applied to the Running card.
export function commandsForPlan(
  plan: Exclude<SessionEventPlan, { kind: 'ignore-logged' }>,
  card: TaskCard,
  nowIso: string,
): BoardCommand[] {
  const command = commandForPlan(plan, card.id, nowIso);
  if (!isAwaitingBlocked(card)) return [command];
  return [{ type: 'resumeBlockedSession', input: { id: card.id, nowIso } }, command];
}
