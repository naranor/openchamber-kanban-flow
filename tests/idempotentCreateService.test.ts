import { describe, expect, test } from 'bun:test';
import { createServiceApp } from '../src/service/app.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';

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

function appOf(newId?: () => string) {
  const memory = memoryFiles();
  const emits: Array<{ topic: string; data: { at: string } }> = [];
  let ids = 0;
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: () => 'NOW',
    newId: newId ?? (() => `id-${++ids}`),
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    emit: async (topic, data) => {
      emits.push({ topic, data });
    },
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
  return { app, memory, emits, getIds: () => ids };
}

const auth = { authorization: 'Bearer secret' };

describe('idempotent create service', () => {
  test('first keyed create and replay return cardId without second write', async () => {
    const { app, emits, getIds } = appOf();
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    emits.length = 0;

    const first = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'createCard',
          input: { title: 'Alpha', columnId: 'todo', idempotencyKey: 'k1' },
        },
      },
    });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ cardId: 'id-1' });
    expect(emits).toHaveLength(1);
    const eventsAfterFirst = (first.body as { events: unknown[] }).events.length;

    const replay = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'createCard',
          input: { title: 'Beta', columnId: 'ready', idempotencyKey: 'k1' },
        },
      },
    });
    expect(replay.status).toBe(200);
    expect(replay.body).toMatchObject({ cardId: 'id-1' });
    expect((replay.body as { board: { tasks: unknown[] } }).board.tasks).toHaveLength(1);
    expect(
      (replay.body as { board: { tasks: Array<{ title: string }> } }).board.tasks[0]?.title,
    ).toBe('Alpha');
    expect((replay.body as { events: unknown[] }).events).toHaveLength(eventsAfterFirst);
    expect(emits).toHaveLength(1);
    expect(getIds()).toBe(1);
    expect('notice' in (replay.body as object)).toBe(false);
  });

  test('same key on two boards creates two cards', async () => {
    const { app } = appOf();
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        command: {
          type: 'createBoard',
          input: { slug: 'alpha', name: 'Alpha', description: '' },
        },
      },
    });
    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        command: {
          type: 'createBoard',
          input: { slug: 'beta', name: 'Beta', description: '' },
        },
      },
    });
    const a = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'alpha',
        command: {
          type: 'createCard',
          input: { title: 'A', columnId: 'todo', idempotencyKey: 'shared' },
        },
      },
    });
    const b = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'beta',
        command: {
          type: 'createCard',
          input: { title: 'B', columnId: 'todo', idempotencyKey: 'shared' },
        },
      },
    });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect((a.body as { cardId: string }).cardId).not.toBe((b.body as { cardId: string }).cardId);
  });

  test('non-string key and blank slug order', async () => {
    const { app } = appOf();
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });

    const nonString = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'createCard',
          input: { title: 'A', columnId: 'todo', idempotencyKey: 1 },
        },
      },
    });
    expect(nonString.status).toBe(400);
    expect(nonString.body).toEqual({ error: 'Invalid apply wire' });

    const blankSlug = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: '',
        command: {
          type: 'createCard',
          input: { title: 'A', columnId: 'todo', id: 'guest' },
        },
      },
    });
    expect(blankSlug.status).toBe(400);
    expect(blankSlug.body).toEqual({ error: 'boardSlug is required' });
  });
});
