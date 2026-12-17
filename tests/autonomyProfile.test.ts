import { describe, expect, test } from 'bun:test';
import {
  AUTONOMY_MODE_PROFILE,
  applyAutonomyProfile,
  applyBoardCommand,
  createEmptyBoard,
  setBoardDispatcherSettings,
} from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';

const NOW = '2026-12-16T12:00:00.000Z';
const auth = { authorization: 'Bearer secret' };

function memoryFiles() {
  const files = new Map<string, string>();
  return {
    files,
    readFile: async (path: string) => files.get(path),
    writeFile: async (path: string, content: string) => {
      files.set(path, content);
    },
    renameFile: async (from: string, to: string) => {
      const content = files.get(from);
      if (content === undefined) {
        throw new Error(`Missing file: ${from}`);
      }
      files.delete(from);
      files.set(to, content);
    },
  };
}

describe('autonomy mode profile', () => {
  test('AUTONOMY_MODE_PROFILE matches the owner lock', () => {
    expect(AUTONOMY_MODE_PROFILE).toEqual({
      maxConcurrentRunning: 5,
      waitingInputPollSeconds: 10,
      dispatchFailureLimit: 3,
      reviewPolicy: 'agent-review',
    });
    expect(AUTONOMY_MODE_PROFILE).not.toHaveProperty('defaultProjectId');
  });

  test('applyAutonomyProfile writes four fields and leaves project unset', () => {
    const empty = createEmptyBoard();
    expect(empty.maxConcurrentRunning).toBeUndefined();
    expect(empty.waitingInputPollSeconds).toBeUndefined();
    expect(empty.dispatchFailureLimit).toBeUndefined();
    expect(empty.reviewPolicy).toBeUndefined();
    expect(empty.defaultProjectId).toBeUndefined();

    const applied = applyAutonomyProfile(empty, { nowIso: NOW });
    expect(applied.maxConcurrentRunning).toBe(5);
    expect(applied.waitingInputPollSeconds).toBe(10);
    expect(applied.dispatchFailureLimit).toBe(3);
    expect(applied.reviewPolicy).toBe('agent-review');
    expect(applied.defaultProjectId).toBeUndefined();
  });

  test('applyAutonomyProfile preserves an existing default project', () => {
    const withProject = setBoardDispatcherSettings(createEmptyBoard(), {
      defaultProjectId: 'p1',
      nowIso: NOW,
    });
    const applied = applyAutonomyProfile(withProject, { nowIso: NOW });
    expect(applied.defaultProjectId).toBe('p1');
    expect(applied.maxConcurrentRunning).toBe(5);
  });

  test('BoardCommand applyAutonomyProfile appends settings_set', () => {
    const result = applyBoardCommand(createEmptyBoard(), {
      type: 'applyAutonomyProfile',
      input: { nowIso: NOW },
    });
    expect(result.board.maxConcurrentRunning).toBe(5);
    expect(result.board.waitingInputPollSeconds).toBe(10);
    expect(result.board.dispatchFailureLimit).toBe(3);
    expect(result.board.reviewPolicy).toBe('agent-review');
    expect(result.board.defaultProjectId).toBeUndefined();
    expect(result.events[0]?.kind).toBe('board.dispatcher_settings_set');
  });

  test('service applyAutonomyProfile writes profile and leaves project unset', async () => {
    const memory = memoryFiles();
    const app = createServiceApp({
      dataDir: 'unused',
      token: 'secret',
      port: 0,
      nowIso: () => NOW,
      newId: () => 'id-1',
      prCompletionChecks: createUnavailablePrCompletionChecksPort(),
      emit: async () => undefined,
      readFile: memory.readFile,
      writeFile: memory.writeFile,
      renameFile: memory.renameFile,
    });
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    const applied = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'applyAutonomyProfile', input: {} },
      },
    });
    expect(applied.status).toBe(200);
    const body = applied.body as {
      board: {
        maxConcurrentRunning?: number;
        waitingInputPollSeconds?: number;
        dispatchFailureLimit?: number;
        reviewPolicy?: string;
        defaultProjectId?: string;
      };
    };
    expect(body.board.maxConcurrentRunning).toBe(AUTONOMY_MODE_PROFILE.maxConcurrentRunning);
    expect(body.board.waitingInputPollSeconds).toBe(AUTONOMY_MODE_PROFILE.waitingInputPollSeconds);
    expect(body.board.dispatchFailureLimit).toBe(AUTONOMY_MODE_PROFILE.dispatchFailureLimit);
    expect(body.board.reviewPolicy).toBe(AUTONOMY_MODE_PROFILE.reviewPolicy);
    expect(body.board.defaultProjectId).toBeUndefined();

    const rejected = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'applyAutonomyProfile',
          input: { defaultProjectId: 'p1' },
        },
      },
    });
    expect(rejected.status).toBe(400);
  });
});
