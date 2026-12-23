import { GUEST_ATTACH_TEXT_MAX } from '@openchamber/sdk';
import type { BoardCatalog, BoardEvent, BoardState, TaskCard } from '../domain/index.ts';
import { attachmentAbsolutePath } from './attachmentFs.ts';

export interface OriginTurn {
  readonly sessionId: string;
  readonly prompt: string;
}

const ESCAPE_MESSAGE = 'Attachment path escapes data directory';

function isEscape(reason: unknown): boolean {
  return reason instanceof Error && reason.message === ESCAPE_MESSAGE;
}

function rootSession(board: BoardState, cardId: string): string | undefined {
  return board.originSubscriptions?.find((row) => row.rootCardId === cardId)?.originSessionId;
}

function treeSession(board: BoardState, cardId: string): string | undefined {
  const sessions = new Set<string>();
  const seen = new Set<string>();
  const stack = [cardId];
  while (stack.length > 0) {
    const id = stack.pop();
    if (id === undefined || seen.has(id)) {
      continue;
    }
    seen.add(id);
    const session = rootSession(board, id);
    if (session !== undefined) {
      sessions.add(session);
    }
    const card = board.tasks.find((task) => task.id === id);
    for (const parentId of card?.parentIds ?? []) {
      stack.push(parentId);
    }
  }
  if (sessions.size !== 1) {
    return undefined;
  }
  return [...sessions][0];
}

function cardOf(board: BoardState, cardId: string): TaskCard | undefined {
  return board.tasks.find((task) => task.id === cardId);
}

function bounded(prompt: string): string | undefined {
  return prompt.length > GUEST_ATTACH_TEXT_MAX ? undefined : prompt;
}

function donePrompt(
  board: BoardState,
  cardId: string,
  summary: string | undefined,
  dataDir: string,
): string | undefined {
  const card = cardOf(board, cardId);
  if (card === undefined) {
    return undefined;
  }
  const lines = [`Kanban root ${cardId} is done.`];
  if (summary !== undefined) {
    lines.push(`Completion summary: ${summary}`);
  }
  const attachments = card.attachments ?? [];
  if (attachments.length > 0) {
    lines.push('Attachments:');
    for (const item of attachments) {
      lines.push(attachmentAbsolutePath(dataDir, item.relativePath));
    }
  }
  return bounded(lines.join('\n'));
}

function blockedPrompt(
  cardId: string,
  reason: string,
  questionText: string | undefined,
): string | undefined {
  const lines = [`Kanban card ${cardId} is blocked.`, `Reason: ${reason}`];
  if (questionText !== undefined) {
    lines.push(`Question: ${questionText}`);
  }
  return bounded(lines.join('\n'));
}

function occurrenceAlreadyDelivered(
  events: readonly BoardEvent[],
  claimed: ReadonlySet<number>,
  extra: readonly number[],
  occurrence: string,
): boolean {
  for (const event of events) {
    if (event.kind !== 'card.blocked' || event.blockOccurrenceId !== occurrence) {
      continue;
    }
    if (claimed.has(event.seq) || extra.includes(event.seq)) {
      return true;
    }
  }
  return false;
}

function siblingMovedSeq(
  events: readonly BoardEvent[],
  completedSeq: number,
  cardId: string,
): number | undefined {
  for (const event of events) {
    if (event.seq <= completedSeq) {
      continue;
    }
    if (event.kind === 'card.completed' && event.cardId === cardId) {
      return undefined;
    }
    if (event.kind === 'card.moved' && event.cardId === cardId && event.toColumnId === 'done') {
      return event.seq;
    }
  }
  return undefined;
}

function planBoard(
  board: BoardState,
  events: readonly BoardEvent[],
  dataDir: string,
): { readonly board: BoardState; readonly turns: readonly OriginTurn[] } {
  const claimed = new Set(board.originDeliveredSeqs ?? []);
  const extra: number[] = [];
  const turns: OriginTurn[] = [];
  for (const event of events) {
    if (claimed.has(event.seq) || extra.includes(event.seq)) {
      continue;
    }
    if (event.kind === 'card.completed') {
      const sessionId = rootSession(board, event.cardId);
      if (sessionId === undefined) {
        continue;
      }
      let prompt: string | undefined;
      try {
        prompt = donePrompt(board, event.cardId, event.summary, dataDir);
      } catch (reason) {
        if (isEscape(reason)) {
          continue;
        }
        throw reason;
      }
      if (prompt === undefined) {
        continue;
      }
      extra.push(event.seq);
      const moved = siblingMovedSeq(events, event.seq, event.cardId);
      if (moved !== undefined && !claimed.has(moved)) {
        extra.push(moved);
      }
      turns.push({ sessionId, prompt });
      continue;
    }
    if (event.kind === 'card.moved' && event.toColumnId === 'done') {
      const sessionId = rootSession(board, event.cardId);
      if (sessionId === undefined) {
        continue;
      }
      let prompt: string | undefined;
      try {
        prompt = donePrompt(board, event.cardId, undefined, dataDir);
      } catch (reason) {
        if (isEscape(reason)) {
          continue;
        }
        throw reason;
      }
      if (prompt === undefined) {
        continue;
      }
      extra.push(event.seq);
      turns.push({ sessionId, prompt });
      continue;
    }
    if (event.kind === 'card.blocked' || event.kind === 'card.awaiting_input') {
      const sessionId = treeSession(board, event.cardId);
      if (sessionId === undefined) {
        continue;
      }
      const reason =
        event.kind === 'card.blocked' ? event.reason : `awaiting input (${event.awaitingInput})`;
      const questionText = event.kind === 'card.awaiting_input' ? event.questionText : undefined;
      const prompt = blockedPrompt(event.cardId, reason, questionText);
      if (prompt === undefined) {
        continue;
      }
      if (event.kind === 'card.blocked') {
        const occurrence = event.blockOccurrenceId;
        if (
          occurrence !== undefined &&
          occurrenceAlreadyDelivered(events, claimed, extra, occurrence)
        ) {
          extra.push(event.seq);
          continue;
        }
      }
      extra.push(event.seq);
      turns.push({ sessionId, prompt });
    }
  }
  if (extra.length === 0) {
    return { board, turns };
  }
  return {
    board: {
      ...board,
      originDeliveredSeqs: [...(board.originDeliveredSeqs ?? []), ...extra],
    },
    turns,
  };
}

export function planOriginCatalog(
  catalog: BoardCatalog,
  dataDir: string,
): { readonly catalog: BoardCatalog; readonly turns: readonly OriginTurn[] } {
  const turns: OriginTurn[] = [];
  let changed = false;
  const boards = catalog.boards.map((entry) => {
    const planned = planBoard(entry.board, entry.events, dataDir);
    turns.push(...planned.turns);
    if (planned.board === entry.board) {
      return entry;
    }
    changed = true;
    return { ...entry, board: planned.board };
  });
  return { catalog: changed ? { boards } : catalog, turns };
}
