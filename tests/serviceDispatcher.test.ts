import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { GUEST_ATTACH_TEXT_MAX, ServiceHostError } from '@openchamber/sdk';
import { type BoardState, createEmptyBoard, type TaskCard } from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import type { ServiceSessionControl, StartServiceSession } from '../src/service/hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { serializeBoardCatalog } from '../src/store/index.ts';
import { boardOf, seedCard } from './support/host.ts';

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

function catalogOf(board: BoardState, slug = 'default', archived = false) {
  return {
    boards: [
      {
        slug,
        name: slug,
        description: '',
        ...(archived ? { archived: true as const } : {}),
        board,
        events: [] as const,
      },
    ],
  };
}

function appOf(
  overrides: Partial<{
    token: string;
    nowIso: () => string;
    newId: () => string;
    startSession: StartServiceSession | null;
    sessionControl: ServiceSessionControl;
    emit: (topic: string, data: { at: string }) => Promise<void>;
  }> = {},
) {
  const memory = memoryFiles();
  const emits: Array<{ topic: string; data: { at: string } }> = [];
  const starts: Array<{ prompt: string; projectId: string; title: string }> = [];
  const stops: string[] = [];
  const startServiceSession =
    overrides.startSession === null
      ? undefined
      : (overrides.startSession ??
        (async (input) => {
          starts.push(input);
          return { sessionId: `sess-${starts.length}`, directory: null };
        }));
  const sessionControl =
    overrides.sessionControl ??
    ({
      lastReply: async () => null,
      send: async () => undefined,
      stop: async (sessionId) => {
        stops.push(sessionId);
      },
    } satisfies ServiceSessionControl);
  const app = createServiceApp({
    dataDir: 'unused',
    token: overrides.token ?? 'secret',
    port: 0,
    nowIso: overrides.nowIso ?? (() => NOW),
    newId: overrides.newId ?? (() => 'id-1'),
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    sessionControl,
    ...(startServiceSession === undefined ? {} : { startServiceSession }),
    emit:
      overrides.emit ??
      (async (topic, data) => {
        emits.push({ topic, data });
      }),
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
  return { app, memory, emits, starts, stops };
}

async function drain(app: ReturnType<typeof createServiceApp>) {
  await app.flushDispatcherPasses();
}

function seedReady(id: string, projectId: string, extra: Partial<TaskCard> = {}): TaskCard {
  return {
    ...seedCard(id, 'ready', id, undefined, projectId),
    ...extra,
  };
}

describe('kanban-18 board dispatcher service', () => {
  test('manifest sessionControl and service sessions.start only under src/service', () => {
    const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as {
      openchamber: { contributes: { sessionControl?: unknown; service?: { schedule?: unknown } } };
    };
    expect(manifest.openchamber.contributes.sessionControl).toEqual({
      content: true,
      answers: true,
    });
    expect(manifest.openchamber.contributes.service).not.toHaveProperty('schedule');
    const guestSrc = readFileSync('src/host/sessions.ts', 'utf8');
    expect(guestSrc).toContain('startSession');
    const serviceHits = [
      'src/service/hostSessions.ts',
      'src/service/main.ts',
      'src/service/dispatcher.ts',
    ]
      .map((path) => readFileSync(path, 'utf8'))
      .join('\n');
    expect(serviceHits).toContain('sessions.start');
    expect(readFileSync('src/ui/boardReady.ts', 'utf8')).not.toContain('sessions.start');
  });

  test('tick auth, missing doc, archived slug, and no-mutation emits nothing', async () => {
    const { app, memory, emits } = appOf();
    const unauthorized = await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: {},
      body: {},
    });
    expect(unauthorized.status).toBe(401);

    const missing = await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: {},
    });
    expect(missing.status).toBe(404);

    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog({
          boards: [
            {
              slug: 'default',
              name: 'default',
              description: '',
              board: createEmptyBoard(),
              events: [],
            },
            {
              slug: 'old',
              name: 'old',
              description: '',
              archived: true as const,
              board: createEmptyBoard(),
              events: [],
            },
          ],
        }),
      ),
    );
    const archived = await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: { boardSlug: 'old' },
    });
    expect(archived.status).toBe(404);

    emits.length = 0;
    const withoutStart = appOf({ startSession: null });
    withoutStart.memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...createEmptyBoard(),
            maxConcurrentRunning: 1,
            tasks: [seedReady('a', 'proj')],
          }),
        ),
      ),
    );
    const tick = await withoutStart.app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: {},
    });
    expect(tick.status).toBe(200);
    await drain(withoutStart.app);
    expect(withoutStart.emits.filter((entry) => entry.topic.includes('board-changed'))).toEqual([]);
  });

  test('claim requires global cap; per-project-only claims zero; order by priority then age', async () => {
    const { app, memory, starts } = appOf();
    const older = seedReady('older', 'proj', {
      createdAtIso: '2026-12-01T00:00:00.000Z',
      priority: 2,
    });
    const newerHigher = seedReady('higher', 'proj', {
      createdAtIso: '2026-12-04T00:00:00.000Z',
      priority: 1,
    });
    const blockedParent = seedReady('child', 'proj', { parentIds: ['open-p'] });
    const openParent = seedCard('open-p', 'todo', 'Open parent');
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...boardOf(newerHigher, older, blockedParent, openParent),
            maxConcurrentRunningPerProject: 2,
          }),
        ),
      ),
    );
    await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: { boardSlug: 'default' },
    });
    await drain(app);
    expect(starts).toEqual([]);

    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'setBoardDispatcherSettings',
          input: { maxConcurrentRunning: 2 },
        },
      },
    });
    await drain(app);
    expect(starts.map((entry) => entry.title)).toEqual(['higher', 'older']);
  });

  test('successful claim opens run attempt; show JSON schedule/failure; guest bounds preflight', async () => {
    const { app, memory, starts } = appOf();
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...boardOf(
              {
                ...seedReady('ready-1', 'proj'),
                dispatchFailureCount: 2,
                scheduledAtIso: '2026-12-05T11:00:00.000Z',
              },
              seedReady('future', 'proj', { scheduledAtIso: '2026-12-06T00:00:00.000Z' }),
              seedReady('no-project', 'proj'),
            ),
            maxConcurrentRunning: 1,
            dispatchFailureLimit: 3,
          }),
        ),
      ),
    );
    // clear project on no-project card via raw doc rewrite after serialize
    const raw = JSON.parse(memory.files.get('unused/board-document.json') as string) as {
      boards: Array<{ board: BoardState }>;
    };
    const tasks = raw.boards[0]?.board.tasks ?? [];
    const cleared = tasks.map((task) =>
      task.id === 'no-project'
        ? (() => {
            const { assigneeProjectId: _p, ...rest } = task;
            return rest;
          })()
        : task,
    ) as TaskCard[];
    const firstBoard = raw.boards[0];
    if (firstBoard === undefined) {
      throw new Error('expected board entry');
    }
    firstBoard.board = { ...firstBoard.board, tasks: cleared };
    memory.files.set('unused/board-document.json', JSON.stringify(raw));

    await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: { boardSlug: 'default' },
    });
    await drain(app);
    expect(starts).toHaveLength(1);
    expect(starts[0]?.title).toBe('ready-1');

    const document = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const board = (document.body as { board: BoardState }).board;
    const claimed = board.tasks.find((task) => task.id === 'ready-1');
    expect(claimed?.columnId).toBe('running');
    expect(claimed?.assigneeSessionId).toBe('sess-1');
    expect(claimed?.dispatchFailureCount).toBe(2);
    expect(claimed?.runAttempts?.some((attempt) => attempt.endedAtIso === undefined)).toBe(true);
    expect(board.tasks.find((task) => task.id === 'future')?.columnId).toBe('ready');
    expect(board.tasks.find((task) => task.id === 'no-project')?.columnId).toBe('ready');

    const show = await app.handle({
      method: 'GET',
      path: '/v1/cards/future',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(show.status).toBe(200);
    expect((show.body as { scheduledAtIso?: string }).scheduledAtIso).toBe(
      '2026-12-06T00:00:00.000Z',
    );

    const tooLong = appOf({
      startSession: async () => {
        throw new Error('should not start');
      },
    });
    tooLong.memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...boardOf({
              ...seedReady('huge', 'proj'),
              description: 'x'.repeat(GUEST_ATTACH_TEXT_MAX),
            }),
            maxConcurrentRunning: 1,
            dispatchFailureLimit: 1,
          }),
        ),
      ),
    );
    await tooLong.app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: {},
    });
    await drain(tooLong.app);
    const after = await tooLong.app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const parked = (after.body as { board: BoardState }).board.tasks.find(
      (task) => task.id === 'huge',
    );
    expect(parked?.columnId).toBe('blocked');
    expect(parked?.blockType).toBe('needs_input');
    expect(parked?.blockReason).toContain('Prompt exceeds OpenChamber limit');
  });

  test('host start failure parks with the error text as the block reason', async () => {
    const { app, memory } = appOf({
      startSession: async () => {
        throw new Error('disk full');
      },
    });
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...boardOf(seedReady('park', 'proj')),
            maxConcurrentRunning: 1,
            dispatchFailureLimit: 1,
          }),
        ),
      ),
    );
    await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: {},
    });
    await drain(app);
    const doc = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const parked = (doc.body as { board: BoardState }).board.tasks.find(
      (task) => task.id === 'park',
    );
    expect(parked?.columnId).toBe('blocked');
    expect(parked?.blockType).toBe('needs_input');
    expect(parked?.blockReason).toBe('disk full');
  });

  test('emit throw after a durable apply is logged, returns success, and still wakes claim', async () => {
    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(' '));
    };
    const { app, memory, starts } = appOf({
      emit: async () => {
        throw new Error('bus down');
      },
    });
    try {
      memory.files.set(
        'unused/board-document.json',
        JSON.stringify(
          serializeBoardCatalog(
            catalogOf({
              ...boardOf(seedReady('ready-1', 'proj')),
              maxConcurrentRunning: 1,
            }),
          ),
        ),
      );
      const applied = await app.handle({
        method: 'POST',
        path: '/v1/apply',
        headers: auth,
        body: {
          boardSlug: 'default',
          command: {
            type: 'setBoardDispatcherSettings',
            input: { waitingInputPollSeconds: 30 },
          },
        },
      });
      expect(applied.status).toBe(200);
      await drain(app);
    } finally {
      console.error = originalError;
    }
    const stored = memory.files.get('unused/board-document.json') ?? '';
    expect(stored).toContain('"waitingInputPollSeconds":30');
    expect(starts.map((start) => start.title)).toContain('ready-1');
    expect(errors.some((line) => line.includes('bus down'))).toBe(true);
  });

  test('host 429 failure increments once; race skip logs orphan without increment', async () => {
    let calls = 0;
    const { app, memory } = appOf({
      startSession: async () => {
        calls += 1;
        throw new Error('429 Too Many Requests');
      },
    });
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...boardOf(seedReady('a', 'proj'), seedReady('b', 'proj')),
            maxConcurrentRunning: 2,
            dispatchFailureLimit: 5,
          }),
        ),
      ),
    );
    await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: {},
    });
    await drain(app);
    expect(calls).toBe(2);
    const doc = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const board = (doc.body as { board: BoardState }).board;
    expect(board.tasks.every((task) => task.columnId === 'ready')).toBe(true);
    expect(board.tasks.every((task) => task.dispatchFailureCount === 1)).toBe(true);

    const race = appOf({
      startSession: async () => {
        const current = JSON.parse(
          race.memory.files.get('unused/board-document.json') as string,
        ) as {
          boards: Array<{ board: BoardState; events: unknown[]; slug: string; name: string }>;
        };
        const target = current.boards[0];
        if (target === undefined) {
          throw new Error('expected board entry');
        }
        target.board = {
          ...target.board,
          tasks: target.board.tasks.map((task) =>
            task.id === 'race'
              ? { ...task, assigneeSessionId: 'manual-sess', columnId: 'running' as const }
              : task,
          ),
        };
        race.memory.files.set('unused/board-document.json', JSON.stringify(current));
        return { sessionId: 'orphan-sess', directory: '/tmp/orphan' };
      },
    });
    race.memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...boardOf(seedReady('race', 'proj')),
            maxConcurrentRunning: 1,
            dispatchFailureLimit: 3,
          }),
        ),
      ),
    );
    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(' '));
    };
    try {
      await race.app.handle({
        method: 'POST',
        path: '/v1/dispatcher/tick',
        headers: auth,
        body: {},
      });
      await drain(race.app);
    } finally {
      console.error = originalError;
    }
    const raceDoc = await race.app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const raceCard = (raceDoc.body as { board: BoardState }).board.tasks.find(
      (task) => task.id === 'race',
    );
    expect(raceCard?.dispatchFailureCount).toBeUndefined();
    expect(
      errors.some((line) => line.includes('orphan-sess') && line.includes('/tmp/orphan')),
    ).toBe(true);
    expect(race.stops).toEqual(['orphan-sess']);
  });

  test('stale-only after heartbeat; coalesce upgrades; settings wire rejects extras', async () => {
    const starts: string[] = [];
    const { app, memory } = appOf({
      nowIso: () => '2026-12-05T12:00:10.000Z',
      startSession: async (input) => {
        starts.push(input.title);
        return { sessionId: `sess-${starts.length}`, directory: null };
      },
    });
    const running: TaskCard = {
      ...seedCard('run', 'running', 'run', undefined, 'proj', undefined, 'old-sess'),
      updatedAtIso: '2026-12-05T11:00:00.000Z',
      runAttempts: [{ startedAtIso: '2026-12-05T11:00:00.000Z' }],
    };
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog({
          boards: [
            {
              slug: 'default',
              name: 'default',
              description: '',
              board: {
                ...boardOf(running, seedReady('ready', 'proj')),
                maxConcurrentRunning: 2,
              },
              events: [
                {
                  kind: 'card.heartbeat',
                  cardId: 'run',
                  timestamp: '2026-12-05T12:00:09.500Z',
                  seq: 1,
                },
              ],
            },
          ],
        }),
      ),
    );
    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'heartbeatCard', input: { id: 'run' } },
      },
    });
    await drain(app);
    expect(starts).toEqual([]);

    const bad = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'setBoardDispatcherSettings',
          input: { maxConcurrentRunning: 1, unexpected: true },
        },
      },
    });
    expect(bad.status).toBe(400);

    const badNote = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'heartbeatCard', input: { id: 'run', note: 1 } },
      },
    });
    expect(badNote).toEqual({ status: 400, body: { error: 'Invalid apply wire' } });

    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'completeCard',
          input: { id: 'run', summary: 'done' },
        },
      },
    });
    await drain(app);
    expect(starts).toContain('ready');
  });

  test('comment apply does not wake; multi-board isolation by slug', async () => {
    const starts: string[] = [];
    const { app, memory } = appOf({
      startSession: async (input) => {
        starts.push(input.title);
        return { sessionId: `sess-${starts.length}`, directory: null };
      },
    });
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog({
          boards: [
            {
              slug: 'default',
              name: 'default',
              description: '',
              board: createEmptyBoard(),
              events: [],
            },
            {
              slug: 'alpha',
              name: 'alpha',
              description: '',
              board: {
                ...boardOf(seedReady('alpha-card', 'proj')),
                maxConcurrentRunning: 1,
              },
              events: [],
            },
            {
              slug: 'beta',
              name: 'beta',
              description: '',
              board: {
                ...boardOf(seedReady('beta-card', 'proj')),
                maxConcurrentRunning: 1,
              },
              events: [],
            },
          ],
        }),
      ),
    );
    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'alpha',
        command: {
          type: 'addComment',
          input: { id: 'alpha-card', text: 'note', author: 'user' },
        },
      },
    });
    await drain(app);
    expect(starts).toEqual([]);

    await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: { boardSlug: 'beta' },
    });
    await drain(app);
    expect(starts).toEqual(['beta-card']);
  });

  test('wire setCardSchedule and apply-after-start failure includes orphan', async () => {
    const applyFail = appOf({
      startSession: async () => {
        const raw = JSON.parse(
          applyFail.memory.files.get('unused/board-document.json') as string,
        ) as {
          boards: Array<{ board: BoardState }>;
        };
        const entry = raw.boards[0];
        if (entry !== undefined) {
          entry.board = {
            ...entry.board,
            tasks: entry.board.tasks.map((task) =>
              task.id === 'boom' ? { ...task, assigneeProjectId: 'other-proj' } : task,
            ),
          };
          applyFail.memory.files.set('unused/board-document.json', JSON.stringify(raw));
        }
        return { sessionId: 'orphan-apply', directory: 'dir-x' };
      },
    });
    applyFail.memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...boardOf(seedReady('boom', 'proj')),
            maxConcurrentRunning: 1,
            dispatchFailureLimit: 1,
          }),
        ),
      ),
    );
    await applyFail.app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: {},
    });
    await drain(applyFail.app);
    const boomDoc = await applyFail.app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const boom = (boomDoc.body as { board: BoardState }).board.tasks.find(
      (task) => task.id === 'boom',
    );
    expect(boom?.columnId === 'blocked' || boom?.columnId === 'triage').toBe(true);
    expect(boom?.blockReason).toContain('orphan-apply');
    expect(boom?.blockReason).toContain('dir-x');

    const scheduleApp = appOf();
    scheduleApp.memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf(boardOf(seedReady('sched', 'proj'))))),
    );
    const schedule = await scheduleApp.app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'setCardSchedule',
          input: { id: 'sched', scheduledAtIso: '2026-12-07T00:00:00.000Z' },
        },
      },
    });
    expect(schedule.status).toBe(200);
  });

  test('worker cannot unblock; orchestrator resolve starts the card', async () => {
    const { app, memory, starts } = appOf();
    const leaf = {
      ...seedCard('leaf', 'blocked', 'Leaf', undefined, 'proj'),
      blockType: 'needs_input' as const,
      blockReason: 'Need a decision',
      blockRetryCount: 1,
    };
    const own = seedCard('own', 'running', 'Own', undefined, 'proj', undefined, 'worker-1');
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...boardOf(leaf, own),
            maxConcurrentRunning: 2,
          }),
        ),
      ),
    );
    const denied = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'worker-1',
        command: { type: 'unblockCard', input: { id: 'own' } },
      },
    });
    expect(denied.status).toBe(400);
    expect(denied.body).toEqual({ error: 'Worker cannot unblock a card' });
    const resolved = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'orch',
        command: {
          type: 'resolveBlockedCard',
          input: { id: 'leaf', decision: 'Use the cache' },
        },
      },
    });
    expect(resolved.status).toBe(200);
    await drain(app);
    const doc = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const board = (doc.body as { board: BoardState }).board;
    expect(board.tasks.find((task) => task.id === 'leaf')?.columnId).toBe('triage');
    expect(starts).toHaveLength(1);
    expect(starts[0]?.title).toBe('Leaf');
  });

  test('explicit quota or host unavailability on start parks capability', async () => {
    const { app, memory } = appOf({
      startSession: async () => {
        throw new ServiceHostError('provider quota exhausted', 'quota_exhausted', 429);
      },
    });
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...boardOf(seedReady('a', 'proj')),
            maxConcurrentRunning: 1,
            dispatchFailureLimit: 3,
          }),
        ),
      ),
    );
    await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: {},
    });
    await drain(app);
    const doc = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const card = (doc.body as { board: BoardState }).board.tasks.find((task) => task.id === 'a');
    expect(card?.columnId).toBe('blocked');
    expect(card?.blockType).toBe('capability');
    expect(card?.blockReason).toContain('provider quota exhausted');
    expect(card?.dispatchFailureCount).toBeUndefined();
    expect(card?.awaitingInput).toBeUndefined();
  });

  test('host transport unavailability on start parks capability', async () => {
    const { app, memory } = appOf({
      startSession: async () => {
        throw new ServiceHostError('OpenChamber did not answer.', 'HOST_UNAVAILABLE', 0);
      },
    });
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...boardOf(seedReady('a', 'proj')),
            maxConcurrentRunning: 1,
            dispatchFailureLimit: 3,
          }),
        ),
      ),
    );
    await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: {},
    });
    await drain(app);
    const doc = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const card = (doc.body as { board: BoardState }).board.tasks.find((task) => task.id === 'a');
    expect(card?.columnId).toBe('blocked');
    expect(card?.blockType).toBe('capability');
    expect(card?.blockReason).toContain('OpenChamber did not answer.');
    expect(card?.dispatchFailureCount).toBeUndefined();
    expect(card?.awaitingInput).toBeUndefined();
  });

  test('unclassified HTTP start failure stays on the ordinary counter path', async () => {
    const { app, memory } = appOf({
      startSession: async () => {
        throw new ServiceHostError('OpenChamber answered HTTP 500.', 'HOST_UNAVAILABLE', 500);
      },
    });
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...boardOf(seedReady('a', 'proj')),
            maxConcurrentRunning: 1,
            dispatchFailureLimit: 5,
          }),
        ),
      ),
    );
    await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: {},
    });
    await drain(app);
    const doc = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    const card = (doc.body as { board: BoardState }).board.tasks.find((task) => task.id === 'a');
    expect(card?.columnId).toBe('ready');
    expect(card?.dispatchFailureCount).toBe(1);
  });
});
