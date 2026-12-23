import { describe, expect, test } from 'bun:test';
import { GUEST_ATTACH_TEXT_MAX } from '@openchamber/sdk';
import {
  buildSessionStartPromptWithPin,
  createEmptyBoard,
  resolveSessionStartModel,
  type BoardState,
  type TaskCard,
  updateCard,
} from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import { prepareNextClaim } from '../src/service/dispatcher.ts';
import {
  assertGuestStartBounds,
  createHostSessionStarter,
  type StartServiceSession,
} from '../src/service/hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { serializeBoardCatalog } from '../src/store/index.ts';
import { seedCard } from './support/host.ts';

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

function catalogOf(board: BoardState, slug = 'default') {
  return {
    boards: [{ slug, name: slug, description: '', board, events: [] as const }],
  };
}

function appOf(
  overrides: Partial<{
    startSession: StartServiceSession | null;
  }> = {},
) {
  const memory = memoryFiles();
  const starts: Array<{
    prompt: string;
    projectId: string;
    title: string;
    model?: string;
    directory?: string;
  }> = [];
  const startServiceSession =
    overrides.startSession === null
      ? undefined
      : (overrides.startSession ??
        (async (input) => {
          starts.push(input);
          return {
            sessionId: `sess-${starts.length}`,
            directory: input.directory ?? '/tmp/wt',
          };
        }));
  let ids = 0;
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: () => NOW,
    newId: () => `id-${++ids}`,
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    ...(startServiceSession === undefined ? {} : { startServiceSession }),
    emit: async () => undefined,
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
  return { app, memory, starts };
}

function seedReady(id: string, extra: Partial<TaskCard> = {}): TaskCard {
  return {
    ...seedCard(id, 'ready', id, undefined, 'proj'),
    ...extra,
  };
}

describe('runtime pin hostSessions', () => {
  test('starter passes or omits model and never sets variant/agent', async () => {
    const calls: unknown[] = [];
    const starter = createHostSessionStarter({
      sessions: {
        start: async (input: unknown) => {
          calls.push(input);
          return { sessionId: 's1', directory: null };
        },
      },
    } as never);
    await starter({ prompt: 'p', projectId: 'proj', title: 'T', model: 'prov/m' });
    await starter({ prompt: 'p', projectId: 'proj', title: 'T' });
    expect(calls[0]).toEqual({
      prompt: 'p',
      projectId: 'proj',
      title: 'T',
      model: 'prov/m',
    });
    expect(calls[1]).toEqual({ prompt: 'p', projectId: 'proj', title: 'T' });
    expect(JSON.stringify(calls)).not.toContain('variant');
    expect(JSON.stringify(calls)).not.toContain('agent');
  });

  test('model over 256 after trim fails bounds', () => {
    expect(() =>
      assertGuestStartBounds({
        prompt: 'ok',
        projectId: 'proj',
        title: 'T',
        model: `${'x'.repeat(257)}`,
      }),
    ).toThrow(/Model exceeds OpenChamber limit/);
  });
});

describe('runtime pin dispatcher freeze', () => {
  test('PreparedClaim freezes WithPin prompt and model despite later pin edit', () => {
    const board: BoardState = {
      ...createEmptyBoard(),
      maxConcurrentRunning: 1,
      tasks: [seedReady('a', { skills: ['alpha'], model: 'm1', modelProvider: 'p1' })],
    };
    const prepared = prepareNextClaim({
      board,
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(),
      boardSlug: 'default',
    });
    expect(prepared.prepared?.prompt).toBe(
      buildSessionStartPromptWithPin(board, board.tasks[0] as TaskCard, 'default'),
    );
    expect(prepared.prepared?.model).toBe('p1/m1');
    const edited = updateCard(board, {
      id: 'a',
      title: 'a',
      description: '',
      priorityText: '',
      nowIso: NOW,
      skills: ['changed'],
      model: 'other',
    });
    expect(prepared.prepared?.prompt).not.toBe(
      buildSessionStartPromptWithPin(edited, edited.tasks[0] as TaskCard, 'default'),
    );
    expect(prepared.prepared?.model).toBe('p1/m1');
  });

  test('dispatcher bounds use guest attach text max on WithPin prompt', () => {
    const hugeSkill = 's'.repeat(GUEST_ATTACH_TEXT_MAX);
    const board: BoardState = {
      ...createEmptyBoard(),
      maxConcurrentRunning: 1,
      dispatchFailureLimit: 3,
      tasks: [seedReady('a', { skills: [hugeSkill] })],
    };
    const result = prepareNextClaim({
      board,
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(),
      boardSlug: 'default',
    });
    expect(result.prepared).toBeUndefined();
    expect(result.board.tasks[0]?.dispatchFailureCount).toBe(1);
  });
});

describe('runtime pin session/start and wire', () => {
  test('POST /v1/session/start auth body reload bounds and model map', async () => {
    const { app, memory, starts } = appOf();
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...createEmptyBoard(),
            tasks: [
              seedReady('c1', {
                skills: ['sk'],
                model: 'opus',
                modelProvider: 'anthropic',
              }),
            ],
          }),
        ),
      ),
    );
    const unauthorized = await app.handle({
      method: 'POST',
      path: '/v1/session/start',
      headers: {},
      body: { boardSlug: 'default', cardId: 'c1' },
    });
    expect(unauthorized.status).toBe(401);

    const missingSlug = await app.handle({
      method: 'POST',
      path: '/v1/session/start',
      headers: auth,
      body: { cardId: 'c1' },
    });
    expect(missingSlug.status).toBe(400);
    expect(missingSlug.body).toEqual({ error: 'boardSlug is required' });

    const unknownBoard = await app.handle({
      method: 'POST',
      path: '/v1/session/start',
      headers: auth,
      body: { boardSlug: 'nope', cardId: 'c1' },
    });
    expect(unknownBoard.status).toBe(404);

    const unknownCard = await app.handle({
      method: 'POST',
      path: '/v1/session/start',
      headers: auth,
      body: { boardSlug: 'default', cardId: 'missing' },
    });
    expect(unknownCard.status).toBe(404);
    expect((unknownCard.body as { error: string }).error).toContain('Card not found:');

    const ok = await app.handle({
      method: 'POST',
      path: '/v1/session/start',
      headers: auth,
      body: { boardSlug: 'default', cardId: 'c1' },
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ sessionId: 'sess-1', directory: '/tmp/wt' });
    expect(starts[0]?.model).toBe('anthropic/opus');
    expect(starts[0]?.prompt.startsWith('Skills:\n- sk\n\n')).toBe(true);

    const afterOk = await app.handle({
      method: 'GET',
      path: '/v1/cards/c1',
      headers: auth,
      query: { boardSlug: 'default' },
    });
    expect(afterOk.status).toBe(200);
    expect((afterOk.body as { status: string }).status).toBe('ready');
  });

  test('session start failure leaves card ready with no apply', async () => {
    const { app, memory } = appOf({
      startSession: async () => {
        throw new Error('unknown skill boom');
      },
    });
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...createEmptyBoard(),
            tasks: [seedReady('c1', { skills: ['missing-skill'] })],
          }),
        ),
      ),
    );
    const failed = await app.handle({
      method: 'POST',
      path: '/v1/session/start',
      headers: auth,
      body: { boardSlug: 'default', cardId: 'c1' },
    });
    expect(failed.status).toBe(400);
    const show = await app.handle({
      method: 'GET',
      path: '/v1/cards/c1',
      headers: auth,
      query: { boardSlug: 'default' },
    });
    const card = show.body as { status: string; assigneeSessionId?: string };
    expect(card.status).toBe('ready');
    expect(card.assigneeSessionId).toBeUndefined();
  });

  test('show JSON includes pin when present and omits when absent', async () => {
    const { app, memory } = appOf({ startSession: null });
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...createEmptyBoard(),
            tasks: [
              seedReady('with', { skills: ['a', 'b'], model: 'm', modelProvider: 'p' }),
              seedReady('without'),
            ],
          }),
        ),
      ),
    );
    const withPin = await app.handle({
      method: 'GET',
      path: '/v1/cards/with',
      headers: auth,
      query: { boardSlug: 'default' },
    });
    expect(withPin.body).toMatchObject({
      skills: ['a', 'b'],
      model: 'm',
      modelProvider: 'p',
    });
    const without = await app.handle({
      method: 'GET',
      path: '/v1/cards/without',
      headers: auth,
      query: { boardSlug: 'default' },
    });
    expect('skills' in (without.body as object)).toBe(false);
    expect('model' in (without.body as object)).toBe(false);
  });

  test('apply wire pin validation and create/update preserve', async () => {
    const { app, memory } = appOf({ startSession: null });
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf(createEmptyBoard()))),
    );
    const bad = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'createCard',
          input: { title: 'A', columnId: 'todo', skills: 'nope' },
        },
      },
    });
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: 'Invalid apply wire' });

    const created = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'createCard',
          input: {
            title: 'Pinned',
            columnId: 'todo',
            skills: ['s1'],
            model: 'm1',
            modelProvider: 'p1',
            tenant: 'acme',
          },
        },
      },
    });
    expect(created.status).toBe(200);
    const cardId = (created.body as { cardId: string }).cardId;
    const updated = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'updateCard',
          input: {
            id: cardId,
            title: 'Pinned',
            description: '',
            priorityText: '',
          },
        },
      },
    });
    const task = (updated.body as { board: { tasks: TaskCard[] } }).board.tasks[0];
    expect(task).toMatchObject({
      tenant: 'acme',
      skills: ['s1'],
      model: 'm1',
      modelProvider: 'p1',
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
            title: 'Replay',
            columnId: 'todo',
            idempotencyKey: 'k-pin',
            skills: ['ignored-on-replay'],
            model: 'ignored',
          },
        },
      },
    });
    expect(replay.status).toBe(200);
    const firstId = (replay.body as { cardId: string }).cardId;
    const again = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'createCard',
          input: {
            title: 'Other',
            columnId: 'ready',
            idempotencyKey: 'k-pin',
            skills: ['new'],
            model: 'new-m',
          },
        },
      },
    });
    expect((again.body as { cardId: string }).cardId).toBe(firstId);
    const replayed = (again.body as { board: { tasks: TaskCard[] } }).board.tasks.find(
      (t) => t.id === firstId,
    );
    expect(replayed?.title).toBe('Replay');
    expect(replayed?.skills).toEqual(['ignored-on-replay']);
  });

  test('dispatcher tick passes mapped model to sessions.start', async () => {
    const { app, memory, starts } = appOf();
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...createEmptyBoard(),
            maxConcurrentRunning: 1,
            tasks: [seedReady('d1', { model: 'm', modelProvider: 'prov' })],
          }),
        ),
      ),
    );
    const tick = await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: {},
    });
    expect(tick.status).toBe(200);
    await app.flushDispatcherPasses();
    expect(starts[0]?.model).toBe(
      resolveSessionStartModel(seedReady('d1', { model: 'm', modelProvider: 'prov' })),
    );
  });

  test('starter forwards a confirmed directory and omits it when unset', async () => {
    const calls: unknown[] = [];
    const starter = createHostSessionStarter({
      sessions: {
        start: async (input: unknown) => {
          calls.push(input);
          return { sessionId: 's1', directory: '/wt/root' };
        },
      },
    } as never);
    await starter({ prompt: 'p', projectId: 'proj', title: 'T', directory: '/wt/root' });
    await starter({ prompt: 'p', projectId: 'proj', title: 'T' });
    expect(calls[0]).toEqual({
      prompt: 'p',
      projectId: 'proj',
      title: 'T',
      directory: '/wt/root',
    });
    expect(calls[1]).toEqual({ prompt: 'p', projectId: 'proj', title: 'T' });
  });

  test('manual and dispatcher starts pass the same confirmed directory and reject a mismatch', async () => {
    const bound = {
      ...seedReady('w1', { model: 'm', modelProvider: 'prov' }),
      worktreeRequested: true as const,
      worktreeDirectory: '/wt/root',
      worktreeProjectId: 'proj',
    };
    const manual = appOf();
    manual.memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf({ ...createEmptyBoard(), tasks: [bound] }))),
    );
    const ok = await manual.app.handle({
      method: 'POST',
      path: '/v1/session/start',
      headers: auth,
      body: { boardSlug: 'default', cardId: 'w1' },
    });
    expect(ok.status).toBe(200);
    expect(manual.starts[0]?.directory).toBe('/wt/root');
    expect(manual.starts[0]?.projectId).toBe('proj');
    expect(manual.starts[0]?.model).toBe('prov/m');

    const mismatchStops: string[] = [];
    const mismatch = appOf({
      startSession: async () => ({ sessionId: 'bad-ses', directory: '/wt/other' }),
    });
    mismatch.memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf({ ...createEmptyBoard(), tasks: [bound] }))),
    );
    const rejected = await mismatch.app.handle({
      method: 'POST',
      path: '/v1/session/start',
      headers: auth,
      body: { boardSlug: 'default', cardId: 'w1' },
    });
    expect(rejected.status).toBe(400);
    expect((rejected.body as { error: string }).error).toContain('different working directory');
    void mismatchStops;

    const dispatched = appOf();
    dispatched.memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...createEmptyBoard(),
            maxConcurrentRunning: 1,
            tasks: [bound],
          }),
        ),
      ),
    );
    await dispatched.app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: {},
    });
    await dispatched.app.flushDispatcherPasses();
    expect(dispatched.starts[0]?.directory).toBe('/wt/root');
    expect(dispatched.starts[0]?.model).toBe('prov/m');
  });

  test('null returned directory leaves no attached worker for a required binding', async () => {
    const bound = {
      ...seedReady('w2'),
      worktreeRequested: true as const,
      worktreeDirectory: '/wt/root',
      worktreeProjectId: 'proj',
    };
    const h = appOf({
      startSession: async () => ({ sessionId: 'null-ses', directory: null }),
    });
    h.memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...createEmptyBoard(),
            maxConcurrentRunning: 1,
            tasks: [bound],
          }),
        ),
      ),
    );
    await h.app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: {},
    });
    await h.app.flushDispatcherPasses();
    const catalog = JSON.parse(h.memory.files.get('unused/board-document.json') ?? '{}') as {
      boards: Array<{ board: { tasks: TaskCard[] } }>;
    };
    const card = catalog.boards[0]?.board.tasks.find((task) => task.id === 'w2');
    expect(card?.assigneeSessionId).toBeUndefined();
    expect(card?.columnId).not.toBe('running');
  });
});
