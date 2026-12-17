import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
) {
  const dataDir = await mkdtemp(join(tmpdir(), 'kanban-pin-plugin-'));
  const token = 'plugin-token';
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

describe('runtime pin plugin', () => {
  test('kanban_create schema accepts optional pin fields', async () => {
    const create = (await tools()).kanban_create;
    expect(create?.input.properties.skills).toEqual({
      type: 'array',
      items: { type: 'string' },
    });
    expect(create?.input.properties.model).toEqual({ type: 'string' });
    expect(create?.input.properties.modelProvider).toEqual({ type: 'string' });
    expect(create?.input.required).toEqual(['title', 'columnId', 'boardSlug']);
  });

  test('create omit pin and create with pin; invalid types rejected', async () => {
    const seen: unknown[] = [];
    await withListenServer(
      (request) => {
        seen.push(request.body);
        return {
          status: 200,
          body: { board: { tasks: [{ id: 'id-1', title: 'A', columnId: 'todo' }] }, events: [] },
        };
      },
      async () => {
        const create = (await tools()).kanban_create;
        expect(
          (
            await create?.execute({
              boardSlug: 'default',
              title: 'A',
              columnId: 'todo',
              skills: 'nope',
            })
          )?.content,
        ).toContain('Invalid apply wire');
        expect(seen).toHaveLength(0);

        await create?.execute({ boardSlug: 'default', title: 'Plain', columnId: 'todo' });
        expect(seen[0]).toMatchObject({
          command: { type: 'createCard', input: { title: 'Plain', columnId: 'todo' } },
        });
        expect('skills' in (seen[0] as { command: { input: object } }).command.input).toBe(false);

        await create?.execute({
          boardSlug: 'default',
          title: 'Pinned',
          columnId: 'todo',
          skills: ['a', 'b'],
          model: 'm',
          modelProvider: 'p',
        });
        expect(seen[1]).toMatchObject({
          command: {
            type: 'createCard',
            input: {
              title: 'Pinned',
              skills: ['a', 'b'],
              model: 'm',
              modelProvider: 'p',
            },
          },
        });
      },
    );
  });

  test('kanban_show includes Skills/Model lines when present and omits when absent', async () => {
    let withPin = true;
    await withListenServer(
      () => ({
        status: 200,
        body: withPin
          ? {
              id: 'a',
              title: 'A',
              description: '',
              status: 'todo',
              comments: [],
              parents: [],
              skills: ['a', 'b'],
              model: 'm1',
              modelProvider: 'prov',
            }
          : {
              id: 'a',
              title: 'A',
              description: '',
              status: 'todo',
              comments: [],
              parents: [],
            },
      }),
      async () => {
        const show = (await tools()).kanban_show;
        const pinned = await show?.execute({ cardId: 'a', boardSlug: 'default' });
        expect(pinned?.content).toContain('Skills: a, b');
        expect(pinned?.content).toContain('Model: m1');
        expect(pinned?.content).toContain('Model provider: prov');

        withPin = false;
        const plain = await show?.execute({ cardId: 'a', boardSlug: 'default' });
        expect(plain?.content).not.toContain('Skills:');
        expect(plain?.content).not.toContain('Model:');
        expect(plain?.content).not.toContain('Model provider:');
      },
    );
  });
});
