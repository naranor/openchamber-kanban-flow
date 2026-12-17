import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { SESSION_EVENTS_PATH } from '@openchamber/sdk';
import {
  buildReviewAgentPrompt,
  buildSessionStartPrompt,
  createEmptyBoard,
  listReviewClaimCandidates,
  requestReview,
  resolveReviewPolicy,
  setBoardDispatcherSettings,
  type BoardState,
  type TaskCard,
  wrapLegacyDocument,
} from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import { commitClaimAfterStart, prepareNextClaim } from '../src/service/dispatcher.ts';
import type { ServiceSessionControl, StartServiceSession } from '../src/service/hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { sha256HexLower } from '../src/service/sha256.ts';
import {
  deserializeBoardCatalog,
  deserializeBoardState,
  serializeBoardCatalog,
  serializeBoardState,
} from '../src/store/index.ts';
import { seedCard } from './support/host.ts';
import { eventOf, finishedContent } from './support/sessionEvents.ts';

const NOW = '2026-12-16T12:00:00.000Z';

function card(id: string, columnId: TaskCard['columnId'], extra: Partial<TaskCard> = {}): TaskCard {
  return {
    ...seedCard(id, columnId, id, undefined, 'p1'),
    description: `${id} body`,
    ...extra,
  };
}

function board(tasks: readonly TaskCard[], extra: Partial<BoardState> = {}): BoardState {
  return { ...createEmptyBoard(), ...extra, tasks: [...tasks] };
}

describe('review policy', () => {
  test('omitted policy is human and agent-review round-trips', () => {
    expect(resolveReviewPolicy(createEmptyBoard())).toBe('human');
    const saved = setBoardDispatcherSettings(createEmptyBoard(), {
      reviewPolicy: 'agent-review',
      nowIso: NOW,
    });
    expect(saved.reviewPolicy).toBe('agent-review');
    const encoded = serializeBoardState(saved);
    expect(deserializeBoardState(encoded).reviewPolicy).toBe('agent-review');
    const cleared = setBoardDispatcherSettings(saved, { reviewPolicy: null, nowIso: NOW });
    expect(cleared.reviewPolicy).toBeUndefined();
    expect(serializeBoardState(cleared)).not.toHaveProperty('reviewPolicy');
  });

  test('invalid policy is rejected', () => {
    expect(() =>
      setBoardDispatcherSettings(createEmptyBoard(), {
        reviewPolicy: 'skip' as 'human',
        nowIso: NOW,
      }),
    ).toThrow('Invalid review policy');
    expect(() => deserializeBoardState({ tasks: [], reviewPolicy: 'skip' })).toThrow(
      'Invalid board payload in storage',
    );
  });

  test('start prompt names waiting QA and release children', () => {
    const prompt = buildSessionStartPrompt(board([card('c', 'ready')]), card('c', 'ready'), 'ops');
    expect(prompt).toContain('QA:');
    expect(prompt).toContain('Release:');
    expect(prompt).toContain('kanban_complete');
    expect(prompt).toContain('kanban_request_review');
  });
});

describe('agent review claim', () => {
  test('unset cap starts nothing and ready wins the only slot', () => {
    const state = board([card('r', 'ready'), card('v', 'review', { workReport: 'built' })], {
      reviewPolicy: 'agent-review',
    });
    const idle = prepareNextClaim({
      board: state,
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(),
      boardSlug: 'ops',
    });
    expect(idle.prepared).toBeUndefined();
    const raced = prepareNextClaim({
      board: { ...state, maxConcurrentRunning: 1 },
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(),
      boardSlug: 'ops',
    });
    expect(raced.prepared?.kind).toBe('ready');
    expect(raced.prepared?.cardId).toBe('r');
  });

  test('review claim stays in review and a PR card is skipped', () => {
    const state = board(
      [
        card('v', 'review', { workReport: 'built' }),
        card('p', 'review', { prCompletionContract: 'acme/app' }),
      ],
      { reviewPolicy: 'agent-review', maxConcurrentRunning: 2 },
    );
    expect(listReviewClaimCandidates(state).map((task) => task.id)).toEqual(['v']);
    const prepared = prepareNextClaim({
      board: state,
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(),
      boardSlug: 'ops',
    });
    expect(prepared.prepared?.kind).toBe('review');
    expect(prepared.prepared?.prompt).toContain('kanban_approve_review');
    expect(prepared.prepared?.prompt).toContain('kanban_reject_review');
    expect(prepared.prepared?.prompt).toContain('ready');
    expect(prepared.board.tasks.find((task) => task.id === 'v')?.columnId).toBe('review');
    const attached = commitClaimAfterStart({
      board: prepared.board,
      events: prepared.events,
      prepared: prepared.prepared as NonNullable<typeof prepared.prepared>,
      started: { sessionId: 'rev-1', directory: null },
      nowIso: NOW,
    });
    const review = attached.board.tasks.find((task) => task.id === 'v');
    expect(review?.columnId).toBe('review');
    expect(review?.assigneeSessionId).toBe('rev-1');
    expect(review?.reviewAgentPending).toBeUndefined();
  });

  test('human policy does not claim review', () => {
    const state = board([card('v', 'review')], { maxConcurrentRunning: 1 });
    const prepared = prepareNextClaim({
      board: state,
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(),
      boardSlug: 'ops',
    });
    expect(prepared.prepared).toBeUndefined();
  });

  test('review turn-finished stamps then idle finish clears; reject to ready starts the worker', async () => {
    const files = new Map<string, string>();
    const starts: Array<{ prompt: string }> = [];
    const stops: string[] = [];
    const app = createServiceApp({
      dataDir: 'unused',
      token: 'secret',
      port: 0,
      nowIso: () => NOW,
      newId: () => 'id-1',
      prCompletionChecks: createUnavailablePrCompletionChecksPort(),
      sessionControl: {
        lastReply: async () => null,
        send: async () => undefined,
        stop: async (sessionId: string) => {
          stops.push(sessionId);
        },
      },
      startServiceSession: async (input) => {
        starts.push({ prompt: input.prompt });
        return { sessionId: `worker-${String(starts.length)}`, directory: null };
      },
      emit: async () => undefined,
      readFile: async (path) => files.get(path),
      writeFile: async (path, content) => {
        files.set(path, content);
      },
      renameFile: async (from, to) => {
        const content = files.get(from);
        if (content === undefined) {
          throw new Error(`Missing file: ${from}`);
        }
        files.delete(from);
        files.set(to, content);
      },
    });
    const auth = { authorization: 'Bearer secret' };
    const seed = (tasks: TaskCard[], policy: BoardState['reviewPolicy']): void => {
      files.set(
        'unused/board-document.json',
        JSON.stringify(
          serializeBoardCatalog(
            wrapLegacyDocument(
              board(tasks, {
                ...(policy === undefined ? {} : { reviewPolicy: policy }),
                maxConcurrentRunning: 1,
              }),
              [],
            ),
          ),
        ),
      );
    };
    seed(
      [
        card('c', 'review', {
          assigneeSessionId: 'rev-1',
          workReport: 'built',
          assigneeProjectId: 'p1',
        }),
      ],
      'agent-review',
    );
    const rawBefore = files.get('unused/board-document.json') ?? '';
    const loaded = deserializeBoardCatalog(JSON.parse(rawBefore));
    expect(loaded.boards[0]?.board.tasks[0]?.columnId).toBe('review');
    expect(loaded.boards[0]?.board.tasks[0]?.assigneeSessionId).toBe('rev-1');
    const stamped = await app.handle({
      method: 'POST',
      path: SESSION_EVENTS_PATH,
      headers: auth,
      body: eventOf('turn-finished', 'rev-1', { content: finishedContent('looks good') }),
    });
    expect(stamped.status).toBe(200);
    const afterStamp = deserializeBoardCatalog(
      JSON.parse(files.get('unused/board-document.json') ?? '{}'),
    );
    const stampedCard = afterStamp.boards[0]?.board.tasks.find((task) => task.id === 'c');
    expect(stampedCard?.columnId).toBe('review');
    expect(stampedCard?.assigneeSessionId).toBe('rev-1');
    expect(stampedCard?.lastTurnFinishedAtIso).toBe(NOW);
    expect(stampedCard?.dispatchFailureCount).toBeUndefined();
    expect(stops).not.toContain('rev-1');

    const cleared = await app.finishReviewAgentIdle({
      slug: 'default',
      cardId: 'c',
      sessionId: 'rev-1',
    });
    expect(cleared).toBe(true);
    const catalog = deserializeBoardCatalog(
      JSON.parse(files.get('unused/board-document.json') ?? '{}'),
    );
    const finishedCard = catalog.boards[0]?.board.tasks.find((task) => task.id === 'c');
    expect(finishedCard?.columnId).toBe('review');
    expect(finishedCard?.assigneeSessionId).toBeUndefined();
    expect(finishedCard?.lastTurnFinishedAtIso).toBeUndefined();
    expect(stops).toContain('rev-1');

    seed(
      [
        card('c', 'review', {
          assigneeSessionId: 'rev-2',
          workReport: 'built',
          assigneeProjectId: 'p1',
        }),
      ],
      'agent-review',
    );
    stops.length = 0;
    const rejected = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'rejectReview',
          input: { id: 'c', columnId: 'ready', reason: 'fix tests' },
        },
      },
    });
    expect(rejected.status).toBe(200);
    const ready = (rejected.body as { board: { tasks: TaskCard[] } }).board.tasks[0];
    expect(ready?.columnId).toBe('ready');
    expect(ready?.reviewSummary).toBe('fix tests');
    expect(stops).toContain('rev-2');
    await app.flushDispatcherPasses();
    expect(starts).toHaveLength(1);
    expect(starts[0]?.prompt).toContain('fix tests');

    seed([card('c', 'review', { assigneeSessionId: 'rev-3', workReport: 'built' })], 'human');
    stops.length = 0;
    const approved = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'approveReview', input: { id: 'c' } },
      },
    });
    expect(approved.status).toBe(200);
    expect((approved.body as { board: { tasks: TaskCard[] } }).board.tasks[0]?.columnId).toBe(
      'done',
    );
    expect(stops).toContain('rev-3');
  });

  test('reject reason is in the next worker prompt', () => {
    const reviewed = requestReview(board([card('c', 'running', { assigneeSessionId: 's1' })]), {
      id: 'c',
      summary: 'built',
      nowIso: NOW,
    });
    const prompt = buildReviewAgentPrompt(reviewed.tasks[0] as TaskCard, 'ops');
    expect(prompt).toContain('built');
    const worker = buildSessionStartPrompt(
      board([card('c', 'ready', { reviewSummary: 'fix tests' })]),
      card('c', 'ready', { reviewSummary: 'fix tests' }),
      'ops',
    );
    expect(worker).toContain('fix tests');
  });
});

describe('requestReview auto-approve', () => {
  test('no PR field ends done, a PR field stays in review, omitted policy waits', async () => {
    const files = new Map<string, string>();
    const app = createServiceApp({
      dataDir: 'unused',
      token: 'secret',
      port: 0,
      nowIso: () => NOW,
      newId: () => 'id-1',
      prCompletionChecks: createUnavailablePrCompletionChecksPort(),
      emit: async () => undefined,
      readFile: async (path) => files.get(path),
      writeFile: async (path, content) => {
        files.set(path, content);
      },
      renameFile: async () => undefined,
    });
    const auth = { authorization: 'Bearer secret' };
    const seed = (state: BoardState): void => {
      files.set(
        'unused/board-document.json',
        JSON.stringify(serializeBoardCatalog(wrapLegacyDocument(state, []))),
      );
    };
    const review = async (): Promise<TaskCard | undefined> => {
      const result = await app.handle({
        method: 'POST',
        path: '/v1/apply',
        headers: auth,
        body: {
          boardSlug: 'default',
          command: {
            type: 'requestReview',
            input: { id: 'c', summary: 'built it' },
          },
        },
      });
      expect(result.status).toBe(200);
      return (result.body as { board: { tasks: TaskCard[] } }).board.tasks[0];
    };
    seed(
      board([card('c', 'running', { assigneeSessionId: 's1' })], {
        reviewPolicy: 'auto-approve',
        maxConcurrentRunning: 1,
      }),
    );
    const done = await review();
    expect(done?.columnId).toBe('done');
    expect(done?.workReport).toBe('built it');
    expect(done?.completionSummary).toBeUndefined();

    seed(
      board([card('c', 'running', { assigneeSessionId: 's1', prCompletionContract: 'acme/app' })], {
        reviewPolicy: 'auto-approve',
        maxConcurrentRunning: 1,
      }),
    );
    const held = await review();
    expect(held?.columnId).toBe('review');
    expect(held?.workReport).toBe('built it');

    seed(board([card('c', 'running', { assigneeSessionId: 's1' })], { maxConcurrentRunning: 1 }));
    const waiting = await review();
    expect(waiting?.columnId).toBe('review');
  });
});

describe('unattended goal verdict', () => {
  test('match under auto-approve completes and a PR field stays in review', async () => {
    const files = new Map<string, string>();
    const stops: string[] = [];
    const sessionControl = {
      lastReply: async () => null,
      send: async () => undefined,
      stop: async (sessionId: string) => {
        stops.push(sessionId);
      },
    } satisfies ServiceSessionControl;
    const startServiceSession: StartServiceSession = async () => {
      throw new Error('judge must not start from this apply');
    };
    const app = createServiceApp({
      dataDir: 'unused',
      token: 'secret',
      port: 0,
      nowIso: () => NOW,
      newId: () => 'id-1',
      prCompletionChecks: createUnavailablePrCompletionChecksPort(),
      sessionControl,
      startServiceSession,
      emit: async () => undefined,
      readFile: async (path) => files.get(path),
      writeFile: async (path, content) => {
        files.set(path, content);
      },
      renameFile: async () => undefined,
    });
    const auth = { authorization: 'Bearer secret' };
    const reply = 'shipped';
    const seeded = wrapLegacyDocument(
      board(
        [
          card('g', 'running', {
            goal: true,
            assigneeSessionId: 'worker-1',
            goalAwaitingJudge: true,
            goalPendingReply: reply,
            goalJudgeSessionId: 'judge-1',
          }),
        ],
        { reviewPolicy: 'auto-approve', maxConcurrentRunning: 1 },
      ),
      [],
    );
    files.set('unused/board-document.json', JSON.stringify(serializeBoardCatalog(seeded)));
    const matched = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'judgeGoalVerdict',
          input: { cardId: 'g', verdict: 'match', reason: 'met' },
        },
      },
    });
    expect(matched.status).toBe(200);
    const done = (matched.body as { board: { tasks: TaskCard[] } }).board.tasks[0];
    expect(done?.columnId).toBe('done');
    expect(done?.completionSummary).toBe('met');
    expect(stops).toContain('judge-1');
    expect(stops).toContain('worker-1');
    expect(readFileSync('src/service/app.ts', 'utf8')).not.toContain('host/generate');
    expect(readFileSync('src/service/dispatcher.ts', 'utf8')).not.toContain('generateText');

    files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          wrapLegacyDocument(
            board(
              [
                card('g', 'running', {
                  goal: true,
                  assigneeSessionId: 'worker-1',
                  goalPendingReply: reply,
                  prCompletionContract: 'acme/app',
                }),
              ],
              { reviewPolicy: 'auto-approve', maxConcurrentRunning: 1 },
            ),
            [],
          ),
        ),
      ),
    );
    const gated = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'judgeGoalVerdict',
          input: { cardId: 'g', verdict: 'match', reason: 'met' },
        },
      },
    });
    expect(gated.status).toBe(200);
    const held = (gated.body as { board: { tasks: TaskCard[] } }).board.tasks[0];
    expect(held?.columnId).toBe('review');
    expect(held?.workReport).toBe('met');
  });

  test('omitted policy match requests review and a repeated hash does not move', async () => {
    const files = new Map<string, string>();
    const app = createServiceApp({
      dataDir: 'unused',
      token: 'secret',
      port: 0,
      nowIso: () => NOW,
      newId: () => 'id-1',
      prCompletionChecks: createUnavailablePrCompletionChecksPort(),
      sessionControl: {
        lastReply: async () => null,
        send: async () => undefined,
        stop: async () => undefined,
      },
      emit: async () => undefined,
      readFile: async (path) => files.get(path),
      writeFile: async (path, content) => {
        files.set(path, content);
      },
      renameFile: async () => undefined,
    });
    const auth = { authorization: 'Bearer secret' };
    const reply = 'shipped';
    files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          wrapLegacyDocument(
            board([
              card('g', 'running', {
                goal: true,
                assigneeSessionId: 'worker-1',
                goalPendingReply: reply,
              }),
            ]),
            [],
          ),
        ),
      ),
    );
    const reviewed = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'judgeGoalVerdict',
          input: { cardId: 'g', verdict: 'match', reason: 'met' },
        },
      },
    });
    expect(reviewed.status).toBe(200);
    expect((reviewed.body as { board: { tasks: TaskCard[] } }).board.tasks[0]?.columnId).toBe(
      'review',
    );

    files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          wrapLegacyDocument(
            board([
              card('g', 'running', {
                goal: true,
                assigneeSessionId: 'worker-1',
                goalPendingReply: reply,
                goalLastJudgedReplyHash: sha256HexLower(reply),
                goalMoveCount: 1,
              }),
            ]),
            [],
          ),
        ),
      ),
    );
    const again = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'judgeGoalVerdict',
          input: { cardId: 'g', verdict: 'match', reason: 'met' },
        },
      },
    });
    expect(again.status).toBe(200);
    expect((again.body as { board: { tasks: TaskCard[] } }).board.tasks[0]?.columnId).toBe(
      'running',
    );
  });
});
