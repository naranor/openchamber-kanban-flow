import { describe, expect, test } from 'bun:test';
import {
  BOARD_COLUMNS,
  applyBoardCommand,
  createCard,
  createEmptyBoard,
  deleteCard,
  type BoardState,
  type TaskCard,
} from '../src/domain/index.ts';

const NOW = '2026-12-05T12:00:00.000Z';

function ownKeys(map: BoardState['idempotencyKeys']): string[] {
  if (map === undefined) {
    return [];
  }
  return Object.keys(map);
}

describe('idempotent create domain', () => {
  test('keyed miss records null-prototype map and preserves other board fields', () => {
    const prior = Object.create(null) as Record<string, string>;
    prior.k0 = 'old';
    const input: BoardState = {
      columns: BOARD_COLUMNS,
      tasks: [],
      userLabel: 'Ann',
      filters: { search: 'x' },
      autoDecompose: true,
      maxConcurrentRunning: 2,
      maxAttachmentBytes: 100,
      idempotencyKeys: prior,
    };
    const next = createCard(input, {
      id: 'c1',
      title: 'Alpha',
      columnId: 'todo',
      nowIso: NOW,
      idempotencyKey: '  k1  ',
    });
    const keys = next.idempotencyKeys;
    expect(keys).toBeDefined();
    if (keys === undefined) {
      throw new Error('expected map');
    }
    expect(Object.getPrototypeOf(keys)).toBe(null);
    expect(keys.k1).toBe('c1');
    expect(keys.k0).toBe('old');
    expect(next.userLabel).toBe('Ann');
    expect(next.filters).toEqual({ search: 'x' });
    expect(next.autoDecompose).toBe(true);
    expect(next.maxConcurrentRunning).toBe(2);
    expect(next.maxAttachmentBytes).toBe(100);
    const card = next.tasks[0];
    expect(card).toBeDefined();
    if (card === undefined) {
      throw new Error('expected card');
    }
    expect(Object.keys(card)).toEqual([
      'id',
      'title',
      'description',
      'columnId',
      'createdAtIso',
      'updatedAtIso',
    ]);
  });

  test('unkeyed and blank key leave map untouched', () => {
    const prior = Object.create(null) as Record<string, string>;
    prior.k0 = 'old';
    const input: BoardState = { columns: BOARD_COLUMNS, tasks: [], idempotencyKeys: prior };
    const unkeyed = createCard(input, {
      id: 'c1',
      title: 'A',
      columnId: 'todo',
      nowIso: NOW,
    });
    expect(unkeyed.idempotencyKeys?.k0).toBe('old');
    expect(ownKeys(unkeyed.idempotencyKeys)).toEqual(['k0']);
    const blank = createCard(input, {
      id: 'c2',
      title: 'B',
      columnId: 'todo',
      nowIso: NOW,
      idempotencyKey: '  ',
    });
    expect(blank.idempotencyKeys?.k0).toBe('old');
    expect(ownKeys(blank.idempotencyKeys)).toEqual(['k0']);
  });

  test('applyBoardCommand hit returns empty events and keeps stored title/column', () => {
    const map = Object.create(null) as Record<string, string>;
    map.k1 = 'c1';
    const card: TaskCard = {
      id: 'c1',
      title: 'AlphaEdited',
      description: '',
      columnId: 'todo',
      createdAtIso: NOW,
      updatedAtIso: NOW,
    };
    const board: BoardState = { columns: BOARD_COLUMNS, tasks: [card], idempotencyKeys: map };
    const outcome = applyBoardCommand(board, {
      type: 'createCard',
      input: {
        id: 'ignored',
        title: 'Beta',
        columnId: 'ready',
        nowIso: NOW,
        idempotencyKey: 'k1',
      },
    });
    expect(outcome.events).toEqual([]);
    expect(outcome.board).toBe(board);
    expect(outcome.board.tasks[0]?.title).toBe('AlphaEdited');
    expect(outcome.board.tasks[0]?.columnId).toBe('todo');
  });

  test('applyBoardCommand validates title and column before hit', () => {
    const map = Object.create(null) as Record<string, string>;
    map.k1 = 'c1';
    const board: BoardState = {
      columns: BOARD_COLUMNS,
      tasks: [
        {
          id: 'c1',
          title: 'Alpha',
          description: '',
          columnId: 'todo',
          createdAtIso: NOW,
          updatedAtIso: NOW,
        },
      ],
      idempotencyKeys: map,
    };
    expect(() =>
      applyBoardCommand(board, {
        type: 'createCard',
        input: {
          id: 'x',
          title: '  ',
          columnId: 'todo',
          nowIso: NOW,
          idempotencyKey: 'k1',
        },
      }),
    ).toThrow('Card title is required');
    expect(() =>
      applyBoardCommand(board, {
        type: 'createCard',
        input: {
          id: 'x',
          title: 'Ok',
          columnId: 'backlog' as never,
          nowIso: NOW,
          idempotencyKey: 'k1',
        },
      }),
    ).toThrow('Unknown column: backlog');
  });

  test('case sensitive keys and delete reclaim', () => {
    const withAb = createCard(createEmptyBoard(), {
      id: 'c1',
      title: 'A',
      columnId: 'todo',
      nowIso: NOW,
      idempotencyKey: 'Ab',
    });
    const withBoth = createCard(withAb, {
      id: 'c2',
      title: 'B',
      columnId: 'todo',
      nowIso: NOW,
      idempotencyKey: 'ab',
    });
    expect(withBoth.idempotencyKeys?.Ab).toBe('c1');
    expect(withBoth.idempotencyKeys?.ab).toBe('c2');
    const deleted = deleteCard(withBoth, [], { id: 'c1', nowIso: NOW });
    expect(deleted.board.idempotencyKeys?.ab).toBe('c2');
    expect(deleted.board.idempotencyKeys?.Ab).toBeUndefined();
    const again = createCard(deleted.board, {
      id: 'c3',
      title: 'C',
      columnId: 'todo',
      nowIso: NOW,
      idempotencyKey: 'Ab',
    });
    expect(again.idempotencyKeys?.Ab).toBe('c3');
    expect(again.tasks[0]?.id).toBe('c3');
  });

  test('deleteCard omits map when last entry removed', () => {
    const board = createCard(createEmptyBoard(), {
      id: 'c1',
      title: 'A',
      columnId: 'todo',
      nowIso: NOW,
      idempotencyKey: 'k1',
    });
    const deleted = deleteCard(board, [], { id: 'c1', nowIso: NOW });
    expect(deleted.board.idempotencyKeys).toBeUndefined();
  });
});
