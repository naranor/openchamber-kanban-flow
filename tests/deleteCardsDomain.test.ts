import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  BOARD_COLUMNS,
  type BoardEvent,
  type BoardState,
  deleteCards,
  stampEventSeqs,
  type TaskCard,
} from '../src/domain/index.ts';

const NOW = '2026-12-15T02:00:00.000Z';

function task(id: string, columnId: TaskCard['columnId'], extra: Partial<TaskCard> = {}): TaskCard {
  return {
    id,
    title: id,
    description: '',
    columnId,
    createdAtIso: '2026-12-04T00:00:00.000Z',
    updatedAtIso: '2026-12-04T01:00:00.000Z',
    triageSpecified: true,
    ...extra,
  };
}

function board(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

function eventsOf(...drafts: Parameters<typeof stampEventSeqs>[1]): readonly BoardEvent[] {
  return stampEventSeqs(0, drafts);
}

describe('deleteCards domain', () => {
  test('removes child before parent when both selected', () => {
    const parent = task('p', 'todo');
    const child = task('c', 'todo', { parentIds: ['p'] });
    const events = eventsOf(
      { kind: 'card.created', cardId: 'p', columnId: 'todo', timestamp: NOW },
      { kind: 'card.created', cardId: 'c', columnId: 'todo', timestamp: NOW },
    );
    const result = deleteCards(board(parent, child), events, {
      ids: ['p', 'c'],
      nowIso: NOW,
    });
    expect(result.board.tasks).toEqual([]);
    expect(
      result.events.some(
        (event) =>
          event.kind !== 'board.user_label_set' &&
          event.kind !== 'board.auto_decompose_set' &&
          event.kind !== 'board.dispatcher_settings_set' &&
          event.kind !== 'board.max_attachment_bytes_set' &&
          event.kind !== 'board.created' &&
          event.kind !== 'board.archived' &&
          event.kind !== 'board.restored' &&
          event.kind !== 'board.renamed' &&
          (event.cardId === 'p' || event.cardId === 'c'),
      ),
    ).toBe(false);
  });

  test('missing id is atomic', () => {
    const a = task('a', 'todo');
    expect(() => deleteCards(board(a), [], { ids: ['a', 'missing'], nowIso: NOW })).toThrow(
      'Card not found: missing',
    );
    expect(board(a).tasks.map((entry) => entry.id)).toEqual(['a']);
  });

  test('keeps remaining todo child when closed parent is batch-deleted', () => {
    const parent = task('p', 'done');
    const child = task('c', 'todo', { parentIds: ['p'] });
    const result = deleteCards(board(parent, child), [], {
      ids: ['p'],
      nowIso: NOW,
    });
    expect(result.board.tasks).toHaveLength(1);
    expect(result.board.tasks[0]?.id).toBe('c');
    expect(result.board.tasks[0]?.columnId).toBe('ready');
    expect(result.board.tasks[0]?.parentIds).toBeUndefined();
  });

  test('collapses duplicate ids and abandons open attempt by removing the card', () => {
    const running = task('r', 'running', {
      assigneeSessionId: 'ses-1',
      runAttempts: [{ startedAtIso: NOW, sessionId: 'ses-1' }],
    });
    const result = deleteCards(board(running), [], {
      ids: ['r', 'r'],
      nowIso: NOW,
    });
    expect(result.board.tasks).toEqual([]);
  });

  test('applyBoardCommand requires priorEvents for deleteCards', () => {
    expect(() =>
      applyBoardCommand(board(task('a', 'todo')), {
        type: 'deleteCards',
        input: { ids: ['a'], nowIso: NOW },
      }),
    ).toThrow('deleteCards requires priorEvents');
  });
});
