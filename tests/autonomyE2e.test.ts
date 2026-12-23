import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SESSION_EVENTS_PATH } from '@openchamber/sdk';
import type { BoardState, TaskCard } from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import { dispatchServiceHttp } from '../src/service/main.ts';
import type { StartServiceSession } from '../src/service/hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { deserializeBoardCatalog, serializeBoardCatalog } from '../src/store/index.ts';
import { seedCard } from './support/host.ts';
import { loadPluginTools, requireTool } from './pluginTools.ts';
import { RECOVERY_PRODUCER_IDS, reversedReport } from './support/recovery.ts';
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
});

const originalServiceDataDir = process.env.OPENCHAMBER_SERVICE_DATA_DIR;

afterEach(() => {
  if (originalServiceDataDir === undefined) {
    delete process.env.OPENCHAMBER_SERVICE_DATA_DIR;
  } else {
    process.env.OPENCHAMBER_SERVICE_DATA_DIR = originalServiceDataDir;
  }
});

type RecoveryHarness = {
  app: ReturnType<typeof createServiceApp>;
  dataDir: string;
  starts: Array<{ title: string; sessionId: string }>;
  sends: Array<{ sessionId: string; prompt: string }>;
  close: () => Promise<void>;
  document: () => Promise<BoardState>;
  tick: () => Promise<void>;
};

function blockedIncidentBoard(options?: {
  readonly producers?: readonly string[];
  readonly extra?: readonly TaskCard[];
}): BoardState {
  const producers = options?.producers ?? RECOVERY_PRODUCER_IDS;
  const fixture = reversedReport();
  const report = fixture.tasks.find((task) => task.id === 'report');
  if (report === undefined) {
    throw new Error('missing report');
  }
  const producerCards = producers.map((id) => seedCard(id, 'todo', id, undefined, 'project'));
  return {
    ...fixture,
    maxConcurrentRunning: 6,
    defaultProjectId: 'project',
    reviewPolicy: 'auto-approve',
    dispatchFailureLimit: 2,
    originSubscriptions: [{ originSessionId: 'origin-1', rootCardId: 'report' }],
    tasks: [
      {
        ...report,
        columnId: 'blocked',
        parentIds: [...producers],
        originSessionId: 'origin-1',
        blockReason: 'five inputs missing',
        blockRetryCount: 1,
        blockOccurrenceId: 'occ-report',
        triageDecomposedChildIds: [...producers],
      },
      ...producerCards,
      ...(options?.extra ?? []),
    ],
  };
}

async function openRecoveryHarness(board: BoardState): Promise<RecoveryHarness> {
  const dataDir = await mkdtemp(join(tmpdir(), 'kanban-recovery-e2e-'));
  const starts: Array<{ title: string; sessionId: string }> = [];
  const sends: Array<{ sessionId: string; prompt: string }> = [];
  let nextId = 0;
  const startServiceSession: StartServiceSession = async (input) => {
    const sessionId = `sess-${String(starts.length + 1)}`;
    starts.push({ title: input.title, sessionId });
    return { sessionId, directory: input.directory ?? null };
  };
  const app = createServiceApp({
    dataDir,
    token: 'secret',
    port: 0,
    nowIso: () => NOW,
    newId: () => {
      nextId += 1;
      return `id-${String(nextId)}`;
    },
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    startServiceSession,
    sessionControl: {
      lastReply: async () => null,
      send: async (sessionId, prompt) => {
        sends.push({ sessionId, prompt });
      },
      stop: async () => undefined,
    },
    emit: async () => undefined,
    readFile: async (path) => {
      try {
        return await readFile(path, 'utf8');
      } catch (reason) {
        if (
          typeof reason === 'object' &&
          reason !== null &&
          'code' in reason &&
          reason.code === 'ENOENT'
        ) {
          return undefined;
        }
        throw reason;
      }
    },
    writeFile: async (path, content) => {
      await writeFile(path, content, 'utf8');
    },
    renameFile: async (from, to) => {
      const content = await readFile(from, 'utf8');
      await writeFile(to, content, 'utf8');
    },
  });
  await writeFile(
    join(dataDir, 'board-document.json'),
    JSON.stringify(
      serializeBoardCatalog({
        boards: [
          {
            slug: 'default',
            name: 'default',
            description: '',
            board,
            events: [],
          },
        ],
      }),
    ),
    'utf8',
  );
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(Buffer.from(chunk));
    }
    const result = await dispatchServiceHttp(app, {
      method: request.method,
      url: request.url,
      authorization: request.headers.authorization,
      rawBody: chunks.length > 0 ? Buffer.concat(chunks).toString('utf8') : undefined,
    });
    response.statusCode = result.status;
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(result.body));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('missing port');
  }
  await writeFile(
    join(dataDir, 'listen.json'),
    JSON.stringify({ port: address.port, token: 'secret' }),
    'utf8',
  );
  process.env.OPENCHAMBER_SERVICE_DATA_DIR = dataDir;
  const document = async () => {
    const catalog = deserializeBoardCatalog(
      JSON.parse(await readFile(join(dataDir, 'board-document.json'), 'utf8')),
    );
    const entry = catalog.boards[0];
    if (entry === undefined) {
      throw new Error('missing board');
    }
    return entry.board;
  };
  return {
    app,
    dataDir,
    starts,
    sends,
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
    document,
    tick: async () => {
      await app.handle({
        method: 'POST',
        path: '/v1/dispatcher/tick',
        headers: auth,
        body: { boardSlug: 'default' },
      });
      await app.flushDispatcherPasses();
    },
  };
}

function fieldOf(content: string, label: string): string {
  const line = content.split('\n').find((item) => item.startsWith(`${label}: `));
  if (line === undefined) {
    throw new Error(`missing ${label} in ${content}`);
  }
  return line.slice(label.length + 2);
}

async function scriptedShow(cardId: string, sessionID: string): Promise<string> {
  const shown = await requireTool(await loadPluginTools(sessionID), 'kanban_show').execute(
    { boardSlug: 'default', cardId },
    { sessionID },
  );
  return shown.content;
}

async function driveLinkOnlyRepair(harness: RecoveryHarness): Promise<{
  ids: string[];
  claimId: string;
  firstReceipt: string;
}> {
  const tools = await loadPluginTools('orch');
  const blocked = await scriptedShow('report', 'orch');
  expect(blocked).toContain('Status: blocked');
  expect(blocked).toContain('Block reason: five inputs missing');
  const requested = await requireTool(tools, 'kanban_request_triage').execute(
    { boardSlug: 'default', cardId: 'report', reason: 'recover original assignment' },
    { sessionID: 'orch' },
  );
  expect(requested.content).toContain('report');
  await harness.tick();
  const triageStart = harness.starts.find((start) => start.title === 'Assemble report');
  if (triageStart === undefined) {
    throw new Error('triage session missing');
  }
  const inTriage = await scriptedShow('report', triageStart.sessionId);
  expect(inTriage).toContain('Status: triage');
  const claimId = fieldOf(inTriage, 'Triage claim');
  const listed = await requireTool(
    await loadPluginTools(triageStart.sessionId),
    'kanban_list',
  ).execute({ boardSlug: 'default' }, { sessionID: triageStart.sessionId });
  expect(listed.content).toContain('p1');
  const observed = [
    { cardId: 'report', columnId: 'triage', parentIds: [...RECOVERY_PRODUCER_IDS] },
    ...RECOVERY_PRODUCER_IDS.map((id) => ({
      cardId: id,
      columnId: 'todo',
      parentIds: [] as string[],
    })),
  ];
  const repairArgs = {
    boardSlug: 'default',
    cardId: 'report',
    kind: 'repair',
    claimId,
    operationId: 'op-e2e-repair',
    evidence: 'producers already exist and were waiting on the report',
    observed,
    remove: RECOVERY_PRODUCER_IDS.map((id) => ({ childId: 'report', parentId: id })),
    add: RECOVERY_PRODUCER_IDS.map((id) => ({ childId: id, parentId: 'report' })),
    children: [],
  };
  const repaired = await requireTool(
    await loadPluginTools(triageStart.sessionId),
    'kanban_decompose',
  ).execute(repairArgs, { sessionID: triageStart.sessionId });
  expect(repaired.content).toContain('report');
  expect(repaired.content).not.toContain('unrelated');
  await harness.tick();
  const afterRepair = await harness.document();
  expect(afterRepair.tasks.map((task) => task.id).sort()).toEqual(
    ['report', ...RECOVERY_PRODUCER_IDS].sort(),
  );
  expect(afterRepair.tasks.find((task) => task.id === 'report')?.columnId).toBe('todo');
  expect(
    harness.starts
      .filter((start) => start.title !== 'Assemble report')
      .map((start) => start.title)
      .sort(),
  ).toEqual([...RECOVERY_PRODUCER_IDS]);
  for (const id of RECOVERY_PRODUCER_IDS) {
    const producer = afterRepair.tasks.find((task) => task.id === id);
    const sessionId = producer?.assigneeSessionId;
    if (sessionId === undefined) {
      throw new Error(`missing session for ${id}`);
    }
    const completed = await requireTool(
      await loadPluginTools(sessionId),
      'kanban_complete',
    ).execute(
      { boardSlug: 'default', cardId: id, summary: `${id} done` },
      { sessionID: sessionId },
    );
    expect(completed.content).toContain(id);
  }
  await harness.tick();
  const afterProducers = await harness.document();
  expect(afterProducers.tasks.find((task) => task.id === 'report')?.columnId).toBe('running');
  const consumer = afterProducers.tasks.find((task) => task.id === 'report');
  const consumerSession = consumer?.assigneeSessionId;
  if (consumerSession === undefined) {
    throw new Error('missing consumer session');
  }
  const done = await requireTool(await loadPluginTools(consumerSession), 'kanban_complete').execute(
    { boardSlug: 'default', cardId: 'report', summary: 'assembled' },
    { sessionID: consumerSession },
  );
  expect(done.content).toContain('report');
  const settled = await harness.document();
  expect(settled.tasks.find((task) => task.id === 'report')?.columnId).toBe('done');
  for (const id of RECOVERY_PRODUCER_IDS) {
    expect(settled.tasks.find((task) => task.id === id)?.completionSummary).toBe(`${id} done`);
  }
  expect(settled.tasks).toHaveLength(6);
  expect(harness.sends.some((send) => send.prompt.includes('Kanban root report is done.'))).toBe(
    true,
  );
  expect(harness.starts.filter((start) => start.title === 'Assemble report')).toHaveLength(2);
  return {
    ids: settled.tasks.map((task) => task.id).sort(),
    claimId,
    firstReceipt: repaired.content,
  };
}

describe('plugin recovery e2e', () => {
  test('blocked report repairs links, runs producers, and finishes the original consumer', async () => {
    const harness = await openRecoveryHarness(blockedIncidentBoard());
    try {
      const first = await driveLinkOnlyRepair(harness);
      const events = JSON.parse(
        await readFile(join(harness.dataDir, 'board-document.json'), 'utf8'),
      ) as { boards: Array<{ events: unknown[] }> };
      expect(events.boards[0]?.events.length).toBeGreaterThan(0);
      expect(first.ids).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'report']);
    } finally {
      await harness.close();
    }
  });

  test('missing producer, lost replay, restart, compact writes and simultaneous owners', async () => {
    const extra = Array.from({ length: 24 }, (_, index) =>
      seedCard(`n${String(index)}`, 'todo', `unrelated ${String(index)}`),
    );
    const missing = blockedIncidentBoard({ producers: ['p1', 'p2', 'p3', 'p4'], extra });
    const harness = await openRecoveryHarness(missing);
    try {
      const tools = await loadPluginTools('orch');
      await requireTool(tools, 'kanban_request_triage').execute(
        { boardSlug: 'default', cardId: 'report', reason: 'recover original assignment' },
        { sessionID: 'orch' },
      );
      await harness.tick();
      const triageStart = harness.starts.find((start) => start.title === 'Assemble report');
      if (triageStart === undefined) {
        throw new Error('triage session missing');
      }
      const claimId = fieldOf(await scriptedShow('report', triageStart.sessionId), 'Triage claim');
      const observed = [
        { cardId: 'report', columnId: 'triage', parentIds: ['p1', 'p2', 'p3', 'p4'] },
        ...['p1', 'p2', 'p3', 'p4'].map((id) => ({
          cardId: id,
          columnId: 'todo',
          parentIds: [] as string[],
        })),
      ];
      const repairArgs = {
        boardSlug: 'default',
        cardId: 'report',
        kind: 'repair',
        claimId,
        operationId: 'op-missing',
        evidence: 'p5 is genuinely missing and the others already exist',
        observed,
        remove: ['p1', 'p2', 'p3', 'p4'].map((id) => ({ childId: 'report', parentId: id })),
        add: ['p1', 'p2', 'p3', 'p4'].map((id) => ({ childId: id, parentId: 'report' })),
        children: [
          {
            title: 'Fifth input',
            description: 'Produce the fifth missing input',
            assigneeProjectId: 'project',
            inputs: 'source notes',
            deliverable: 'fifth input file',
            verification: 'file exists',
          },
        ],
        childLinks: [{ childIndex: 0, parentCardId: 'report' }],
      };
      const first = await requireTool(
        await loadPluginTools(triageStart.sessionId),
        'kanban_decompose',
      ).execute(repairArgs, { sessionID: triageStart.sessionId });
      const replay = await requireTool(
        await loadPluginTools(triageStart.sessionId),
        'kanban_decompose',
      ).execute(repairArgs, { sessionID: triageStart.sessionId });
      expect(replay.content).toBe(first.content);
      expect(first.content).not.toContain('unrelated');
      await harness.tick();
      const after = await harness.document();
      const created = after.tasks.filter(
        (task) =>
          !['report', 'p1', 'p2', 'p3', 'p4', ...extra.map((card) => card.id)].includes(task.id),
      );
      expect(created).toHaveLength(1);
      expect(created[0]?.title).toBe('Fifth input');
      const guest = await harness.app.handle({
        method: 'GET',
        path: '/v1/document',
        query: { boardSlug: 'default' },
        headers: auth,
      });
      expect(guest.status).toBe(200);
      const guestTasks = (guest.body as { board: BoardState }).board.tasks;
      expect(guestTasks.some((task) => task.title.startsWith('unrelated'))).toBe(true);
      expect(guestTasks).toHaveLength(after.tasks.length);
      const snapshot = await readFile(join(harness.dataDir, 'board-document.json'), 'utf8');
      const restarted = await openRecoveryHarness(after);
      try {
        await writeFile(join(restarted.dataDir, 'board-document.json'), snapshot, 'utf8');
        const reloaded = await restarted.document();
        expect(reloaded.tasks.map((task) => task.id).sort()).toEqual(
          after.tasks.map((task) => task.id).sort(),
        );
        expect(reloaded.repairReceipts).toEqual(after.repairReceipts);
      } finally {
        await restarted.close();
      }
    } finally {
      await harness.close();
    }

    const unchanged = await openRecoveryHarness(blockedIncidentBoard());
    try {
      const blocked = await unchanged.document();
      const occurrence = blocked.tasks.find((task) => task.id === 'report')?.blockOccurrenceId;
      await requireTool(await loadPluginTools('orch'), 'kanban_request_triage').execute(
        { boardSlug: 'default', cardId: 'report', reason: 'recover' },
        { sessionID: 'orch' },
      );
      await unchanged.tick();
      const triage = unchanged.starts.find((start) => start.title === 'Assemble report');
      if (triage === undefined) {
        throw new Error('unchanged triage missing');
      }
      await requireTool(await loadPluginTools(triage.sessionId), 'kanban_block').execute(
        { boardSlug: 'default', cardId: 'report', reason: 'five inputs missing' },
        { sessionID: triage.sessionId },
      );
      await unchanged.tick();
      const still = await unchanged.document();
      expect(still.tasks.find((task) => task.id === 'report')?.columnId).toBe('blocked');
      expect(still.tasks.find((task) => task.id === 'report')?.blockOccurrenceId).toBe(occurrence);
      expect(still.tasks).toHaveLength(6);
      expect(unchanged.sends).toHaveLength(1);
    } finally {
      await unchanged.close();
    }

    const owners = await openRecoveryHarness({
      columns: blockedIncidentBoard().columns,
      tasks: [
        seedCard('a', 'todo', 'Owner A'),
        {
          ...seedCard('a1', 'running', 'A1', undefined, 'project', ['a'], 'sa'),
          runAttempts: [{ startedAtIso: NOW, sessionId: 'sa' }],
        },
        seedCard('b', 'todo', 'Owner B'),
        {
          ...seedCard('b1', 'running', 'B1', undefined, 'project', ['b'], 'sb'),
          runAttempts: [{ startedAtIso: NOW, sessionId: 'sb' }],
        },
      ],
    });
    try {
      const [firstLock, secondLock] = await Promise.all([
        requireTool(await loadPluginTools('sa'), 'kanban_acquire_lock').execute(
          { boardSlug: 'default', resource: 'image', parentCardId: 'a' },
          { sessionID: 'sa' },
        ),
        requireTool(await loadPluginTools('sb'), 'kanban_acquire_lock').execute(
          { boardSlug: 'default', resource: 'image', parentCardId: 'b' },
          { sessionID: 'sb' },
        ),
      ]);
      const statuses = [firstLock.content, secondLock.content].map(
        (content) => (JSON.parse(content) as { status: string }).status,
      );
      expect(statuses.sort()).toEqual(['granted', 'waiting']);
      const owned = await owners.document();
      expect(owned.resourceLocks).toHaveLength(1);
      expect(owned.tasks.some((task) => task.resourceWait !== undefined)).toBe(true);
    } finally {
      await owners.close();
    }
  });
});
