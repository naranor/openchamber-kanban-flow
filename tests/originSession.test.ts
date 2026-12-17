import { describe, expect, test } from 'bun:test';
import { applyBoardCommand, createEmptyBoard } from '../src/domain/index.ts';
import { ORIGIN_SESSIONS_DIFFER } from '../src/domain/originSession.ts';
import { deserializeBoardState, serializeBoardState } from '../src/store/index.ts';
import { NOW_ISO, boardOf, seedCard } from './support/host.ts';

describe('origin session record', () => {
  test('create subscribes the caller as the root', () => {
    const result = applyBoardCommand(
      createEmptyBoard(),
      {
        type: 'createCard',
        input: {
          id: 'c1',
          title: 'Ask',
          columnId: 'todo',
          nowIso: NOW_ISO,
          originSessionId: 'origin-1',
        },
      },
      0,
    );
    const card = result.board.tasks.find((task) => task.id === 'c1');
    expect(card?.originSessionId).toBe('origin-1');
    expect(result.board.originSubscriptions).toEqual([
      { originSessionId: 'origin-1', rootCardId: 'c1' },
    ]);
  });

  test('graph root and child share one subscription', () => {
    const result = applyBoardCommand(
      createEmptyBoard(),
      {
        type: 'createCardGraph',
        input: {
          nodes: [
            { tempId: 'a', title: 'Root', columnId: 'todo' },
            { tempId: 'b', title: 'Child', columnId: 'todo', parentTempIds: ['a'] },
          ],
          ids: [
            { tempId: 'a', cardId: 'root' },
            { tempId: 'b', cardId: 'child' },
          ],
          nowIso: NOW_ISO,
          originSessionId: 'origin-1',
        },
      },
      0,
    );
    expect(result.board.tasks.find((task) => task.id === 'root')?.originSessionId).toBe('origin-1');
    expect(result.board.tasks.find((task) => task.id === 'child')?.originSessionId).toBe(
      'origin-1',
    );
    expect(result.board.originSubscriptions).toEqual([
      { originSessionId: 'origin-1', rootCardId: 'root' },
    ]);
  });

  test('child create keeps the customer origin', () => {
    const parent = {
      ...seedCard('root', 'todo'),
      originSessionId: 'origin-1',
    };
    const board = {
      ...boardOf(parent),
      originSubscriptions: [{ originSessionId: 'origin-1', rootCardId: 'root' }],
    };
    const result = applyBoardCommand(
      board,
      {
        type: 'createCard',
        input: {
          id: 'child',
          title: 'Child',
          columnId: 'todo',
          nowIso: NOW_ISO,
          parentIds: ['root'],
          originSessionId: 'worker-9',
        },
      },
      0,
    );
    expect(result.board.tasks.find((task) => task.id === 'child')?.originSessionId).toBe(
      'origin-1',
    );
    expect(result.board.originSubscriptions).toEqual([
      { originSessionId: 'origin-1', rootCardId: 'root' },
    ]);
  });

  test('mixed parent origins are refused', () => {
    const board = boardOf(
      { ...seedCard('a', 'todo'), originSessionId: 'origin-1' },
      { ...seedCard('b', 'todo'), originSessionId: 'origin-2' },
    );
    expect(() =>
      applyBoardCommand(
        board,
        {
          type: 'createCard',
          input: {
            id: 'child',
            title: 'Child',
            columnId: 'todo',
            nowIso: NOW_ISO,
            parentIds: ['a', 'b'],
            originSessionId: 'origin-1',
          },
        },
        0,
      ),
    ).toThrow(ORIGIN_SESSIONS_DIFFER);
  });

  test('origin fields round-trip and blank values are rejected', () => {
    const board = {
      ...boardOf({ ...seedCard('c1', 'todo'), originSessionId: 'origin-1' }),
      originSubscriptions: [{ originSessionId: 'origin-1', rootCardId: 'c1' }],
      originDeliveredSeqs: [4],
    };
    const parsed = deserializeBoardState(serializeBoardState(board));
    expect(parsed.tasks.find((task) => task.id === 'c1')?.originSessionId).toBe('origin-1');
    expect(parsed.originSubscriptions).toEqual(board.originSubscriptions);
    expect(parsed.originDeliveredSeqs).toEqual([4]);

    const plain = deserializeBoardState(serializeBoardState(boardOf(seedCard('c1', 'todo'))));
    expect(plain.tasks[0]).not.toHaveProperty('originSessionId');
    expect(plain).not.toHaveProperty('originSubscriptions');
    expect(plain).not.toHaveProperty('originDeliveredSeqs');

    expect(() =>
      deserializeBoardState({
        tasks: [
          {
            id: 'c1',
            title: 'c1',
            description: '',
            columnId: 'todo',
            createdAtIso: NOW_ISO,
            updatedAtIso: NOW_ISO,
            triageSpecified: true,
            originSessionId: ' ',
          },
        ],
      }),
    ).toThrow('Invalid task record: malformed fields');
    expect(() =>
      deserializeBoardState({
        tasks: [
          {
            id: 'c1',
            title: 'c1',
            description: '',
            columnId: 'todo',
            createdAtIso: NOW_ISO,
            updatedAtIso: NOW_ISO,
            triageSpecified: true,
          },
        ],
        originSubscriptions: [{ originSessionId: 'origin-1', rootCardId: '' }],
      }),
    ).toThrow('Invalid board payload in storage');
  });
});
