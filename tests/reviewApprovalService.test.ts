import { describe, expect, test } from 'bun:test';
import { type BoardState, createDefaultCatalogEntry } from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { serializeBoardCatalog } from '../src/store/index.ts';
import { boardOf, seedCard } from './support/host.ts';

const auth = { authorization: 'Bearer secret' };
const DOC = 'unused/board-document.json';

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

function appOf() {
  const memory = memoryFiles();
  const emits: Array<{ topic: string; data: { at: string } }> = [];
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: () => '2026-12-14T00:00:00.000Z',
    newId: () => 'id-1',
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

function seed(memory: { files: Map<string, string> }, board: BoardState): void {
  memory.files.set(
    DOC,
    JSON.stringify(serializeBoardCatalog({ boards: [createDefaultCatalogEntry(board, [])] })),
  );
}

function reviewCard(id: string, workReport = 'built it') {
  return { ...seedCard(id, 'review', id), workReport };
}

async function apply(
  app: ReturnType<typeof appOf>['app'],
  type: string,
  input: Record<string, unknown>,
) {
  return app.handle({
    method: 'POST',
    path: '/v1/apply',
    headers: auth,
    body: { boardSlug: 'default', command: { type, input } },
  });
}

function cardOf(body: unknown, id: string) {
  const tasks = (body as { board: { tasks: Array<Record<string, unknown>> } }).board.tasks;
  return tasks.find((task) => task.id === id);
}

describe('review approval service wire', () => {
  test('approveReview accepts id and optional summary, one emit, card in done', async () => {
    const bare = appOf();
    seed(bare.memory, boardOf(reviewCard('a')));
    const withoutSummary = await apply(bare.app, 'approveReview', { id: 'a' });
    await bare.app.flushDispatcherPasses();
    expect(withoutSummary.status).toBe(200);
    expect(cardOf(withoutSummary.body, 'a')?.columnId).toBe('done');
    expect(bare.emits).toEqual([
      { topic: 'kanban-flow.board-changed', data: { at: '2026-12-14T00:00:00.000Z' } },
    ]);

    const noted = appOf();
    seed(noted.memory, boardOf(reviewCard('a')));
    const withSummary = await apply(noted.app, 'approveReview', { id: 'a', summary: 'ok' });
    await noted.app.flushDispatcherPasses();
    expect(withSummary.status).toBe(200);
    expect(cardOf(withSummary.body, 'a')).toMatchObject({ columnId: 'done', reviewSummary: 'ok' });
    expect(noted.emits).toHaveLength(1);
  });

  test('rejectReview accepts target and reason, one emit, reviewSummary kept', async () => {
    const { app, memory, emits } = appOf();
    seed(memory, boardOf(reviewCard('a')));
    const result = await apply(app, 'rejectReview', {
      id: 'a',
      columnId: 'todo',
      reason: 'tests missing',
    });
    await app.flushDispatcherPasses();
    expect(result.status).toBe(200);
    expect(cardOf(result.body, 'a')).toMatchObject({
      columnId: 'ready',
      reviewSummary: 'tests missing',
    });
    expect(emits).toHaveLength(1);
  });

  test('malformed approveReview and rejectReview are invalid wire with no write', async () => {
    const cases: Array<readonly [string, Record<string, unknown>]> = [
      ['approveReview', { id: 'a', summary: 5 }],
      ['approveReview', { id: 'a', extra: 1 }],
      ['rejectReview', { id: 'a', reason: 'x' }],
      ['rejectReview', { id: 'a', columnId: 'todo', reason: 1 }],
      ['rejectReview', { id: 'a', columnId: 'done', reason: 'x' }],
    ];
    for (const [type, input] of cases) {
      const { app, memory, emits } = appOf();
      seed(memory, boardOf(reviewCard('a')));
      const before = memory.files.get(DOC);
      const result = await apply(app, type, input);
      await app.flushDispatcherPasses();
      expect(result).toEqual({ status: 400, body: { error: 'Invalid apply wire' } });
      expect(memory.files.get(DOC)).toBe(before);
      expect(emits).toEqual([]);
    }
  });

  test('returnFromReview is an unknown apply type and does not write', async () => {
    const { app, memory, emits } = appOf();
    seed(memory, boardOf(reviewCard('a')));
    const before = memory.files.get(DOC);
    const result = await apply(app, 'returnFromReview', { id: 'a', reason: 'no' });
    await app.flushDispatcherPasses();
    expect(result).toEqual({ status: 400, body: { error: 'returnFromReview' } });
    expect(memory.files.get(DOC)).toBe(before);
    expect(emits).toEqual([]);
  });

  test('show JSON includes workReport and omits reviewReturnReason', async () => {
    const { app, memory } = appOf();
    seed(memory, boardOf(reviewCard('a', 'built it')));
    const show = await app.handle({
      method: 'GET',
      path: '/v1/cards/a',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(show.status).toBe(200);
    expect(show.body).toMatchObject({ status: 'review', workReport: 'built it' });
    expect(show.body).not.toHaveProperty('reviewReturnReason');
    expect(show.body).not.toHaveProperty('reviewSummary');
  });

  test('child show includes an approved parent workReport and no completionSummary', async () => {
    const { app, memory } = appOf();
    seed(
      memory,
      boardOf(
        { ...seedCard('parent', 'done', 'Parent'), workReport: 'built it' },
        seedCard('child', 'todo', 'Child', undefined, undefined, ['parent']),
      ),
    );
    const show = await app.handle({
      method: 'GET',
      path: '/v1/cards/child',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(show.status).toBe(200);
    const parents = (show.body as { parents: Array<Record<string, unknown>> }).parents;
    expect(parents[0]).toEqual({
      id: 'parent',
      title: 'Parent',
      columnId: 'done',
      workReport: 'built it',
    });
    expect(parents[0]).not.toHaveProperty('completionSummary');
  });
});
