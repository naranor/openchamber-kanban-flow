import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createServiceApp } from '../src/service/app.ts';
import { expandEnsureHotspotFileCard } from '../src/service/hotspotWire.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { createEmptyBoard } from '../src/domain/index.ts';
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
  return { app, memory, emits };
}

const auth = { authorization: 'Bearer secret' };

async function migrate(app: ReturnType<typeof appOf>['app']) {
  await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
}

describe('hotspot comments service', () => {
  test('APPLY_TYPES length 36 and composite not in wireCommand', () => {
    const appSrc = readFileSync('src/service/app.ts', 'utf8');
    const match = appSrc.match(/const APPLY_TYPES = \[([\s\S]*?)\] as const;/);
    const types = [...(match?.[1] ?? '').matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
    expect(types).toHaveLength(45);
    expect(types).toContain('ensureHotspotFileCard');
    expect(appSrc).toContain("type === 'ensureHotspotFileCard'");
    expect(appSrc).not.toMatch(/case 'ensureHotspotFileCard':/);
  });

  test('expand order create then update with idempotency key', () => {
    const commands = expandEnsureHotspotFileCard(createEmptyBoard(), 'src/a.ts', 'NOW', () => 'n1');
    expect(commands).toHaveLength(2);
    expect(commands[0]).toEqual({
      type: 'createCard',
      input: {
        id: 'n1',
        columnId: 'triage',
        title: 'src/a.ts',
        nowIso: 'NOW',
        idempotencyKey: 'hotspot-file:src/a.ts',
      },
    });
    expect(commands[1]?.type).toBe('updateCard');
  });

  test('first apply creates triage file card with one write and emit', async () => {
    const { app, emits } = appOf();
    await migrate(app);
    emits.length = 0;
    const first = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'ensureHotspotFileCard', input: { path: 'src/f.ts' } },
      },
    });
    expect(first.status).toBe(200);
    const body = first.body as {
      cardId?: string;
      board: { tasks: Array<{ title: string; description: string; columnId: string }> };
    };
    expect(body.cardId).toBe('id-1');
    const created = body.board.tasks.find((task) => task.title === 'src/f.ts');
    expect(created?.columnId).toBe('triage');
    expect(created?.description).toBe('src/f.ts');
    expect(emits).toHaveLength(1);
  });

  test('repeat apply opens existing without write or emit', async () => {
    const { app, memory, emits } = appOf();
    await migrate(app);
    const first = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'ensureHotspotFileCard', input: { path: 'src/f.ts' } },
      },
    });
    const snap = [...memory.files.entries()];
    emits.length = 0;
    const second = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'ensureHotspotFileCard', input: { path: 'src/f.ts' } },
      },
    });
    expect(second.status).toBe(200);
    expect((second.body as { cardId?: string }).cardId).toBe(
      (first.body as { cardId?: string }).cardId,
    );
    expect([...memory.files.entries()]).toEqual(snap);
    expect(emits).toHaveLength(0);
  });

  test('invalid wire rejects without write', async () => {
    const { app, emits } = appOf();
    await migrate(app);
    emits.length = 0;
    const bad = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'ensureHotspotFileCard', input: { path: '' } },
      },
    });
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: 'Invalid apply wire' });
    expect(emits).toHaveLength(0);
  });

  test('multi-board isolation', async () => {
    const { app } = appOf();
    await migrate(app);
    const created = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        command: { type: 'createBoard', input: { slug: 'alpha', name: 'Alpha', description: '' } },
      },
    });
    expect(created.status).toBe(200);
    const onDefault = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'ensureHotspotFileCard', input: { path: 'only-default.ts' } },
      },
    });
    expect(onDefault.status).toBe(200);
    const onAlpha = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'alpha',
        command: { type: 'ensureHotspotFileCard', input: { path: 'only-default.ts' } },
      },
    });
    expect(onAlpha.status).toBe(200);
    expect((onAlpha.body as { cardId?: string }).cardId).not.toBe(
      (onDefault.body as { cardId?: string }).cardId,
    );
  });
});
