import { describe, expect, test } from 'bun:test';
import {
  addAgentComment,
  applyBoardCommand,
  completeCard,
  heartbeatCard,
  moveCard,
  type BoardState,
  BOARD_COLUMNS,
  asEventDrafts,
} from '../src/domain/index.ts';
import { boardOf, boardWithLabel, seedCard } from './support/host.ts';

const NOW = '2026-12-05T00:00:00.000Z';

describe('agent board domain', () => {
  test('adds an agent comment without changing card status or updated time', () => {
    const board = boardOf(seedCard('a', 'running'));
    const next = addAgentComment(board, {
      id: 'a',
      author: 'Agent',
      text: '  shipped  ',
      nowIso: NOW,
    });

    expect(next.tasks[0]).toMatchObject({
      id: 'a',
      columnId: 'running',
      updatedAtIso: '2026-12-04T00:00:00.000Z',
      comments: [{ author: 'Agent', authorKind: 'agent', text: '  shipped  ', createdAtIso: NOW }],
    });
  });

  test('checks agent comment author, text, then card', () => {
    expect(() =>
      addAgentComment(boardOf(), { id: 'missing', author: ' ', text: 'x', nowIso: NOW }),
    ).toThrow('Comment author is required');
    expect(() =>
      addAgentComment(boardOf(), { id: 'missing', author: 'Agent', text: ' ', nowIso: NOW }),
    ).toThrow('Comment text is required');
    expect(() =>
      addAgentComment(boardOf(), { id: 'missing', author: 'Agent', text: 'x', nowIso: NOW }),
    ).toThrow('Card not found: missing');
  });

  test('completes a card without promoting children and emits ordered events', () => {
    const board = boardWithLabel(
      'Ann',
      seedCard('parent', 'todo'),
      seedCard('child', 'todo', 'Child', undefined, undefined, ['parent']),
    );
    const result = applyBoardCommand(board, {
      type: 'completeCard',
      input: { id: 'parent', summary: '  Done verbatim  ', nowIso: NOW },
    });

    expect(result.board.tasks[0]).toMatchObject({
      id: 'parent',
      columnId: 'done',
      completionSummary: '  Done verbatim  ',
      updatedAtIso: NOW,
    });
    expect(result.board.tasks[1]).toMatchObject({
      id: 'child',
      columnId: 'ready',
    });
    expect(asEventDrafts(result.events)).toEqual([
      { kind: 'card.completed', cardId: 'parent', summary: '  Done verbatim  ', timestamp: NOW },
      {
        kind: 'card.run_ended',
        cardId: 'parent',
        outcome: 'completed',
        summary: '  Done verbatim  ',
        timestamp: NOW,
      },
      {
        kind: 'card.moved',
        cardId: 'parent',
        fromColumnId: 'todo',
        toColumnId: 'done',
        timestamp: NOW,
      },
    ]);
  });

  test('re-complete replaces the summary without a same-column error', () => {
    const board: BoardState = {
      columns: BOARD_COLUMNS,
      tasks: [{ ...seedCard('a', 'done'), completionSummary: 'Old' }],
    };
    expect(completeCard(board, { id: 'a', summary: 'New', nowIso: NOW }).tasks[0]).toMatchObject({
      id: 'a',
      columnId: 'done',
      completionSummary: 'New',
      updatedAtIso: NOW,
    });
  });

  test('heartbeat validates the card before timestamp and leaves the board unchanged', () => {
    const board = boardOf(seedCard('a', 'running'));
    expect(() => heartbeatCard(board, { id: 'missing', nowIso: ' ' })).toThrow(
      'Card not found: missing',
    );
    expect(() => heartbeatCard(board, { id: 'a', nowIso: ' ' })).toThrow('Timestamp is required');
    expect(heartbeatCard(board, { id: 'a', nowIso: NOW })).toEqual(board);
    expect(heartbeatCard(board, { id: 'a', nowIso: NOW, note: '  ' })).toEqual(board);
    const noted = applyBoardCommand(board, {
      type: 'heartbeatCard',
      input: { id: 'a', nowIso: NOW, note: 'compiling' },
    });
    expect(noted.board).toEqual(board);
    expect(noted.events[0]).toMatchObject({
      kind: 'card.heartbeat',
      cardId: 'a',
      note: 'compiling',
    });
    const blank = applyBoardCommand(board, {
      type: 'heartbeatCard',
      input: { id: 'a', nowIso: NOW, note: '   ' },
    });
    expect(blank.events[0]).not.toHaveProperty('note');
  });

  test('move clears completion summary outside closed columns and preserves it within them', () => {
    const board: BoardState = {
      columns: BOARD_COLUMNS,
      tasks: [{ ...seedCard('a', 'done'), completionSummary: 'Shipped' }],
    };
    expect(moveCard(board, { id: 'a', columnId: 'todo', nowIso: NOW }).tasks[0]).not.toHaveProperty(
      'completionSummary',
    );
    expect(
      moveCard(
        { ...board, tasks: board.tasks.map((task) => ({ ...task, columnId: 'done' })) },
        { id: 'a', columnId: 'archived', nowIso: NOW },
      ).tasks[0],
    ).toHaveProperty('completionSummary', 'Shipped');
  });
});
