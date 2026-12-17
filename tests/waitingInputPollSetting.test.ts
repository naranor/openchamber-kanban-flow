import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  createEmptyBoard,
  NEW_BOARD_NUDGE_MAX_ATTEMPTS,
} from '../src/domain/index.ts';
import { deserializeBoardState, serializeBoardState } from '../src/store/index.ts';
import {
  draftsFromBoard,
  parseDispatcherSettingsDrafts,
} from '../src/ui/boardDispatcherSettings.ts';
import { NOW_ISO } from './support/host.ts';

function setSettings(board = createEmptyBoard(), waitingInputPollSeconds: number | null) {
  return applyBoardCommand(board, {
    type: 'setBoardDispatcherSettings',
    input: { waitingInputPollSeconds, nowIso: NOW_ISO },
  }).board;
}

describe('waitingInputPollSeconds setting', () => {
  test('unset by default', () => {
    expect(createEmptyBoard().waitingInputPollSeconds).toBeUndefined();
    expect(createEmptyBoard().idleTicksBeforeReview).toBeUndefined();
    expect(createEmptyBoard().hostCallTimeoutMs).toBeUndefined();
    expect(createEmptyBoard().nudgeMaxAttempts).toBe(NEW_BOARD_NUDGE_MAX_ATTEMPTS);
  });

  test('null nudge restores 5; null idle and host timeout stay omitted', () => {
    const fresh = createEmptyBoard();
    const cleared = applyBoardCommand(fresh, {
      type: 'setBoardDispatcherSettings',
      input: {
        nudgeMaxAttempts: null,
        idleTicksBeforeReview: null,
        hostCallTimeoutMs: null,
        nowIso: NOW_ISO,
      },
    }).board;
    expect(cleared.nudgeMaxAttempts).toBe(NEW_BOARD_NUDGE_MAX_ATTEMPTS);
    expect('idleTicksBeforeReview' in cleared).toBe(false);
    expect('hostCallTimeoutMs' in cleared).toBe(false);
    const set = applyBoardCommand(fresh, {
      type: 'setBoardDispatcherSettings',
      input: {
        idleTicksBeforeReview: 3,
        hostCallTimeoutMs: 250,
        nudgeMaxAttempts: 2,
        nowIso: NOW_ISO,
      },
    }).board;
    const round = deserializeBoardState(serializeBoardState(set));
    expect(round.idleTicksBeforeReview).toBe(3);
    expect(round.hostCallTimeoutMs).toBe(250);
    expect(round.nudgeMaxAttempts).toBe(2);
    expect(deserializeBoardState({ tasks: [] }).nudgeMaxAttempts).toBeUndefined();
  });

  test('set and clear', () => {
    const set = setSettings(createEmptyBoard(), 5);
    expect(set.waitingInputPollSeconds).toBe(5);
    const cleared = setSettings(set, null);
    expect('waitingInputPollSeconds' in cleared).toBe(false);
  });

  test('rejects non-positive and fractional values', () => {
    expect(() => setSettings(createEmptyBoard(), 0)).toThrow(
      'waitingInputPollSeconds must be a positive integer',
    );
    expect(() => setSettings(createEmptyBoard(), 1.5)).toThrow(
      'waitingInputPollSeconds must be a positive integer',
    );
  });

  test('other settings patches keep it', () => {
    const set = setSettings(createEmptyBoard(), 7);
    const next = applyBoardCommand(set, {
      type: 'setBoardDispatcherSettings',
      input: { maxConcurrentRunning: 2, nowIso: NOW_ISO },
    }).board;
    expect(next.waitingInputPollSeconds).toBe(7);
  });

  test('serialization round-trip', () => {
    const board = setSettings(createEmptyBoard(), 9);
    expect(deserializeBoardState(serializeBoardState(board)).waitingInputPollSeconds).toBe(9);
    const plain = serializeBoardState(createEmptyBoard());
    expect(JSON.stringify(plain)).not.toContain('waitingInputPollSeconds');
  });

  test('ui drafts parse and clear', () => {
    const board = setSettings(createEmptyBoard(), 4);
    const drafts = draftsFromBoard(board);
    expect(drafts.waitingInputPollSeconds).toBe('4');
    expect(parseDispatcherSettingsDrafts(drafts).waitingInputPollSeconds).toBe(4);
    expect(
      parseDispatcherSettingsDrafts({ ...drafts, waitingInputPollSeconds: '' })
        .waitingInputPollSeconds,
    ).toBeNull();
    expect(() =>
      parseDispatcherSettingsDrafts({ ...drafts, waitingInputPollSeconds: 'x' }),
    ).toThrow('Waiting-input poll interval (seconds) must be a positive integer or empty');
  });
});
