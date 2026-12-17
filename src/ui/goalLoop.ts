import type { HostClient } from '@openchamber/sdk';
import {
  buildGoalJudgePrompt,
  buildGoalJudgeSystemPrompt,
  type BoardState,
  type TaskCard,
} from '../domain/index.ts';
import { generateText } from '../host/generate.ts';

const LAST_REPLY_PATH = '/v1/session/last-reply';

export {
  buildGoalJudgePrompt,
  buildGoalJudgeSystemPrompt,
} from '../domain/goalLoop.ts';

export type GoalApply = (
  type: 'recordGoalJudgePending' | 'applyGoalJudge' | 'retryGoalContinue' | 'clearGoalJudgePending',
  input: Record<string, unknown>,
) => Promise<BoardState>;

export interface GoalLoopOptions {
  readonly host: HostClient;
  readonly boardSlug: string;
  readonly board: BoardState;
  readonly apply: GoalApply;
  readonly isSelected: () => boolean;
}

interface GoalJudgeResponse {
  readonly verdict: 'match' | 'continue' | 'unreachable';
  readonly reason: string;
}

export async function hashGoalReply(replyText: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(replyText),
  );
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function parseJudgeResponse(text: string): GoalJudgeResponse {
  const parsed: unknown = JSON.parse(text.trim());
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Invalid goal judge JSON');
  }
  const record = parsed as Record<string, unknown>;
  if (
    (record.verdict !== 'match' &&
      record.verdict !== 'continue' &&
      record.verdict !== 'unreachable') ||
    typeof record.reason !== 'string' ||
    record.reason.trim() === '' ||
    Object.keys(record).some((key) => key !== 'verdict' && key !== 'reason')
  ) {
    throw new Error('Invalid goal judge JSON');
  }
  return {
    verdict: record.verdict,
    reason: record.reason,
  };
}

async function fetchLastReply(
  host: HostClient,
  boardSlug: string,
  cardId: string,
): Promise<string | null> {
  const result = await host.serviceRequest({
    method: 'POST',
    path: LAST_REPLY_PATH,
    body: JSON.stringify({ boardSlug, cardId }),
  });
  let payload: unknown;
  try {
    payload = JSON.parse(result.body) as unknown;
  } catch {
    throw new Error('Invalid last-reply response');
  }
  if (result.status < 200 || result.status >= 300) {
    throw new Error(
      typeof payload === 'object' &&
        payload !== null &&
        'error' in payload &&
        typeof payload.error === 'string'
        ? payload.error
        : `Service request failed: ${String(result.status)}`,
    );
  }
  if (
    typeof payload !== 'object' ||
    payload === null ||
    Array.isArray(payload) ||
    !('reply' in payload) ||
    (payload.reply !== null && typeof payload.reply !== 'string')
  ) {
    throw new Error('Invalid last-reply response');
  }
  return payload.reply;
}

function shouldInspect(card: TaskCard): boolean {
  return card.goal === true && card.goalJudgeStatus !== 'match' && card.columnId === 'running';
}

async function inspectCard(options: GoalLoopOptions, card: TaskCard): Promise<void> {
  if (!options.isSelected() || card.goal !== true || card.goalJudgeStatus === 'match') {
    return;
  }
  if (card.columnId !== 'running' || card.assigneeSessionId === undefined) {
    if (card.goalJudgeStatus === 'pending') {
      await options.apply('clearGoalJudgePending', { cardId: card.id });
    }
    return;
  }
  let replyText: string | null;
  try {
    replyText = await fetchLastReply(options.host, options.boardSlug, card.id);
  } catch {
    return;
  }
  if (replyText === null || replyText.trim() === '') {
    return;
  }
  const replyHash = await hashGoalReply(replyText);
  if (card.goalContinueFailedReplyHash === replyHash) {
    if (options.isSelected()) {
      await options.apply('retryGoalContinue', { cardId: card.id, replyText });
    }
    return;
  }
  if (card.goalLastJudgedReplyHash === replyHash) {
    return;
  }
  if (card.goalJudgeStatus !== 'pending') {
    await options.apply('recordGoalJudgePending', { cardId: card.id });
  }
  if (!options.isSelected()) {
    return;
  }
  try {
    const generated = await generateText(options.host, {
      prompt: buildGoalJudgePrompt(card, replyText),
      system: buildGoalJudgeSystemPrompt(),
    });
    const result = parseJudgeResponse(generated.text);
    if (!options.isSelected()) {
      return;
    }
    await options.apply('applyGoalJudge', {
      cardId: card.id,
      verdict: result.verdict,
      reason: result.reason,
      replyText,
    });
  } catch {
    // Pending is intentionally retained for the next open or idle retry.
  }
}

export async function runGoalLoop(options: GoalLoopOptions): Promise<void> {
  if (!options.isSelected()) {
    return;
  }
  for (const card of options.board.tasks) {
    if (shouldInspect(card) || (card.goal === true && card.goalJudgeStatus === 'pending')) {
      await inspectCard(options, card);
    }
  }
}
