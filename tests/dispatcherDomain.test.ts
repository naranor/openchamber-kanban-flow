import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  applyBoardCommand,
  createEmptyBoard,
  listDispatchClaimCandidates,
  setBoardDispatcherSettings,
  startCardSession,
  type BoardCommand,
  type BoardState,
} from '../src/domain/index.ts';
import { deserializeBoardState, serializeBoardState } from '../src/store/index.ts';
import { seedCard } from './support/host.ts';

const NOW = '2026-12-05T12:00:00.000Z';
const EARLIER = '2026-12-05T11:00:00.000Z';

function readyBoard(): BoardState {
  return {
    ...createEmptyBoard(),
    maxConcurrentRunning: 2,
    tasks: [
      {
        ...seedCard('a', 'ready', 'Alpha'),
        priority: 2,
        createdAtIso: EARLIER,
        assigneeProjectId: 'p1',
      },
      {
        ...seedCard('b', 'ready', 'Beta'),
        priority: 1,
        createdAtIso: NOW,
        assigneeProjectId: 'p1',
      },
      {
        ...seedCard('c', 'ready', 'Child'),
        priority: 0,
        createdAtIso: EARLIER,
        assigneeProjectId: 'p1',
        parentIds: ['a'],
      },
    ],
  };
}

describe('dispatcher domain', () => {
  test('BoardCommand union includes dispatcher settings and schedule, not stale release', () => {
    const types: BoardCommand['type'][] = ['setBoardDispatcherSettings', 'setCardSchedule'];
    expect(types).toHaveLength(2);
    const source = readFileSync('src/domain/events.ts', 'utf8');
    expect(source).not.toContain('releaseStaleDispatchClaim');
  });

  test('listDispatchClaimCandidates orders by priority then age including open-parent children', () => {
    const ids = listDispatchClaimCandidates(readyBoard(), NOW).map((card) => card.id);
    expect(ids).toEqual(['c', 'b', 'a']);
  });

  test('listDispatchClaimCandidates skips future scheduledAtIso', () => {
    const board = applyBoardCommand(readyBoard(), {
      type: 'setCardSchedule',
      input: { id: 'b', scheduledAtIso: '2099-01-01T00:00:00.000Z', nowIso: NOW },
    }).board;
    expect(listDispatchClaimCandidates(board, NOW).map((card) => card.id)).toEqual(['c', 'a']);
  });

  test('setBoardDispatcherSettings rejects non-positive and clears with null', () => {
    expect(() =>
      setBoardDispatcherSettings(createEmptyBoard(), {
        maxConcurrentRunning: 0,
        nowIso: NOW,
      }),
    ).toThrow();
    const set = applyBoardCommand(createEmptyBoard(), {
      type: 'setBoardDispatcherSettings',
      input: { maxConcurrentRunning: 3, nowIso: NOW },
    });
    expect(set.board.maxConcurrentRunning).toBe(3);
    expect(set.board).not.toHaveProperty('claimTtlMs');
    expect(set.events[0]?.kind).toBe('board.dispatcher_settings_set');
    const cleared = applyBoardCommand(set.board, {
      type: 'setBoardDispatcherSettings',
      input: { maxConcurrentRunning: null, nowIso: NOW },
    });
    expect(cleared.board.maxConcurrentRunning).toBeUndefined();
  });

  test('serialize round-trips dispatcher fields, drops legacy claimTtlMs, and rejects invalid schedule', () => {
    const board: BoardState = {
      ...createEmptyBoard(),
      maxConcurrentRunning: 2,
      tasks: [
        {
          ...seedCard('x', 'ready', 'X'),
          scheduledAtIso: '2026-12-06T00:00:00.000Z',
          dispatchFailureCount: 1,
        },
      ],
    };
    const round = deserializeBoardState(serializeBoardState(board));
    expect(round.maxConcurrentRunning).toBe(2);
    expect(round).not.toHaveProperty('claimTtlMs');
    expect(round.tasks[0]?.scheduledAtIso).toBe('2026-12-06T00:00:00.000Z');
    expect(round.tasks[0]?.dispatchFailureCount).toBe(1);
    const saved = JSON.parse(JSON.stringify(serializeBoardState(board))) as Record<string, unknown>;
    const legacy = deserializeBoardState({ ...saved, claimTtlMs: 60000 } as never);
    expect(legacy).not.toHaveProperty('claimTtlMs');
    expect(JSON.stringify(serializeBoardState(legacy))).not.toContain('claimTtlMs');
    expect(() => deserializeBoardState({ ...saved, claimTtlMs: 'nope' } as never)).not.toThrow();
    expect(() =>
      deserializeBoardState({
        columns: [...createEmptyBoard().columns],
        tasks: [{ ...seedCard('y', 'ready', 'Y'), scheduledAtIso: 'not-iso' }],
      } as never),
    ).toThrow();
  });

  test('startCardSession clears dispatchFailureCount', () => {
    const withFail = {
      ...readyBoard(),
      tasks: readyBoard().tasks.map((task) =>
        task.id === 'b' ? { ...task, dispatchFailureCount: 2 } : task,
      ),
    };
    const next = startCardSession(withFail, {
      id: 'b',
      projectId: 'p1',
      sessionId: 'ses-2',
      nowIso: NOW,
    });
    expect(next.tasks.find((task) => task.id === 'b')?.dispatchFailureCount).toBeUndefined();
    expect(next.tasks.find((task) => task.id === 'b')?.runAttempts?.length).toBe(1);
  });

  test('raw moveCard running to ready clears session id', () => {
    let board = readyBoard();
    board = startCardSession(board, {
      id: 'b',
      projectId: 'p1',
      sessionId: 'ses-keep',
      nowIso: NOW,
    });
    const moved = applyBoardCommand(board, {
      type: 'moveCard',
      input: { id: 'b', columnId: 'ready', nowIso: NOW },
    }).board;
    expect(moved.tasks.find((task) => task.id === 'b')?.assigneeSessionId).toBeUndefined();
  });
});
