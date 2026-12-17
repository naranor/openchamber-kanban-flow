import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readFile } from 'node:fs/promises';
import { loadPluginTools, type PluginTool } from './pluginTools.ts';

const originalDataDir = process.env.OPENCHAMBER_SERVICE_DATA_DIR;

afterEach(() => {
  if (originalDataDir === undefined) {
    delete process.env.OPENCHAMBER_SERVICE_DATA_DIR;
  } else {
    process.env.OPENCHAMBER_SERVICE_DATA_DIR = originalDataDir;
  }
});

async function tools(): Promise<Record<string, PluginTool>> {
  return loadPluginTools();
}

async function withListenServer(
  handler: (request: { method?: string | undefined; url?: string | undefined; body: unknown }) => {
    status: number;
    body: unknown;
  },
  run: () => Promise<void>,
): Promise<void> {
  const dataDir = await mkdtemp(join(tmpdir(), 'kanban-goal-plugin-'));
  const token = 'goal-plugin-token';
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.from(chunk));
    }
    const body =
      chunks.length === 0
        ? undefined
        : (JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown);
    if (req.url?.startsWith('/v1/session-role')) {
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ kind: 'orchestrator' }));
      return;
    }
    const result = handler({ method: req.method, url: req.url, body });
    res.statusCode = result.status;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(result.body));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('missing port');
  }
  await writeFile(
    join(dataDir, 'listen.json'),
    JSON.stringify({ port: address.port, token }),
    'utf8',
  );
  process.env.OPENCHAMBER_SERVICE_DATA_DIR = dataDir;
  try {
    await run();
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

describe('goal loop plugin', () => {
  test('show includes goal fields', async () => {
    await withListenServer(
      () => ({
        status: 200,
        body: {
          title: 'Goal card',
          description: '',
          status: 'running',
          goal: true,
          goalMoveLimit: 2,
          goalJudgeStatus: 'pending',
        },
      }),
      async () => {
        const result = await (await tools()).kanban_show?.execute({
          cardId: 'goal-1',
          boardSlug: 'default',
        });
        expect(result?.content).toContain('Goal: true');
        expect(result?.content).toContain('Goal move limit: 2');
        expect(result?.content).toContain('Goal judge status: pending');
      },
    );
  });

  test('create forwards optional goal fields', async () => {
    let requestBody: unknown;
    await withListenServer(
      (request) => {
        requestBody = request.body;
        return { status: 200, body: { board: { tasks: [] }, events: [] } };
      },
      async () => {
        await (await tools()).kanban_create?.execute({
          title: 'Goal card',
          columnId: 'todo',
          goal: true,
          goalMoveLimit: 3,
          boardSlug: 'default',
        });
      },
    );
    expect(requestBody).toMatchObject({
      boardSlug: 'default',
      command: {
        type: 'createCard',
        input: { title: 'Goal card', columnId: 'todo', goal: true, goalMoveLimit: 3 },
      },
    });
  });

  test('surfaces the domain gate and never calls a model', async () => {
    await withListenServer(
      (request) => {
        if (request.method === 'POST' && request.url === '/v1/apply') {
          return { status: 400, body: { error: 'Goal judge match required' } };
        }
        return { status: 404, body: { error: 'Not found' } };
      },
      async () => {
        const api = await tools();
        const complete = await api.kanban_complete?.execute({
          cardId: 'goal-1',
          summary: 'done',
          boardSlug: 'default',
        });
        const review = await api.kanban_request_review?.execute({
          cardId: 'goal-1',
          summary: 'review',
          boardSlug: 'default',
        });
        expect(complete?.content).toBe('Goal judge match required');
        expect(review?.content).toBe('Goal judge match required');
      },
    );
    const source = await readFile('src/plugin/index.ts', 'utf8');
    expect(source).not.toMatch(/generateText|host\.generate/);
  });

  test('move into done or review surfaces the goal gate', async () => {
    await withListenServer(
      (request) => {
        if (request.method === 'GET' && request.url?.startsWith('/v1/cards/')) {
          return {
            status: 200,
            body: { goal: true, goalJudgeStatus: 'pending' },
          };
        }
        return { status: 404, body: { error: 'Not found' } };
      },
      async () => {
        const move = (await tools()).kanban_move;
        const done = await move?.execute({
          cardId: 'goal-1',
          columnId: 'done',
          boardSlug: 'default',
        });
        const review = await move?.execute({
          cardId: 'goal-1',
          columnId: 'review',
          boardSlug: 'default',
        });
        expect(done?.content).toBe('Goal judge match required');
        expect(review?.content).toBe('Goal judge match required');
      },
    );
  });
});
