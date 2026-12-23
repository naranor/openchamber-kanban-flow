import { describe, expect, test } from 'bun:test';
import {
  acquireResourceLock,
  applyBoardCommand,
  BOARD_COLUMNS,
  type BoardState,
  explainDispatchIdle,
  type TaskCard,
  unlinkCardParent,
  validateCardReadyToStart,
} from '../src/domain/index.ts';
import { deserializeBoardState, serializeBoardState } from '../src/store/index.ts';

const NOW = '2026-12-23T10:00:00.000Z';

function task(id: string, columnId: TaskCard['columnId'], extra: Partial<TaskCard> = {}): TaskCard {
  return {
    id,
    title: id,
    description: '',
    columnId,
    createdAtIso: NOW,
    updatedAtIso: NOW,
    triageSpecified: true,
    ...extra,
  };
}

function board(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

describe('resource locks', () => {
  test('a running child grants a free key to its unfinished ancestor', () => {
    const state = board(
      task('owner', 'todo'),
      task('child', 'running', { parentIds: ['owner'], assigneeSessionId: 's1' }),
    );
    const result = acquireResourceLock(state, {
      callerCardId: 'child',
      parentCardId: 'owner',
      resource: 'image',
      nowIso: NOW,
    });
    expect(result.status).toBe('granted');
    expect(result.board.resourceLocks).toEqual([{ resource: 'image', ownerCardId: 'owner' }]);
    expect(result.board.tasks.find((card) => card.id === 'owner')?.columnId).toBe('todo');
  });

  test('a second tree waits and the same tree reuses the grant', () => {
    const granted = acquireResourceLock(
      board(
        task('a', 'todo'),
        task('a1', 'running', { parentIds: ['a'], assigneeSessionId: 'sa' }),
        task('b', 'todo'),
        task('b1', 'running', { parentIds: ['b'], assigneeSessionId: 'sb' }),
      ),
      { callerCardId: 'a1', parentCardId: 'a', resource: 'image', nowIso: NOW },
    );
    const reused = acquireResourceLock(granted.board, {
      callerCardId: 'a1',
      parentCardId: 'a',
      resource: 'image',
      nowIso: NOW,
    });
    expect(reused.status).toBe('granted');
    const waited = acquireResourceLock(reused.board, {
      callerCardId: 'b1',
      parentCardId: 'b',
      resource: 'image',
      nowIso: NOW,
    });
    expect(waited.status).toBe('waiting');
    expect(waited.board.tasks.find((card) => card.id === 'b1')?.resourceWait).toEqual({
      resource: 'image',
      ownerCardId: 'a',
    });
    expect(waited.board.tasks.find((card) => card.id === 'b1')?.columnId).toBe('todo');
    expect(waited.board.tasks.find((card) => card.id === 'b1')?.assigneeSessionId).toBeUndefined();
  });

  test('locks and waits round-trip and old documents omit them', () => {
    const granted = acquireResourceLock(
      board(
        task('owner', 'todo'),
        task('child', 'running', {
          parentIds: ['owner'],
          assigneeSessionId: 's1',
          assigneeProjectId: 'proj',
        }),
      ),
      { callerCardId: 'child', parentCardId: 'owner', resource: 'image', nowIso: NOW },
    );
    const restored = deserializeBoardState(serializeBoardState(granted.board));
    expect(restored.resourceLocks).toEqual([{ resource: 'image', ownerCardId: 'owner' }]);
    const plain = deserializeBoardState(serializeBoardState(board(task('a', 'todo'))));
    expect(plain.resourceLocks).toBeUndefined();
  });

  test('blank keys, unrelated parents and dangling owners are rejected', () => {
    const state = board(
      task('owner', 'todo'),
      task('child', 'running', { parentIds: ['owner'], assigneeSessionId: 's1' }),
      task('other', 'todo'),
    );
    expect(() =>
      acquireResourceLock(state, {
        callerCardId: 'child',
        parentCardId: 'owner',
        resource: '  ',
        nowIso: NOW,
      }),
    ).toThrow('Resource key is required');
    expect(() =>
      acquireResourceLock(state, {
        callerCardId: 'child',
        parentCardId: 'other',
        resource: 'image',
        nowIso: NOW,
      }),
    ).toThrow('Lock owner is not an ancestor');
    expect(() =>
      deserializeBoardState(
        serializeBoardState({
          ...state,
          resourceLocks: [{ resource: 'image', ownerCardId: 'missing' }],
        }),
      ),
    ).toThrow('Invalid board payload in storage');
    expect(() =>
      deserializeBoardState(
        serializeBoardState({
          ...state,
          resourceLocks: [{ resource: 'image', ownerCardId: 'owner' }],
          tasks: state.tasks.map((card) =>
            card.id === 'child'
              ? { ...card, resourceWait: { resource: 'image', ownerCardId: 'missing' } }
              : card,
          ),
        }),
      ),
    ).toThrow('Invalid board payload in storage');
  });

  test('wait closes the attempt once and blocks a manual start', () => {
    const granted = acquireResourceLock(
      board(
        task('a', 'todo'),
        task('a1', 'running', {
          parentIds: ['a'],
          assigneeSessionId: 'sa',
          assigneeProjectId: 'proj',
          runAttempts: [{ startedAtIso: NOW, sessionId: 'sa' }],
        }),
        task('b', 'todo'),
        task('b1', 'running', {
          parentIds: ['b'],
          assigneeSessionId: 'sb',
          assigneeProjectId: 'proj',
          runAttempts: [{ startedAtIso: NOW, sessionId: 'sb' }],
        }),
      ),
      { callerCardId: 'a1', parentCardId: 'a', resource: 'image', nowIso: NOW },
    );
    const waited = acquireResourceLock(granted.board, {
      callerCardId: 'b1',
      parentCardId: 'b',
      resource: 'image',
      nowIso: NOW,
    });
    const waiter = waited.board.tasks.find((card) => card.id === 'b1');
    expect(waiter?.runAttempts).toEqual([
      {
        startedAtIso: NOW,
        endedAtIso: NOW,
        outcome: 'abandoned',
        sessionId: 'sb',
        summary: 'resource wait for image held by a',
      },
    ]);
    const replay = acquireResourceLock(waited.board, {
      callerCardId: 'b1',
      parentCardId: 'b',
      resource: 'image',
      nowIso: NOW,
    });
    expect(replay.board.tasks.find((card) => card.id === 'b1')?.runAttempts).toHaveLength(1);
    expect(() =>
      validateCardReadyToStart(
        {
          ...waited.board,
          tasks: waited.board.tasks.map((card) =>
            card.id === 'b1' ? { ...card, columnId: 'ready' } : card,
          ),
        },
        'b1',
      ),
    ).toThrow('Card is waiting for a resource');
  });

  test('closing the last active group card releases the lock and a producer wait stays in To Do', () => {
    const granted = acquireResourceLock(
      board(
        task('a', 'todo'),
        task('a1', 'running', {
          parentIds: ['a'],
          assigneeSessionId: 'sa',
          assigneeProjectId: 'proj',
        }),
        task('b', 'todo'),
        task('b1', 'running', {
          parentIds: ['b'],
          assigneeSessionId: 'sb',
          assigneeProjectId: 'proj',
        }),
        task('p', 'running', {
          parentIds: ['b1'],
          assigneeSessionId: 'sp',
          assigneeProjectId: 'proj',
        }),
      ),
      { callerCardId: 'a1', parentCardId: 'a', resource: 'image', nowIso: NOW },
    );
    const waited = acquireResourceLock(granted.board, {
      callerCardId: 'b1',
      parentCardId: 'b',
      resource: 'image',
      nowIso: NOW,
    });
    expect(() =>
      applyBoardCommand(waited.board, {
        type: 'completeCard',
        input: { id: 'a1', summary: '   ', nowIso: NOW },
      }),
    ).toThrow('Completion summary is required');
    expect(waited.board.resourceLocks).toEqual([{ resource: 'image', ownerCardId: 'a' }]);
    const closedChild = applyBoardCommand(waited.board, {
      type: 'completeCard',
      input: { id: 'a1', summary: 'done', nowIso: NOW },
    }).board;
    expect(closedChild.resourceLocks).toEqual([{ resource: 'image', ownerCardId: 'a' }]);
    const closedOwner = applyBoardCommand(closedChild, {
      type: 'completeCard',
      input: { id: 'a', summary: 'assembled', nowIso: NOW },
    }).board;
    expect(closedOwner.resourceLocks).toBeUndefined();
    expect(closedOwner.tasks.find((card) => card.id === 'b1')?.columnId).toBe('todo');
    expect(closedOwner.tasks.find((card) => card.id === 'b1')?.resourceWait).toBeUndefined();
  });

  test('owner Done keeps the lock while a descendant is active, and unlink cannot orphan it', () => {
    const granted = acquireResourceLock(
      board(
        task('a', 'running', { assigneeSessionId: 'sa', assigneeProjectId: 'proj' }),
        task('a2', 'running', {
          parentIds: ['a'],
          assigneeSessionId: 's2',
          assigneeProjectId: 'proj',
        }),
      ),
      { callerCardId: 'a', parentCardId: 'a', resource: 'image', nowIso: NOW },
    );
    const ownerDone = applyBoardCommand(granted.board, {
      type: 'completeCard',
      input: { id: 'a', summary: 'owner', nowIso: NOW },
    }).board;
    expect(ownerDone.resourceLocks).toEqual([{ resource: 'image', ownerCardId: 'a' }]);
    expect(() =>
      unlinkCardParent(ownerDone, { childId: 'a2', parentId: 'a', nowIso: NOW }),
    ).not.toThrow();
    expect(() =>
      applyBoardCommand(ownerDone, {
        type: 'unlinkCardParent',
        input: { childId: 'a2', parentId: 'a', nowIso: NOW },
      }),
    ).toThrow('Resource lock would be orphaned');
  });

  test('archive and delete of the last active member release the lock', () => {
    const granted = acquireResourceLock(
      board(task('a', 'running', { assigneeSessionId: 'sa', assigneeProjectId: 'proj' })),
      { callerCardId: 'a', parentCardId: 'a', resource: 'image', nowIso: NOW },
    );
    const archived = applyBoardCommand(granted.board, {
      type: 'moveCard',
      input: { id: 'a', columnId: 'archived', nowIso: NOW },
    }).board;
    expect(archived.resourceLocks).toBeUndefined();
    const again = acquireResourceLock(
      board(task('a', 'running', { assigneeSessionId: 'sa', assigneeProjectId: 'proj' })),
      { callerCardId: 'a', parentCardId: 'a', resource: 'image', nowIso: NOW },
    );
    const deleted = applyBoardCommand(
      again.board,
      { type: 'deleteCard', input: { id: 'a', nowIso: NOW } },
      0,
      [],
    ).board;
    expect(deleted.resourceLocks).toBeUndefined();
    expect(deleted.tasks).toEqual([]);
  });

  test('diagnostics report the waiting key and holder', () => {
    const granted = acquireResourceLock(
      board(
        task('a', 'todo'),
        task('a1', 'running', { parentIds: ['a'], assigneeSessionId: 'sa' }),
        task('b', 'todo'),
        task('b1', 'running', { parentIds: ['b'], assigneeSessionId: 'sb' }),
      ),
      { callerCardId: 'a1', parentCardId: 'a', resource: 'image', nowIso: NOW },
    );
    const waited = acquireResourceLock(granted.board, {
      callerCardId: 'b1',
      parentCardId: 'b',
      resource: 'image',
      nowIso: NOW,
    });
    const reasons = explainDispatchIdle(waited.board, NOW).reasons;
    expect(reasons).toContainEqual({
      code: 'resource_wait',
      message: 'Waiting for resource image held by a',
      cardId: 'b1',
    });
  });
});
