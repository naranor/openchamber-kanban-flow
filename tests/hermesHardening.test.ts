import { describe, expect, test } from 'bun:test';
import { SESSION_EVENTS_PATH } from '@openchamber/sdk';
import {
  attachClaimedSession,
  type BoardState,
  claimCardRunning,
  rollbackFailedClaim,
} from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import type { ServiceSessionControl, StartServiceSession } from '../src/service/hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import {
  IDLE_REVIEW_SUMMARY,
  RECOVERY_NUDGE_TEXT,
  STOP_NUDGE_TEXT,
} from '../src/service/sessionEvents.ts';
import { serializeBoardCatalog } from '../src/store/index.ts';
import { boardOf, seedCard } from './support/host.ts';
import { eventOf, failedContent, finishedContent } from './support/sessionEvents.ts';

const auth = { authorization: 'Bearer secret' };
const DOC = 'unused/board-document.json';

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

function catalogOf(board: BoardState) {
  return {
    boards: [{ slug: 'default', name: 'default', description: '', board, events: [] as const }],
  };
}

function appOf(
  board: BoardState,
  overrides: Partial<{
    startSession: StartServiceSession;
    raceHostCall: <T>(timeoutMs: number, run: () => Promise<T>) => Promise<T>;
  }> = {},
) {
  const memory = memoryFiles();
  const writers = {
    write: memory.writeFile,
  };
  const sends: Array<{ sessionId: string; prompt: string }> = [];
  const stops: string[] = [];
  const starts: string[] = [];
  const sessionControl = {
    lastReply: async () => null,
    send: async (sessionId, prompt) => {
      sends.push({ sessionId, prompt });
    },
    stop: async (sessionId) => {
      stops.push(sessionId);
    },
  } satisfies ServiceSessionControl;
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: () => '2026-12-15T12:00:00.000Z',
    newId: () => 'id-1',
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    sessionControl,
    startServiceSession:
      overrides.startSession ??
      (async (input) => {
        starts.push(input.title);
        return { sessionId: `sess-${String(starts.length)}`, directory: null };
      }),
    ...(overrides.raceHostCall === undefined ? {} : { raceHostCall: overrides.raceHostCall }),
    emit: async () => undefined,
    readFile: memory.readFile,
    writeFile: async (path, content) => writers.write(path, content),
    renameFile: memory.renameFile,
  });
  memory.files.set(DOC, JSON.stringify(serializeBoardCatalog(catalogOf(board))));
  return { app, memory, writers, sends, stops, starts };
}

describe('two-phase claim', () => {
  test('claim has no session, attach clears failures, rollback abandons without a summary', () => {
    const ready = {
      ...seedCard('a', 'ready', 'A', undefined, 'proj'),
      dispatchFailureCount: 2,
    };
    const claimed = claimCardRunning(
      { ...boardOf(ready), maxConcurrentRunning: 1 },
      { id: 'a', projectId: 'proj', nowIso: 'T1' },
    );
    const running = claimed.tasks.find((task) => task.id === 'a');
    expect(running?.columnId).toBe('running');
    expect(running?.assigneeSessionId).toBeUndefined();
    expect(running?.runAttempts).toEqual([{ startedAtIso: 'T1' }]);

    const attached = attachClaimedSession(claimed, {
      id: 'a',
      projectId: 'proj',
      sessionId: 'ses',
      nowIso: 'T2',
    });
    const bound = attached.tasks.find((task) => task.id === 'a');
    expect(bound?.assigneeSessionId).toBe('ses');
    expect(bound?.dispatchFailureCount).toBe(2);
    expect(bound?.runAttempts?.[0]?.sessionId).toBe('ses');

    const rolled = rollbackFailedClaim(claimed, { id: 'a', nowIso: 'T3' });
    const back = rolled.tasks.find((task) => task.id === 'a');
    expect(back?.columnId).toBe('ready');
    expect(back?.assigneeSessionId).toBeUndefined();
    expect(back?.runAttempts).toEqual([
      { startedAtIso: 'T1', endedAtIso: 'T3', outcome: 'abandoned' },
    ]);
  });
});

describe('nudges, idle review, atomic write, startup claim, host timeout', () => {
  test('stop nudge then review, and the session is stopped on leave', async () => {
    const running = seedCard('run', 'running', 'Run', undefined, 'proj', undefined, 'ses-1');
    const { app, sends, stops } = appOf({
      ...boardOf(running),
      nudgeMaxAttempts: 1,
      maxConcurrentRunning: 1,
    });
    const body = eventOf('turn-finished', 'ses-1', { content: finishedContent('done') });
    const first = await app.handle({
      method: 'POST',
      path: SESSION_EVENTS_PATH,
      headers: auth,
      body,
    });
    expect(first.status).toBe(200);
    expect(sends).toEqual([{ sessionId: 'ses-1', prompt: STOP_NUDGE_TEXT }]);
    const mid = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const midCard = (mid.body as { board: BoardState }).board.tasks.find(
      (task) => task.id === 'run',
    );
    expect(midCard?.columnId).toBe('running');
    expect(midCard?.assigneeSessionId).toBe('ses-1');

    await app.handle({
      method: 'POST',
      path: SESSION_EVENTS_PATH,
      headers: auth,
      body,
    });
    const after = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const card = (after.body as { board: BoardState }).board.tasks.find(
      (task) => task.id === 'run',
    );
    expect(card?.columnId).toBe('review');
    expect(card?.assigneeSessionId).toBeUndefined();
    expect(stops).toEqual(['ses-1']);
  });

  test('recovery nudge stays running until the budget is spent', async () => {
    const running = seedCard('run', 'running', 'Run', undefined, 'proj', undefined, 'ses-1');
    const { app, sends } = appOf({ ...boardOf(running), nudgeMaxAttempts: 1 });
    const body = eventOf('turn-failed', 'ses-1', { content: failedContent('boom', 'nope') });
    await app.handle({
      method: 'POST',
      path: SESSION_EVENTS_PATH,
      headers: auth,
      body,
    });
    expect(sends.map((send) => send.prompt)).toEqual([RECOVERY_NUDGE_TEXT]);
    const mid = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(
      (mid.body as { board: BoardState }).board.tasks.find((task) => task.id === 'run')?.columnId,
    ).toBe('running');
  });

  test('idle review uses the locked summary and stops the session', async () => {
    const running = seedCard('run', 'running', 'Run', undefined, 'proj', undefined, 'ses-1');
    const { app, stops } = appOf(boardOf(running));
    const applied = await app.reviewIdleSession({
      slug: 'default',
      cardId: 'run',
      sessionId: 'ses-1',
    });
    expect(applied).toBe(true);
    const doc = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const card = (doc.body as { board: BoardState }).board.tasks.find((task) => task.id === 'run');
    expect(card?.columnId).toBe('review');
    expect(card?.workReport).toBe(IDLE_REVIEW_SUMMARY);
    expect(stops).toEqual(['ses-1']);
  });

  test('idle ids are served without writing the catalog', async () => {
    const { app, memory } = appOf(boardOf(seedCard('a', 'todo', 'A')));
    const before = memory.files.get(DOC);
    app.setIdleCardIds('default', ['a']);
    const doc = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect((doc.body as { idleCardIds?: string[] }).idleCardIds).toEqual(['a']);
    expect(memory.files.get(DOC)).toBe(before);
    expect(memory.files.has(`${DOC}.tmp`)).toBe(false);
  });

  test('a failed temp write leaves the previous catalog', async () => {
    const { app, memory, writers } = appOf(boardOf(seedCard('a', 'todo', 'A')));
    const before = memory.files.get(DOC);
    writers.write = async (path) => {
      if (path.endsWith('.tmp')) {
        throw new Error('disk full');
      }
    };
    await expect(
      app.handle({
        method: 'POST',
        path: '/v1/apply',
        headers: auth,
        body: {
          boardSlug: 'default',
          command: { type: 'setUserLabel', input: { label: 'Ann' } },
        },
      }),
    ).rejects.toThrow('disk full');
    expect(memory.files.get(DOC)).toBe(before);
    expect(memory.files.has(`${DOC}.tmp`)).toBe(false);
  });

  test('service start enqueues a claim and heartbeat does not', async () => {
    const ready = seedCard('ready', 'ready', 'Ready', undefined, 'proj');
    const { app, starts } = appOf({ ...boardOf(ready), maxConcurrentRunning: 1 });
    await app.scheduleStartupClaims();
    await app.flushDispatcherPasses();
    expect(starts).toEqual(['Ready']);

    starts.length = 0;
    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'heartbeatCard', input: { id: 'ready' } },
      },
    });
    await app.flushDispatcherPasses();
    expect(starts).toEqual([]);
  });

  test('host call timeout is the start failure and does not call sessions.start', async () => {
    let started = 0;
    const ready = seedCard('ready', 'ready', 'Ready', undefined, 'proj');
    const { app } = appOf(
      {
        ...boardOf(ready),
        maxConcurrentRunning: 1,
        dispatchFailureLimit: 1,
        hostCallTimeoutMs: 5,
      },
      {
        startSession: async () => {
          started += 1;
          return { sessionId: 'should-not', directory: null };
        },
        raceHostCall: async () => {
          throw new Error('Host call timed out after 5ms');
        },
      },
    );
    await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: {},
    });
    await app.flushDispatcherPasses();
    expect(started).toBe(0);
    const doc = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const card = (doc.body as { board: BoardState }).board.tasks.find(
      (task) => task.id === 'ready',
    );
    expect(card?.columnId).toBe('blocked');
    expect(card?.blockReason).toBe('Host call timed out after 5ms');
  });
});
