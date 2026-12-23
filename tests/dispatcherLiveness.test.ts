import { describe, expect, test } from 'bun:test';
import { SESSION_EVENTS_PATH, ServiceHostError } from '@openchamber/sdk';
import { explainDispatchIdle } from '../src/domain/dispatchIdle.ts';
import type { BoardState, TaskCard } from '../src/domain/index.ts';
import { createEmptyBoard, reclaimOrphanRunning } from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import { reclaimNoSessionOrphans } from '../src/service/dispatcher.ts';
import type { ServiceSessionStatus } from '../src/service/hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { TURN_FAILED_PREFIX } from '../src/service/sessionEvents.ts';
import { createWaitingInputPoller } from '../src/service/waitingInputPoller.ts';
import { deserializeBoardCatalog, serializeBoardCatalog } from '../src/store/index.ts';
import { boardOf, seedCard } from './support/host.ts';
import { eventOf, failedContent, finishedContent } from './support/sessionEvents.ts';

const auth = { authorization: 'Bearer secret' };
const NOW = '2026-12-05T12:00:00.000Z';
const DOC = 'unused/board-document.json';
const REASON = `${TURN_FAILED_PREFIX}ProviderError: rate limited`;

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
      if (content === undefined) throw new Error(`Missing file: ${from}`);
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
  options: {
    readonly sessionStatus?: (sessionId: string) => Promise<ServiceSessionStatus>;
    readonly start?: boolean;
  } = {},
) {
  const memory = memoryFiles();
  const starts: Array<{ title: string }> = [];
  const statusCalls: string[] = [];
  memory.files.set(DOC, JSON.stringify(serializeBoardCatalog(catalogOf(board))));
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: () => NOW,
    newId: () => 'id-1',
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    ...(options.start === false
      ? {}
      : {
          startServiceSession: async (input) => {
            starts.push({ title: input.title });
            return { sessionId: `sess-${starts.length}`, directory: null };
          },
        }),
    ...(options.sessionStatus === undefined
      ? {}
      : {
          sessionStatus: async (sessionId: string) => {
            statusCalls.push(sessionId);
            return options.sessionStatus?.(sessionId) ?? Promise.reject(new Error('no status'));
          },
        }),
    emit: async () => undefined,
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
  return { app, memory, starts, statusCalls };
}

function cardOf(memory: { files: Map<string, string> }, id: string): TaskCard | undefined {
  const raw = memory.files.get(DOC);
  if (raw === undefined) throw new Error('document missing');
  return deserializeBoardCatalog(JSON.parse(raw)).boards[0]?.board.tasks.find(
    (task) => task.id === id,
  );
}

function running(id: string, sessionId?: string, extra: Partial<TaskCard> = {}): TaskCard {
  return {
    ...seedCard(id, 'running', id, undefined, 'proj', undefined, sessionId),
    runAttempts: [{ startedAtIso: NOW, ...(sessionId === undefined ? {} : { sessionId }) }],
    ...extra,
  };
}

const failed = (sessionId: string) =>
  eventOf('turn-failed', sessionId, {
    content: failedContent('ProviderError', 'rate limited'),
  });

describe('dispatcher liveness domain', () => {
  test('reclaim returns a sessionless running card to ready', () => {
    const board = {
      ...boardOf(running('c', 'sess-old')),
      dispatchFailureLimit: 2,
    };
    const next = reclaimOrphanRunning(board, { id: 'c', nowIso: NOW });
    const card = next.tasks[0];
    expect(card?.columnId).toBe('ready');
    expect(card?.assigneeSessionId).toBeUndefined();
    expect(card?.dispatchFailureCount).toBeUndefined();
    expect(card?.runAttempts?.[0]?.outcome).toBe('abandoned');
    const bare = reclaimOrphanRunning(boardOf(seedCard('b', 'running', 'b', undefined, 'proj')), {
      id: 'b',
      nowIso: NOW,
    });
    expect(bare.tasks[0]?.columnId).toBe('ready');
    expect(bare.tasks[0]?.runAttempts).toBeUndefined();
  });

  test('in-flight phase-1 id is skipped and a limit-unset reclaim writes no count', () => {
    const board = { ...boardOf(running('c')), maxConcurrentRunning: 1 };
    const skipped = reclaimNoSessionOrphans({
      board,
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(['c']),
    });
    expect(skipped.mutated).toBe(false);
    expect(skipped.board.tasks[0]?.columnId).toBe('running');

    const reclaimed = reclaimNoSessionOrphans({
      board,
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(),
    });
    expect(reclaimed.board.tasks[0]?.columnId).toBe('ready');
    expect(reclaimed.board.tasks[0]?.dispatchFailureCount).toBeUndefined();
    expect(reclaimed.parkedIds).toHaveLength(0);
  });

  test('set failure limit omits the unset warning and keeps it after dispatcher-off', () => {
    const set = explainDispatchIdle(
      { ...createEmptyBoard(), maxConcurrentRunning: 1, dispatchFailureLimit: 2 },
      NOW,
    );
    expect(set.reasons).toEqual([]);
    const off = explainDispatchIdle(createEmptyBoard(), NOW);
    expect(off.reasons.map((reason) => reason.code)).toEqual([
      'dispatcher_off',
      'failure_limit_unset',
    ]);
    expect(off.reasons[1]?.message).toBe('limit unset');
  });
});

describe('dispatcher liveness service', () => {
  test('a running card with no session starts again when the limit is unset', async () => {
    const { app, memory, starts } = appOf({
      ...boardOf(running('c')),
      maxConcurrentRunning: 1,
    });
    await app.scheduleStartupClaims();
    await app.flushDispatcherPasses();
    expect(starts.map((start) => start.title)).toEqual(['c']);
    const card = cardOf(memory, 'c');
    expect(card?.columnId).toBe('running');
    expect(card?.assigneeSessionId).toBe('sess-1');
    expect(card?.dispatchFailureCount).toBeUndefined();
  });

  test('reclaim at the limit blocks and does not start', async () => {
    const { app, memory, starts } = appOf({
      ...boardOf(running('c')),
      maxConcurrentRunning: 1,
      dispatchFailureLimit: 1,
    });
    await app.scheduleStartupClaims();
    await app.flushDispatcherPasses();
    expect(starts).toHaveLength(0);
    const card = cardOf(memory, 'c');
    expect(card?.columnId).toBe('blocked');
    expect(card?.blockType).toBe('needs_input');
    expect(card?.blockReason).toBe('Running card has no session');
    expect(card?.dispatchFailureCount).toBe(1);
  });

  test('startup 404 starts the card and status 0 leaves it', async () => {
    const gone = appOf(
      { ...boardOf(running('c', 'old')), maxConcurrentRunning: 1 },
      {
        sessionStatus: async () => {
          throw new ServiceHostError('missing', 'not_found', 404);
        },
      },
    );
    await gone.app.scheduleStartupClaims();
    await gone.app.flushDispatcherPasses();
    expect(gone.statusCalls).toEqual(['old']);
    expect(cardOf(gone.memory, 'c')?.assigneeSessionId).toBe('sess-1');

    let called = false;
    const held = appOf(
      { ...boardOf(running('c', 'old')), maxConcurrentRunning: 1 },
      {
        sessionStatus: async () => {
          called = true;
          throw new ServiceHostError('down', 'host_unavailable', 0);
        },
      },
    );
    await held.app.scheduleStartupClaims();
    await held.app.flushDispatcherPasses();
    expect(called).toBe(true);
    expect(cardOf(held.memory, 'c')?.assigneeSessionId).toBe('old');
    expect(held.starts).toHaveLength(0);
  });

  test('no status port does not treat a session as gone', async () => {
    const { app, memory, starts } = appOf({
      ...boardOf(running('c', 'old')),
      maxConcurrentRunning: 1,
    });
    await app.scheduleStartupClaims();
    await app.flushDispatcherPasses();
    expect(cardOf(memory, 'c')?.assigneeSessionId).toBe('old');
    expect(starts).toHaveLength(0);
  });

  test('a past schedule starts on one poller tick and an unset interval arms nothing', async () => {
    const due = {
      ...seedCard('c', 'ready', 'Due', undefined, 'proj'),
      scheduledAtIso: '2020-01-01T00:00:00.000Z',
    };
    const armed = appOf({
      ...boardOf(due),
      maxConcurrentRunning: 1,
      waitingInputPollSeconds: 5,
    });
    const timers: Array<{ run: () => void }> = [];
    const poller = createWaitingInputPoller({
      list: () => armed.app.listWaitingInputTargets(),
      boards: () => armed.app.listPollBoards(),
      resume: (target) => armed.app.resumeWaitingInput(target),
      block: (target) => armed.app.blockWaitingSession(target),
      reviewIdle: (target) => armed.app.reviewIdleSession(target),
      finishReviewTurn: (target) => armed.app.finishReviewAgentIdle(target),
      setIdle: (slug, cardIds) => {
        armed.app.setIdleCardIds(slug, cardIds);
      },
      reclaimGone: (target) => armed.app.reclaimGoneSession(target),
      dispatch: (slug) => {
        armed.app.enqueueClaim(slug);
      },
      status: async () => 'busy',
      deadline: async (_timeoutMs, run) => run(),
      timers: {
        every: (_seconds, run) => {
          timers.push({ run });
          return () => undefined;
        },
      },
      log: () => undefined,
    });
    await poller.reconcile();
    expect(timers).toHaveLength(1);
    await poller.tick('default');
    await armed.app.flushDispatcherPasses();
    expect(armed.starts).toHaveLength(1);
    expect(cardOf(armed.memory, 'c')?.columnId).toBe('running');

    const quiet = appOf({
      ...boardOf(due),
      maxConcurrentRunning: 1,
    });
    const quietTimers: unknown[] = [];
    const quietPoller = createWaitingInputPoller({
      list: () => quiet.app.listWaitingInputTargets(),
      boards: () => quiet.app.listPollBoards(),
      resume: async () => false,
      block: async () => false,
      reviewIdle: async () => false,
      finishReviewTurn: async () => false,
      setIdle: () => undefined,
      reclaimGone: async () => false,
      dispatch: () => {
        quiet.app.enqueueClaim('default');
      },
      status: async () => 'busy',
      deadline: async (_timeoutMs, run) => run(),
      timers: {
        every: () => {
          quietTimers.push(true);
          return () => undefined;
        },
      },
      log: () => undefined,
    });
    await quietPoller.reconcile();
    expect(quietTimers).toHaveLength(0);
    expect(quiet.starts).toHaveLength(0);
    expect(cardOf(quiet.memory, 'c')?.columnId).toBe('ready');
  });

  test('a goal card in running is polled and waiting blocks it', async () => {
    const { app, memory } = appOf({
      ...boardOf(running('g', 'ses-1', { goal: true })),
      maxConcurrentRunning: 1,
      waitingInputPollSeconds: 5,
    });
    const targets = await app.listWaitingInputTargets();
    expect(targets.map((target) => target.cardId)).toEqual(['g']);
    const poller = createWaitingInputPoller({
      list: () => app.listWaitingInputTargets(),
      boards: () => app.listPollBoards(),
      resume: (target) => app.resumeWaitingInput(target),
      block: (target) => app.blockWaitingSession(target),
      reviewIdle: (target) => app.reviewIdleSession(target),
      finishReviewTurn: (target) => app.finishReviewAgentIdle(target),
      setIdle: () => undefined,
      reclaimGone: (target) => app.reclaimGoneSession(target),
      dispatch: () => undefined,
      status: async () => 'waiting',
      deadline: async (_timeoutMs, run) => run(),
      timers: { every: () => () => undefined },
      log: () => undefined,
    });
    await poller.tick('default');
    const card = cardOf(memory, 'g');
    expect(card?.columnId).toBe('blocked');
    expect(card?.awaitingInput).toBe('unknown');
  });

  test('turn failures reach blocked without an unblock', async () => {
    const { app, memory } = appOf({
      ...boardOf(running('c', 's1')),
      maxConcurrentRunning: 1,
      dispatchFailureLimit: 2,
    });
    const held = appOf(
      { ...boardOf(running('c', 's1')), dispatchFailureLimit: 2 },
      { start: false },
    );
    await held.app.handle({
      method: 'POST',
      path: SESSION_EVENTS_PATH,
      headers: auth,
      body: failed('s1'),
    });
    await held.app.flushDispatcherPasses();
    expect(cardOf(held.memory, 'c')).toMatchObject({
      columnId: 'ready',
      dispatchFailureCount: 1,
    });
    expect(cardOf(held.memory, 'c')?.assigneeSessionId).toBeUndefined();
    expect(cardOf(held.memory, 'c')?.blockReason).toBeUndefined();

    const first = await app.handle({
      method: 'POST',
      path: SESSION_EVENTS_PATH,
      headers: auth,
      body: failed('s1'),
    });
    expect(first.body).toEqual({ ok: true });
    await app.flushDispatcherPasses();
    expect(cardOf(memory, 'c')?.columnId).toBe('running');
    expect(cardOf(memory, 'c')?.dispatchFailureCount).toBe(1);
    const sessionId = cardOf(memory, 'c')?.assigneeSessionId;
    if (sessionId === undefined) throw new Error('expected a new session');
    await app.handle({
      method: 'POST',
      path: SESSION_EVENTS_PATH,
      headers: auth,
      body: failed(sessionId),
    });
    await app.flushDispatcherPasses();
    const card = cardOf(memory, 'c');
    expect(card?.columnId).toBe('blocked');
    expect(card?.blockType).toBe('needs_input');
    expect(card?.blockReason).toBe(REASON);
  });

  test('triage turn-failed at the limit blocks and turn-finished does not count', async () => {
    const triage = running('c', 's1', { columnId: 'triage' });
    const blocked = appOf({
      ...boardOf(triage),
      dispatchFailureLimit: 1,
    });
    await blocked.app.handle({
      method: 'POST',
      path: SESSION_EVENTS_PATH,
      headers: auth,
      body: failed('s1'),
    });
    const parked = cardOf(blocked.memory, 'c');
    expect(parked?.columnId).toBe('blocked');
    expect(parked?.blockReason).toBe(REASON);

    const finished = appOf({
      ...boardOf(triage),
      dispatchFailureLimit: 2,
    });
    await finished.app.handle({
      method: 'POST',
      path: SESSION_EVENTS_PATH,
      headers: auth,
      body: eventOf('turn-finished', 's1', { content: finishedContent('done') }),
    });
    const card = cardOf(finished.memory, 'c');
    expect(card?.columnId).toBe('triage');
    expect(card?.dispatchFailureCount).toBeUndefined();
    expect(card?.triageAgentError).toBe('Triage agent ended without a decision');
  });
});
