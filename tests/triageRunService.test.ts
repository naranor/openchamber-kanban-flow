import { describe, expect, test } from 'bun:test';
import { type BoardState, createEmptyBoard, type TaskCard } from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import type { StartServiceSession } from '../src/service/hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { serializeBoardCatalog } from '../src/store/index.ts';
import { seedCard } from './support/host.ts';

const auth = { authorization: 'Bearer secret' };
const NOW = '2026-12-23T12:00:00.000Z';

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
  const starts: Array<{ prompt: string; projectId: string; title: string }> = [];
  const startServiceSession =
    overrides.startSession === null
      ? undefined
      : (overrides.startSession ??
        (async (input) => {
          starts.push(input);
          return { sessionId: `sess-${starts.length}`, directory: null };
        }));
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: () => NOW,
    newId: () => 'id-1',
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    ...(startServiceSession === undefined ? {} : { startServiceSession }),
    emit: async () => undefined,
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
  return { app, memory, starts };
}

function seedTriage(id: string, extra: Partial<TaskCard> = {}): TaskCard {
  return {
    ...seedCard(id, 'triage', id, undefined, extra.assigneeProjectId ?? 'p1'),
    ...extra,
  };
}

function seedDocument(
  memory: { files: Map<string, string> },
  board: BoardState,
  slug = 'default',
): void {
  memory.files.set(
    'unused/board-document.json',
    JSON.stringify(serializeBoardCatalog(catalogOf(board, slug))),
  );
}

function documentCard(body: unknown, cardId: string): TaskCard | undefined {
  if (typeof body !== 'object' || body === null || Array.isArray(body) || !('board' in body)) {
    return undefined;
  }
  const board = (body as { board: BoardState }).board;
  return board.tasks.find((task) => task.id === cardId);
}

describe('POST /v1/triage/run', () => {
  test('specify starts a triage session and keeps the card in triage', async () => {
    const { app, memory, starts } = appOf();
    seedDocument(memory, {
      ...createEmptyBoard(),
      tasks: [seedTriage('t')],
    });
    const response = await app.handle({
      method: 'POST',
      path: '/v1/triage/run',
      headers: auth,
      body: { boardSlug: 'default', cardId: 't', mode: 'specify' },
    });
    expect(response.status).toBe(200);
    const card = documentCard(response.body, 't');
    expect(card?.columnId).toBe('triage');
    expect(card?.assigneeSessionId).toBe('sess-1');
    expect(starts).toHaveLength(1);
    expect(starts[0]?.projectId).toBe('p1');
    expect(starts[0]?.prompt).toContain('cardId: t');
    expect(starts[0]?.prompt.toLowerCase()).toContain('must not create children');
  });

  test('decompose starts with the living triage agent prompt', async () => {
    const { app, memory, starts } = appOf();
    seedDocument(memory, {
      ...createEmptyBoard(),
      tasks: [seedTriage('t')],
    });
    const response = await app.handle({
      method: 'POST',
      path: '/v1/triage/run',
      headers: auth,
      body: { boardSlug: 'default', cardId: 't', mode: 'decompose' },
    });
    expect(response.status).toBe(200);
    expect(starts).toHaveLength(1);
    expect(starts[0]?.prompt).toContain('cardId: t');
    expect(starts[0]?.prompt.toLowerCase()).not.toContain('must not create children');
  });

  test('unset maxConcurrentRunning still starts the manual run', async () => {
    const { app, memory, starts } = appOf();
    seedDocument(memory, {
      ...createEmptyBoard(),
      tasks: [seedTriage('t'), seedTriage('other')],
    });
    const response = await app.handle({
      method: 'POST',
      path: '/v1/triage/run',
      headers: auth,
      body: { boardSlug: 'default', cardId: 't', mode: 'specify' },
    });
    expect(response.status).toBe(200);
    expect(starts).toHaveLength(1);
    const other = await app.handle({
      method: 'GET',
      path: '/v1/document',
      headers: auth,
      query: { boardSlug: 'default' },
    });
    expect(documentCard(other.body, 'other')?.assigneeSessionId).toBeUndefined();
    expect(documentCard(other.body, 'other')?.triageAgentPending).toBeUndefined();
  });

  test('second run while pending or attached is rejected', async () => {
    const { app, memory, starts } = appOf();
    seedDocument(memory, {
      ...createEmptyBoard(),
      tasks: [seedTriage('t', { triageAgentPending: true })],
    });
    const pending = await app.handle({
      method: 'POST',
      path: '/v1/triage/run',
      headers: auth,
      body: { boardSlug: 'default', cardId: 't', mode: 'specify' },
    });
    expect(pending.status).toBe(400);
    expect(pending.body).toEqual({ error: 'Triage is already running: t' });
    expect(starts).toHaveLength(0);

    seedDocument(memory, {
      ...createEmptyBoard(),
      tasks: [seedTriage('t', { assigneeSessionId: 'sess-live' })],
    });
    const attached = await app.handle({
      method: 'POST',
      path: '/v1/triage/run',
      headers: auth,
      body: { boardSlug: 'default', cardId: 't', mode: 'decompose' },
    });
    expect(attached.status).toBe(400);
    expect(attached.body).toEqual({ error: 'Triage is already running: t' });
    expect(starts).toHaveLength(0);
  });

  test('non-triage card is rejected', async () => {
    const { app, memory, starts } = appOf();
    seedDocument(memory, {
      ...createEmptyBoard(),
      tasks: [seedCard('todo-1', 'todo', 'todo-1', undefined, 'p1')],
    });
    const response = await app.handle({
      method: 'POST',
      path: '/v1/triage/run',
      headers: auth,
      body: { boardSlug: 'default', cardId: 'todo-1', mode: 'specify' },
    });
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Card is not in triage: todo-1' });
    expect(starts).toHaveLength(0);
  });

  test('missing project is rejected', async () => {
    const { app, memory, starts } = appOf();
    const { assigneeProjectId: _project, ...unassigned } = seedCard('t', 'triage', 't');
    seedDocument(memory, {
      ...createEmptyBoard(),
      tasks: [unassigned],
    });
    const response = await app.handle({
      method: 'POST',
      path: '/v1/triage/run',
      headers: auth,
      body: { boardSlug: 'default', cardId: 't', mode: 'specify' },
    });
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Project is required to start' });
    expect(starts).toHaveLength(0);
    const after = await app.handle({
      method: 'GET',
      path: '/v1/document',
      headers: auth,
      query: { boardSlug: 'default' },
    });
    expect(documentCard(after.body, 't')?.columnId).toBe('triage');
    expect(documentCard(after.body, 't')?.assigneeSessionId).toBeUndefined();
  });

  test('defaultProjectId starts a manual run when the card has no assignee', async () => {
    const { app, memory, starts } = appOf();
    const { assigneeProjectId: _project, ...unassigned } = seedCard('t', 'triage', 't');
    seedDocument(memory, {
      ...createEmptyBoard(),
      defaultProjectId: 'p-default',
      tasks: [unassigned],
    });
    const response = await app.handle({
      method: 'POST',
      path: '/v1/triage/run',
      headers: auth,
      body: { boardSlug: 'default', cardId: 't', mode: 'decompose' },
    });
    expect(response.status).toBe(200);
    expect(starts[0]?.projectId).toBe('p-default');
    expect(documentCard(response.body, 't')?.assigneeProjectId).toBe('p-default');
    expect(documentCard(response.body, 't')?.assigneeSessionId).toBe('sess-1');
  });

  test('claim pass with unset cap starts no triage session', async () => {
    const { app, memory, starts } = appOf();
    seedDocument(memory, {
      ...createEmptyBoard(),
      tasks: [seedTriage('t')],
    });
    await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: { boardSlug: 'default' },
    });
    await app.flushDispatcherPasses();
    expect(starts).toEqual([]);
    const after = await app.handle({
      method: 'GET',
      path: '/v1/document',
      headers: auth,
      query: { boardSlug: 'default' },
    });
    expect(documentCard(after.body, 't')?.assigneeSessionId).toBeUndefined();
    expect(documentCard(after.body, 't')?.triageAgentPending).toBeUndefined();
  });
});
