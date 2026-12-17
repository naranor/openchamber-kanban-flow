import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { SESSION_EVENTS_PATH } from '@openchamber/sdk';
import type { TaskCard } from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import type { StartServiceSession } from '../src/service/hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { eventOf, failedContent } from './support/sessionEvents.ts';

const NOW = '2026-12-16T12:00:00.000Z';
const auth = { authorization: 'Bearer secret' };

// Owner-chosen fixture values. Not product defaults.
const AUTONOMOUS_SETTINGS = {
  maxConcurrentRunning: 4,
  defaultProjectId: 'p1',
  reviewPolicy: 'auto-approve',
  waitingInputPollSeconds: 30,
  dispatchFailureLimit: 2,
} as const;

type App = ReturnType<typeof createServiceApp>;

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

function openApp(
  memory: ReturnType<typeof memoryFiles>,
  sends: Array<{ sessionId: string; prompt: string }>,
  start: 'throw' | 'record' | 'off',
  stops: string[] = [],
) {
  const starts: Array<{ prompt: string; projectId: string }> = [];
  let nextId = 0;
  const startServiceSession: StartServiceSession = async (input) => {
    if (start === 'throw') {
      throw new Error('start failed');
    }
    starts.push({ prompt: input.prompt, projectId: input.projectId });
    return { sessionId: `sess-${String(starts.length)}`, directory: null };
  };
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: () => NOW,
    newId: () => {
      nextId += 1;
      return `id-${String(nextId)}`;
    },
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    ...(start === 'off' ? {} : { startServiceSession }),
    sessionControl: {
      lastReply: async () => null,
      send: async (sessionId: string, prompt: string) => {
        sends.push({ sessionId, prompt });
      },
      stop: async (sessionId: string) => {
        stops.push(sessionId);
      },
    },
    emit: async () => undefined,
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
  return { app, starts, stops };
}

async function apply(
  app: App,
  command: { type: string; input: Record<string, unknown> },
  callerSessionId?: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await app.handle({
    method: 'POST',
    path: '/v1/apply',
    headers: auth,
    body: {
      boardSlug: 'default',
      ...(callerSessionId === undefined ? {} : { callerSessionId }),
      command,
    },
  });
  return { status: response.status, body: response.body as Record<string, unknown> };
}

function tasksOf(body: Record<string, unknown>): TaskCard[] {
  const board = body.board as { tasks?: TaskCard[] } | undefined;
  if (board?.tasks === undefined) {
    throw new Error('apply response has no tasks');
  }
  return board.tasks;
}

function nudgeBudget(body: Record<string, unknown>): number {
  const board = body.board as { nudgeMaxAttempts?: number } | undefined;
  return board?.nudgeMaxAttempts ?? 0;
}

async function postTurnFailed(app: App, sessionId: string): Promise<void> {
  const failed = await app.handle({
    method: 'POST',
    path: SESSION_EVENTS_PATH,
    headers: auth,
    body: eventOf('turn-failed', sessionId, {
      content: failedContent('ProviderError', 'rate limited'),
    }),
  });
  expect(failed.body).toEqual({ ok: true });
}

function autonomousSection(): string {
  const readme = readFileSync('README.md', 'utf8');
  const start = readme.indexOf('## Autonomous mode');
  const end = readme.indexOf('## License', start);
  if (start < 0 || end < start) {
    throw new Error('autonomous section missing');
  }
  return readme.slice(start, end);
}

describe('autonomy chain', () => {
  test('closed UI runs graph, decompose, start, join, review, and one origin turn', async () => {
    const memory = memoryFiles();
    const sends: Array<{ sessionId: string; prompt: string }> = [];
    const { app, starts, stops } = openApp(memory, sends, 'record');
    const migrated = await app.handle({
      method: 'POST',
      path: '/v1/migrate',
      headers: auth,
      body: {},
    });
    expect(migrated.status).toBe(200);
    const settings = await apply(app, {
      type: 'setBoardDispatcherSettings',
      input: { ...AUTONOMOUS_SETTINGS },
    });
    expect(settings.status).toBe(200);

    const created = await apply(
      app,
      {
        type: 'createCardGraph',
        input: {
          idempotencyKey: 'task-1',
          nodes: [{ tempId: 'root', title: 'Task', columnId: 'triage', description: 'Ship it' }],
        },
      },
      'origin-1',
    );
    expect(created.status).toBe(200);
    const graphCards = created.body.graphCards as { tempId: string; cardId: string }[];
    const rootId = graphCards.find((card) => card.tempId === 'root')?.cardId;
    if (rootId === undefined) {
      throw new Error('missing root id');
    }
    await app.flushDispatcherPasses();
    expect(starts).toHaveLength(1);
    expect(starts[0]?.prompt).toContain('kanban_decompose');

    const decomposed = await apply(app, {
      type: 'decomposeTriageCard',
      input: {
        cardId: rootId,
        kind: 'decompose',
        children: [{ title: 'One' }, { title: 'Two' }],
        links: [
          { childIndex: 0, parentCardId: rootId },
          { childIndex: 1, parentCardId: rootId },
        ],
      },
    });
    expect(decomposed.status).toBe(200);
    const children = tasksOf(decomposed.body).filter((task) => task.id !== rootId);
    expect(children.map((task) => task.columnId)).toEqual(['ready', 'ready']);
    await app.flushDispatcherPasses();
    expect(stops).toContain('sess-1');
    const childStart = starts.find(
      (start) => start.projectId === 'p1' && !start.prompt.includes('kanban_decompose'),
    );
    expect(childStart).toBeDefined();

    let latest = tasksOf(decomposed.body);
    for (const child of children) {
      const completed = await apply(app, {
        type: 'completeCard',
        input: { id: child.id, summary: `done ${child.title}` },
      });
      expect(completed.status).toBe(200);
      latest = tasksOf(completed.body);
    }
    expect(latest.find((task) => task.id === rootId)?.columnId).toBe('ready');
    await app.flushDispatcherPasses();
    const assembler = starts
      .map((start) => start.prompt)
      .find((prompt) => prompt.includes('Assembler:'));
    expect(assembler).toContain('Assembler:');
    const reviewed = await apply(app, {
      type: 'requestReview',
      input: { id: rootId, summary: 'assembled' },
    });
    expect(reviewed.status).toBe(200);
    const done = tasksOf(reviewed.body);
    expect(done.find((task) => task.id === rootId)?.columnId).toBe('done');
    for (const child of children) {
      expect(done.find((task) => task.id === child.id)?.columnId).toBe('done');
    }
    expect(sends).toEqual([
      expect.objectContaining({
        sessionId: 'origin-1',
        prompt: expect.stringContaining(`Kanban root ${rootId} is done.`),
      }),
    ]);

    const reloaded = openApp(memory, sends, 'off');
    const loaded = await reloaded.app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(loaded.status).toBe(200);
    expect(sends).toHaveLength(1);
    const replay = await apply(reloaded.app, {
      type: 'decomposeTriageCard',
      input: {
        cardId: rootId,
        kind: 'decompose',
        children: [{ title: 'Extra' }],
        links: [{ childIndex: 0, parentCardId: rootId }],
      },
    });
    expect(replay.status).toBe(200);
    expect(replay.body.notice).toBe('triage_children_already_created');
    expect(tasksOf(replay.body)).toHaveLength(3);
    expect(sends).toHaveLength(1);
  });

  test('unset cap starts nothing', async () => {
    const memory = memoryFiles();
    const { app, starts } = openApp(memory, [], 'record');
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    const created = await apply(app, {
      type: 'createCard',
      input: { title: 'Task', columnId: 'triage' },
    });
    expect(created.status).toBe(200);
    await app.flushDispatcherPasses();
    expect(starts).toHaveLength(0);
  });

  test('a thrown start parks the card at the owner limit', async () => {
    const memory = memoryFiles();
    const { app } = openApp(memory, [], 'throw');
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    await apply(app, {
      type: 'setBoardDispatcherSettings',
      input: { maxConcurrentRunning: 1, dispatchFailureLimit: 1, defaultProjectId: 'p1' },
    });
    const created = await apply(app, {
      type: 'createCard',
      input: { title: 'Leaf', columnId: 'ready', assigneeProjectId: 'p1' },
    });
    expect(created.status).toBe(200);
    await app.flushDispatcherPasses();
    const card = tasksOf(created.body).find((task) => task.columnId === 'ready');
    const id = (created.body.cardId as string | undefined) ?? card?.id;
    if (id === undefined) {
      throw new Error('missing card id');
    }
    const document = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const parked = (document.body as { board: { tasks: TaskCard[] } }).board.tasks.find(
      (task) => task.id === id,
    );
    expect(parked?.columnId).toBe('blocked');
    expect(parked?.blockType).toBe('needs_input');
    expect(parked?.blockReason).toContain('start failed');
  });

  test('turn failure parks, the worker cannot unblock, and the orchestrator resolve starts again', async () => {
    const memory = memoryFiles();
    const { app, starts } = openApp(memory, [], 'record');
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    await apply(app, {
      type: 'setBoardDispatcherSettings',
      input: { maxConcurrentRunning: 1, dispatchFailureLimit: 1, defaultProjectId: 'p1' },
    });
    const created = await apply(app, {
      type: 'createCard',
      input: { title: 'Leaf', columnId: 'ready', assigneeProjectId: 'p1' },
    });
    const cardId = created.body.cardId as string;
    await app.flushDispatcherPasses();
    expect(starts).toHaveLength(1);
    const denied = await apply(app, { type: 'unblockCard', input: { id: cardId } }, 'sess-1');
    expect(denied.status).toBe(400);
    expect(denied.body).toEqual({ error: 'Worker cannot unblock a card' });

    const budget = nudgeBudget(created.body);
    for (let attempt = 0; attempt < budget; attempt += 1) {
      await postTurnFailed(app, 'sess-1');
    }
    await postTurnFailed(app, 'sess-1');
    await app.flushDispatcherPasses();
    const document = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const parked = (document.body as { board: { tasks: TaskCard[] } }).board.tasks.find(
      (task) => task.id === cardId,
    );
    expect(parked?.columnId).toBe('blocked');
    expect(parked?.blockType).toBe('needs_input');
    expect(parked?.blockReason).toContain('rate limited');

    const resolved = await apply(
      app,
      { type: 'resolveBlockedCard', input: { id: cardId, decision: 'Use the cache' } },
      'orch',
    );
    expect(resolved.status).toBe(200);
    await app.flushDispatcherPasses();
    const after = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const running = (after.body as { board: { tasks: TaskCard[] } }).board.tasks.find(
      (task) => task.id === cardId,
    );
    expect(running?.columnId).not.toBe('blocked');
    expect(running?.assigneeSessionId).toBe('sess-2');
    expect(starts).toHaveLength(2);
  });

  test('README names the five owner settings and no number', () => {
    const section = autonomousSection();
    expect(section).toContain('maxConcurrentRunning');
    expect(section).toContain('defaultProjectId');
    expect(section).toContain('reviewPolicy');
    expect(section).toContain('waitingInputPollSeconds');
    expect(section).toContain('dispatchFailureLimit');
    expect(section).toContain('starts no sessions');
    expect(section).toContain('supplies no project');
    expect(section).toContain('human');
    expect(section).toContain('no periodic dispatcher tick');
    expect(section).toContain('not parked by count');
    expect(section).toContain('Apply autonomy profile');
    expect(section).toContain('leaves `defaultProjectId`');
    expect(section).not.toMatch(/\d/);
  });
});
