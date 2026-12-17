import { beforeAll, describe, expect, test } from 'bun:test';
import { applyBoardCommand } from '../src/domain/index.ts';
import { mountCardEvents } from '../src/ui/cardEvents.ts';
import {
  deserializeBoardState,
  deserializeEventLog,
  serializeBoardState,
  serializeEventLog,
} from '../src/store/index.ts';
import { installDom } from './support/dom.ts';
import { boardOf, NOW_ISO, seedCard } from './support/host.ts';

beforeAll(installDom);

const T1 = '2026-12-15T00:00:00.000Z';
const T2 = '2026-12-15T00:05:00.000Z';

const blockedWithMarker = {
  ...seedCard('c', 'blocked', 'c', undefined, 'proj', undefined, 'ses-1'),
  blockType: 'needs_input' as const,
  awaitingInput: 'question' as const,
};

function rawOf(card: typeof blockedWithMarker): { tasks: Array<Record<string, unknown>> } {
  return JSON.parse(JSON.stringify(serializeBoardState(boardOf(card)))) as {
    tasks: Array<Record<string, unknown>>;
  };
}

describe('awaitingInput marker store', () => {
  test('round-trips on a blocked card', () => {
    const restored = deserializeBoardState(serializeBoardState(boardOf(blockedWithMarker)));
    expect(restored.tasks[0]?.awaitingInput).toBe('question');
  });

  test('round-trips the unknown kind', () => {
    const card = { ...blockedWithMarker, awaitingInput: 'unknown' as const };
    const restored = deserializeBoardState(serializeBoardState(boardOf(card)));
    expect(restored.tasks[0]?.awaitingInput).toBe('unknown');
  });

  test('serialize omits the marker outside blocked', () => {
    const card = { ...seedCard('c', 'running'), awaitingInput: 'question' as const };
    const json = JSON.stringify(serializeBoardState(boardOf(card)));
    expect(json).not.toContain('awaitingInput');
  });

  test('parse rejects the marker outside blocked', () => {
    const raw = rawOf(blockedWithMarker);
    const task = raw.tasks[0];
    if (task === undefined) throw new Error('missing task');
    task.columnId = 'running';
    delete task.blockType;
    expect(() => deserializeBoardState(raw as never)).toThrow(
      'Invalid task record: malformed fields',
    );
  });

  test('parse rejects an unknown marker value', () => {
    const raw = rawOf(blockedWithMarker);
    const task = raw.tasks[0];
    if (task === undefined) throw new Error('missing task');
    task.awaitingInput = 'other';
    expect(() => deserializeBoardState(raw as never)).toThrow(
      'Invalid task record: malformed fields',
    );
  });
});

describe('awaiting-input events', () => {
  const running = {
    ...seedCard('c', 'running', 'c', undefined, 'proj', undefined, 'ses-1'),
    runAttempts: [{ startedAtIso: NOW_ISO, sessionId: 'ses-1' }],
  };

  test('round-trip through the event log', () => {
    const blocked = applyBoardCommand(boardOf(running), {
      type: 'blockAwaitingInput',
      input: { id: 'c', kind: 'permission', nowIso: T1 },
    });
    const resumed = applyBoardCommand(
      blocked.board,
      { type: 'resumeBlockedSession', input: { id: 'c', nowIso: T2 } },
      blocked.events.length,
    );
    const events = [...blocked.events, ...resumed.events];
    const restored = deserializeEventLog(serializeEventLog(events));
    expect(restored).toEqual(events);
  });

  test('unknown kind round-trips through the event log and has a label', () => {
    const blocked = applyBoardCommand(boardOf(running), {
      type: 'blockAwaitingInput',
      input: { id: 'c', kind: 'unknown', nowIso: T1 },
    });
    expect(deserializeEventLog(serializeEventLog(blocked.events))).toEqual(blocked.events);
    const host = document.createElement('div');
    const task = blocked.board.tasks[0];
    if (task === undefined) throw new Error('missing task');
    mountCardEvents(host, blocked.board, task, blocked.events);
    const labels = [...host.querySelectorAll('.card-event-summary')].map(
      (node) => node.textContent ?? '',
    );
    expect(labels).toContain('Waiting for user input (unknown)');
  });

  test('timeline labels', () => {
    const blocked = applyBoardCommand(boardOf(running), {
      type: 'blockAwaitingInput',
      input: { id: 'c', kind: 'permission', nowIso: T1 },
    });
    const resumed = applyBoardCommand(
      blocked.board,
      { type: 'resumeBlockedSession', input: { id: 'c', nowIso: T2 } },
      blocked.events.length,
    );
    const host = document.createElement('div');
    const task = resumed.board.tasks[0];
    if (task === undefined) throw new Error('missing task');
    mountCardEvents(host, resumed.board, task, [...blocked.events, ...resumed.events]);
    const labels = [...host.querySelectorAll('.card-event-summary')].map(
      (node) => node.textContent ?? '',
    );
    expect(labels).toContain('Waiting for user input (permission)');
    expect(labels).toContain('Session resumed');
  });

  test('heartbeat timeline shows the note only when present', () => {
    const board = boardOf(seedCard('c', 'running'));
    const plain = applyBoardCommand(board, {
      type: 'heartbeatCard',
      input: { id: 'c', nowIso: T1 },
    });
    const noted = applyBoardCommand(board, {
      type: 'heartbeatCard',
      input: { id: 'c', nowIso: T1, note: 'compiling' },
    });
    const host = document.createElement('div');
    const task = board.tasks[0];
    if (task === undefined) throw new Error('missing task');
    mountCardEvents(host, board, task, plain.events);
    expect(host.querySelector('.card-event-summary')?.textContent).toBe('Heartbeat');
    host.replaceChildren();
    mountCardEvents(host, board, task, noted.events);
    expect(host.querySelector('.card-event-summary')?.textContent).toBe('Heartbeat: compiling');
  });
});
