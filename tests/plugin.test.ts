import { afterEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import plugin from '../src/plugin/index.ts';
import { loadPluginTools, requireTool, type PluginTool } from './pluginTools.ts';

const originalDataDir = process.env.OPENCHAMBER_SERVICE_DATA_DIR;
const originalOpenchamberDataDir = process.env.OPENCHAMBER_DATA_DIR;

afterEach(() => {
  if (originalDataDir === undefined) {
    delete process.env.OPENCHAMBER_SERVICE_DATA_DIR;
  } else {
    process.env.OPENCHAMBER_SERVICE_DATA_DIR = originalDataDir;
  }
  if (originalOpenchamberDataDir === undefined) {
    delete process.env.OPENCHAMBER_DATA_DIR;
  } else {
    process.env.OPENCHAMBER_DATA_DIR = originalOpenchamberDataDir;
  }
});

async function tools(): Promise<Record<string, PluginTool>> {
  return loadPluginTools();
}

async function withListenServer(
  handler: (request: {
    method?: string | undefined;
    url?: string | undefined;
    headers: { authorization?: string | undefined };
    body: unknown;
  }) => { status: number; body: unknown },
  run: (port: number, token: string, dataDir: string) => Promise<void>,
) {
  const dataDir = await mkdtemp(join(tmpdir(), 'kanban-plugin-'));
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
    if (req.url?.startsWith('/v1/session-role') && !req.url.includes('sessionId=worker')) {
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ kind: 'orchestrator' }));
      return;
    }
    const authorization = req.headers.authorization;
    const result = handler({
      method: req.method,
      url: req.url,
      headers: authorization === undefined ? {} : { authorization },
      body,
    });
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
    await run(address.port, token, dataDir);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

describe('kanban openCode plugin', () => {
  test('exports id and exact tool ids and stays self-contained', async () => {
    expect(plugin.id).toBe('kanban-flow');
    const registered = Object.keys(await tools()).sort();
    expect(registered).toEqual([
      'kanban_approve_review',
      'kanban_attach',
      'kanban_attachment_read',
      'kanban_block',
      'kanban_clarify',
      'kanban_comment',
      'kanban_complete',
      'kanban_create',
      'kanban_create_graph',
      'kanban_decompose',
      'kanban_diagnostics',
      'kanban_edit',
      'kanban_goal_verdict',
      'kanban_heartbeat',
      'kanban_link',
      'kanban_list',
      'kanban_move',
      'kanban_projects',
      'kanban_reject_review',
      'kanban_request_review',
      'kanban_request_triage',
      'kanban_resolve_blocked',
      'kanban_show',
      'kanban_unblock',
      'kanban_unlink',
    ]);
    const src = await readFile('src/plugin/index.ts', 'utf8');
    expect(src).not.toMatch(/from ['"]@/);
    expect(src).not.toMatch(/from ['"]\.\.\//);
    expect(src).toContain('ctx.tool.transform');
    expect(src).toContain('editor.add');
    const pkg = JSON.parse(await readFile('plugin/package.json', 'utf8')) as {
      name: string;
      exports: { '.': string };
    };
    expect(pkg.name).toBe('kanban-flow-opencode-plugin');
    expect(pkg.exports['.']).toBe('./index.js');
  });

  test('kanban_diagnostics prints the dispatcher-off line and card reasons', async () => {
    const diagnostics = requireTool(await tools(), 'kanban_diagnostics');
    expect((await diagnostics.execute({ boardSlug: '   ' })).content).toBe('boardSlug is required');
    await withListenServer(
      (request) => {
        expect(request.method).toBe('GET');
        expect(request.url).toBe('/v1/boards/ops/dispatch-idle');
        return {
          status: 200,
          body: {
            reasons: [
              {
                code: 'dispatcher_off',
                message: 'Dispatcher is off: maxConcurrentRunning is unset',
              },
              {
                code: 'failure_limit_unset',
                message: 'limit unset',
              },
              {
                code: 'missing_project',
                message: 'Project is required to start',
                cardId: 'c1',
              },
            ],
          },
        };
      },
      async () => {
        const result = await diagnostics.execute({ boardSlug: 'ops' });
        expect(result.content).toBe(
          'Dispatcher is off: maxConcurrentRunning is unset\nlimit unset\nc1: Project is required to start',
        );
      },
    );
  });

  test('missing service data dir with no guest-data listen explains how to start', async () => {
    delete process.env.OPENCHAMBER_SERVICE_DATA_DIR;
    const emptyRoot = await mkdtemp(join(tmpdir(), 'kanban-oc-data-'));
    process.env.OPENCHAMBER_DATA_DIR = emptyRoot;
    const result = await requireTool(await tools(), 'kanban_create').execute({
      title: 'A',
      columnId: 'todo',
      boardSlug: 'default',
    });
    expect(result.content).toContain('listen.json not found');
    expect(result.content).toContain('guest-data');
    expect(result.content).toContain('Open the Kanban Flow board once');
  });

  test('guest-data listen.json is used when OPENCHAMBER_SERVICE_DATA_DIR is unset', async () => {
    const seen: unknown[] = [];
    await withListenServer(
      (request) => {
        seen.push(request.body);
        return {
          status: 200,
          body: {
            board: { tasks: [{ id: 'id-1', title: 'A', columnId: 'todo' }] },
            events: [],
            cardId: 'id-1',
          },
        };
      },
      async (_port, _token, dataDir) => {
        delete process.env.OPENCHAMBER_SERVICE_DATA_DIR;
        const ocRoot = await mkdtemp(join(tmpdir(), 'kanban-oc-root-'));
        const guestDir = join(ocRoot, 'guest-data', 'kanban-flow');
        await mkdir(guestDir, { recursive: true });
        await writeFile(
          join(guestDir, 'listen.json'),
          await readFile(join(dataDir, 'listen.json')),
        );
        process.env.OPENCHAMBER_DATA_DIR = ocRoot;
        const result = await requireTool(await tools(), 'kanban_create').execute({
          title: 'A',
          columnId: 'todo',
          boardSlug: 'default',
        });
        expect(result.content).toContain('id-1');
        expect(seen).toHaveLength(1);
      },
    );
  });

  test('kanban_decompose children without links synthesizes parent links', async () => {
    const seen: unknown[] = [];
    await withListenServer(
      (request) => {
        seen.push(request.body);
        return { status: 200, body: { board: { tasks: [] }, events: [], notice: 'ok' } };
      },
      async () => {
        const result = await requireTool(await tools(), 'kanban_decompose').execute({
          boardSlug: 'default',
          cardId: 't1',
          children: [{ title: 'Child A' }, { title: 'Child B' }],
        });
        expect(result.content).toContain('ok');
        const body = seen[0] as {
          command: {
            input: {
              kind: string;
              links: Array<{ childIndex: number; parentCardId: string }>;
            };
          };
        };
        expect(body.command.input.kind).toBe('decompose');
        expect(body.command.input.links).toEqual([
          { childIndex: 0, parentCardId: 't1' },
          { childIndex: 1, parentCardId: 't1' },
        ]);
      },
    );
  });

  test('create blank/unknown rejected; all eight columns succeed', async () => {
    const seen: unknown[] = [];
    await withListenServer(
      (request) => {
        seen.push(request.body);
        expect(request.headers.authorization).toBe('Bearer plugin-token');
        return {
          status: 200,
          body: {
            board: { tasks: [{ id: 'id-1', title: 'A', columnId: 'todo' }] },
            events: [],
          },
        };
      },
      async () => {
        const api = await tools();
        const create = requireTool(api, 'kanban_create');
        expect(
          (await create.execute({ title: ' ', columnId: 'todo', boardSlug: 'default' })).content,
        ).toBe('Card title is required');
        expect(
          (await create.execute({ title: 'A', columnId: 'nope', boardSlug: 'default' })).content,
        ).toContain('Unknown column');
        for (const columnId of [
          'triage',
          'todo',
          'ready',
          'running',
          'blocked',
          'review',
          'done',
          'archived',
        ]) {
          const result = await create.execute({ title: 'A', columnId, boardSlug: 'default' });
          expect(result.content).toContain('id-1');
        }
        expect(seen).toHaveLength(8);
      },
    );
  });

  test('move gates done and blocked/archived; show/comment/complete/heartbeat paths', async () => {
    await withListenServer(
      (request) => {
        if (request.method === 'GET' && request.url?.startsWith('/v1/cards/')) {
          return {
            status: 200,
            body: {
              id: 'a',
              title: 'A',
              description: '',
              status: 'todo',
              comments: [],
              parents: [
                {
                  id: 'p',
                  title: 'Parent',
                  columnId: 'done',
                  completionSummary: 'done text',
                },
              ],
            },
          };
        }
        if (request.method === 'POST' && request.url === '/v1/apply') {
          const type = (request.body as { command: { type: string } }).command.type;
          if (type === 'completeCard') {
            const summary = (request.body as { command: { input: { summary: string } } }).command
              .input.summary;
            if (summary.trim() === '') {
              return { status: 400, body: { error: 'Completion summary is required' } };
            }
          }
          return {
            status: 200,
            body: { board: { tasks: [{ id: 'a', columnId: 'running' }] }, events: [] },
          };
        }
        return { status: 404, body: { error: 'Not found' } };
      },
      async () => {
        const api = await tools();
        const move = requireTool(api, 'kanban_move');
        const show = requireTool(api, 'kanban_show');
        const comment = requireTool(api, 'kanban_comment');
        const complete = requireTool(api, 'kanban_complete');
        const heartbeat = requireTool(api, 'kanban_heartbeat');
        expect(
          (await move.execute({ cardId: 'a', columnId: 'done', boardSlug: 'default' })).content,
        ).toContain('kanban_complete');
        expect(
          (await move.execute({ cardId: 'a', columnId: 'blocked', boardSlug: 'default' })).content,
        ).toContain('kanban_block');
        expect(
          (await move.execute({ cardId: 'a', columnId: 'archived', boardSlug: 'default' })).content,
        ).toContain('not available via this tool');
        expect(
          (await move.execute({ cardId: 'a', columnId: 'todo', boardSlug: 'default' })).content,
        ).toContain('running');
        expect((await show.execute({ cardId: 'a', boardSlug: 'default' })).content).toContain(
          'done text',
        );
        expect(
          (await comment.execute({ cardId: 'a', author: ' ', text: 'x', boardSlug: 'default' }))
            .content,
        ).toBe('Comment author is required');
        expect(
          (await comment.execute({ cardId: 'a', author: 'Agent', text: ' ', boardSlug: 'default' }))
            .content,
        ).toBe('Comment text is required');
        expect(
          (await complete.execute({ cardId: 'a', summary: ' ', boardSlug: 'default' })).content,
        ).toBe('Completion summary is required');
        expect((await heartbeat.execute({ cardId: 'a', boardSlug: 'default' })).content).toContain(
          'running',
        );
        expect((await show.execute({ cardId: 'a', boardSlug: 'default' })).content).not.toContain(
          'Heartbeat',
        );
      },
    );
  });

  test('terminal tools and heartbeat describe when to use them', async () => {
    const api = await tools();
    const complete = requireTool(api, 'kanban_complete');
    const review = requireTool(api, 'kanban_request_review');
    const block = requireTool(api, 'kanban_block');
    const heartbeat = requireTool(api, 'kanban_heartbeat');
    expect(complete.description).toContain('when the work is finished');
    expect(complete.description).toContain('done');
    expect(review.description).toContain('when the work is ready for review');
    expect(block.description).toContain('when the card cannot continue');
    expect(heartbeat.description).toContain('optional progress signaling');
    expect(heartbeat.description).toContain('optional note');
    expect(heartbeat.description?.toLowerCase()).not.toContain('lease');
    expect(heartbeat.description).toContain('not required');
    expect(
      (complete.input.properties.summary as { description?: string } | undefined)?.description,
    ).toContain('summary');
    expect(
      (review.input.properties.summary as { description?: string } | undefined)?.description,
    ).toContain('summary');
    expect(
      (block.input.properties.reason as { description?: string } | undefined)?.description,
    ).toContain('reason');
    expect(
      (
        heartbeat.input.properties.note as { description?: string } | undefined
      )?.description?.toLowerCase(),
    ).toContain('optional');
  });

  test('heartbeat posts a trimmed note and omits a blank note', async () => {
    const inputs: unknown[] = [];
    await withListenServer(
      (request) => {
        if (request.method === 'POST' && request.url === '/v1/apply') {
          inputs.push((request.body as { command: { input: unknown } }).command.input);
          return {
            status: 200,
            body: { board: { tasks: [{ id: 'a', columnId: 'running' }] }, events: [] },
          };
        }
        return { status: 404, body: { error: 'Not found' } };
      },
      async () => {
        const heartbeat = requireTool(await tools(), 'kanban_heartbeat');
        await heartbeat.execute({ cardId: 'a', boardSlug: 'default', note: 'compiling' });
        await heartbeat.execute({ cardId: 'a', boardSlug: 'default', note: '   ' });
        await heartbeat.execute({ cardId: 'a', boardSlug: 'default' });
      },
    );
    expect(inputs[0]).toEqual({ id: 'a', note: 'compiling' });
    expect(inputs[1]).toEqual({ id: 'a' });
    expect(inputs[2]).toEqual({ id: 'a' });
  });

  test('show includes schedule and dispatch failure lines when set', async () => {
    await withListenServer(
      () => ({
        status: 200,
        body: {
          id: 'a',
          title: 'A',
          description: '',
          status: 'ready',
          comments: [],
          parents: [],
          scheduledAtIso: '2099-01-01T00:00:00.000Z',
          dispatchFailureCount: 2,
          blockRetryCount: 2,
        },
      }),
      async () => {
        const content = (
          await requireTool(await tools(), 'kanban_show').execute({
            cardId: 'a',
            boardSlug: 'default',
          })
        ).content;
        expect(content).toContain('Scheduled at: 2099-01-01T00:00:00.000Z');
        expect(content).toContain('Dispatch failures: 2');
        expect(content).toContain('Block retry count: 2');
      },
    );
  });

  test('show lists children index without report bodies; child show prints work report', async () => {
    await withListenServer(
      (request) => {
        if (request.method === 'GET' && request.url?.startsWith('/v1/cards/p')) {
          return {
            status: 200,
            body: {
              id: 'p',
              title: 'Parent',
              description: '',
              status: 'todo',
              comments: [],
              parents: [],
              children: [
                { id: 'c1', title: 'Alpha', columnId: 'done' },
                { id: 'c2', title: 'Beta', columnId: 'todo' },
              ],
            },
          };
        }
        if (request.method === 'GET' && request.url?.startsWith('/v1/cards/c1')) {
          return {
            status: 200,
            body: {
              id: 'c1',
              title: 'Alpha',
              description: '',
              status: 'done',
              comments: [],
              parents: [],
              workReport: 'built it',
            },
          };
        }
        return { status: 404, body: { error: 'Not found' } };
      },
      async () => {
        const show = requireTool(await tools(), 'kanban_show');
        const parentShown = (await show.execute({ cardId: 'p', boardSlug: 'default' })).content;
        expect(parentShown).toContain('Children:');
        expect(parentShown).toContain('"Alpha" (c1) [done]');
        expect(parentShown).toContain('"Beta" (c2) [todo]');
        expect(parentShown).not.toContain('Work report:');
        const childShown = (await show.execute({ cardId: 'c1', boardSlug: 'default' })).content;
        expect(childShown).toContain('Work report: built it');
        expect(childShown).not.toContain('Children:');
      },
    );
  });

  test('approve and reject review tools; move from review redirects; show prints work report', async () => {
    const applies: unknown[] = [];
    await withListenServer(
      (request) => {
        if (request.method === 'POST' && request.url === '/v1/apply') {
          applies.push(request.body);
          return {
            status: 200,
            body: { board: { tasks: [{ id: 'a', columnId: 'done' }] }, events: [] },
          };
        }
        if (request.method === 'GET' && request.url?.startsWith('/v1/cards/')) {
          return {
            status: 200,
            body: {
              id: 'a',
              title: 'A',
              description: '',
              status: 'review',
              workReport: 'built it',
              comments: [],
              parents: [
                {
                  id: 'p',
                  title: 'Parent',
                  columnId: 'done',
                  workReport: 'parent built',
                },
              ],
            },
          };
        }
        return { status: 404, body: { error: 'Not found' } };
      },
      async () => {
        const api = await tools();
        const approve = requireTool(api, 'kanban_approve_review');
        const reject = requireTool(api, 'kanban_reject_review');
        const move = requireTool(api, 'kanban_move');
        const show = requireTool(api, 'kanban_show');
        expect(api.kanban_return_from_review).toBeUndefined();
        expect(reject.input.properties.columnId).toEqual({
          type: 'string',
          enum: ['triage', 'todo', 'ready'],
        });
        expect(
          (await approve.execute({ cardId: 'a', summary: '  ', boardSlug: 'default' })).content,
        ).toBe('Review summary is required');
        expect(applies).toHaveLength(0);
        expect(
          (await approve.execute({ cardId: 'a', summary: '  verified  ', boardSlug: 'default' }))
            .content,
        ).toContain('done');
        expect(applies).toEqual([
          {
            boardSlug: 'default',
            callerSessionId: 'orch',
            command: { type: 'approveReview', input: { id: 'a', summary: '  verified  ' } },
          },
        ]);
        expect(
          (
            await reject.execute({
              cardId: 'a',
              columnId: 'todo',
              reason: '  ',
              boardSlug: 'default',
            })
          ).content,
        ).toBe('Review remarks are required');
        expect(applies).toHaveLength(1);
        expect(
          (
            await reject.execute({
              cardId: 'a',
              columnId: 'todo',
              reason: 'tests missing',
              boardSlug: 'default',
            })
          ).content,
        ).toContain('done');
        expect(applies[1]).toEqual({
          boardSlug: 'default',
          callerSessionId: 'orch',
          command: {
            type: 'rejectReview',
            input: { id: 'a', columnId: 'todo', reason: 'tests missing' },
          },
        });
        expect(
          (await move.execute({ cardId: 'a', columnId: 'done', boardSlug: 'default' })).content,
        ).toBe('Use kanban_approve_review to approve a card in review');
        for (const columnId of ['triage', 'todo', 'ready']) {
          expect(
            (await move.execute({ cardId: 'a', columnId, boardSlug: 'default' })).content,
          ).toBe('Use kanban_reject_review to send a card in review back');
        }
        expect(applies).toHaveLength(2);
        const shown = (await show.execute({ cardId: 'a', boardSlug: 'default' })).content;
        expect(shown).toContain('Work report: built it');
        expect(shown).toContain('Work report: parent built');
        expect(shown).not.toContain('Review return reason');
      },
    );
  });

  test('apply missing document surfaces locked 404 text', async () => {
    await withListenServer(
      () => ({
        status: 404,
        body: { error: 'Board document is missing; open the board once to migrate' },
      }),
      async () => {
        const result = await requireTool(await tools(), 'kanban_heartbeat').execute({
          cardId: 'a',
          boardSlug: 'default',
        });
        expect(result.content).toBe('Board document is missing; open the board once to migrate');
      },
    );
    await mkdir(join(tmpdir(), 'kanban-empty-listen'), { recursive: true });
  });

  test('worker on its card cannot call kanban_unblock', async () => {
    const posts: string[] = [];
    await withListenServer(
      (request) => {
        if (request.url?.startsWith('/v1/session-role')) {
          return {
            status: 200,
            body: { kind: 'worker', boardSlug: 'default', cardId: 'mine' },
          };
        }
        posts.push(request.url ?? '');
        return { status: 500, body: { error: 'should not post' } };
      },
      async () => {
        const tool = requireTool(await loadPluginTools(), 'kanban_unblock');
        const result = await tool.execute(
          { cardId: 'mine', boardSlug: 'default' },
          { sessionID: 'worker-1' },
        );
        expect(result.content).toBe('Worker cannot unblock a card');
      },
    );
    expect(posts).toEqual([]);
  });

  test('setup without ctx.tool.transform fails', async () => {
    await expect(plugin.setup(undefined as never)).rejects.toThrow(
      'OpenCode plugin setup requires ctx.tool.transform',
    );
  });
});
