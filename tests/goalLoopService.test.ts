import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  BOARD_COLUMNS,
  type BoardState,
  type TaskCard,
  type ColumnId,
} from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import type { ServiceSessionControl, StartServiceSession } from '../src/service/hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { serializeBoardCatalog } from '../src/store/index.ts';

const auth = { authorization: 'Bearer secret' };
const NOW = '2026-12-05T12:00:00.000Z';

function memoryFiles() {
  const files = new Map<string, string>();
  return {
    files,
    readFile: async (path: string) => files.get(path),
    writeFile: async (path: string, content: string, exclusive: boolean) => {
      if (exclusive && files.has(path)) {
        const error = new Error('exists') as Error & { code: string };
        error.code = 'EEXIST';
        throw error;
      }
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

function card(columnId: ColumnId, extra: Partial<TaskCard> = {}): TaskCard {
  return {
    id: 'goal',
    title: 'Ship the goal',
    description: 'Finish the requested work.',
    columnId,
    createdAtIso: NOW,
    updatedAtIso: NOW,
    triageSpecified: true,
    assigneeProjectId: 'project',
    assigneeSessionId: 'session',
    goal: true,
    ...extra,
  };
}

function catalogOf(board: BoardState) {
  return {
    boards: [{ slug: 'default', name: 'Default', description: '', board, events: [] as const }],
  };
}

function appOf(
  board: BoardState,
  overrides: Partial<{
    sessionControl: ServiceSessionControl;
    startServiceSession: StartServiceSession;
  }> = {},
) {
  const memory = memoryFiles();
  const sends: Array<{ sessionId: string; prompt: string }> = [];
  const starts: Array<{ prompt: string; projectId: string; title: string }> = [];
  const sessionControl =
    overrides.sessionControl ??
    ({
      lastReply: async () => null,
      send: async (sessionId, prompt) => {
        sends.push({ sessionId, prompt });
      },
      stop: async () => undefined,
    } satisfies ServiceSessionControl);
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: () => NOW,
    newId: () => 'created',
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    sessionControl,
    startServiceSession:
      overrides.startServiceSession ??
      (async (input) => {
        starts.push(input);
        return { sessionId: 'started', directory: null };
      }),
    emit: async () => undefined,
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
  memory.files.set(
    'unused/board-document.json',
    JSON.stringify(serializeBoardCatalog(catalogOf(board))),
  );
  return { app, memory, sends, starts };
}

function boardOf(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

describe('goal loop board service', () => {
  test('adds exactly four goal apply types and exposes session content control', () => {
    const source = readFileSync('src/service/app.ts', 'utf8');
    const match = source.match(/const APPLY_TYPES = \[([\s\S]*?)\] as const;/);
    expect(match).not.toBeNull();
    const types = [...(match?.[1] ?? '').matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
    expect(types).toHaveLength(45);
    expect(types).toEqual(
      expect.arrayContaining([
        'applyGoalJudge',
        'recordGoalJudgePending',
        'retryGoalContinue',
        'clearGoalJudgePending',
      ]),
    );
    const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as {
      openchamber: { contributes: { sessionControl: unknown } };
    };
    expect(manifest.openchamber.contributes.sessionControl).toEqual({
      content: true,
      answers: true,
    });
  });

  test('returns last reply only for an authorized running session', async () => {
    let calls = 0;
    const { app } = appOf(boardOf(card('running')), {
      sessionControl: {
        lastReply: async () => {
          calls += 1;
          return 'worker reply';
        },
        send: async () => undefined,
        stop: async () => undefined,
      },
    });

    const unauthorized = await app.handle({
      method: 'POST',
      path: '/v1/session/last-reply',
      headers: {},
      body: { boardSlug: 'default', cardId: 'goal' },
    });
    expect(unauthorized.status).toBe(401);

    const response = await app.handle({
      method: 'POST',
      path: '/v1/session/last-reply',
      headers: auth,
      body: { boardSlug: 'default', cardId: 'goal' },
    });
    expect(response).toEqual({ status: 200, body: { reply: 'worker reply' } });
    expect(calls).toBe(1);

    const blocked = appOf(boardOf(card('blocked')), {
      sessionControl: {
        lastReply: async () => {
          calls += 1;
          return 'must not be called';
        },
        send: async () => undefined,
        stop: async () => undefined,
      },
    });
    const rejected = await blocked.app.handle({
      method: 'POST',
      path: '/v1/session/last-reply',
      headers: auth,
      body: { boardSlug: 'default', cardId: 'goal' },
    });
    expect(rejected.status).toBe(400);
    expect(calls).toBe(1);
  });

  test('creates goal fields and ignores them on keyed replay', async () => {
    const { app } = appOf(boardOf());
    const created = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'createCard',
          input: {
            title: 'Goal',
            columnId: 'todo',
            idempotencyKey: 'goal-key',
            goal: true,
            goalMoveLimit: 3,
          },
        },
      },
    });
    expect(created.status).toBe(200);
    expect((created.body as { board: BoardState }).board.tasks[0]).toMatchObject({
      goal: true,
      goalMoveLimit: 3,
    });

    const replay = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'createCard',
          input: {
            title: 'Ignored',
            columnId: 'ready',
            idempotencyKey: 'goal-key',
            goal: false,
            goalMoveLimit: 1,
          },
        },
      },
    });
    expect(replay.status).toBe(200);
    expect((replay.body as { board: BoardState }).board.tasks[0]).toMatchObject({
      title: 'Goal',
      goal: true,
      goalMoveLimit: 3,
    });
  });

  test('matches without sending and continues with the locked prompt', async () => {
    const matchApp = appOf(boardOf(card('running')));
    const matched = await matchApp.app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'applyGoalJudge',
          input: { cardId: 'goal', verdict: 'match', reason: 'Done.', replyText: 'worker reply' },
        },
      },
    });
    expect(matched.status).toBe(200);
    expect(matchApp.sends).toEqual([]);
    expect((matched.body as { board: BoardState }).board.tasks[0]).toMatchObject({
      goalJudgeStatus: 'match',
    });

    const continueApp = appOf(boardOf(card('running')));
    const continued = await continueApp.app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'applyGoalJudge',
          input: {
            cardId: 'goal',
            verdict: 'continue',
            reason: 'Keep going.',
            replyText: 'worker reply',
          },
        },
      },
    });
    expect(continued.status).toBe(200);
    expect(continueApp.sends).toEqual([
      {
        sessionId: 'session',
        prompt:
          'Goal continue.\n\nTitle: Ship the goal\nDescription:\nFinish the requested work.\n\nJudge reason: Keep going.\n\nContinue working toward the goal. Do not claim the goal is done unless it is fully met.',
      },
    ]);
    const appSource = readFileSync('src/service/app.ts', 'utf8');
    expect(appSource).not.toContain('function goalContinuePrompt');
    expect(appSource).toContain('buildGoalContinuePrompt');
    expect((continued.body as { board: BoardState }).board.tasks[0]).toMatchObject({
      goalMoveCount: 1,
    });
  });

  test('records failed continue and retries send without incrementing', async () => {
    let sendCount = 0;
    const { app } = appOf(boardOf(card('running')), {
      sessionControl: {
        lastReply: async () => null,
        send: async () => {
          sendCount += 1;
          if (sendCount === 1) {
            throw new Error('send failed');
          }
        },
        stop: async () => undefined,
      },
    });
    const first = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'applyGoalJudge',
          input: {
            cardId: 'goal',
            verdict: 'continue',
            reason: 'Again.',
            replyText: 'worker reply',
          },
        },
      },
    });
    expect(first.status).toBe(200);
    expect((first.body as { board: BoardState }).board.tasks[0]).toMatchObject({
      goalMoveCount: 1,
      goalContinueFailedReplyHash: expect.any(String),
    });
    expect((first.body as { board: BoardState }).board.tasks[0]).not.toHaveProperty(
      'goalLastJudgedReplyHash',
    );

    const retry = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'retryGoalContinue',
          input: { cardId: 'goal', replyText: 'worker reply' },
        },
      },
    });
    expect(retry.status).toBe(200);
    expect(sendCount).toBe(2);
    expect((retry.body as { board: BoardState }).board.tasks[0]).toMatchObject({
      goalMoveCount: 1,
      goalLastJudgedReplyHash: expect.any(String),
    });
    expect((retry.body as { board: BoardState }).board.tasks[0]).not.toHaveProperty(
      'goalContinueFailedReplyHash',
    );
  });

  test('reserves a reply hash before concurrent duplicate sends', async () => {
    let releaseSend: (() => void) | undefined;
    const sendPending = new Promise<void>((resolve) => {
      releaseSend = resolve;
    });
    let sends = 0;
    const { app } = appOf(boardOf(card('running')), {
      sessionControl: {
        lastReply: async () => null,
        send: async () => {
          sends += 1;
          await sendPending;
        },
        stop: async () => undefined,
      },
    });
    const body = {
      boardSlug: 'default',
      command: {
        type: 'applyGoalJudge',
        input: { cardId: 'goal', verdict: 'continue', reason: 'Again.', replyText: 'worker reply' },
      },
    };
    const first = app.handle({ method: 'POST', path: '/v1/apply', headers: auth, body });
    const second = app.handle({ method: 'POST', path: '/v1/apply', headers: auth, body });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sends).toBe(1);
    releaseSend?.();
    await Promise.all([first, second]);
  });

  test('stamps a newly enabled running goal from a non-empty last reply', async () => {
    const { goal: _goal, ...plainRunning } = card('running');
    const { app } = appOf(boardOf(plainRunning), {
      sessionControl: {
        lastReply: async () => 'existing reply',
        send: async () => undefined,
        stop: async () => undefined,
      },
    });
    const updated = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'updateCard',
          input: {
            id: 'goal',
            title: 'Ship the goal',
            description: '',
            priorityText: '',
            goal: true,
          },
        },
      },
    });
    expect(updated.status).toBe(200);
    expect((updated.body as { board: BoardState }).board.tasks[0]).toMatchObject({
      goal: true,
      goalLastJudgedReplyHash: expect.any(String),
    });
  });

  test('wakes claim and stale only when goal judge blocks', async () => {
    const target = card('running');
    const { assigneeSessionId: _session, ...readyWithoutSession } = card('ready', {
      id: 'ready',
      title: 'Ready card',
    });
    const ready: TaskCard = { ...readyWithoutSession, assigneeProjectId: 'project' };
    const { app, starts } = appOf(
      { ...boardOf(target, ready), maxConcurrentRunning: 1 },
      {
        startServiceSession: async (input) => {
          starts.push(input);
          return { sessionId: 'next', directory: null };
        },
      },
    );
    const blocked = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'applyGoalJudge',
          input: {
            cardId: 'goal',
            verdict: 'unreachable',
            reason: 'Cannot.',
            replyText: 'worker reply',
          },
        },
      },
    });
    expect(blocked.status).toBe(200);
    await app.flushDispatcherPasses();
    expect(starts).toHaveLength(1);
  });
});
