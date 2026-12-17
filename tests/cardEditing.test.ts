import { describe, expect, test } from 'bun:test';
import type { JsonValue } from '@openchamber/sdk';
import {
  BOARD_COLUMNS,
  type BoardState,
  cardsInColumn,
  formatPriority,
  parsePriority,
  type TaskCard,
  updateCard,
} from '../src/domain/index.ts';
import { deserializeBoardState, serializeBoardState } from '../src/store/index.ts';

const NOW_ISO = '2026-12-04T05:00:00.000Z';

function card(id: string, extra: Partial<TaskCard> = {}): TaskCard {
  return {
    id,
    title: `Title ${id}`,
    description: '',
    columnId: 'todo',
    createdAtIso: '2026-12-04T00:00:00.000Z',
    updatedAtIso: '2026-12-04T00:00:00.000Z',
    triageSpecified: true,
    ...extra,
  };
}

function boardOf(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

function ids(cards: readonly TaskCard[]): string[] {
  return cards.map((item) => item.id);
}

describe('domain/parsePriority', () => {
  test('empty text means no priority', () => {
    expect(parsePriority('')).toBeUndefined();
    expect(parsePriority('   ')).toBeUndefined();
    expect(parsePriority('\t')).toBeUndefined();
  });

  test('accepts integers', () => {
    expect(parsePriority('3')).toBe(3);
    expect(parsePriority(' -2 ')).toBe(-2);
    expect(parsePriority('0')).toBe(0);
    expect(parsePriority('007')).toBe(7);
  });

  test('turns minus zero into zero', () => {
    expect(Object.is(parsePriority('-0'), 0)).toBe(true);
  });

  test('rejects text that is not an integer', () => {
    for (const text of ['+1', '1.0', '1e3', 'abc', '1 2', '0x10']) {
      expect(() => parsePriority(text)).toThrow('Priority must be an integer');
    }
  });

  test('rejects digits that cannot convert', () => {
    expect(() => parsePriority('9'.repeat(400))).toThrow('Priority must be an integer');
  });

  test('large priority round trips through formatPriority', () => {
    const text = '1000000000000000000000';
    expect(parsePriority(text)).toBe(1e21);
    expect(formatPriority(1e21)).toBe(text);
    expect(parsePriority(formatPriority(1e21))).toBe(1e21);
  });
});

describe('domain/updateCard', () => {
  test('replaces the card in place', () => {
    const board = boardOf(card('a'), card('b', { columnId: 'ready' }), card('c'));
    const next = updateCard(board, {
      id: 'b',
      title: '  New  ',
      description: 'Text ',
      priorityText: '7',
      nowIso: NOW_ISO,
    });

    expect(ids(next.tasks)).toEqual(['a', 'b', 'c']);
    expect(next.columns).toEqual(BOARD_COLUMNS);
    expect(next.tasks[0]).toBe(board.tasks[0]);
    expect(next.tasks[2]).toBe(board.tasks[2]);
    expect(next.tasks[1]).toEqual({
      id: 'b',
      title: 'New',
      description: 'Text ',
      columnId: 'ready',
      createdAtIso: '2026-12-04T00:00:00.000Z',
      updatedAtIso: NOW_ISO,
      priority: 7,
      triageSpecified: true,
    });
  });

  test('removes the priority key for empty text', () => {
    const board = boardOf(card('a', { priority: 4 }));
    const next = updateCard(board, {
      id: 'a',
      title: 'T',
      description: '',
      priorityText: '',
      nowIso: NOW_ISO,
    });

    expect(next.tasks[0] !== undefined && 'priority' in next.tasks[0]).toBe(false);
  });

  test('rejects a blank title', () => {
    expect(() =>
      updateCard(boardOf(card('a')), {
        id: 'a',
        title: '  ',
        description: '',
        priorityText: '',
        nowIso: NOW_ISO,
      }),
    ).toThrow('Card title is required');
  });

  test('rejects a missing card', () => {
    expect(() =>
      updateCard(boardOf(card('a')), {
        id: 'zzz',
        title: 'T',
        description: '',
        priorityText: '',
        nowIso: NOW_ISO,
      }),
    ).toThrow('Card not found: zzz');
  });

  test('rejects a bad priority', () => {
    expect(() =>
      updateCard(boardOf(card('a')), {
        id: 'a',
        title: 'T',
        description: '',
        priorityText: 'abc',
        nowIso: NOW_ISO,
      }),
    ).toThrow('Priority must be an integer');
  });

  test('checks title, then card, then priority', () => {
    const board = boardOf(card('a'));
    expect(() =>
      updateCard(board, {
        id: 'zzz',
        title: ' ',
        description: '',
        priorityText: 'abc',
        nowIso: NOW_ISO,
      }),
    ).toThrow('Card title is required');
    expect(() =>
      updateCard(board, {
        id: 'zzz',
        title: 'T',
        description: '',
        priorityText: 'abc',
        nowIso: NOW_ISO,
      }),
    ).toThrow('Card not found: zzz');
  });

  test('does not mutate the input, also when it throws', () => {
    const board = boardOf(card('a'), card('b'));
    const before = JSON.stringify(board.tasks);
    const first = board.tasks[0];

    updateCard(board, {
      id: 'a',
      title: 'N',
      description: 'D',
      priorityText: '1',
      nowIso: NOW_ISO,
    });
    expect(JSON.stringify(board.tasks)).toBe(before);
    expect(board.tasks[0]).toBe(first);

    for (const input of [
      { id: 'a', title: '', priorityText: '' },
      { id: 'zzz', title: 'T', priorityText: '' },
      { id: 'a', title: 'T', priorityText: 'x' },
    ]) {
      expect(() => updateCard(board, { ...input, description: '', nowIso: NOW_ISO })).toThrow();
      expect(JSON.stringify(board.tasks)).toBe(before);
    }
  });
});

describe('domain/cardsInColumn', () => {
  test('puts priority first, smaller number higher', () => {
    const board = boardOf(
      card('p5', { priority: 5 }),
      card('none'),
      card('m1', { priority: -1 }),
      card('p2', { priority: 2 }),
    );
    expect(ids(cardsInColumn(board, 'todo'))).toEqual(['m1', 'p2', 'p5', 'none']);
  });

  test('equal priority keeps tasks order', () => {
    const board = boardOf(card('a', { priority: 1 }), card('b', { priority: 1 }));
    expect(ids(cardsInColumn(board, 'todo'))).toEqual(['a', 'b']);
  });

  test('orders unprioritized cards by creation time', () => {
    const board = boardOf(
      card('t3', { createdAtIso: '2026-12-04T03:00:00.000Z' }),
      card('t1', { createdAtIso: '2026-12-04T01:00:00.000Z' }),
      card('t2', { createdAtIso: '2026-12-04T02:00:00.000Z' }),
    );
    expect(ids(cardsInColumn(board, 'todo'))).toEqual(['t1', 't2', 't3']);
  });

  test('equal timestamps keep tasks order', () => {
    const board = boardOf(card('a'), card('b'));
    expect(ids(cardsInColumn(board, 'todo'))).toEqual(['a', 'b']);
  });

  test('excludes other columns', () => {
    const board = boardOf(card('a'), card('b', { columnId: 'done' }));
    expect(ids(cardsInColumn(board, 'todo'))).toEqual(['a']);
  });

  test('does not mutate the board', () => {
    const board = boardOf(card('b', { priority: 2 }), card('a', { priority: 1 }));
    cardsInColumn(board, 'todo');
    expect(ids(board.tasks)).toEqual(['b', 'a']);
  });
});

describe('store priority', () => {
  function serializedTasks(board: BoardState): Record<string, JsonValue>[] {
    const value = serializeBoardState(board) as { tasks: Record<string, JsonValue>[] };
    return value.tasks;
  }

  test('priority round trip', () => {
    const board = boardOf(card('a', { priority: -3 }));
    const tasks = serializedTasks(board);
    expect(tasks[0]?.priority).toBe(-3);
    expect(deserializeBoardState(serializeBoardState(board)).tasks[0]?.priority).toBe(-3);
  });

  test('unset priority has no key', () => {
    const board = boardOf(card('a'));
    expect(tasksHaveKey(serializedTasks(board))).toBe(false);
    const restored = deserializeBoardState(serializeBoardState(board)).tasks[0];
    expect(restored !== undefined && 'priority' in restored).toBe(false);
  });

  test('malformed priority is refused', () => {
    for (const bad of [1.5, '2', null, true, {}]) {
      const raw = {
        tasks: [{ ...(serializedTasks(boardOf(card('a')))[0] ?? {}), priority: bad }],
      } as JsonValue;
      expect(() => deserializeBoardState(raw)).toThrow('Invalid task record: malformed fields');
    }
  });
});

function tasksHaveKey(tasks: Record<string, JsonValue>[]): boolean {
  return tasks.some((entry) => 'priority' in entry);
}
